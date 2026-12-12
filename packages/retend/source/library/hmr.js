/**
 * Renderer-independent hot module replacement. Renderer packages wrap these
 * helpers with their own defaults (`retend-web/plugins/hmr`,
 * `retend-gpui/plugins/hmr`).
 *
 * @import { Renderer } from './renderer.js'
 * @import { HmrContext, __HMR_UpdatableFn } from './scope.js'
 * @import { SourceCell } from '@adbl/cells'
 */

import { Cell, CellUpdateError } from '@adbl/cells';

import { getGlobalContext } from '../context/index.js';
import { routeToComponent } from '../router/routeTree.js';
import { useFragmentCtx } from './fragment.js';
import { __HMR_SYMBOLS, branchState, withState } from './scope.js';
import { createNodesFromTemplate } from './utils.js';

/**
 * @typedef {Record<string, unknown> | undefined} ModuleNamespace
 * @typedef {[ModuleNamespace, ModuleNamespace, HotUpdateOptions?]} ModuleUpdate
 * The new module, the module it replaces, and, optionally, the options that
 * apply to this module in place of the ones the whole update was given.
 */

/**
 * @typedef HotUpdateOptions
 * @property {boolean} [strict]
 * Throw, before changing anything, when a rendered component export is missing
 * from its replacement module, so the bundler can fall back to a full reload.
 * @property {() => void} [onEmptyModule]
 * Called instead of updating when a replacement module has no exports.
 */

// `__HMR_SYMBOLS` is only read at call time: this module can be evaluated
// while scope.js is still mid-evaluation in an import cycle.

/**
 * @template {Function} F
 * @param {F} component
 */
const latestComponent = (component) => __HMR_SYMBOLS.latestComponent(component);
const useComponentAncestry = () => __HMR_SYMBOLS.useComponentAncestry();

/** @param {Function} component */
function isRendered(component) {
  return (
    Reflect.has(component, __HMR_SYMBOLS.ComponentInvalidator) ||
    routeToComponent.has(component)
  );
}

/**
 * @param {Function} previous
 * @param {Function} next
 */
function migrateRoutes(previous, next) {
  const matches = routeToComponent.get(previous);
  if (!matches) return;
  for (const match of matches) match.component = /** @type {any} */ (next);
  routeToComponent.set(next, matches);
  routeToComponent.delete(previous);
}

/**
 * Replaces the components of every module in `modules` and re-renders their
 * live instances.
 *
 * @param {ModuleUpdate[]} modules
 * @param {HotUpdateOptions} [options]
 */
function applyHotUpdate(modules, options = {}) {
  const pairs =
    /** @type {Array<[Record<string, unknown>, Record<string, unknown>, HotUpdateOptions?]>} */ (
      modules.filter(([next, previous]) => next && previous)
    );
  for (const [next, , own] of pairs) {
    const { onEmptyModule } = own ?? options;
    if (onEmptyModule && Object.keys(next).length === 0) {
      onEmptyModule();
      return;
    }
  }
  for (const [newModule, oldModule, own] of pairs) {
    if (!(own ?? options).strict) continue;
    for (const [key, previous] of Object.entries(oldModule)) {
      if (typeof previous !== 'function' || !isRendered(previous)) continue;
      if (typeof newModule[key] !== 'function') {
        throw new Error(
          `Cannot hot-reload rendered export \`${key}\` because the replacement module no longer exports a component function under that name.`
        );
      }
    }
  }

  // Scopes recreated by re-evaluating their modules join the family of the
  // scopes they replace before anything re-renders.
  __HMR_SYMBOLS.commitScopeLinks();

  // Every replacement is recorded, and every invalidator handed to its new
  // component, before anything re-renders. A parent that renders a replaced
  // child then picks up the child's new version and shares its invalidator,
  // whatever order the exports arrive in, including two versions of one
  // module landing in the same batch.
  /** @type {Array<{ next: Function, invalidator: SourceCell<any> }>} */
  const updates = [];
  for (const [newModule, oldModule] of pairs) {
    for (const [key, previous] of Object.entries(oldModule)) {
      const next = newModule[key];
      if (!next || previous === next) continue;
      if (__HMR_SYMBOLS.isScope(previous) && __HMR_SYMBOLS.isScope(next)) {
        __HMR_SYMBOLS.linkScopes(previous, next);
        continue;
      }
      if (typeof previous !== 'function' || typeof next !== 'function') {
        continue;
      }

      migrateRoutes(previous, next);
      __HMR_SYMBOLS.replaceComponent(previous, next);
      const invalidatorKey = __HMR_SYMBOLS.ComponentInvalidator;
      const invalidator = Reflect.get(previous, invalidatorKey);
      if (invalidator) {
        Reflect.set(next, invalidatorKey, invalidator);
        updates.push({ next, invalidator });
      }
    }
  }

  /** @type {unknown[]} */
  const errors = [];
  /** @type {HmrContext} */
  const context = { deferred: [] };
  const { globalData } = getGlobalContext();
  // An update can start while another update's render is in flight (a replaced
  // component mounts a module that is itself being replaced), so restore the
  // outer context instead of clearing it.
  const previousContext = globalData.get(__HMR_SYMBOLS.HMRContextKey);
  globalData.set(__HMR_SYMBOLS.HMRContextKey, context);
  try {
    for (const { next, invalidator } of updates) {
      try {
        invalidator.set(next);
      } catch (error) {
        if (error instanceof CellUpdateError) errors.push(...error.errors);
        else throw error;
      }
    }

    // Refreshes that waited for an ancestor run outermost first. One whose
    // ancestor re-rendered it has been disposed and does nothing; the rest
    // (the ancestor was removed or failed to render) update in place.
    const { deferred } = context;
    deferred.sort((a, b) => a.depth - b.depth);
    for (let index = 0; index < deferred.length; index++) {
      try {
        deferred[index].run();
      } catch (error) {
        errors.push(error);
      }
    }
  } finally {
    if (previousContext) {
      globalData.set(__HMR_SYMBOLS.HMRContextKey, previousContext);
    } else {
      globalData.delete(__HMR_SYMBOLS.HMRContextKey);
    }
  }

  for (const error of errors) console.error('HMR Update Error: ', error);
}

