import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Cell, type SourceCell } from 'retend';
import { getGlobalContext } from 'retend/context';

import type {
  NativeTrayBinding,
  NativeTrayEventPayload,
  NativeTrayImage,
} from './native/addon.js';

import { resolveAssetSource } from './assets.js';
import { loadNativeAddon } from './native/addon.js';
import { nativeRuntime } from './native/runtime.js';
import {
  nativeMenuItems,
  validateMenuItems,
  type GpuiMenuActionId,
  type GpuiMenuItem,
  type GpuiWindowOptions,
  type RuntimeGpuiWindow,
} from './window.js';

/** The window that opens beside the tray icon when it is clicked. */
export interface GpuiTrayPopoverOptions {
  /** Route path the popover shows, such as `/tray-chat`. */
  path: string;
  /** Popover width in logical pixels. */
  width: number;
  /** Popover height in logical pixels. */
  height: number;
}

/** @internal Tray configuration, with the icon as an importer would get it. */
export interface GpuiTrayConfig {
  icon: string;
  /** Text shown when the pointer rests on the icon. */
  tooltip?: string;
  /**
   * Draws the icon from its transparency alone, in the color that suits the
   * menu bar. macOS only.
   */
  template?: boolean;
  /** Without a popover, clicking the icon opens its menu. */
  popover?: GpuiTrayPopoverOptions;
}

/** Images that the tray icon shows in turn, over and over. */
export interface GpuiTrayAnimation {
  /** The images in order, given like a still {@link GpuiTray.icon}. */
  frames: readonly string[];
  /** How long all frames take together, in milliseconds. */
  duration: number;
}

/** The application's tray icon. */
export interface GpuiTray {
  /** Whether the popover is shown. */
  readonly open: Cell<boolean>;
  /** Text beside the icon. macOS only. */
  readonly title: SourceCell<string>;
  /** Text shown when the pointer rests on the icon. */
  readonly tooltip: SourceCell<string>;
  /**
   * The current icon. Set it to an imported image or to a path under Vite's
   * public directory, both of which exist in packaged applications too, or to
   * an animation made of them.
   */
  readonly icon: SourceCell<string | GpuiTrayAnimation>;
  /**
   * Whether the icon is shown. The application keeps running without windows
   * while it is, and ends when it is hidden and no window is open.
   */
  readonly visible: SourceCell<boolean>;
  /**
   * Shows the popover beside the icon and gives it the keyboard. While the
   * icon is hidden, the popover opens in the middle of the screen.
   */
  show(): void;
  /** Hides the popover. Its components stay mounted. */
  hide(): void;
  /** Shows the popover if it is hidden, and hides it if it is shown. */
  toggle(): void;
  /**
   * Sets the menu that a right click on the icon opens, replacing any earlier
   * one. An empty list removes it.
   */
  setMenu<const Items extends readonly GpuiMenuItem[]>(
    items: Items,
    onSelect: (id: GpuiMenuActionId<Items>) => void
  ): void;
}

/** @internal Whether this operating system has a tray that Retend can use. */
export const supportsTray =
  process.platform === 'darwin' || process.platform === 'win32';

/**
 * How recently the popover must have lost the focus for a press on the tray
 * icon to be what took it.
 */
const PRESS_AFTER_BLUR_MS = 150;

interface TrayPopoverWindowOptions extends GpuiWindowOptions {
  initialPath: string;
}

/** @internal Tray implementation owned by the application runtime. */
export class RuntimeGpuiTray implements GpuiTray {
  readonly open: SourceCell<boolean>;
  readonly title: SourceCell<string>;
  readonly tooltip: SourceCell<string>;
  readonly icon: SourceCell<string | GpuiTrayAnimation>;
  readonly visible: SourceCell<boolean>;
  readonly #config: GpuiTrayConfig;
  #menu: readonly GpuiMenuItem[] = [];
  #onSelect: (id: string) => void = () => {};
  #native: NativeTrayBinding | null = null;
  #popover: RuntimeGpuiWindow | null = null;
  /** Whether the popover has had the focus since it was shown. */
  #focused = false;
  #blurredAt = -Infinity;
  /** Whether the press that a click ends found the popover open. */
  #pressedOpen = false;
  /** Whether there was a popover, which has closed or could not open. */
  #popoverLost = false;
  /** Ends the popover's listeners. */
  #detachPopover = new AbortController();

