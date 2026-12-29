import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Cell, getActiveRenderer, onSetup } from 'retend';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';

import type {
  NativeTransportPayload,
  NativeTrayEventPayload,
  NativeTrayOptions,
  NativeWindowOptions,
} from '../source/native/addon';

interface FakeWindow {
  options: NativeWindowOptions;
  emit: (payload: NativeTransportPayload) => void;
  showPopover: ReturnType<typeof vi.fn>;
  hidePopover: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}

interface FakeTray {
  options: NativeTrayOptions;
  emit: (event: NativeTrayEventPayload) => void;
}

const native = vi.hoisted(() => {
  // The tray module reads the platform once, when it loads.
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' });
  return {
    platform,
    windows: [] as unknown[],
    failPopover: false,
    tray: undefined as FakeTray | undefined,
    setIcon: vi.fn(),
    setTooltip: vi.fn(),
    setTitle: vi.fn(),
    setVisible: vi.fn(),
    setMenu: vi.fn(),
    closeTray: vi.fn(),
    startEventPump: vi.fn(),
    stopEventPump: vi.fn(),
  };
});

vi.mock('../source/native/addon', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;

  class NativeRendererBinding {
    readonly windowId = 1;
    readonly showPopover = vi.fn();
    readonly hidePopover = vi.fn();
    readonly close = vi.fn();
    constructor(
      _rootId: number,
      _headless: boolean,
      readonly options: NativeWindowOptions,
      readonly emit: (payload: NativeTransportPayload) => void
    ) {
      if (options.popover && native.failPopover) {
        throw new Error('no window');
      }
      native.windows.push(this);
    }
    applyCommandBatch(): void {}
    settle(): void {}
    setWindowTitle(): void {}
    isNodePresented(): boolean {
      return true;
    }
  }

  class NativeTrayBinding {
    readonly trayId = 7;
    readonly setIcon = native.setIcon;
    readonly setTooltip = native.setTooltip;
    readonly setTitle = native.setTitle;
    readonly setVisible = native.setVisible;
    readonly setMenu = native.setMenu;
    readonly close = native.closeTray;
    constructor(
      options: NativeTrayOptions,
      emit: (event: NativeTrayEventPayload) => void
    ) {
      native.tray = { options, emit };
    }
  }

  return {
    ...actual,
    setApplicationIdentity: vi.fn(),
    setNativeAddonPath: vi.fn(),
    loadNativeAddon: () => ({
      NativeRendererBinding,
      NativeTrayBinding,
      startEventPump: native.startEventPump,
      stopEventPump: native.stopEventPump,
    }),
  };
});

import type { CellUpdateError } from 'retend';

import type { GpuiKeyboardEvent } from '../source/events';
import type { ProductionAppDefinition } from '../source/runtime/production';
import type { GpuiDivElement } from '../source/tree/nodes';

import { openWindow, quitApp } from '../source/application';
import { setAssetBase } from '../source/assets';
import { NativeEventId } from '../source/native/protocol.generated';
import { startProductionApp } from '../source/runtime/production';
import { useTray } from '../source/tray';
import { useWindow } from '../source/window';
import { tick } from './helpers';

const windows = native.windows as FakeWindow[];
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'retend-gpui-tray-'));
const iconFile = path.join(directory, 'TrayIcon.svg');
const icon = pathToFileURL(iconFile).href;
const addon = path.join(directory, 'addon.node');
fs.writeFileSync(iconFile, '<svg/>');
fs.writeFileSync(addon, '');

const exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never);
const popover = { path: '/chat', width: 380, height: 520 };

interface StartOptions {
  init?: () => void;
  Root?: () => unknown;
  tray?: ProductionAppDefinition<object>['tray'];
}

const cleanup = vi.fn();

async function start(options: StartOptions = {}): Promise<void> {
  await startProductionApp({
    Application: class {
      readonly context = {};
      init(): void {
        options.init?.();
      }
      cleanup(): void {
        cleanup();
      }
    },
    Root: (options.Root ?? (() => <div>root</div>)) as never,
    appName: 'Test',
    identifier: 'dev.retend.test',
    tray: 'tray' in options ? options.tray : { icon, popover },
    options: { width: 800, height: 600, title: 'Test', initialPath: '/' },
    nativeAddonPath: addon,
  });
}

/** Reports a native close, as when the user closes the window. */
async function closeNatively(window: FakeWindow): Promise<void> {
  window.emit({ window: { kind: 'close' } });
  await tick();
  await tick();
}

