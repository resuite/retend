import { getGlobalContext } from 'retend/context';

import type { GpuiWindowHandle, GpuiWindowOptions } from './window.js';

/**
 * Process-wide lifecycle contract for a Vite-managed GPUI application.
 * The context object keeps the same identity from construction through cleanup.
 */
export interface GpuiApplication<Context extends object> {
  readonly context: Context;
  init(): void | Promise<void>;
  cleanup(): void | Promise<void>;
}

/** Registry augmented by the declaration generated from `retendGpui().application`. */
export interface GpuiAppContextTypes {
  default: object;
}

/** Context type exposed by the configured GPUI application. */
export type GpuiAppContext = GpuiAppContextTypes extends {
  application: infer Context extends object;
}
  ? Context
  : GpuiAppContextTypes['default'];

/** @internal Installs the context owned by the active application runtime. */
export function setAppContext(context: object): void {
  getGlobalContext().globalData.set('retend-gpui:application-context', context);
}

/** @internal Removes the context when the owning application runtime is cleaned up. */
export function clearAppContext(): void {
  const { globalData } = getGlobalContext();
  globalData.delete('retend-gpui:application-context');
  globalData.delete(CONTROLS_KEY);
}

const CONTROLS_KEY = 'retend-gpui:application-controls';

/** @internal What the active runtime lets the application do from anywhere. */
export interface GpuiApplicationControls {
  openWindow(options: GpuiWindowOptions): Promise<GpuiWindowHandle>;
  quit(): void;
}

/** @internal Installs the controls of the active application runtime. */
export function setAppControls(controls: GpuiApplicationControls): void {
  getGlobalContext().globalData.set(CONTROLS_KEY, controls);
}

function useAppControls(caller: string): GpuiApplicationControls {
  const controls = getGlobalContext().globalData.get(CONTROLS_KEY);
  if (!controls) {
    throw new Error(`${caller}() requires an active GPUI application.`);
  }
  return controls as GpuiApplicationControls;
}

/**
 * Opens an independent window without needing one to open it from, such as
 * from a tray menu. Available once `Application.init()` has finished.
 */
export async function openWindow(
  options: Omit<GpuiWindowOptions, 'closeWithOpener'> = {}
): Promise<GpuiWindowHandle> {
  return useAppControls('openWindow').openWindow(options);
}

/**
 * Ends the application after its cleanup, whatever windows are open. Available
 * once `Application.init()` has finished.
 */
export function quitApp(): void {
  useAppControls('quitApp').quit();
}

/** Returns the process-wide context owned by the configured application. */
export function useAppContext(): GpuiAppContext {
  const context = getGlobalContext().globalData.get(
    'retend-gpui:application-context'
  );
  if (!context) {
    throw new Error('useAppContext() requires an active GPUI application.');
  }
  return context as GpuiAppContext;
}
