/** @import { JSX } from '../jsx-runtime/types.ts' */

import { Cell, AsyncCell } from '@adbl/cells';

import { useAwait } from './await.js';
import { useFragmentCtx } from './fragment.js';
import { getActiveRenderer } from './renderer.js';
import { branchState, getState, withState } from './scope.js';

/**
 * @param {*} value
 * @param {*} cases
 * @param {*} defaultCase
 * @param {*} key
 */
function createSwitch(value, cases, defaultCase, key) {
  return () => {
    const renderer = getActiveRenderer();

    for (const fn of Object.values(cases)) {
      if (typeof fn === 'function' && !fn.name)
        Object.defineProperty(fn, 'name', { value: 'Switch.Case' });
    }

    /** @param {any} current */
    const select = (current) => (key === null ? current : current?.[key]);
    /**
     * The case for a discriminant, if `cases` defines one itself. Inherited
     * properties do not count, so a value such as "toString" falls through to
     * the default case instead of calling an Object.prototype method.
     * @param {any} discriminant
     */
    const caseFor = (discriminant) => {
      if (discriminant === null || discriminant === undefined) return;
      if (!Object.hasOwn(cases, discriminant)) return;
      const caller = cases[discriminant];
      return typeof caller === 'function' ? caller : undefined;
    };
    /**
     * Renders the selected case. A case of `Switch` takes no arguments (the
     * discriminant is already known); a case of `Switch.OnProperty` and the
     * default case receive the value.
     * @param {any} current
     * @param {any} [snapshot]
     */
    const renderCase = (current, snapshot) => {
      const caller = caseFor(select(current));
      if (caller) {
        const args = key === null ? [] : [current];
        return renderer.handleComponent(caller, args, snapshot);
      }
      if (defaultCase) {
        return renderer.handleComponent(defaultCase, [current], snapshot);
      }
    };

    if (!Cell.isCell(value)) return renderCase(value);

    // See If: a promise can settle after this Switch is gone.
    let alive = true;
    getState().node.addDispose(() => {
      alive = false;
    });
    const snapshot = branchState();
    if (value instanceof AsyncCell) useAwait()?.waitUntil(value);
    const fragmentCtx = useFragmentCtx();

    /** @param {any} current */
    const callback = (current) =>
      withState(snapshot, () => {
        const nodes = renderCase(current, snapshot);
        return nodes === undefined ? [] : [nodes].flat();
      });
    /** @param {any} nextValue */
    const processValueChange = (nextValue) => {
      if (!alive) return;
      snapshot.node.dispose();
      const nextNodes = callback(nextValue);
      fragmentCtx?.correlate(group, nextNodes, handle);
      renderer.write(handle, nextNodes);
      snapshot.node.activate();
    };

    // Only the latest value may render: a promise that settles after a newer
    // value arrived would replace the live case with a stale one.
    let version = 0;
    /** @param {any} nextValue */
    const onValue = (nextValue) => {
      const current = ++version;
      if (!(nextValue instanceof Promise)) return processValueChange(nextValue);
      nextValue.then((resolved) => {
        if (current === version) processValueChange(resolved);
      });
    };

    // It is important that the listener is registered first.
    value.listen(onValue);

    const initialValue = value.get();
    const group = renderer.createGroup();
    const handle = renderer.createGroupHandle(group);
    snapshot.data = { handle };
    if (initialValue instanceof Promise) {
      onValue(initialValue);
      // Nothing is rendered until the promise settles. Correlating the empty
      // group keeps an enclosing fragment ref from exposing the group itself.
      fragmentCtx?.correlate(group, [], handle);
      return group;
    }
    const nodes = callback(initialValue);
    fragmentCtx?.correlate(group, nodes, handle);
    renderer.write(handle, nodes);
    return group;
  };
}

