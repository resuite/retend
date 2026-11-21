import type { JSX } from 'retend/jsx-runtime';

import { __HMR_RUNTIME, type __HMR_UpdatableFn } from 'retend';

import type { RetendGpuiRenderer } from '../gpui-renderer.js';
import type { GpuiGroup } from '../tree/nodes.js';

type ModuleNamespace = Record<string, unknown> | undefined;

// A rendered export that disappears cannot be patched in place: throwing lets
// the bundler fall back to a full reload.
const options = { strict: true };

/**
 * Transfers live Retend component invalidators from an old module to its replacement.
 * Also migrates router bindings so existing routes point at the new component.
 *
 * @param newModule - Replacement module namespace produced by Vite HMR.
 * @param oldModule - Previous module namespace that owns the live invalidators.
 * @throws If a previously rendered component export no longer exists in the new module.
 */
export function hotReloadModule(
  newModule: ModuleNamespace,
  oldModule: ModuleNamespace
): void {
  __HMR_RUNTIME.applyHotUpdate([[newModule, oldModule]], options);
}

/**
 * Queues a module update so that every module replaced by the same hot update
 * is applied together. Invoked automatically by the Vite transform injected in
 * `retendGpui`; return its result from the accept callback.
 *
 * @param newModule - Replacement module namespace produced by Vite HMR.
 * @param oldModule - Previous module namespace, or a promise for it.
 */
export function queueHotReload(
  newModule: ModuleNamespace,
  oldModule: ModuleNamespace | Promise<ModuleNamespace>
): Promise<void> {
  return __HMR_RUNTIME.queueHotReload(newModule, oldModule, options);
}

/**
 * Creates a JavaScript-only logical range that can be replaced during HMR.
 * Each component invocation gets its own range so hot updates can surgically
 * re-render only the affected instance without tearing down sibling nodes.
 *
 * @param component - Component function to render inside the boundary.
 * @param props - Props array forwarded to the component.
 * @param _fileData - Dev file metadata (unused; kept for the renderer contract).
 * @param renderer - Renderer that owns the group and range.
 * @returns A `GpuiGroup` containing the HMR boundary anchors and current output.
 */
export function withHMRBoundaries(
  component: __HMR_UpdatableFn,
  props: any[],
  _fileData: JSX.JSXDevFileData | undefined,
  renderer: RetendGpuiRenderer
): GpuiGroup {
  return __HMR_RUNTIME.renderHMRBoundary(component, props, renderer, {
    guard: (render) => renderer.withNodeRollback(render),
    onError: (error) => renderer.showDevelopmentError(error),
    onCommit: () => {
      renderer.clearDevelopmentError();
      renderer.flush();
    },
  });
}
