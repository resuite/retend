import { Cell, createScope, useScopeContext, type SourceCell } from 'retend';

import type { GpuiHost } from './gpui-host.js';
import type { RetendGpuiRenderer } from './gpui-renderer.js';
import type { GpuiPoint } from './types.js';

/** Current orientation of a native GPUI window. */
export type GpuiWindowOrientation = 'portrait' | 'landscape';

/** Options currently implemented by the Retend-owned native window bridge. */
export interface GpuiWindowOptions {
  /** Initial native window width in logical pixels. */
  width?: number;
  /** Initial native window height in logical pixels. */
  height?: number;
  /** Native window title. */
  title?: string;
  /** Whether the user can resize the native window. Defaults to `true`. */
  resizable?: boolean;
  /** Opens the native window in fullscreen mode. */
  fullscreen?: boolean;
  /** Opens the native window maximized. Mutually exclusive with `fullscreen`. */
  maximized?: boolean;
  /** Minimum native content width in logical pixels. */
  minWidth?: number;
  /** Minimum native content height in logical pixels. */
  minHeight?: number;
  /** Maximum native content width in logical pixels. */
  maxWidth?: number;
  /** Maximum native content height in logical pixels. */
  maxHeight?: number;
  /**
   * Route path the window opens on, such as a deep link like `/books/42`.
   * Set once when the window is created. Defaults to `/`.
   */
  initialPath?: string;
  /** Whether this window closes automatically with the window that opened it. */
  closeWithOpener?: boolean;
}

/** @internal Validates the shared lower-level/native window option contract. */
export function validateGpuiWindowOptions(options: GpuiWindowOptions): void {
  for (const name of [
    'width',
    'height',
    'minWidth',
    'minHeight',
    'maxWidth',
    'maxHeight',
  ] as const) {
    const value = options[name];
    if (value !== undefined && (!Number.isFinite(value) || value <= 0)) {
      throw new TypeError(
        `Native window ${name} must be a finite positive number.`
      );
    }
  }

  for (const [name, minimum, maximum] of [
    ['Width', options.minWidth, options.maxWidth],
    ['Height', options.minHeight, options.maxHeight],
  ] as const) {
    if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
      throw new RangeError(
        `Native window min${name} cannot exceed max${name}.`
      );
    }
  }
  if (options.fullscreen && options.maximized) {
    throw new TypeError(
      'Native window fullscreen and maximized cannot both be true.'
    );
  }
}

/** One action in an operating-system popup menu. */
export type GpuiMenuItem =
  | { id: string; label: string; disabled?: boolean; type?: never }
  | { type: 'separator'; id?: never; label?: never; disabled?: never };

/** Coordinates are relative to the current window's content, in logical pixels. */
export interface GpuiMenuOptions<
  Items extends readonly GpuiMenuItem[] = readonly GpuiMenuItem[],
> {
  position: GpuiPoint;
  items: Items;
}

/** What the user can pick in the operating system's file dialog. */
export interface GpuiOpenDialogOptions {
  /** Whether files can be picked. Defaults to `true`, unless `directories` is set. */
  files?: boolean;
  /** Whether folders can be picked. Defaults to `false`. */
  directories?: boolean;
  /** Whether more than one item can be picked. Defaults to `false`. */
  multiple?: boolean;
  /** Text of the button that confirms the choice. */
  buttonLabel?: string;
}

export type GpuiMenuActionId<Items extends readonly GpuiMenuItem[]> = Extract<
  Items[number],
  { id: string }
>['id'];

/** @internal Checks the public menu contract before crossing the native bridge. */
export function validateGpuiMenuOptions(options: GpuiMenuOptions): void {
  const { x, y } = options.position;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new TypeError('Menu coordinates must be finite numbers.');
  }
  if (
    Math.abs(x) > 3.4028234663852886e38 ||
    Math.abs(y) > 3.4028234663852886e38
  ) {
    throw new RangeError('Menu coordinates must be within GPUI limits.');
  }
  const ids = new Set<string>();
  for (const item of options.items) {
    if (item.type === 'separator') continue;
    if (typeof item.id !== 'string' || item.id.length === 0) {
      throw new TypeError('A menu item needs a non-empty id.');
    }
    if (typeof item.label !== 'string' || item.label.length === 0) {
      throw new TypeError('A menu item needs a non-empty label.');
    }
    if (ids.has(item.id)) {
      throw new TypeError('Menu item IDs must be unique.');
    }
    ids.add(item.id);
  }
  if (ids.size === 0) {
    throw new TypeError('A menu must contain at least one actionable item.');
  }
}

export function validateGpuiOpenDialogOptions(
  options: GpuiOpenDialogOptions
): void {
  if (options.files === false && !options.directories) {
    throw new TypeError('A file dialog must allow files or directories.');
  }
}

/** Lifecycle-only handle returned from {@link GpuiWindow.open}. */
export interface GpuiWindowHandle extends EventTarget {
  /** Requests that this native window close. */
  close(): void;
}

