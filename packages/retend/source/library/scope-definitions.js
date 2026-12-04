/**
 * Hot reloading recreates a scope every time its module is evaluated again.
 * Each new scope is linked to the one it replaces, so a provider and a
 * consumer holding different versions still find each other.
 *
 * Scopes exported from a hot-updated component module are linked by export
 * name. Every other scope (module-private, or defined in a module the HMR
 * transform does not touch) is linked by where it was defined: the calling
 * file, its name, and its position among same-named scopes created in that
 * file during one evaluation.
 *
 * A definition site that creates a new scope in a later tick is either a
 * module re-evaluated by a hot update or code calling `createScope`
 * dynamically (inside a function or a component). Only the first may share
 * the earlier scope's family, and only a hot update tells them apart, so
 * links found by definition site wait until an update is applied.
 *
 * This module has no imports. `createScope` runs while `scope.js` is still
 * being evaluated inside an import cycle, so the state it uses must already
 * exist by then.
 *
 * @import { Scope } from './scope.js'
 */

const ScopeFamily = Symbol('retend:ScopeFamily');
let linkedScopes = 0;

/** @type {Map<string, Scope>} */
const scopesByDefinition = new Map();
/** @type {Map<string, number> | null} */
let definitionsThisTick = null;
/**
 * For each definition redefined since the last hot update, the scope it held
 * at that update: the one that will be linked to the newest definition.
 * @type {Map<string, Scope>}
 */
const pendingLinks = new Map();

/**
 * Production builds replace `process.env.NODE_ENV`, so definition tracking
 * (one stack capture per scope) only runs in development.
 */
const tracksDefinitions = (() => {
  try {
    // @ts-ignore: `process` is replaced by bundlers or provided by Node.
    return process.env.NODE_ENV !== 'production';
  } catch {
    return true;
  }
})();

/**
 * The first version of `scope`, which every later version links to.
 * @param {Scope} scope
 * @returns {Scope}
 */
export function getScopeFamily(scope) {
  return /** @type {Scope} */ (Reflect.get(scope, ScopeFamily) ?? scope);
}

/** Whether any scope has been linked to an earlier version. */
export function hasLinkedScopes() {
  return linkedScopes > 0;
}

/**
 * Links `next` to the family of `previous`.
 * @param {Scope} previous
 * @param {Scope} next
 */
export function linkScopes(previous, next) {
  if (previous === next) return;
  const family = getScopeFamily(previous);
  if (getScopeFamily(next) === family) return;
  Reflect.set(next, ScopeFamily, family);
  linkedScopes++;
}

/**
 * Finds the file that called `createScope` in a stack trace. The first two
 * frames with a location are this module and `createScope` itself (the same
 * file when Retend is bundled); the third is the caller.
 *
 * @param {string | undefined} stack
 */
function findDefinitionFile(stack) {
  if (!stack) return null;
  let seen = 0;
  for (const line of stack.split('\n')) {
    const match = /([^\s(@]+):\d+:\d+\)?$/.exec(line.trim());
    if (!match) continue;
    if (++seen === 3) return match[1].replace(/[?#].*$/, '');
  }
  return null;
}

/**
 * Records where `scope` was defined and links it to the scope previously
 * defined at the same place.
 *
 * @param {Scope} scope
 * @param {string} name
 */
export function trackScopeDefinition(scope, name) {
  if (!tracksDefinitions) return;
  const file = findDefinitionFile(new Error().stack);
  if (!file) return;

  if (!definitionsThisTick) {
    definitionsThisTick = new Map();
    queueMicrotask(() => {
      definitionsThisTick = null;
    });
  }
  const site = `${file}\n${name}`;
  const ordinal = definitionsThisTick.get(site) ?? 0;
  definitionsThisTick.set(site, ordinal + 1);

  const definition = `${site}\n${ordinal}`;
  const previous = scopesByDefinition.get(definition);
  scopesByDefinition.set(definition, scope);
  if (previous && !pendingLinks.has(definition)) {
    pendingLinks.set(definition, previous);
  }
}

/**
 * Links every scope redefined since the last hot update to the scope it
 * replaces. Called when a hot update is applied.
 */
export function commitPendingScopeLinks() {
  for (const [definition, previous] of pendingLinks) {
    const next = scopesByDefinition.get(definition);
    if (next) linkScopes(previous, next);
  }
  pendingLinks.clear();
}
