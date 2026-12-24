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
 * The two are not equally sure. An export replaced by a hot update is a new
 * version of the same scope. A definition site that creates a scope again is
 * either a module evaluated again or code calling `createScope` dynamically
 * (inside a function or a component), and nothing tells them apart. So those
 * links wait until an update is applied, and are followed only by a consumer
 * that would otherwise find no provider.
 *
 * This module has no imports. `createScope` runs while `scope.js` is still
 * being evaluated inside an import cycle, so the state it uses must already
 * exist by then.
 *
 * @import { Scope } from './scope.js'
 */

/** The first version of a scope, over links made by export name. */
const ExportedFamily = Symbol('retend:ExportedScopeFamily');
/** The first version of a scope, over links of both kinds. */
const ScopeFamily = Symbol('retend:ScopeFamily');
let hasLinkedScopes = false;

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
 * @param {Scope} scope
 * @param {symbol} kind
 * @returns {Scope}
 */
function familyOf(scope, kind) {
  return /** @type {Scope} */ (Reflect.get(scope, kind) ?? scope);
}

/**
 * @param {Scope} previous
 * @param {Scope} next
 * @param {symbol} kind
 */
function joinFamily(previous, next, kind) {
  const family = familyOf(previous, kind);
  if (familyOf(next, kind) === family) return;
  Reflect.set(next, kind, family);
  hasLinkedScopes = true;
}

/**
 * Links a scope exported by a hot-updated module to the export it replaces.
 * @param {Scope} previous
 * @param {Scope} next
 */
export function linkScopes(previous, next) {
  joinFamily(previous, next, ExportedFamily);
  joinFamily(previous, next, ScopeFamily);
}

/**
 * Finds the provider that supplies `scope` to a consumer: the nearest one of
 * any version of it. A version known only by its definition site supplies it
 * when there is no other.
 *
 * @template {{ scope: Scope, parent: T | null }} T
 * @param {T | null} providers The nearest provider, which links to the next.
 * @param {Scope} scope
 * @returns {T | null}
 */
export function findProvider(providers, scope) {
  /** @param {(candidate: Scope) => boolean} matches */
  const nearest = (matches) => {
    let link = providers;
    while (link && !matches(link.scope)) link = link.parent;
    return link;
  };
  if (!hasLinkedScopes) return nearest((candidate) => candidate === scope);

  const exported = familyOf(scope, ExportedFamily);
  const family = familyOf(scope, ScopeFamily);
  return (
    nearest((candidate) => familyOf(candidate, ExportedFamily) === exported) ??
    nearest((candidate) => familyOf(candidate, ScopeFamily) === family)
  );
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
    if (next) joinFamily(previous, next, ScopeFamily);
  }
  pendingLinks.clear();
}