function clickIcon(): void {
  native.tray!.emit({ kind: 'press' });
  native.tray!.emit({ kind: 'click' });
}

beforeEach(() => {
  windows.length = 0;
  native.tray = undefined;
  vi.clearAllMocks();
});

afterEach(async () => {
  // Ends the application a test left running, to release the event pump.
  if (exit.mock.calls.length === 0) {
    quitApp();
    await tick();
  }
  for (const window of windows) window.emit({ window: { kind: 'close' } });
  await tick();
  // The runtime handles these signals until its process exits.
  process.removeAllListeners('SIGINT');
  process.removeAllListeners('SIGTERM');
});

afterAll(() => {
  Object.defineProperty(process, 'platform', native.platform);
  fs.rmSync(directory, { recursive: true, force: true });
});

describe('tray icon', () => {
  it('starts with what the application set in init()', async () => {
    await start({
      tray: { icon, tooltip: 'From config', template: true, popover },
      init() {
        const tray = useTray();
        expect(tray.tooltip.get()).toBe('From config');
        tray.title.set('2');
        tray.tooltip.set('From init');
        tray.setMenu(
          [{ id: 'open', label: 'Open' }, { type: 'separator' }],
          () => {}
        );
        expect(native.tray).toBeUndefined();
      },
    });

    expect(native.tray!.options).toEqual({
      icon: { frames: [iconFile], duration: 0 },
      template: true,
      tooltip: 'From init',
      title: '2',
      visible: true,
      popover: true,
    });
    expect(native.setMenu).toHaveBeenCalledExactlyOnceWith([
      { id: 'open', label: 'Open', disabled: undefined },
      { separator: true },
    ]);
  });

  it('follows its cells once it is shown', async () => {
    await start();
    const tray = useTray();

    tray.title.set('3');
    tray.tooltip.set('Thinking');
    tray.visible.set(false);
    expect(native.setTitle).toHaveBeenCalledExactlyOnceWith('3');
    expect(native.setTooltip).toHaveBeenCalledExactlyOnceWith('Thinking');
    expect(native.setVisible).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('resolves imported and public icons, and refuses other paths', async () => {
    await start();
    const tray = useTray();
    const busy = path.join(directory, 'assets', 'busy.svg');
    fs.mkdirSync(path.dirname(busy), { recursive: true });
    fs.writeFileSync(busy, '<svg/>');
    setAssetBase(directory);

    tray.icon.set('/assets/busy.svg');
    expect(native.setIcon).toHaveBeenLastCalledWith({
      frames: [busy],
      duration: 0,
    });
    tray.icon.set(pathToFileURL(busy).href);
    expect(native.setIcon).toHaveBeenLastCalledWith({
      frames: [busy],
      duration: 0,
    });
    tray.icon.set(icon);
    expect(native.setIcon).toHaveBeenLastCalledWith({
      frames: [iconFile],
      duration: 0,
    });

    let failure: unknown;
    try {
      tray.icon.set('./source/busy.svg');
    } catch (error) {
      failure = error;
    }
    // Cells wrap what their listeners throw.
    expect((failure as CellUpdateError).errors[0].message).toContain(
      'Import the image'
    );
    expect(native.setIcon).toHaveBeenLastCalledWith({
      frames: [iconFile],
      duration: 0,
    });
  });

  it('hands all frames of an animation over at once', async () => {
    const frames = ['/turn-1.svg', '/turn-2.svg'];
    for (const frame of frames) {
      fs.writeFileSync(path.join(directory, frame), '<svg/>');
    }
    const files = frames.map((frame) => path.join(directory, frame));
    await start({
      init() {
        setAssetBase(directory);
        useTray().icon.set({ frames, duration: 1100 });
      },
    });
    expect(native.tray!.options.icon).toEqual({
      frames: files,
      duration: 1100,
    });

    const { icon: current } = useTray();
    current.set({ frames: frames.toReversed(), duration: 500 });
    expect(native.setIcon).toHaveBeenLastCalledWith({
      frames: files.toReversed(),
      duration: 500,
    });

    native.setIcon.mockClear();
    const error = vi.spyOn(console, 'error').mockReturnValue();
    expect(() => current.set({ frames: [], duration: 500 })).toThrow();
    expect(() => current.set({ frames, duration: 0 })).toThrow();
    expect(() =>
      current.set({ frames: ['/missing.svg'], duration: 500 })
    ).toThrow();
    expect(native.setIcon).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('reports the chosen menu item with its declared ID type', async () => {
    await start();
    const selected = vi.fn();
    useTray().setMenu(
      [
        { id: 'open', label: 'Open' },
        { type: 'separator' },
        { id: 'quit', label: 'Quit' },
      ],
      (id) => {
        expectTypeOf(id).toEqualTypeOf<'open' | 'quit'>();
        selected(id);
      }
    );

    native.tray!.emit({ kind: 'menu', id: 'quit' });
    expect(selected).toHaveBeenCalledExactlyOnceWith('quit');
  });

  it('rejects an invalid menu and removes one with an empty list', async () => {
    await start();
    const tray = useTray();
    const duplicate = [
      { id: 'open', label: 'Open' },
      { id: 'open', label: 'Open again' },
    ] as const;
    native.setMenu.mockClear();
    expect(() => tray.setMenu(duplicate, () => {})).toThrow('must be unique');
    expect(native.setMenu).not.toHaveBeenCalled();

    tray.setMenu([], () => {});
    expect(native.setMenu).toHaveBeenCalledExactlyOnceWith([]);
  });

  it('is not available without the `tray` option', async () => {
    await start({ tray: undefined });
    expect(() => useTray()).toThrow('requires the `tray` option');
    expect(native.tray).toBeUndefined();
  });
});

describe('tray popover', () => {
  it('mounts the application at its path in a hidden window', async () => {
    const paths: string[] = [];
    await start({
      Root() {
        const window = useWindow();
        onSetup(() => {
          paths.push(window.initialPath);
        });
        return <div>root</div>;
      },
    });

    expect(paths).toEqual(['/', '/chat']);
    expect(windows).toHaveLength(2);
    expect(windows[0].options.popover).toBeFalsy();
    expect(windows[1].options).toMatchObject({
      popover: true,
      width: 380,
      height: 520,
    });
    expect(windows[1].showPopover).not.toHaveBeenCalled();
  });

  it('opens and closes as the icon is clicked', async () => {
    await start();
    const tray = useTray();

    clickIcon();
    expect(tray.open.get()).toBe(true);
    expect(windows[1].showPopover).toHaveBeenCalledExactlyOnceWith(7);

    clickIcon();
    expect(tray.open.get()).toBe(false);
    expect(windows[1].hidePopover).toHaveBeenCalledOnce();
    expect(windows[1].close).not.toHaveBeenCalled();
  });

  it('stays closed when pressing the icon is what took its focus', async () => {
    await start();
    const tray = useTray();
    clickIcon();
    windows[1].emit({ window: { kind: 'focus' } });

    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(1000);
    windows[1].emit({ window: { kind: 'blur' } });
    expect(tray.open.get()).toBe(false);
    now.mockReturnValue(1020);
    native.tray!.emit({ kind: 'press' });
    // Holding the button down does not turn the click into a new one.
    now.mockReturnValue(2000);
    native.tray!.emit({ kind: 'click' });
    expect(tray.open.get()).toBe(false);

    clickIcon();
    expect(tray.open.get()).toBe(true);
    now.mockRestore();
  });

  it('ignores a blur reported before it gets the focus', async () => {
    await start();
    const tray = useTray();
    tray.show();
    windows[1].emit({ window: { kind: 'blur' } });
    expect(tray.open.get()).toBe(true);
  });

  it('leaves Escape to a component that prevents its default action', async () => {
    const target = Cell.source<GpuiDivElement | null>(null);
    let handled = true;
    await start({
      Root() {
        const ref = useWindow().initialPath === '/chat' ? target : undefined;
        const handleKeyDown = (event: GpuiKeyboardEvent): void => {
          if (handled) event.preventDefault();
        };
        return <div ref={ref} onKeyDown={handleKeyDown} />;
      },
    });
    const tray = useTray();
    const pressEscape = (): void => {
      windows[1].emit({
        event: {
          eventId: NativeEventId.KeyDown,
          targetId: target.get()!.id,
          timeStamp: 0,
          key: 'escape',
          repeat: false,
          altKey: false,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
        },
      });
      windows[1].emit({ window: { kind: 'escape' } });
    };

    // A dropdown in the popover closes on the first Escape.
    tray.show();
    pressEscape();
    expect(tray.open.get()).toBe(true);
    // Native closing, as with Alt+F4, does not ask.
    windows[1].emit({ window: { kind: 'dismiss' } });
    expect(tray.open.get()).toBe(false);

    tray.show();
    handled = false;
    pressEscape();
    expect(tray.open.get()).toBe(false);
  });

  it('hides on Escape and when a component closes its window', async () => {
    let close!: () => void;
    await start({
      Root() {
        const window = useWindow();
        if (window.initialPath === '/chat') close = () => window.close();
        return <div>root</div>;
      },
    });
    const tray = useTray();

    tray.show();
    windows[1].emit({ window: { kind: 'escape' } });
    expect(tray.open.get()).toBe(false);

    tray.toggle();
    close();
    expect(tray.open.get()).toBe(false);
    expect(windows[1].close).not.toHaveBeenCalled();
  });

  it('opens once the application starts when shown from init()', async () => {
    await start({ init: () => useTray().show() });
    expect(windows[1].showPopover).toHaveBeenCalledExactlyOnceWith(7);
  });

  it('is an error to show when there is none', async () => {
    await start({ tray: { icon } });
    expect(windows).toHaveLength(1);
    expect(native.tray!.options.popover).toBe(false);
    clickIcon();
    expect(() => useTray().show()).toThrow('tray.popover');
  });

  it('leaves the application running when its window cannot open', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue();
    native.failPopover = true;
    await start({ init: () => useTray().show() });
    native.failPopover = false;
    expect(error).toHaveBeenCalledOnce();
    expect(useTray().open.get()).toBe(false);
    clickIcon();
    expect(useTray().open.get()).toBe(false);
    expect(exit).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('leaves the application running when it fails to render', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue();
    await start({
      Root() {
        if (useWindow().initialPath === '/chat') throw new Error('broken');
        return <div>root</div>;
      },
    });
    expect(error).toHaveBeenCalledOnce();
    expect(native.tray).toBeDefined();
    // There is nothing to show, so it does not claim to be open.
    clickIcon();
    expect(useTray().open.get()).toBe(false);
    expect(exit).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('application lifetime with a tray', () => {
  it('has its icon and popover while the windows still load', async () => {
    const loaded = Promise.withResolvers<void>();
    const started = start({
      init: () => useTray().show(),
      Root() {
        onSetup(() => loaded.promise);
        return <div>root</div>;
      },
    });
    await tick();
    expect(native.tray).toBeDefined();
    expect(windows).toHaveLength(2);
    expect(windows[1].showPopover).toHaveBeenCalledExactlyOnceWith(7);

    // Closing the first window meanwhile does not end the application.
    await closeNatively(windows[0]);
    expect(exit).not.toHaveBeenCalled();
    loaded.resolve();
    await started;
    expect(exit).not.toHaveBeenCalled();
  });

  it('ends when its first window fails to render', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue();
    await start({
      Root() {
        throw new Error('broken');
      },
    });
    expect(native.closeTray).toHaveBeenCalledOnce();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    error.mockRestore();
  });

  it('runs the setup effects of both windows once, each for its own', async () => {
    const setups: string[] = [];
    await start({
      Root() {
        const { initialPath, host } = useWindow();
        const setUp = (step: number) => () => {
          const isOwn = getActiveRenderer().host === host;
          setups.push(`${initialPath} ${step} ${isOwn}`);
          return Promise.resolve();
        };
        onSetup(setUp(1));
        onSetup(setUp(2));
        return <div>root</div>;
      },
    });
    expect(setups.toSorted()).toEqual([
      '/ 1 true',
      '/ 2 true',
      '/chat 1 true',
      '/chat 2 true',
    ]);
  });

  it('outlives its windows while the icon is shown', async () => {
    await start();
    await closeNatively(windows[0]);
    expect(exit).not.toHaveBeenCalled();
    // The tray's own events still need the pump.
    expect(native.stopEventPump).not.toHaveBeenCalled();

    const handle = await openWindow({ initialPath: '/settings' });
    expect(windows).toHaveLength(3);
    handle.close();
    expect(exit).not.toHaveBeenCalled();

    useTray().visible.set(false);
    await tick();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('ends with its last window once the icon is hidden', async () => {
    await start();
    useTray().visible.set(false);
    await tick();
    expect(exit).not.toHaveBeenCalled();

    await closeNatively(windows[0]);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('can start with the icon hidden', async () => {
    await start({ init: () => useTray().visible.set(false) });
    expect(exit).not.toHaveBeenCalled();
    expect(native.tray!.options.visible).toBe(false);
  });

  it('quits on request, after removing the icon and cleaning up', async () => {
    await start();
    quitApp();
    expect(native.closeTray).toHaveBeenCalledOnce();
    await tick();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('still ends with its last window without a tray', async () => {
    await start({ tray: undefined });
    await closeNatively(windows[0]);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });
});