/** The native window associated with the current Retend root. */
export interface GpuiWindow extends EventTarget {
  /** Current native content width, updated from native resize events. */
  readonly width: Cell<number>;
  /** Current native content height, updated from native resize events. */
  readonly height: Cell<number>;
  /** Current orientation, derived reactively from the native content size. */
  readonly orientation: Cell<GpuiWindowOrientation>;
  /** Current native title. Setting the cell updates the OS window title. */
  readonly title: SourceCell<string>;
  /**
   * Route path this window opened on, from the `initialPath` option. It never
   * changes. `attachRouter` navigates the router to it.
   */
  readonly initialPath: string;
  /** Native host for this window. Dispatches window lifecycle events. */
  readonly host: GpuiHost;
  /** Opens another independent Retend root/window. */
  open(options?: GpuiWindowOptions): Promise<GpuiWindowHandle>;
  /** Opens an OS popup menu and returns the selected item's ID, or null on dismissal. */
  showMenu<const Items extends readonly GpuiMenuItem[]>(
    options: GpuiMenuOptions<Items>
  ): Promise<GpuiMenuActionId<Items> | null>;
  /**
   * Opens the operating system's file dialog. Resolves to the absolute paths
   * that were picked, or null on dismissal.
   */
  showOpenDialog(options?: GpuiOpenDialogOptions): Promise<string[] | null>;
  /** Requests that this native window close. */
  close(): void;
}

/** @internal Operations bound to one active runtime window. */
interface WindowRuntime {
  close(window: RuntimeGpuiWindow): void;
  open(options: GpuiWindowOptions): Promise<GpuiWindowHandle>;
}

/** @internal Inputs for constructing a {@link RuntimeGpuiWindow}. */
export interface RuntimeGpuiWindowOptions {
  title: string;
  width: number;
  height: number;
  initialPath: string;
  renderer: RetendGpuiRenderer;
  runtime: WindowRuntime;
}

/** @internal Window implementation owned by the application runtime. */
export class RuntimeGpuiWindow extends EventTarget implements GpuiWindow {
  readonly width: SourceCell<number>;
  readonly height: SourceCell<number>;
  readonly orientation: Cell<GpuiWindowOrientation>;
  readonly title: SourceCell<string>;
  readonly initialPath: string;
  /** @internal Renderer and native host owned by this runtime window. */
  readonly renderer: RetendGpuiRenderer;
  /** @internal Lifecycle-only view returned to window openers. */
  readonly handle: GpuiWindowHandle;
  get host(): GpuiHost {
    return this.renderer.host;
  }
  readonly #runtime: WindowRuntime;
  readonly #detachTitleListener: () => void;
  readonly #openedWindows = new Set<GpuiWindowHandle>();
  #disposed = false;

  constructor(options: RuntimeGpuiWindowOptions) {
    super();
    const { renderer } = options;
    this.initialPath = options.initialPath;
    this.renderer = renderer;
    this.#runtime = options.runtime;
    this.width = Cell.source(options.width);
    this.height = Cell.source(options.height);
    this.orientation = Cell.derived(() =>
      this.width.get() > this.height.get() ? 'landscape' : 'portrait'
    );
    this.title = Cell.source(options.title);
    this.handle = Object.assign(new EventTarget(), {
      close: () => this.close(),
    });
    this.#detachTitleListener = this.title.listen((title) =>
      renderer.host.setWindowTitle(title)
    );
    renderer.host.addEventListener('resize', ({ width, height }) => {
      Cell.batch(() => {
        this.width.set(width);
        this.height.set(height);
      });
    });
    renderer.host.addEventListener('focus', () =>
      this.dispatchEvent(new Event('focus'))
    );
    renderer.host.addEventListener('blur', () =>
      this.dispatchEvent(new Event('blur'))
    );
  }

  async open(options: GpuiWindowOptions = {}): Promise<GpuiWindowHandle> {
    if (this.#disposed) {
      throw new Error('Cannot open a window from a closed GPUI window.');
    }

    const owned = options.closeWithOpener ?? true;
    const handle = await this.#runtime.open(options);
    if (!owned) return handle;
    if (this.#disposed) {
      handle.close();
      throw new Error('The GPUI opener closed before its child window opened.');
    }

    this.#openedWindows.add(handle);
    handle.addEventListener('close', () => this.#openedWindows.delete(handle), {
      once: true,
    });
    return handle;
  }

  showMenu<const Items extends readonly GpuiMenuItem[]>(
    options: GpuiMenuOptions<Items>
  ): Promise<GpuiMenuActionId<Items> | null> {
    if (this.#disposed) {
      return Promise.reject(
        new Error('Cannot open a menu on a closed GPUI window.')
      );
    }
    return this.host.showMenu(
      options
    ) as Promise<GpuiMenuActionId<Items> | null>;
  }

  showOpenDialog(options?: GpuiOpenDialogOptions): Promise<string[] | null> {
    if (this.#disposed) {
      return Promise.reject(
        new Error('Cannot open a file dialog on a closed GPUI window.')
      );
    }
    return this.host.showOpenDialog(options);
  }

  close(): void {
    this.#runtime.close(this);
  }

  /** @internal Releases window-local JavaScript subscriptions. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#detachTitleListener();
    for (const handle of this.#openedWindows) handle.close();
    this.#openedWindows.clear();
    this.handle.dispatchEvent(new Event('close'));
  }
}

/** @internal Scope provided at the root of each Vite-managed GPUI window. */
export const WindowScope = createScope<GpuiWindow>('retend-gpui:Window');

/** Returns the native window bound to the current Retend root. */
export function useWindow(): GpuiWindow {
  return useScopeContext(WindowScope);
}
