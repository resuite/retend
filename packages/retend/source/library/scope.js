/** @import { JSX } from '../jsx-runtime/types.ts' */

/** @import { Renderer } from './renderer.js'; */
import { Cell } from '@adbl/cells';

import { getGlobalContext } from '../context/index.js';
import { getActiveRenderer, setActiveRenderer } from './renderer.js';
// Must stay ahead of the imports that lead back into this module: see the
// note at the top of scope-definitions.js.
import {
  commitPendingScopeLinks,
  getScopeFamily,
  hasLinkedScopes,
  linkScopes,
  trackScopeDefinition,
} from './scope-definitions.js';
import { createNodesFromTemplate, normalizeJsxChild } from './utils.js';

/** @typedef {{
 *    [ComponentInvalidator]?: Cell<Function & __HMR_UpdatableFn>
 *    __isScopeProviderOf?: Scope
 * } & Function} __HMR_UpdatableFn
 */

/**
 * State shared by every component boundary refreshed during one hot update.
 *
 * @typedef HmrContext
 * @property {Array<HmrDeferredRefresh>} deferred
 * Refreshes postponed because an ancestor of the boundary is also being
 * replaced. They run after every invalidator in the update has been set, and
 * skip themselves when the ancestor's re-render already disposed them.
 */

/**
 * @typedef HmrDeferredRefresh
 * @property {number} depth The boundary's depth in the component tree.
 * @property {() => void} run
 */

/**
 * @template [T=unknown]
 * @typedef ScopeProps
 * @property {JSX.Children} children
 * @property {T} value
 * @property {boolean} [h]
 */

/**
 * @template [T=any]
 * @typedef Scope
 * @property {symbol} key
 * @property {(props: ScopeProps<T>) => JSX.Template} Provider
 */

/**
 * @typedef ScopeLink
 * @property {Scope} scope
 * @property {any} value
 * @property {ScopeLink | null} parent
 */

/**
 * @typedef StateSnapshot
 * @property {ScopeLink | null} scopes
 * @property {EffectNode} node
 * @property {Renderer<any> | undefined} renderer
 * @property {any} [data]
 */

/** @typedef {'normal' | 'deferred' | 'retained'} LifecycleMode */

const EffectPhase = Object.freeze({
  Blocked: 0,
  Deferred: 1,
  Eligible: 2,
  Active: 3,
  Orphaned: 4,
});
/** @typedef {0 | 1 | 2 | 3 | 4} EffectPhaseValue */
/** @typedef {() => void} CleanupFn */
/** @typedef {void | CleanupFn | Promise<void | CleanupFn>} EffectResult */
/** @template T @typedef {(node: T) => EffectResult} MountFn */
/** @typedef {() => EffectResult} SetupFn */
/** @typedef {{
 *   ref: Cell<unknown | null>,
 *   callback: MountFn<unknown>,
 *   renderer: Renderer<any>,
 *   current?: unknown | null,
 *   result?: EffectResult,
 * }} ConnectedEffect */

/** @param {CleanupFn | undefined} cleanup */
function runCleanup(cleanup) {
  try {
    cleanup?.();
  } catch (error) {
    console.error('Cleanup effect failed:', error);
  }
}

/** @param {ConnectedEffect} effect */
function unmountConnectedEffect(effect) {
  const cleanup = effect.result;
  effect.current = null;
  effect.result = undefined;
  if (typeof cleanup === 'function') runCleanup(cleanup);
}

/**
 * @param {ConnectedEffect} effect
 * @param {unknown | null} next
 */
function updateConnectedEffect(effect, next) {
  if (effect.current === undefined) return;
  const { renderer } = effect;

  if (
    effect.current !== null &&
    (effect.current !== next || !renderer.isActive(effect.current))
  ) {
    unmountConnectedEffect(effect);
  }
  if (next === null || effect.current === next || !renderer.isActive(next)) {
    return;
  }

  effect.current = next;
  try {
    const result = effect.callback(next);
    effect.result = result;
    if (!(result instanceof Promise)) return;

    result.then(
      (cleanup) => {
        if (
          effect.result === result &&
          effect.current === next &&
          renderer.isActive(next)
        ) {
          effect.result = cleanup;
        } else if (cleanup) {
          runCleanup(cleanup);
        }
      },
      (error) => console.error('Error mounting node:', error)
    );
  } catch (error) {
    console.error('Error mounting node:', error);
  }
}

