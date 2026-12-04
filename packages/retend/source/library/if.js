/** @import { JSX } from '../jsx-runtime/types.ts' */

import { Cell, AsyncCell } from '@adbl/cells';

import { useAwait } from './await.js';
import { useFragmentCtx } from './fragment.js';
import { getActiveRenderer } from './renderer.js';
import { branchState, getState, withState } from './scope.js';

/**
 * @template T
 * @typedef {Record<'true', ((value: NonNullable<T>) => JSX.Template)>
 * | Record<'false',  (() => JSX.Template)>
 * | {
 *   true:  ((value: NonNullable<T>) => JSX.Template),
 *   false:  (() => JSX.Template)
 * }} ConditionObject
 */

/**
 * Extracts the resolved value type from a cell type.
 * For AsyncCell<Promise<T>>, returns T.
 * For Cell<T>, returns T.
 * For T, returns T.
 * @template T
 * @typedef {Awaited<T extends AsyncCell<infer U> ? U : T extends Cell<infer V> ? V : T>} ResolvedCellValue
 */

/**
 * Conditionally renders nodes based on the truthiness of a value.
 *
 * @template T
 * @param {T | AsyncCell<T> | Cell<T>} value
 * @param {( ((value: NonNullable<ResolvedCellValue<T>>) => JSX.Template)) | ConditionObject<ResolvedCellValue<T>>} fnOrObject
 * @param { (() => JSX.Template)} [elseFn] - Optional callback for falsy values
 * @returns {JSX.Template}
 *
 * @example
 * import { Cell } from '@adbl/cells';
 * // Create a reactive cell with a boolean value
 * const isLoggedIn = Cell.source(false);
 *
 * // Use renderIf to conditionally render a welcome message
 * const message = If(isLoggedIn, {
 *   true: () => <div>Welcome, user!</div>,
 *   false: () => <div>Please log in.</div>
 * });
 *
 * document.body.append(...renderer.render(message));
 *
 * // Later, when the user logs in, update the cell
 * isLoggedIn.set(true);
 * // The welcome message will now be displayed
 */
export function If(value, fnOrObject, elseFn) {
  return () => {
    const renderer = getActiveRenderer();
    if (!Cell.isCell(value)) {
      if (typeof fnOrObject === 'function') {
        if (!fnOrObject.name) {
          Object.defineProperty(fnOrObject, 'name', { value: 'If.True' });
        }
        if (value) {
          return renderer.handleComponent(fnOrObject, [value]);
        }
        if (elseFn) {
          return renderer.handleComponent(elseFn, []);
        }
        return;
      }

      if (typeof fnOrObject === 'object' && fnOrObject !== null) {
        if (value && 'true' in fnOrObject) {
          return renderer.handleComponent(fnOrObject.true, [value]);
        }

        if (!value && 'false' in fnOrObject) {
          return renderer.handleComponent(fnOrObject.false, []);
        }
        // A condition object may define only one branch.
        return;
      }

      console.error(
        'If expects a callback or condition object as the second argument.'
      );
      return;
    }

    // A promise can settle after this If is gone. The owner node outlives
    // every branch render, so its teardown marks the If dead.
    let alive = true;
    getState().node.addDispose(() => {
      alive = false;
    });
    const stateSnapshot = branchState();
    if (value instanceof AsyncCell) useAwait()?.waitUntil(value);
    const fragmentCtx = useFragmentCtx();

    if (typeof fnOrObject === 'function' && !fnOrObject.name) {
      Object.defineProperty(fnOrObject, 'name', { value: 'If.True' });
    }

    /** @param {T} _value */
    const callback = (_value) =>
      withState(stateSnapshot, () => {
        let caller;
        if (typeof fnOrObject === 'function') {
          caller = _value ? fnOrObject : elseFn;
          if (!caller) return [];
        } else if (typeof fnOrObject === 'object' && fnOrObject !== null) {
          if (_value && 'true' in fnOrObject) caller = fnOrObject.true;
          else if (!_value && 'false' in fnOrObject) caller = fnOrObject.false;
          else return [];
        } else {
          console.error(
            'If expects a callback or condition object as the second argument.'
          );
          return [];
        }
        const nodes = renderer.handleComponent(
          caller,
          _value ? [_value] : [],
          stateSnapshot
        );
        return [nodes].flat();
      });

    /**
     * @param {T} nextValue
     */
    const processValueChange = (nextValue) => {
      if (!alive) return;
      stateSnapshot.node.dispose();
      const nextNodes = callback(nextValue);
      fragmentCtx?.correlate(group, nextNodes, handle);
      renderer.write(handle, nextNodes);
      stateSnapshot.node.activate();
    };

    // Only the latest value may render: a promise that settles after a newer
    // value arrived would replace the live branch with a stale one.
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
    stateSnapshot.data = { handle };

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