/** @type {Array<Promise<ModuleUpdate>>} */
let queuedUpdates = [];
/** @type {Promise<void> | null} */
let scheduledFlush = null;

/**
 * Queues a module update and applies it together with every other module the
 * same hot update replaced.
 *
 * Bundlers run the accept callbacks of one update in a single synchronous
 * loop, so a microtask collects all of them. Applied one by one, a component
 * could re-render under an ancestor that is about to be replaced too, still
 * holding the ancestor's stale props and scopes. Applied together, the
 * ancestor re-renders the subtree once.
 *
 * Return the result from the accept callback: it rejects if the update fails.
 *
 * @param {ModuleNamespace} newModule
 * @param {ModuleNamespace | Promise<ModuleNamespace>} oldModule
 * @param {HotUpdateOptions} [options]
 * @returns {Promise<void>}
 */
function queueHotReload(newModule, oldModule, options) {
  // Each module keeps the options it was queued with: the batch is applied
  // once, but every accept callback may have passed its own.
  queuedUpdates.push(
    Promise.resolve(oldModule).then((previous) => /** @type {ModuleUpdate} */ ([
      newModule,
      previous,
      options,
    ]))
  );
  scheduledFlush ??= new Promise((resolve, reject) => {
    queueMicrotask(() => {
      const pending = queuedUpdates;
      queuedUpdates = [];
      scheduledFlush = null;
      Promise.all(pending)
        .then((modules) => applyHotUpdate(modules))
        .then(resolve, reject);
    });
  });
  return scheduledFlush;
}

/** @param {unknown} component */
function isReplaced(component) {
  return (
    typeof component === 'function' && latestComponent(component) !== component
  );
}

/**
 * @typedef HMRBoundaryHooks
 * @property {<T>(render: () => T) => T} [guard]
 * Wraps a replacement render, so a renderer can roll back what a failed render
 * created.
 * @property {(error: unknown) => void} [onError]
 * Called when a replacement render throws, before the error propagates.
 * @property {() => void} [onCommit] Called after a replacement is written.
 * @property {(nodes: any[]) => boolean} [canWrite]
 * Whether rendered output can be written into the boundary's range. Output
 * that only means something to the parent it is appended to (a web
 * `ShadowRoot`, say) cannot; such a component is returned as it is and is not
 * updated in place.
 */

/**
 * Renders a component inside a range that hot updates can replace in place.
 *
 * The range is a renderer group handle, the same anchor `If` and `For` use,
 * so its content can be rewritten wherever the range currently is: in the
 * document, or still in a group that has not been inserted yet (inside a
 * pending `Await`, say). Lists and fragment refs that hold the group keep
 * resolving its current content.
 *
 * @param {__HMR_UpdatableFn} component
 * @param {any[]} props
 * @param {Renderer<any>} renderer
 * @param {HMRBoundaryHooks} [hooks]
 * @returns {any} The renderer group holding the component's output, or the
 * output itself when the range cannot hold it (see `canWrite`).
 */
