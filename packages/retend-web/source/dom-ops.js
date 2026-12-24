/** @import { ReconcilerOptions, Renderer } from "retend" */
/** @import { DOMRenderer } from './dom-renderer.js'; */
import {
  Cell,
  SourceCell,
  getState,
  latestOnly,
  linkNodes,
  withState,
} from 'retend';

import {
  addCellListener,
  createCommentPair,
  setAttribute,
  writeStaticStyle,
} from './utils.js';

const ELEMENT_NODE = 1;
export { writeStaticStyle };

export const SHADOW_MARKER = 'retend:shadow-root';
export const SHADOW_START = 'retend:shadow-start';
export const SHADOW_END = 'retend:shadow-end';

/**
 * Returns a list item's nodes as they are in the tree now.
 *
 * `For` records an item's nodes when the item is created. A group among them
 * (an `Await`, `If` or `Switch`, say) can later replace what sits between its
 * own start and end markers, so the record goes stale. The item's first and
 * last nodes never change, and everything between them belongs to the item,
 * so its current nodes are that run of siblings.
 *
 * @param {any[]} nodes
 * @returns {any[]}
 */
function currentItemNodes(nodes) {
  if (nodes.length < 2) return nodes;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (!first.parentNode || first.parentNode !== last.parentNode) return nodes;

  const current = [];
  for (let node = first; node; node = node.nextSibling) {
    current.push(node);
    if (node === last) return current;
  }
  return nodes;
}

/**
 * @param {Array<any>} segment
 * @param {ReconcilerOptions<any>} options
 * @param {Renderer<any>} renderer
 */
