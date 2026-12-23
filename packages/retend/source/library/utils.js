/** @import { Renderer, RendererTypes } from './renderer.js'; */
import { AsyncCell, Cell } from '@adbl/cells';

import { Block } from './block.js';
import { useFragmentCtx } from './fragment.js';
import { useAwait } from './index.js';

/**
 * @template {RendererTypes} Types
 * @template {Renderer<Types>} [R=Renderer<Types>]
 * @template {ReturnType<R['unwrapGroup']>} [NodeList=ReturnType<R['unwrapGroup']>]
 * Generates an array of child nodes from a given input.
 * @param {any} children
 * @param {R} renderer
 * @returns {NodeList}
 */
export function createNodesFromTemplate(children, renderer) {
  const nodes = /** @type {NodeList} */ ([]);
  const stack = [children];

  while (stack.length > 0) {
    const child = stack.pop();
    if (
      typeof child === 'string' ||
      typeof child === 'number' ||
      typeof child === 'boolean'
    ) {
      nodes.push(renderer.createText(String(child)));
      continue;
    }

    if (Cell.isCell(child)) {
      nodes.push(createTextNode(child, renderer));
      continue;
    }

    if (renderer.isGroup(child)) {
      nodes.push(child);
      continue;
    }

    if (renderer.isNode(child)) {
      nodes.push(child);
      continue;
    }

    if (child instanceof Block) {
      stack.push(child.instantiate(renderer));
      continue;
    }

    if (Array.isArray(child)) {
      for (let i = child.length - 1; i >= 0; i -= 1) {
        stack.push(child[i]);
      }
      continue;
    }

    if (typeof child === 'function') {
      stack.push(child());
      continue;
    }

    if (child) nodes.push(child);
  }

  return nodes;
}

/**
 * @template {RendererTypes} Data
 * Creates an renderer-defined link between two nodes.
 * @param {Data['Node']} first
 * The first or target node.
 * @param {any} second
 * A node, an array of nodes, or string to append.
 * @param {Renderer<Data>} renderer
 * The renderer instance used for creating nodes.
 * @returns {Data['Node']}
 */
export function linkNodes(first, second, renderer) {
  let parent = first;
  // Only nullish values are empty: 0, false and '' render as text, as they do
  // everywhere else.
  if (second === null || second === undefined) return parent;

  const stack = [second];
  while (stack.length > 0) {
    const childNode = stack.pop();
    if (Array.isArray(childNode)) {
      for (let i = childNode.length - 1; i >= 0; i -= 1) {
        stack.push(childNode[i]);
      }
      continue;
    }
    if (childNode === null || childNode === undefined) continue;

    const normalized = normalizeJsxChild(childNode, renderer);
    parent = renderer.append(parent, normalized);
  }

  return parent;
}

/**
 * @template {RendererTypes} Types
 * Normalizes a child jsx node for use in the renderer host.
 * @param {any} child - The child element to normalize.
 * @param {Renderer<Types>} renderer - The renderer instance.
 * @returns {Types['Node']} The normalized child element.
 */
export function normalizeJsxChild(child, renderer) {
  if (renderer.isNode(child)) return child;

  if (child instanceof Block) {
    return normalizeJsxChild(child.instantiate(renderer), renderer);
  }

  if (Array.isArray(child)) {
    const group = renderer.createGroup();
    /** @type {any[]} */
    const stack = [];
    for (let i = child.length - 1; i >= 0; i -= 1) {
      stack.push(child[i]);
    }

    /** @type {any[]} */
    const collected = [];
    while (stack.length > 0) {
      const subchild = stack.pop();
      if (Array.isArray(subchild)) {
        for (let i = subchild.length - 1; i >= 0; i -= 1) {
          stack.push(subchild[i]);
        }
        continue;
      }

      if (subchild instanceof Block) {
        const normalized = normalizeJsxChild(
          subchild.instantiate(renderer),
          renderer
        );
        collected.push(normalized);
        renderer.append(group, normalized);
        continue;
      }

      if (typeof subchild === 'function') {
        stack.push(subchild());
        continue;
      }

      let normalized;
      if (subchild === null || subchild === undefined) {
        normalized = renderer.createText('');
      } else if (renderer.isNode(subchild)) {
        normalized = subchild;
      } else {
        normalized = createTextNode(subchild, renderer);
      }

      collected.push(normalized);
      renderer.append(group, normalized);
    }
    useFragmentCtx()?.correlate(group, collected);
    return group;
  }

  if (typeof child === 'function') {
    return normalizeJsxChild(child(), renderer);
  }

  if (child === null || child === undefined) {
    return renderer.createText('');
  }

  return createTextNode(child, renderer);
}

/**
 * @template {RendererTypes} Types
 * @param {string | Cell<any>} subchild
 * @param {Renderer<Types>} renderer - The renderer instance.
 * @returns {Types['Node']} The normalized child element.
 */
function createTextNode(subchild, renderer) {
  // TEXT HANDLING.
  if (Cell.isCell(subchild)) {
    /** @type { Types["Node"]} */
    let textNode;
    if (subchild instanceof AsyncCell) useAwait()?.waitUntil(subchild);
    const nextTextUpdate = latestOnly((nextValue) => {
      renderer.updateText(String(nextValue), textNode);
    });

    const initialValue = subchild.get();
    if (initialValue instanceof Promise) {
      textNode = renderer.createText('', true, true);
      nextTextUpdate(initialValue);
    } else {
      textNode = renderer.createText(String(initialValue), true);
    }
    subchild.listen(nextTextUpdate);
    return textNode;
  } else {
    return renderer.createText(String(subchild));
  }
}

/**
 * Follows a value that can be a promise, such as a cell's. The returned
 * function passes each value it is given to `apply`, a promise once it
 * settles. Only the newest counts: a promise that settles after a newer value
 * was given is stale, and is dropped.
 *
 * @template T
 * @param {(value: T) => void} apply
 * @returns {(value: T | Promise<T>) => void}
 */
export function latestOnly(apply) {
  let version = 0;
  return (value) => {
    const current = ++version;
    if (value instanceof Promise) {
      value.then((resolved) => {
        if (current === version) apply(resolved);
      });
    } else apply(value);
  };
}
