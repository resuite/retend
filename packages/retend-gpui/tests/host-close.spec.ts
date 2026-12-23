import { afterEach, expect, it, vi } from 'vitest';

import type {
  NativeTransportPayload,
  NativeWindowOptions,
} from '../source/native/addon';

const native = vi.hoisted(() => ({
  onEvent: undefined as ((event: NativeTransportPayload) => void) | undefined,
  startEventPump: vi.fn(),
  stopEventPump: vi.fn(),
  applyCommandBatch: vi.fn(),
}));

vi.mock('../source/native/addon', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;

  class NativeRendererBinding {
    readonly windowId = 1;

    constructor(
      _rootId: number,
      _headless: boolean,
      _options?: NativeWindowOptions,
      onEvent?: (event: NativeTransportPayload) => void
    ) {
      native.onEvent = onEvent;
    }

    applyCommandBatch(): void {
      native.applyCommandBatch();
    }
    settle(): void {}
    reportFatal(): void {}
    setWindowTitle(): void {}
    close(): void {}
  }

  return {
    ...actual,
    loadNativeAddon: () => ({
      NativeRendererBinding,
      startEventPump: native.startEventPump,
      stopEventPump: native.stopEventPump,
    }),
  };
});

import { GpuiHost } from '../source/gpui-host';

afterEach(() => {
  native.onEvent = undefined;
  native.startEventPump.mockClear();
  native.stopEventPump.mockClear();
});

it('ignores window events that arrive after the window has closed', () => {
  const host = new GpuiHost({ headless: false });
  host.init();
  const deliver = native.onEvent!;
  const resized = vi.fn();
  host.addEventListener('resize', resized);

  deliver({ window: { kind: 'focus' } } as NativeTransportPayload);
  expect(native.startEventPump).toHaveBeenCalledTimes(1);

  host.close();
  expect(native.stopEventPump).toHaveBeenCalledTimes(1);

  expect(() => {
    deliver({
      window: { kind: 'resize', width: 800, height: 600 },
    } as NativeTransportPayload);
    deliver({ window: { kind: 'focus' } } as NativeTransportPayload);
  }).not.toThrow();
  expect(resized).not.toHaveBeenCalled();
  // The event pump is not started again for a window that is gone.
  expect(native.startEventPump).toHaveBeenCalledTimes(1);
});