export function reconcile(segment, options, renderer) {
  const {
    onBeforeNodeRemove,
    retrieveOrSetItemKey,
    cacheFromLastRun,
    onBeforeNodesMove,
    nodeLookAhead,
    newCache,
    newList,
  } = options;
  // Removing Deleted Nodes:
  //
  // This pass is necessary to remove nodes in one go,
  // rather than bubbling them to the end of the list.
  //
  // e.g. Consider a scenario where a list changes from [A, B, C, D, E] to [B, C, D, E]
  // Ideal solution is a removeChild(A), but without this pass, what would happen is:
  //  [A, B, C, D, E] -> [B, A, C, D, E]
  //  [B, A, C, D, E] -> [B, C, A, D, E]
  //  [B, C, A, D, E] -> [B, C, D, A, E]
  //  [B, C, D, A, E] -> [B, C, D, E, A]
  // before removing A, result in a removal and reinsertion of several unchanged nodes.
  // An item can render a ShadowRoot; it takes its place as a marker. Items
  // written by the first render still hold the ShadowRoot itself.
  for (const cache of [cacheFromLastRun, newCache]) {
    for (const value of cache.values()) {
      if (value.nodes.some((node) => node instanceof ShadowRootFragment)) {
        value.nodes = value.nodes.map((node) => shadowSlotFor(node, renderer));
      }
    }
  }

  for (const [key, value] of cacheFromLastRun) {
    if (newCache.has(key)) continue;
    // There was a previous optimization to try and remove contiguous nodes
    // at once with range.deleteContents(), but it was not worth it.
    for (const node of currentItemNodes(value.nodes)) {
      onBeforeNodeRemove?.(node, value.index.get());
      node.remove();
      releaseShadowSlot(node);
    }
  }

  let lastInserted = segment[0];

  // Reordering and Inserting New Nodes:
  //
  // This pass ensures nodes are in the correct order and new nodes are inserted.
  // It compares each node's current position with the expected position after lastInserted,
  // moving nodes only when necessary to maintain the correct sequence.
  let i = 0;
  const batchAdd = renderer.host.document.createDocumentFragment();
  const batchAddLike = /** @type {*} */ (batchAdd);
  /** @type {ChildNode | null} */
  let batchTail = null;
  for (const item of newList) {
    const cached = newCache.get(retrieveOrSetItemKey(item, i));
    // @ts-ignore: Invariant: nodes is always defined.
    let { nodes } = cached;
    const isAlreadyInPosition = lastInserted.nextSibling === nodes[0];
    if (isAlreadyInPosition) {
      if (batchTail) {
        lastInserted.after(batchAddLike);
        batchTail = null;
      }
      lastInserted = nodes[nodes.length - 1];
      i++;
      continue;
    }

    // From here the item's nodes may move, so they must be the current ones.
    // @ts-ignore: Invariant: cached is always defined.
    nodes = cached.nodes = currentItemNodes(nodes);

    // This branch takes care of the case where one item moves
    // forward in the list, but until its correct position is reached, its nodes
    // block other nodes from being correctly positioned, leading to cascading moves.
    //
    // Example: A list goes from [A, B, C, D, E] to [B, C, D, E, A], the simplest
    // operation is to move A to the end of the list, but without this branch,
    // the loop would have to:
    // move B back, making [B, A, C, D, E]
    // move C back, making [B, C, A, D, E]
    // move D back, making [B, C, D, A, E]
    // move E back, making [B, C, D, E, A]
    const followingNode = lastInserted.nextSibling;
    if (followingNode) {
      const data = nodeLookAhead.get(followingNode);
      if (data) {
        const { itemKey, lastItemLastNode } = data;
        const hasViableMoveAnchor =
          lastItemLastNode?.parentNode &&
          lastItemLastNode.parentNode !== batchAdd &&
          lastItemLastNode.nextSibling !== followingNode &&
          lastItemLastNode !== nodes[0];
        if (hasViableMoveAnchor) {
          const blocking = newCache.get(itemKey);
          if (blocking) {
            const fullNodeSet = (blocking.nodes = currentItemNodes(
              blocking.nodes
            ));
            onBeforeNodesMove?.(fullNodeSet);
            lastItemLastNode.after(...fullNodeSet);
          }

          // recheck sequential correctness.
          const isAlreadyInPosition = lastInserted.nextSibling === nodes[0];
          if (isAlreadyInPosition) {
            if (batchTail) {
              lastInserted.after(batchAddLike);
              batchTail = null;
            }
            lastInserted = nodes[nodes.length - 1];
            i++;
            continue;
          }
        }
      }
    }

    const isNewItemInstance = !nodes[0]?.parentNode;
    if (isNewItemInstance) {
      batchAddLike.append(...nodes);
      batchTail =
        /** @type {ChildNode | undefined} */ (nodes[nodes.length - 1]) ??
        batchTail;
      i++;
      continue;
    }

    if (!batchTail) {
      onBeforeNodesMove?.(nodes);
      lastInserted.after(.../** @type {*} */ (nodes));
    } else {
      const newPtr = batchTail;
      lastInserted.after(batchAddLike);
      batchTail = null;
      onBeforeNodesMove?.(nodes);
      newPtr.after(.../** @type {*} */ (nodes));
    }
    lastInserted = nodes[nodes.length - 1] ?? lastInserted;
    i++;
  }

  if (batchTail) lastInserted.after(batchAddLike);

  if (shadowSlotsCreated) {
    const nodes = [];
    for (const value of newCache.values()) nodes.push(...value.nodes);
    syncShadowSlots(nodes, renderer);
  }
}

/**
 * @param {any} node
 * @param {string} key
 * @param {any} value
 * @param {(el: any, key: string, value: any) => void} [setEventListener]
 */
export function setProperty(node, key, value, setEventListener) {
  // Special Internal Key:
  // Links a VNode to the array that holds it.
  if (key === 'retend:collection') {
    // We assume the VNode implementation allows arbitrary property assignment
    // or we use a weakmap if we want to be stricter.
    // Since we are likely in VDOM mode if this is relevant:
    Reflect.set(node, '__retend_collection_ref', value);
    return node;
  }

  if (key === 'children') {
    return node;
  }
  const element = node;
  if (Cell.isCell(value)) {
    if (key === 'ref' && value instanceof SourceCell) {
      value.set(element);
      element.__ref = value;
      return node;
    }
    addCellListener(
      element,
      value,
      latestOnly((value) => setAttribute(element, key, value, setEventListener))
    );
  } else setAttribute(element, key, value, setEventListener);

  return node;
}

