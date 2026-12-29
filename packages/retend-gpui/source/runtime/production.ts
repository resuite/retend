import type { __HMR_UpdatableFn } from 'retend';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setGlobalContext } from 'retend/context';

import {
  setAppContext,
  setAppControls,
  clearAppContext,
  type GpuiApplication,
} from '../application.js';
import { setAssetBase } from '../assets.js';
import { RetendGpuiRenderer } from '../gpui-renderer.js';
import { setApplicationIdentity, setNativeAddonPath } from '../native/addon.js';
import {
  runtimeGpuiSystem,
  SystemScope,
  type GpuiSystemOptions,
} from '../system.js';
import {
  RuntimeGpuiTray,
  setTray,
  supportsTray,
  type GpuiTrayConfig,
} from '../tray.js';
import {
  RuntimeGpuiWindow,
  WindowScope,
  type GpuiWindowHandle,
  type GpuiWindowOptions,
} from '../window.js';

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;

type ProductionWindowOptions = GpuiWindowOptions &
  Required<Pick<GpuiWindowOptions, 'title' | 'initialPath'>>;

/**
 * Inputs baked into a packaged `retend-gpui` application entry.
 *
 * Exported from `retend-gpui/runtime` for the entry the Vite plugin generates;
 * applications do not call {@link startProductionApp} themselves.
 */
export interface ProductionAppDefinition<Context extends object> {
  /** Application class default-exported by the configured `application` module. */
  Application: new () => GpuiApplication<Context>;
  /** Root component default-exported by the configured `entry` module. */
  Root: __HMR_UpdatableFn;
  /** Application name used as the default window title. */
  appName: string;
  /** Explicit Windows taskbar application identity. */
  identifier: string;
  /** Icon copied beside the production entry for Windows builds. */
  iconPath?: string;
  /** Process-wide native system integration options. */
  system?: GpuiSystemOptions;
  /** Tray configuration. Its icon is an asset that the entry imports. */
  tray?: GpuiTrayConfig;
  /** Initial window options resolved from the Vite plugin configuration. */
  options: ProductionWindowOptions;
  /** Path of the addon beside the bundled entry, `native/<binary>`. */
  nativeAddonPath: string;
}

/**
 * Locates the packaged addon in one of the layouts the packagers produce:
 * beside the bundled entry (`dist/<target>`), beside a Windows executable, or
 * in a macOS app's `Contents/Resources`. The executable-relative layouts cover
 * single-executable apps, where the entry's own URL is not a file on disk.
 *
 * A package without its own addon is broken. Falling back to ordinary package
 * resolution would load whatever addon Node finds instead, which on a
 * developer machine can hide the missing file, so this throws.
 */
function resolveNativeAddonPath(besideEntry: string): string {
  const binaryName = path.basename(besideEntry);
  const executableDir = path.dirname(process.execPath);
  const candidates = [
    besideEntry,
    path.join(executableDir, 'native', binaryName),
    path.join(executableDir, '..', 'Resources', 'native', binaryName),
  ];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error(
      `Retend GPUI could not find the packaged native addon ${binaryName}. Looked in:\n${candidates.join('\n')}`
    );
  }
  return found;
}

/** Directory holding emitted assets: Resources in an app, else the bundle dir. */
function resolveAssetBase(): string {
  const bundleDir = fileURLToPath(new URL('.', import.meta.url));
  const executableDir = path.dirname(process.execPath);
  const resourcesDir = path.join(executableDir, '..', 'Resources');
  // Public files land at the Resources root, so prefer it whenever it
  // exists, even when no imported `assets/` directory was emitted.
  if (fs.existsSync(resourcesDir)) return resourcesDir;
  const candidates = [bundleDir, executableDir];
  return (
    candidates.find((directory) =>
      fs.existsSync(path.join(directory, 'assets'))
    ) ?? bundleDir
  );
}

