import { fileURLToPath } from 'node:url';
import { onSetup } from 'retend';
import { afterEach, expect, it, vi } from 'vitest';

import type * as RendererModule from '../source/gpui-renderer';
import type { RetendGpuiRenderer } from '../source/gpui-renderer';

interface TestContext {
  name: string;
}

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

vi.mock('vite/module-runner', () => ({
  ESModulesEvaluator: class {},
  createNodeImportMeta: () => ({}),
  ModuleRunner: class {
    async import(path: string) {
      return state.modules.get(path);
    }
    clearCache() {}
    async close() {}
  },
}));

import { useAppContext } from '../source/application';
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

it('unmounts development windows before the application cleans up', async () => {
  const exit = mockExit();
  const events: string[] = [];
  class Application {
    readonly context = { name: 'app' };
    init(): void {}
    cleanup(): void {
      events.push('application cleanup');
    }
  }
  function Root() {
    onSetup(() => () => {
      const context = useAppContext() as TestContext;
      events.push(`window teardown sees ${context.name}`);
    });
    return null;
  }
  state.modules.set('/app.ts', { default: Application });
  state.modules.set('/main.tsx', { default: Root });
  const sent: unknown[] = [];
  const send = process.send;
  process.send = ((message: unknown) => {
    sent.push(message);
    return true;
  }) as typeof process.send;

  try {
    // The test runner uses process messages itself, so the dev child's own
    // listeners are called directly instead of emitting on the process.
    type Listener = (...args: unknown[]) => void;
    const listeners = (event: string) =>
      process.listeners(event as 'message') as unknown as Listener[];
    const added = (event: string, before: Listener[]) =>
      listeners(event).filter((listener) => !before.includes(listener));
    const beforeImport = listeners('message');
    await import('../source/runtime/dev-child');
    const [onInit] = added('message', beforeImport);
    const beforeInit = listeners('disconnect');
    onInit({
      channel: 'retend-gpui',
      type: 'init',
      appName: 'Test',
      icon: null,
      identifier: 'dev.retend.test',
      root: '/',
      publicDir: null,
      application: '/app.ts',
      entry: '/main.tsx',
      system: {},
      options: windowOptions,
    });
    await vi.waitFor(() =>
      expect(sent).toContainEqual({
        channel: 'retend-gpui',
        type: 'application-ready',
      })
    );

    const [onDisconnect] = added('disconnect', beforeInit);
    onDisconnect();
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());

    expect(events).toEqual(['window teardown sees app', 'application cleanup']);
  } finally {
    process.send = send;
  }
});