/**
 * @param {any} fragment
 * @param {Renderer<any>} renderer
 * @returns {any}
 */
export function createGroupHandle(fragment, renderer) {
  // @ts-expect-error
  const handle = createCommentPair(renderer);
  fragment.replaceChildren(handle[0], ...fragment.childNodes, handle[1]);
  return handle;
}

/**
 * Appends children to an element or group. A ShadowRoot takes its place as a
 * marker.
 *
 * @param {any} parentNode
 * @param {any} childNode
 * @param {Renderer<any>} renderer
 */
export function append(parentNode, childNode, renderer) {
  const children = [childNode]
    .flat()
    .filter(Boolean)
    .map((child) => shadowSlotFor(child, renderer));
  // A group is emptied into the parent, so its children are what lands there.
  const inserted = children.flatMap((child) =>
    renderer.isGroup(child) ? Array.from(child.childNodes) : child
  );
  parentNode.append(...children);
  syncShadowSlots(inserted, renderer);
  return parentNode;
}

/**
 * @param {any} segment
 * @param {any[]} newContent
 * @param {Renderer<any>} renderer
 */
export function write(segment, newContent, renderer) {
  const start = segment[0];
  const end = segment[1];
  // A ShadowRoot among the new content takes its place as a marker.
  const content = newContent.map((node) => shadowSlotFor(node, renderer));

  let nextNode = start.nextSibling;
  let index = 0;
  while (nextNode === content[index]) {
    nextNode = nextNode.nextSibling;
    index++;
  }
  if (nextNode === end && index === content.length) return;

  nextNode = start.nextSibling;
  while (nextNode && nextNode !== end) {
    nextNode.remove();
    releaseShadowSlot(nextNode);
    nextNode = start.nextSibling;
  }
  // A group among the content is emptied into the range, so its children
  // are what lands there.
  const inserted = content.flatMap((node) =>
    renderer.isGroup(node) ? Array.from(node.childNodes) : node
  );
  start.after(...content);
  syncShadowSlots(inserted, renderer);
}

/**
 * @param {string} text
 * @param {any} node
 */
export function updateText(text, node) {
  node.textContent = String(text);
  return node;
}

/**
 * @param {DOMRenderer} renderer
 */
export function writeStaticStyles(renderer) {
  writeStaticStyle(
    'dom-styles',
    ':where(retend-teleport) { display: contents }',
    renderer
  );
}

/**
 * What `<ShadowRoot>` renders. Wherever it is placed, among an element's
 * children directly or inside a fragment, `If`, `For` or a component, it
 * becomes a marker comment there (see `shadowSlotFor`), and its children
 * render into the shadow root of the element the marker sits in.
 */
export class ShadowRootFragment {
  /** @type {any} The marker that stands for this ShadowRoot, once placed. */
  marker = null;

  /** @param {any} props */
  constructor(props) {
    this.props = props ?? {};
    // The children render in the state the ShadowRoot was created in, so
    // they are cleaned up with it, however late they are rendered.
    this.state = { ...getState() };
  }
}

/**
 * A placed ShadowRoot. The marker stands for it among its parent's children.
 * Its children sit between `start` and `end`: in the shadow root of `host`
 * while the marker is a child of an element, otherwise in `holder`.
 *
 * @typedef {{ marker: any, start: any, end: any, holder: any, host: any }} ShadowSlot
 */

/** @type {WeakMap<object, ShadowSlot>} */
const shadowSlots = new WeakMap();
/** Lets apps that never use ShadowRoot skip looking for markers. */
let shadowSlotsCreated = false;

/**
 * Returns the marker for a ShadowRoot, creating it and rendering the
 * ShadowRoot's children the first time. Any other node is returned as is.
 *
 * @param {any} node
 * @param {Renderer<any>} renderer
 */
