import { __HMR_RUNTIME } from 'retend';

/** @import { __HMR_UpdatableFn } from 'retend'; */
/** @import { JSX } from 'retend/jsx-runtime'; */
/** @import { DOMRenderer } from '../dom-renderer.js'; */

/** @typedef {Record<string, unknown> | undefined} ModuleNamespace */

const options = {
  // A module that no longer exports anything cannot be patched in place.
  onEmptyModule: () => globalThis.window?.location?.reload?.(),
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
 * replace in place.
 *
 * @param {__HMR_UpdatableFn} tagname
 * @param {any[]} props
 * @param {JSX.JSXDevFileData | undefined} _fileData
 * @param {DOMRenderer} renderer
 * @returns {DocumentFragment}
 */
export function withHMRBoundaries(tagname, props, _fileData, renderer) {
  return __HMR_RUNTIME.renderHMRBoundary(tagname, props, renderer);
}