function renderHMRBoundary(component, props, renderer, hooks = {}) {
  // In Dev mode and using HMR, components have a self-referential
  // Invalidator cell, which should automatically trigger a rerun of
  // the component.
  const key = __HMR_SYMBOLS.ComponentInvalidator;
  let invalidator = /** @type {SourceCell<Function> | undefined} */ (
    Reflect.get(component, key)
  );
  if (!invalidator) {
    invalidator = Cell.source(/** @type {Function} */ (component));
    Reflect.set(component, key, invalidator);
  }
  const cell = invalidator;

  const group = renderer.createGroup();
  const handle = renderer.createGroupHandle(group);
  const fragmentCtx = useFragmentCtx();
  const base = branchState();
  const createGeneration = () => ({
    scopes: base.scopes,
    node: base.node.branch(),
    renderer: base.renderer,
  });

  /** @param {Function} fn */
  const render = (fn) => {
    const tree = [...useComponentAncestry(), fn];
    const template = __HMR_SYMBOLS.RetendComponentTree.Provider({
      h: false,
      value: /** @type {__HMR_UpdatableFn[]} */ (tree),
      children: () => fn(...props),
    });
    return createNodesFromTemplate(template, renderer);
  };

  /** @param {any[]} nodes */
  const commit = (nodes) => {
    fragmentCtx?.correlate(group, nodes, handle);
    renderer.write(handle, nodes);
  };

  let disposed = false;
  let renderedComponent = latestComponent(cell.peek());
  let generation = createGeneration();
  let inPlace = true;
  const isCurrent = () => renderedComponent === latestComponent(cell.peek());
  /** @param {any[]} nodes */
  const canWrite = (nodes) => hooks.canWrite?.(nodes) ?? true;
  /** @param {Function} fn */
  const warnNotUpdated = (fn) => {
    console.warn(
      `HMR: ${fn.name || 'A component'} renders output that cannot be ` +
        'replaced in place, so it was not updated. Reload to see its changes.'
    );
  };

  const replace = () => {
    const next = latestComponent(cell.peek());
    if (!inPlace) return warnNotUpdated(next);
    const attempt = createGeneration();
    let nodes;
    try {
      const renderAttempt = () => withState(attempt, () => render(next));
      nodes = hooks.guard ? hooks.guard(renderAttempt) : renderAttempt();
    } catch (error) {
      attempt.node.destroy();
      hooks.onError?.(error);
      throw error;
    }

    if (!canWrite(nodes)) {
      attempt.node.destroy();
      return warnNotUpdated(next);
    }

    withState(attempt, () => commit(nodes));
    renderedComponent = next;
    const previous = generation;
    generation = attempt;
    previous.node.destroy();
    void attempt.node.activate();
    hooks.onCommit?.();
  };

  const refresh = () => {
    if (disposed || isCurrent()) return;
    const hmr = __HMR_SYMBOLS.getHMRContext();
    if (hmr) {
      // An ancestor that is being replaced re-renders this subtree anyway.
      // Wait for it; if it does not (it was removed or failed), this boundary
      // still updates once the deferred work runs.
      const ancestry = withState(generation, useComponentAncestry);
      if (ancestry.some(isReplaced)) {
        hmr.deferred.push({
          depth: ancestry.length,
          run: () => {
            if (!disposed && !isCurrent()) replace();
          },
        });
        return;
      }
    }
    replace();
  };

  const nodes = withState(generation, () => render(renderedComponent));
  inPlace = canWrite(nodes);
  if (inPlace) withState(generation, () => commit(nodes));
  // Registered on the base node, which is torn down with the parent, so the
  // listener outlives this boundary's own generations but not the boundary.
  base.node.addDispose(() => {
    disposed = true;
  });
  // Still listens when the output was returned as it is: an edit to this
  // component should say why it did not apply rather than do nothing.
  withState(base, () => cell.listen(refresh));

  return inPlace ? group : nodes;
}

/**
 * Internal hot module replacement runtime, shared by the renderer packages.
 * Not part of the public API.
 */
export const __HMR_RUNTIME = {
  applyHotUpdate,
  queueHotReload,
  renderHMRBoundary,
};