/**
 * Represents a node managing effects and cleanup within a hierarchy.
 * Supports deferred activation, retained ownership, child branches, and disposal.
 */
class EffectNode {
  #id = '0';

  /** @type {Array<SetupFn>} */
  #setupFns = [];
  /** @type {Array<() => (Promise<void> | void)>} */
  #disposeFns = [];
  /** @type {Array<EffectNode>} */
  #children = [];
  /** @type {EffectNode | null} */
  #parent = null;
  // Children can be detached (destroy), so ids cannot come from the length.
  #nextChildIndex = 0;
  /** @type {ConnectedEffect[]} */
  #connectedEffects = [];

  /** @type {EffectPhaseValue} */
  #phase;
  #retained;
  /**
   * Incremented every time the node's effects are torn down, so async work
   * started before a teardown can tell that the node it belonged to is gone.
   */
  #epoch = 0;
  localContext = Cell.context();
  /** @type {Renderer<any>} | undefined */
  renderer = getActiveRenderer();

  /** @param {LifecycleMode} [lifecycle] */
  constructor(lifecycle = 'normal') {
    this.#phase =
      lifecycle === 'deferred' ? EffectPhase.Deferred : EffectPhase.Blocked;
    this.#retained = lifecycle === 'retained';
  }

  /** The hierarchical ID of this node (e.g., "0.1.2") */
  get id() {
    return this.#id;
  }

  #enableSubtree() {
    const { capabilities } = this.renderer ?? {};
    if (
      this.#phase === EffectPhase.Orphaned ||
      this.#phase === EffectPhase.Deferred ||
      (!capabilities?.supportsSetupEffects &&
        !capabilities?.supportsConnectedCallbacks)
    ) {
      return;
    }

    if (this.#phase === EffectPhase.Blocked) {
      this.#phase = EffectPhase.Eligible;
    }
    for (const child of this.#children) child.#enableSubtree();
  }