/** Production boot: no module runner, HMR, or reload recovery. */
export async function startProductionApp<Context extends object>(
  definition: ProductionAppDefinition<Context>
): Promise<void> {
  setNativeAddonPath(resolveNativeAddonPath(definition.nativeAddonPath));
  setApplicationIdentity(
    definition.iconPath,
    definition.identifier,
    definition.appName
  );
  setAssetBase(resolveAssetBase());

  const globalData = new Map<PropertyKey, unknown>();
  const system = runtimeGpuiSystem;
  const windows = new Set<RuntimeGpuiWindow>();
  setGlobalContext({ globalData });

  let popover: RuntimeGpuiWindow | null = null;
  const tray = definition.tray
    ? new RuntimeGpuiTray(definition.tray, () => shutdownIfUnused())
    : null;
  if (tray) setTray(tray);

  const instance = new definition.Application();
  const initialContext = instance.context;
  if (
    typeof initialContext !== 'object' ||
    initialContext === null ||
    Array.isArray(initialContext)
  ) {
    throw new TypeError('The GPUI application context must be an object.');
  }
  await instance.init();
  if (instance.context !== initialContext) {
    throw new Error(
      'The GPUI application must not replace its context object during init().'
    );
  }
  setAppContext(initialContext);
  setAppControls({ openWindow, quit: () => void shutdown() });

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = (exitCode = 0): Promise<void> => {
    shutdownPromise ??= (async () => {
      tray?.dispose();
      try {
        await instance.cleanup();
      } catch (error) {
        console.error('[retend-gpui] application cleanup failed:', error);
      } finally {
        clearAppContext();
      }
      process.exit(exitCode);
    })();
    return shutdownPromise;
  };

  const closeWindow = (window: RuntimeGpuiWindow, exitCode = 0): void => {
    if (!windows.delete(window)) return;
    if (window === popover) popover = null;
    window.dispose();
    window.renderer.dispose();
    shutdownIfUnused(exitCode);
  };

  /** Ends the application when neither a window nor the tray keeps it going. */
  function shutdownIfUnused(exitCode = 0): void {
    if (shutdownPromise || tray?.keepsAppRunning) return;
    for (const window of windows) if (window !== popover) return;
    void shutdown(exitCode);
  }

  function openWindow(options: GpuiWindowOptions): Promise<GpuiWindowHandle> {
    const window = createWindow({
      ...options,
      title: options.title ?? definition.appName,
      initialPath: options.initialPath ?? '/',
    });
    return mountWindow(window).then(
      () => window.handle,
      (error: unknown) => {
        // A window that failed to render is not left open.
        closeWindow(window, 1);
        throw error;
      }
    );
  }

  const createWindow = (
    options: ProductionWindowOptions,
    isPopover = false
  ): RuntimeGpuiWindow => {
    const renderer = new RetendGpuiRenderer({ popover: isPopover });
    try {
      renderer.init(options, definition.system);
    } catch (error) {
      renderer.dispose();
      throw error;
    }

    const window = new RuntimeGpuiWindow({
      title: options.title,
      width: options.width ?? DEFAULT_WIDTH,
      height: options.height ?? DEFAULT_HEIGHT,
      initialPath: options.initialPath,
      renderer,
      runtime: {
        close: isPopover ? () => tray?.hide() : closeWindow,
        open: openWindow,
      },
    });
    windows.add(window);
    renderer.host.addEventListener(
      'close',
      () => {
        // Close arrives while GPUI holds its borrow; defer teardown out of the pump.
        setTimeout(() => closeWindow(window), 0);
      },
      { once: true }
    );
    return window;
  };

  const mountWindow = async (window: RuntimeGpuiWindow): Promise<void> => {
    await window.renderer.mount(() =>
      SystemScope.Provider({
        value: system,
        children: () =>
          WindowScope.Provider({
            value: window,
            children: () =>
              window.renderer.handleComponent(definition.Root, []),
          }),
      })
    );
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  /** Mounts the tray's popover. Without it, the application still runs. */
  const mountPopover = async (): Promise<void> => {
    if (!tray?.popoverOptions || !supportsTray) return;
    let window: RuntimeGpuiWindow | null = null;
    try {
      window = popover = createWindow(
        { ...tray.popoverOptions, title: definition.appName },
        true
      );
      const mounted = mountWindow(window);
      // Rendering has opened the hidden window. Its setup effects may still
      // run.
      tray.attachPopover(window);
      await mounted;
    } catch (error) {
      console.error('[retend-gpui] the tray popover failed to open:', error);
      tray.attachPopover(null);
      if (window) closeWindow(window);
    }
  };

  // The icon does not wait for the windows, whose setup can take long.
  tray?.start();

  const initialWindow = createWindow(definition.options);
  const mounted = mountWindow(initialWindow);
  const popoverMounted = mountPopover();
  try {
    await mounted;
  } catch (error) {
    // Closing the window while it loads also ends its mount.
    if (!windows.has(initialWindow)) return;
    // Without its first window the app has nothing to show: close it and
    // shut down, so the application's cleanup still runs. A tray would
    // otherwise keep the app running.
    console.error('[retend-gpui] the first window failed to render:', error);
    closeWindow(initialWindow, 1);
    await shutdown(1);
    return;
  }
  await popoverMounted;
}