/**
 * Renders a dynamic switch-case construct using a reactive value or static value.
 *
 * @example
 * const staticResult = Switch('caseA', {
 *   caseA: () => <div>Case A</div>,
 *   caseB: () => <span>Case B</span>
 * });
 *
 * // Reactive usage
 * const reactiveCell = Cell.source('caseA');
 * const reactiveResult = Switch(reactiveCell, {
 *   caseA: () => <div>Case A</div>,
 *   caseB: () => <span>Case B</span>
 * });
 *
 * // With a default case
 * const staticWithDefault = Switch('caseC', {
 *   caseA: () => <div>Case A</div>,
 *   caseB: () => <span>Case B</span>
 * }, (value) => <p>Unknown case: {value}</p>);
 *
 * // Reactive with default
 * const reactiveWithDefault = Switch(reactiveCell, {
 *   caseA: () => <div>Case A</div>,
 *   caseB: () => <span>Case B</span>
 * }, (value) => <p>Unknown case: {value}</p>);
 *
 * @template {string | number | symbol} Discriminant
 * @overload
 * @param {AsyncCell<Discriminant | null | undefined> | Cell<Discriminant | null | undefined> | Discriminant | null | undefined} value - A reactive `Cell` or a static value to determine the active case.
 * @param {Partial<Record<Discriminant, () => JSX.Template>>} cases - An object mapping possible values to template-generating functions.
 * @param {(value: Discriminant) => JSX.Template} defaultCase - Optional function to generate JSX.Template if the value doesn't match any key in `cases`.
 * @returns {JSX.Template} A list of nodes that represent the selected case's template.
 *
 * @template {string | number | symbol} Discriminant
 * @overload
 * @param {AsyncCell<Discriminant | null | undefined> | Cell<Discriminant | null | undefined> | Discriminant | null | undefined} value - A reactive `Cell` or a static value to determine the active case.
 * @param {Record<Discriminant, () => JSX.Template>} cases - An object mapping possible values to template-generating functions.
 * @returns {JSX.Template} A list of nodes that represent the selected case's template.
 */

/**
 * @param {*} value
 * @param {*} cases
 * @param {*} [defaultCase]
 */
export function Switch(value, cases, defaultCase) {
  return createSwitch(value, cases, defaultCase, null);
}

/**
 * Renders a dynamic switch-case construct using a reactive value or static value.
 *
 * @template {object} Obj
 * @template {keyof Obj} Key
 * @template {Obj[Key]} Value
 * @template {{ [Selected in Extract<Value, PropertyKey>]: (value: Extract<Obj, Record<Key, Selected>>) => JSX.Template }} Cases
 * @template {Partial<Cases>} DefinedCases
 * @overload
 * @param {AsyncCell<Obj | null | undefined> | Cell<Obj | null | undefined> | Obj | null | undefined} value - A reactive `Cell` or a static value to determine the active case.
 * @param {Key} key - The key of the object or cell to switch against.
 * @param {DefinedCases} cases - An object mapping possible values to template-generating functions.
 * @param {(value: Exclude<Obj, Record<Key, keyof DefinedCases>>) => JSX.Template} defaultCase
 * @returns {JSX.Template} A list of nodes that represent the selected case's template.
 */

/**
 * @template {object} Obj
 * @template {keyof Obj} Key
 * @template {Obj[Key]} Value
 * @template {{ [Selected in Extract<Value, PropertyKey>]: (value: Extract<Obj, Record<Key, Selected>>) => JSX.Template }} Cases
 * @overload
 * @param {AsyncCell<Obj | null | undefined> | Cell<Obj | null | undefined> | Obj | null | undefined} value - A reactive `Cell` or a static value to determine the active case.
 * @param {Key} key - The key of the object or cell to switch against.
 * @param {Required<Cases>} cases - An object mapping possible values to template-generating functions.
 * @returns {JSX.Template} A list of nodes that represent the selected case's template.
 */

/**
 * @param {*} value
 * @param {*} key
 * @param {*} cases
 * @param {*} [defaultCase]
 */
Switch.OnProperty = (value, key, cases, defaultCase) =>
  createSwitch(value, cases, defaultCase, key);