  #canActivate() {
    return (
      this.#phase === EffectPhase.Eligible || this.#phase === EffectPhase.Active
    );
  }

  /** @param {SetupFn} effect  */
  add(effect) {
    if (!this.renderer?.capabilities.supportsSetupEffects) return;
    this.#setupFns.push(effect);
  }

  /** @param {() => void} effect */
  addDispose(effect) {
    this.#disposeFns.push(effect);
  }

  /** @template T @param {Cell<T | null>} ref @param {MountFn<T>} callback */
  addConnected(ref, callback) {
    const renderer = this.renderer;
    if (!renderer?.capabilities.supportsConnectedCallbacks) return;

    /** @type {ConnectedEffect} */
    const effect = {
      ref,
      callback: /** @type {MountFn<unknown>} */ (callback),
      renderer,
    };
    this.#connectedEffects.push(effect);
    ref.listen((next) => {
      updateConnectedEffect(effect, next);
      if (next === null || renderer.isActive(next)) return;

      queueMicrotask(() => {
        if (!this.#canActivate() || !this.#connectedEffects.includes(effect))
          return;
        if (effect.current === undefined) effect.current = null;
        updateConnectedEffect(effect, effect.ref.peek());
      });
    });
  }

  #activateConnectedEffects() {
    for (const effect of this.#connectedEffects) {
      if (effect.current === undefined) effect.current = null;
      updateConnectedEffect(effect, effect.ref.peek());
    }
    for (const child of this.#children) {
      if (child.#canActivate()) child.#activateConnectedEffects();
    }
  }

  /** @param {LifecycleMode} [lifecycle] */
  branch(lifecycle = 'normal') {
    const newNode = new EffectNode(lifecycle);
    if (lifecycle !== 'deferred' && this.#canActivate()) {
      newNode.#phase = EffectPhase.Eligible;
    }
    newNode.#id = `${this.#id}.${this.#nextChildIndex++}`;
    newNode.#parent = this;
    this.#children.push(newNode);
    return newNode;
  }

  async #runSetupFns() {
    if (this.#phase !== EffectPhase.Eligible) return;
    // The node leaves Eligible before its first effect runs. An effect can
    // mount children that activate themselves; neither a re-entrant call nor
    // the loop over children below may run their effects a second time.
    this.#phase = EffectPhase.Active;
    const epoch = this.#epoch;
    for (const effect of this.#setupFns) {
      /** @type {EffectResult} */
      let cleanup = undefined;
      try {
        cleanup = await effect();
      } catch (error) {
        console.error(error);
      }
      // The node was torn down while this effect was pending. Its cleanup can
      // no longer be registered on the node, so it runs now, and the remaining
      // effects belong to a lifecycle that has already ended.
      if (epoch !== this.#epoch) {
        if (typeof cleanup === 'function') runCleanup(cleanup);
        return;
      }
      if (typeof cleanup === 'function') this.#disposeFns.push(cleanup);
    }
    await Promise.all(
      this.#children
        .filter((child) => child.#phase === EffectPhase.Eligible)
        .map((child) => child.#runSetupFns())
    );
  }

  async activate() {
    if (this.#phase === EffectPhase.Deferred) {
      this.#phase = EffectPhase.Blocked;
      // Released, but only enabled once its parent is. An Await nested in a
      // pending Await, or one that resolves before the root is activated
      // (during hydration), stays blocked until its ancestor's activation
      // enables the whole subtree.
      const parent = this.#parent;
      if (!parent || parent.#canActivate()) this.#enableSubtree();
    }
    if (!this.#canActivate()) return;
    this.#activateConnectedEffects();
    if (this.#phase === EffectPhase.Active) return;
    await new Promise((resolve) => {
      queueMicrotask(() => resolve(undefined));
    });
    await this.#runSetupFns();
    this.renderer?.host.dispatchEvent(new Event('retend:activate'));
  }

  /** @param {boolean} cascading */
  #runDisposeFns(cascading) {
    if (cascading && this.#retained) return;
    this.#epoch++;
    for (const effect of this.#disposeFns) runCleanup(effect);
    if (cascading) this.#phase = EffectPhase.Orphaned;
    else if (this.#phase === EffectPhase.Active) {
      this.#phase = EffectPhase.Eligible;
    }
    for (const child of this.#children) child.#runDisposeFns(true);
    this.localContext.destroy();
  }

  /** @param {boolean} cascading */
  #runConnectedDisposeFns(cascading) {
    if (cascading && this.#retained) return;
    for (const effect of this.#connectedEffects) {
      unmountConnectedEffect(effect);
    }
    this.#connectedEffects.length = 0;
    for (const child of this.#children) child.#runConnectedDisposeFns(true);
  }

  #teardown() {
    this.#runDisposeFns(false);
    this.#runConnectedDisposeFns(false);

    this.#setupFns.length = 0;
    this.#disposeFns.length = 0;
    this.#children.length = 0;
    this.#nextChildIndex = 0;
  }

  /** Tears the node's effects down, leaving it ready to be rendered into again. */
  dispose() {
    this.#teardown();
    this.localContext = Cell.context();
  }

  /**
   * Tears the node down for good and detaches it from its parent. Use this
   * instead of `dispose()` for a node that will never be reused, so the parent
   * does not keep it (and everything it references) alive.
   */
  destroy() {
    this.#teardown();
    this.#phase = EffectPhase.Orphaned;
    const parent = this.#parent;
    this.#parent = null;
    if (!parent) return;
    const index = parent.#children.indexOf(this);
    if (index !== -1) parent.#children.splice(index, 1);
  }
}

class RootEffectNode extends EffectNode {
  constructor() {
    super('deferred');
  }
}

const SNAPSHOT_KEY = Symbol('__ACTIVE_SCOPE_SNAPSHOT__');

/**
 * Creates a synchronous scope that can be provided and consumed within a component tree.
 * This allows for passing data down through components without explicit prop drilling.
 *
 * @template [T=unknown]
 * @param {string} [name] - The name of the scope.
 * @returns {Scope<T>} A Provider component.
 *
 * @example
 * ```js
 * const UserInfoScope = createScope();
 *
 * function App() {
 *    const userInfo = { name: 'Alice' };
 *    return (
 *      <UserInfoScope.Provider value={userInfo}>
 *        <ChildComponent />
 *      </UserInfoScope.Provider>
 *    );
 * }
 *
 * function ChildComponent() {
 *    const user = useScopeContext(UserInfoScope);
 *    return <p>User: {user.name}</p>
 * }
 * ```
 */
export function createScope(name) {
  const key = name ?? 'Scope';
  /** @type {Scope<T>} */
  const Scope = {
    key: Symbol(key),
    Provider: (props) => {
      const renderFn = 'children' in props ? props.children : () => {};

      const activeStateSnapshot = getState();
      const renderer = getActiveRenderer();
      const previousScopes = activeStateSnapshot.scopes;
      activeStateSnapshot.scopes = {
        scope: Scope,
        value: props.value,
        parent: previousScopes,
      };
      try {
        if ('h' in props && !props.h) {
          return createNodesFromTemplate(renderFn, renderer);
        }
        return normalizeJsxChild(renderFn, renderer);
      } finally {
        activeStateSnapshot.scopes = previousScopes;
      }
    },
  };

  Object.defineProperty(Scope.Provider, 'name', {
    value: `${key}.Provider`,
  });

  // Marks the provider so tooling and hot reloading can recognise a scope
  // without depending on a bundler-specific `import.meta` flag, which is not
  // defined in every environment Retend runs in (Rspack, Node).
  /// @ts-expect-error: Not part of the public Provider type.
  Scope.Provider.__isScopeProviderOf = Scope;
  trackScopeDefinition(Scope, key);

  return Scope;
}

/**
 * Consumes the data from a synchronous scope previously provided by `createScope`.
 * This hook retrieves the most recently provided value for a given scope.
 *
 * @template [T=unknown] The expected type of the scope data.
 * @param {Scope<T>} Scope The scope provider component returned by `createScope`.
 * @returns {T} The data stored in the specified scope.
 * @throws {Error} If no parent scope is found for the given provider, indicating it was not used to provide the scope.
 */
export function useScopeContext(Scope) {
  const snapshotCtx = getState();
  // After a hot update, a provider and this consumer may hold different
  // versions of the same scope. The nearest provider of any version in the
  // family supplies the value, so a closer provider still shadows a farther
  // one whichever version each holds.
  const family = hasLinkedScopes() && Scope ? getScopeFamily(Scope) : null;
  let link = snapshotCtx.scopes;
  while (link) {
    if (link.scope === Scope) return /** @type {T} */ (link.value);
    if (family && getScopeFamily(link.scope) === family) {
      return /** @type {T} */ (link.value);
    }
    link = link.parent;
  }

  const scopeName = Scope?.key.description || 'UnknownScope';
  throw new MissingScopeError(scopeName);
}

export class MissingScopeError extends Error {
  /** @param {string} scopeName */
  constructor(scopeName) {
    super(
      `No parent scope found for the provided scope (${scopeName}).\nThis usually means you are calling useScopeContext outside of a <Scope.Provider> for this scope.`
    );
  }
}

/**
 * Creates a new branch of the active application state, inheriting the
 * current values of all active scopes and appending a new
 * effect lifecycle node to the currently active node tree.
 *
 * This function is used to create an isolated execution branch for components,
 * which can then be restored or isolated using `withState`. Because
 * this eagerly branches the effect lifecycle tree, the newly created nodes
 * should eventually be activated or disposed to avoid memory leaks.
 *
 * @param {LifecycleMode} [lifecycle='normal'] The lifecycle behavior for the branch:
 *   `deferred` ignores ancestor activation until activated directly, while
 *   `retained` ignores ancestor disposal until explicitly disposed.
 * @returns {StateSnapshot} A state branch containing the current scope chain and a newly forked effect node.
 *
 * @example
 * ```js
 * // Assuming 'ThemeScope' is a scope created with createScope()
 * // and a value has been provided to it.
 * const initialSnapshot = branchState();
 *
 * // ... some operations that might push new values onto scopes ...
 *
 * // To restore the state later:
 * withState(initialSnapshot, () => {
 *   // Inside this callback, the scopes are temporarily restored
 *   // to the state captured in 'initialSnapshot'.
 *   console.log('Scopes inside callback are restored to the snapshot.');
 * });
 * ```
 */
export function branchState(lifecycle = 'normal') {
  const { scopes, node } = getState();
  const branched = node.branch(lifecycle);
  return {
    scopes,
    node: branched,
    renderer: getActiveRenderer(),
  };
}

/**
 * Returns the current scope state.
 *
 * @returns {StateSnapshot} A snapshot containing the current scope chain and effect node.
 */
export function getState() {
  const { globalData } = getGlobalContext();
  if (!globalData.has(SNAPSHOT_KEY)) {
    const node = new RootEffectNode();
    const renderer = getActiveRenderer();
    globalData.set(SNAPSHOT_KEY, { scopes: null, node, renderer });
  }
  const snapshot = globalData.get(SNAPSHOT_KEY);
  return snapshot;
}

/**
 * @param {StateSnapshot} snapshot
 */
function setState(snapshot) {
  const { globalData } = getGlobalContext();
  globalData.set(SNAPSHOT_KEY, snapshot);
}

/**
 * Executes a callback within a previously created state branch.
 *
 * This function is useful for scenarios like component rendering,
 * server-side rendering or testing, where you need to isolate or run
 * within a specific set of scope values and their effect lifecycles without
 * affecting the global active execution branch after the operation completes.
 *
 * @template T
 * @param {StateSnapshot} snapshot A `StateSnapshot` object, typically obtained
 *   from `branchState()`, representing the desired state branch to
 *   execute within.
 * @param {() => T} callback A function to execute within the context of
 *   the restored scope branch. Any `useScopeContext` calls made inside this
 *   callback will return the values from the provided `snapshot`.
 *
 * @example
 * ```js
 * const ThemeScope = createScope();
 * const UserScope = createScope();
 *
 * // Assume some initial values have been provided for ThemeScope and UserScope.
 *
 * // Capture the initial state of all active scopes
 * const initialSnapshot = branchState();
 *
 * // Assume some operations happen that change the values in the scopes.
 *
 * // Now, restore the scopes to the 'initialSnapshot' state for a specific operation
 * withState(initialSnapshot, () => {
 *   // Inside this callback, any useScopeContext calls will retrieve values
 *   // as they were when 'initialSnapshot' was captured.
 *   console.log('Theme inside callback:', useScopeContext(ThemeScope));
 *   console.log('User inside callback:', useScopeContext(UserScope));
 * });
 *
 * // After the callback finishes, the original scope state is restored.
 * ```
 */
export function withState(snapshot, callback) {
  /** @type {StateSnapshot | null} */
  let previousSnapshot = null;
  const previousRenderer = getActiveRenderer();

  try {
    previousSnapshot = getState();
    setState(snapshot);
    if (snapshot.renderer) {
      setActiveRenderer(snapshot.renderer);
    }
    return Cell.runWithContext(snapshot.node.localContext, callback);
  } finally {
    setActiveRenderer(previousRenderer);
    if (previousSnapshot) setState(previousSnapshot);
  }
}

/**
 * Registers a callback to be called when the node referenced by the provided `ref` is connected to the host environment.
 * If the node is already connected, the callback is called immediately.
 * The callback can return a cleanup function that will be called when the node is disconnected.
 *
 * @example
 * // Mount a callback when a node is connected to the DOM
 * const nodeRef = Cell.source<HTMLDivElement | null>(null);
 * onConnected(nodeRef, (node) => {
 *   console.log('Node connected:', node);
 *   return () => console.log('Node disconnected:', node);
 * });
 *
 * const node = <div ref={nodeRef}>Hello, world!</div>;
 *
 * @template T
 * @param {Cell<T | null>} ref - A `Cell` containing the node to observe
 * @param {MountFn<T>} callback - A function that will be called when the node is connected
 * @see {@link onSetup} for effects tied to the component instance.
 */
export function onConnected(ref, callback) {
  getState().node.addConnected(ref, callback);
}

/**
 * A hook for managing side effects with cleanup, tied to a component's logical lifecycle.
 *
 * The callback runs once when a component instance is initialized, ideal for tasks
 * like setting timers, subscribing to data streams, or adding global event listeners.
 * The callback can return a cleanup function to prevent memory leaks, automatically
 * executed when the component instance is destroyed (e.g., when removed from a `<For>` list).
 *
 * @param {SetupFn} callback - Function executed once on component setup. If it returns
 *   a function, that function is used for cleanup.
 *
 * @example
 * ```tsx
 * import { Cell, onSetup } from 'retend';
 *
 * function LiveClock() {
 *   const time = Cell.source(new Date());
 *   const timeStr = Cell.derived(() => {
 *     return time.get().toLocaleTimeString();
 *   });
 *
 *   onSetup(() => {
 *     const timerId = setInterval(() => time.set(new Date()), 1000);
 *     return () => clearInterval(timerId);
 *   });
 *
 *   return <p>Current time: {timeStr}</p>;
 * }
 * ```
 *
 * @example
 * ```tsx
 * onSetup(() => {
 *   const handleResize = () => console.log('Window resized!');
 *   window.addEventListener('resize', handleResize);
 *
 *   return () => window.removeEventListener('resize', handleResize);
 * });
 * ```
 *
 * @remarks
 * - This hook runs only once per component instance, similar to `useEffect(..., [])` in React. It does not re-run on updates.
 * - For effects tied to a specific DOM element's presence on screen (like measuring its size), use `onConnected` instead.
 *
 * @see {@link onSetup} for registering effects that will be run by this function.
 * @see {@link onConnected} for DOM-based lifecycle effects.
 */
export function onSetup(callback) {
  const { node } = getState();
  node.add(callback);
}

/**
 * Executes all pending setup effects that have been registered via `onSetup`.
 *
 * In many applications, particularly on the client-side, this function is called once
 * after the initial render to activate all registered lifecycle effects, such as
 * setting up timers, subscriptions, or event listeners. It ensures that the setup
 * logic defined in `onSetup` is executed and can begin its work.
 *
 * @example
 * ```js
 * // After rendering your application to the DOM:
 * const root = document.getElementById('app');
 * root.appendChild(App());
 *
 * // Run all the setup effects that were registered during the render.
 * runPendingSetupEffects();
 * ```
 *
 * @see {@link onSetup} for registering effects that will be run by this function.
 */
export async function runPendingSetupEffects() {
  const { node } = getState();
  if (!(node instanceof RootEffectNode)) {
    const message =
      'runPendingSetupEffects() can only be called at the root level of a component tree.';
    throw new Error(message);
  }
  await node.activate();
  await new Promise((resolve) => queueMicrotask(() => resolve(undefined)));
}

/** @type {Scope<__HMR_UpdatableFn[]>} */
const RetendComponentTree = createScope('retend:RetendComponentTree');
const ComponentInvalidator = Symbol('Invalidator');

/**
 * Maps a hot-replaced component to the function that replaced it.
 * @type {WeakMap<Function, Function>}
 */
const componentSuccessors = new WeakMap();

export const __HMR_SYMBOLS = {
  ComponentInvalidator,
  HMRContextKey: Symbol('HMRContext'),
  RetendComponentTree,
  useComponentAncestry() {
    try {
      return useScopeContext(RetendComponentTree);
    } catch {
      return [];
    }
  },
  /** @returns {HmrContext | null} */
  getHMRContext() {
    const { globalData } = getGlobalContext();
    return globalData.get(__HMR_SYMBOLS.HMRContextKey) ?? null;
  },
  /**
   * Records that `next` replaces `previous` in a hot update.
   * @param {Function} previous
   * @param {Function} next
   */
  replaceComponent(previous, next) {
    if (previous === next) return;
    // The newest version has no successor. Clearing it also breaks the cycle
    // that reverting a module to an earlier version would otherwise create.
    componentSuccessors.delete(next);
    componentSuccessors.set(previous, next);
  },
  /**
   * Resolves a component to the newest version that replaced it.
   * @template {Function} F
   * @param {F} component
   * @returns {F}
   */
  latestComponent(component) {
    // replaceComponent keeps the chain acyclic, so this always ends.
    let current = component;
    for (let next; (next = componentSuccessors.get(current)); ) {
      current = /** @type {F} */ (next);
    }
    return current;
  },
  /**
   * Whether `older` has been replaced, directly or transitively, by `newer`.
   * @param {Function} older
   * @param {Function} newer
   */
  isSupersededBy(older, newer) {
    let current = componentSuccessors.get(older);
    for (; current; current = componentSuccessors.get(current)) {
      if (current === newer) return true;
    }
    return false;
  },
  /**
   * Whether `value` is a scope created by `createScope`.
   * @param {unknown} value
   * @returns {value is Scope}
   */
  isScope(value) {
    if (!value || typeof value !== 'object') return false;
    const provider = Reflect.get(value, 'Provider');
    return (
      typeof provider === 'function' &&
      Reflect.get(provider, '__isScopeProviderOf') === value
    );
  },
  /**
   * Links a scope recreated by a hot update to the scope it replaces.
   * @param {Scope} previous
   * @param {Scope} next
   */
  linkScopes,
  /**
   * Links the scopes recreated by re-evaluated modules to the scopes they
   * replace. Called when a hot update is applied.
   */
  commitScopeLinks: commitPendingScopeLinks,
};
