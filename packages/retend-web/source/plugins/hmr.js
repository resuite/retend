import { __HMR_RUNTIME } from 'retend';

import { ShadowRootFragment } from '../dom-ops.js';

/** @import { __HMR_UpdatableFn } from 'retend'; */
/** @import { JSX } from 'retend/jsx-runtime'; */
/** @import { DOMRenderer } from '../dom-renderer.js'; */

/** @typedef {Record<string, unknown> | undefined} ModuleNamespace */

const options = {
  // A module that no longer exports anything cannot be patched in place.
  onEmptyModule: () => globalThis.window?.location?.reload?.(),
};

const boundaryHooks = {
  // A shadow root is attached to the element it is appended to, so it has to
  // reach that element itself. Written into a comment range, it would be
  // inserted as text instead.
  /** @param {unknown[]} nodes */
  canWrite: (nodes) =>
    !nodes.some((node) => node instanceof ShadowRootFragment),
};

/**
 * Hot reload handler for JSX components, updating only changed functions within a module.
 * Compares instances of JSX function components between the old and new modules to selectively
 * re-render only those that have changed. This approach avoids unnecessary re-renders and
 * optimizes hot module replacement (HMR) for JSX files.
 *
 * @param {ModuleNamespace} newModule - The updated module with potentially changed function components.
 * @param {ModuleNamespace} oldModule - The previous module exports.
 */
export async function hotReloadModule(newModule, oldModule) {
  __HMR_RUNTIME.applyHotUpdate([[newModule, oldModule]], options);
}

/**
 * Queues a module update so that every module replaced by the same hot update
 * is applied together. Invoked by the Vite and Rspack transforms; return its
 * result from the accept callback.
 *
 * @param {ModuleNamespace} newModule
 * @param {ModuleNamespace | Promise<ModuleNamespace>} oldModule
 * @returns {Promise<void>}
 */
export function queueHotReload(newModule, oldModule) {
  return __HMR_RUNTIME.queueHotReload(newModule, oldModule, options);
}

/**
 * Renders a component inside a comment-delimited range that hot updates can
 * replace in place. A component whose output includes a `ShadowRoot` is
 * returned as it is instead, and is not updated in place.
 *
 * @param {__HMR_UpdatableFn} tagname
 * @param {any[]} props
 * @param {JSX.JSXDevFileData | undefined} _fileData
 * @param {DOMRenderer} renderer
 * @returns {Node | Node[]}
 */
export function withHMRBoundaries(tagname, props, _fileData, renderer) {
  const output = __HMR_RUNTIME.renderHMRBoundary(
    tagname,
    props,
    renderer,
    boundaryHooks
  );
  // Output returned as it is takes the same shape it has outside development.
  if (Array.isArray(output) && output.length === 1) return output[0];
  return output;
}