  /** @param onHidden Called when the application hides an icon it had. */
  constructor(config: GpuiTrayConfig, onHidden: () => void) {
    this.#config = config;
    this.open = Cell.source(false);
    this.title = Cell.source('');
    this.tooltip = Cell.source(config.tooltip ?? '');
    this.icon = Cell.source<string | GpuiTrayAnimation>(config.icon);
    this.visible = Cell.source(true);

    this.title.listen((title) => this.#native?.setTitle(title));
    this.tooltip.listen((tooltip) => this.#native?.setTooltip(tooltip));
    this.icon.listen((icon) => this.#native?.setIcon(this.#nativeImage(icon)));
    this.visible.listen((visible) => {
      if (!visible) this.hide();
      if (!this.#native) return;
      this.#native.setVisible(visible);
      if (!visible) onHidden();
    });
  }

  /** @internal Options of the popover window, if there is one. */
  get popoverOptions(): TrayPopoverWindowOptions | null {
    const { popover } = this.#config;
    if (!popover) return null;
    const { path, width, height } = popover;
    return { initialPath: path, width, height, resizable: false };
  }

  /** @internal Whether the application stays running without windows. */
  get keepsAppRunning(): boolean {
    return this.#native !== null && this.visible.peek();
  }

  /**
   * @internal Adds the icon to the system tray. Everything set before this, as
   * in `Application.init()`, applies from the start. Does nothing where there
   * is no tray.
   */
  start(): void {
    if (!supportsTray) return;
    this.#native = new (loadNativeAddon().NativeTrayBinding)(
      {
        icon: this.#nativeImage(this.icon.peek()),
        template: this.#config.template,
        tooltip: this.tooltip.peek(),
        title: this.title.peek(),
        visible: this.visible.peek(),
        popover: this.#config.popover !== undefined,
      },
      (event) => this.#handleNativeEvent(event)
    );
    // The event pump delivers clicks on the icon, with or without windows.
    nativeRuntime.acquire();
    this.#native.setMenu(nativeMenuItems(this.#menu));
  }

  /**
   * @internal Makes a window the tray's popover. If the popover was asked for
   * before there was a window, it opens now. With `null`, there will be none,
   * and showing it does nothing.
   */
  attachPopover(window: RuntimeGpuiWindow | null): void {
    this.#detachPopover.abort();
    this.#popoverLost = window === null;
    if (!window) {
      this.hide();
      this.#popover = null;
      return;
    }
    this.#popover = window;
    this.#detachPopover = new AbortController();
    const { signal } = this.#detachPopover;
    const { host } = window;
    host.addEventListener(
      'focus',
      () => {
        this.#focused = true;
      },
      { signal }
    );
    host.addEventListener(
      'blur',
      () => {
        // A hidden popover also reports that it is not focused.
        if (!this.#focused) return;
        this.#blurredAt = performance.now();
        this.hide();
      },
      { signal }
    );
    host.addEventListener('dismiss', () => this.hide(), { signal });
    host.addEventListener('close', () => this.attachPopover(null), { signal });
    if (this.open.peek()) this.#showPopover();
  }

  /** @internal Removes the icon from the system tray. */
  dispose(): void {
    const native = this.#native;
    this.attachPopover(null);
    if (!native) return;
    this.#native = null;
    native.close();
    nativeRuntime.release();
  }

  show(): void {
    if (!this.#config.popover) {
      throw new Error(
        'The tray has no popover. Set `tray.popover` to use one.'
      );
    }
    if (!supportsTray || this.#popoverLost || this.open.peek()) return;
    this.open.set(true);
    this.#showPopover();
  }

  hide(): void {
    if (!this.open.peek()) return;
    this.#focused = false;
    this.open.set(false);
    this.#popover?.host.hidePopover();
  }

  toggle(): void {
    if (this.open.peek()) this.hide();
    else this.show();
  }

  setMenu<const Items extends readonly GpuiMenuItem[]>(
    items: Items,
    onSelect: (id: GpuiMenuActionId<Items>) => void
  ): void {
    if (items.length > 0) validateMenuItems(items);
    this.#menu = items;
    this.#onSelect = onSelect as (id: string) => void;
    this.#native?.setMenu(nativeMenuItems(items));
  }

  #showPopover(): void {
    if (!this.#native) return;
    this.#focused = false;
    this.#popover?.host.showPopover(this.#native.trayId);
  }

  #nativeImage(icon: string | GpuiTrayAnimation): NativeTrayImage {
    if (typeof icon === 'string') {
      return { frames: [resolveTrayIcon(icon)], duration: 0 };
    }
    const { frames, duration } = icon;
    if (frames.length === 0) {
      throw new TypeError('A tray animation needs at least one frame.');
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new TypeError('A tray animation needs a finite positive duration.');
    }
    return { frames: frames.map(resolveTrayIcon), duration };
  }

  #handleNativeEvent(event: NativeTrayEventPayload): void {
    // Events can still be queued when the tray closes.
    if (!this.#native) return;
    switch (event.kind) {
      case 'press':
        // Pressing the icon takes the focus from the popover and so hides it,
        // often before the press is reported. The click that follows must not
        // show it again.
        this.#pressedOpen =
          this.open.peek() ||
          performance.now() - this.#blurredAt < PRESS_AFTER_BLUR_MS;
        return;
      case 'click':
        if (!this.#config.popover) return;
        if (this.#pressedOpen) this.hide();
        else this.show();
        return;
      case 'menu':
        this.#onSelect(event.id);
    }
  }
}

function resolveTrayIcon(icon: string): string {
  const source = resolveAssetSource(icon);
  const file = source.startsWith('file:') ? fileURLToPath(source) : null;
  if (!file || !fs.existsSync(file)) {
    throw new TypeError(
      `Cannot resolve the tray icon ${JSON.stringify(icon)}. Import the image and use the imported value, or use a path under the public directory.`
    );
  }
  return file;
}

const TRAY_KEY = 'retend-gpui:tray';

/** @internal Installs the tray owned by the active application runtime. */
export function setTray(tray: RuntimeGpuiTray): void {
  getGlobalContext().globalData.set(TRAY_KEY, tray);
}

/**
 * Returns the application's tray icon, configured by `tray` in
 * `retendGpui()`. Works in components, in event handlers, and in the
 * application class.
 */
export function useTray(): GpuiTray {
  const tray = getGlobalContext().globalData.get(TRAY_KEY);
  if (!tray) {
    throw new Error(
      'useTray() requires the `tray` option of retendGpui() in vite.config.ts.'
    );
  }
  return tray as GpuiTray;
}