export function shadowSlotFor(node, renderer) {
  if (!(node instanceof ShadowRootFragment)) return node;
  if (node.marker) return node.marker;

  const { document } = renderer.host;
  const marker = document.createComment(SHADOW_MARKER);
  const holder = document.createDocumentFragment();
  const start = document.createComment(SHADOW_START);
  const end = document.createComment(SHADOW_END);
  holder.append(start);
  withState(node.state, () => linkNodes(holder, node.props.children, renderer));
  holder.append(end);
  registerShadowSlot({ marker, start, end, holder, host: null });
  node.marker = marker;
  return marker;
}

/** @param {ShadowSlot} slot */
export function registerShadowSlot(slot) {
  shadowSlots.set(slot.marker, slot);
  shadowSlotsCreated = true;
}

/**
 * @param {any} start
 * @param {any} end
 */
function rangeNodes(start, end) {
  const nodes = [];
  for (let node = start; node; node = node.nextSibling) {
    nodes.push(node);
    if (node === end) break;
  }
  return nodes;
}

/**
 * Puts the children of each ShadowRoot marker among `nodes` into the shadow
 * root of the element the marker now sits in, taking them out of one it
 * has left. A marker that is not yet under an element (still in a group)
 * waits until it is.
 *
 * @param {any[]} nodes
 * @param {Renderer<any>} renderer
 */
export function syncShadowSlots(nodes, renderer) {
  if (!shadowSlotsCreated) return;
  /** @type {Set<any>} */
  const hosts = new Set();
  for (const node of nodes) {
    const slot = shadowSlots.get(node);
    if (!slot) continue;
    const parent = node.parentNode;
    if (slot.host === parent) {
      // Moved among its siblings (a reordered `For`, say).
      if (parent) hosts.add(parent);
      continue;
    }
    if (slot.host) detachShadowSlot(slot);
    if (!parent) continue;
    const { HTMLElement, ShadowRoot } = /** @type {any} */ (renderer.host);
    if (parent instanceof HTMLElement) {
      attachShadowSlot(slot, parent);
      hosts.add(parent);
    } else if (
      parent.nodeType === ELEMENT_NODE ||
      (ShadowRoot && parent instanceof ShadowRoot)
    ) {
      console.error('ShadowRoot can only be children of HTML Elements.');
    }
  }
  for (const host of hosts) orderShadowSlots(host);
}

/**
 * Puts the children of an element's ShadowRoots in its shadow root in the
 * order of their markers among the element's children.
 *
 * @param {any} host
 */
function orderShadowSlots(host) {
  /** @type {ShadowSlot[]} */
  const slots = [];
  for (const node of host.childNodes) {
    const slot = shadowSlots.get(node);
    if (slot && slot.host === host) slots.push(slot);
  }
  if (slots.length < 2) return;

  // Already in order when the starts appear in the same order in the shadow
  // root.
  let next = 0;
  for (const node of host.shadowRoot.childNodes) {
    if (node === slots[next].start && ++next === slots.length) return;
  }
  for (let i = 1; i < slots.length; i++) {
    const nodes = rangeNodes(slots[i].start, slots[i].end);
    slots[i - 1].end.after(...nodes);
  }
}

/**
 * Takes a ShadowRoot's children out of its host's shadow root when its
 * marker has been removed.
 *
 * @param {any} node
 */
export function releaseShadowSlot(node) {
  if (!shadowSlotsCreated) return;
  const slot = shadowSlots.get(node);
  if (slot?.host) detachShadowSlot(slot);
}

/**
 * @param {ShadowSlot} slot
 * @param {any} host
 */
function attachShadowSlot(slot, host) {
  const shadowRoot = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  shadowRoot.append(...rangeNodes(slot.start, slot.end));
  slot.host = host;
}

/** @param {ShadowSlot} slot */
function detachShadowSlot(slot) {
  slot.holder.append(...rangeNodes(slot.start, slot.end));
  slot.host = null;
}
