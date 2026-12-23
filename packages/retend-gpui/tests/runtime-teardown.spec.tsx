import { fileURLToPath } from 'node:url';
import { onSetup } from 'retend';
import { afterEach, expect, it, vi } from 'vitest';

import type * as RendererModule from '../source/gpui-renderer';
import type { RetendGpuiRenderer } from '../source/gpui-renderer';

const state = vi.hoisted(() => ({
  renderers: [] as RetendGpuiRenderer[],
  modules: new Map<string, unknown>(),
}));

// Windows render headless, so no OS window opens during the test.
vi.mock('../source/gpui-renderer', async (importOriginal) => {
  const actual = (await importOriginal()) as typeof RendererModule;
  class HeadlessRenderer extends actual.RetendGpuiRenderer {
    constructor(
      options: ConstructorParameters<typeof actual.RetendGpuiRenderer>[0] = {}
    ) {
      super({ ...options, headless: true });
      state.renderers.push(this);
    }
  }
  return { ...actual, RetendGpuiRenderer: HeadlessRenderer };
});

vi.mock('../source/native/addon', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    setNativeAddonPath: () => {},
    setApplicationIdentity: () => {},
  };
});

import { startProductionApp } from '../source/runtime/production';
import { useWindow } from '../source/window';

const isDisposed = (renderer: RetendGpuiRenderer) =>
  !renderer.host.isInitialized;

const windowOptions = {
  width: 800,
  height: 600,
  title: 'Test',
  initialPath: '/',
};

afterEach(() => {
  state.renderers.length = 0;
  state.modules.clear();
  vi.restoreAllMocks();
  process.removeAllListeners('SIGINT');
  process.removeAllListeners('SIGTERM');
});

const mockExit = () =>
  vi
    .spyOn(process, 'exit')
    .mockImplementation((() => undefined) as unknown as typeof process.exit);

const production = (Root: () => unknown, cleanup = vi.fn()) =>
  startProductionApp({
    Application: class {
      readonly context = {};
      init(): void {}
      cleanup = cleanup;
    },
    Root: Root as never,
    appName: 'Test',
    identifier: 'dev.retend.test',
    options: windowOptions,
    nativeAddonPath: fileURLToPath(import.meta.url),
  });

it('closes a production window that fails to render, and shuts down when it is the first', async () => {
  const exit = mockExit();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const cleanup = vi.fn();

  await production(() => {
    throw new Error('render failed');
  }, cleanup);

  expect(state.renderers).toHaveLength(1);
  expect(isDisposed(state.renderers[0])).toBe(true);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(exit).toHaveBeenCalledWith(1);
});

it('closes a later production window that fails to render', async () => {
  mockExit();
  let opened: Promise<unknown> | undefined;
  let count = 0;
  function Root() {
    count++;
    if (count > 1) throw new Error('second window failed');
    const window = useWindow();
    onSetup(() => {
      opened = window.open({ title: 'Second' });
      opened.catch(() => {});
    });
    return null;
  }

  await production(Root);
  await expect(opened).rejects.toThrow('second window failed');

  expect(state.renderers).toHaveLength(2);
  expect(isDisposed(state.renderers[0])).toBe(false);
  expect(isDisposed(state.renderers[1])).toBe(true);
});
