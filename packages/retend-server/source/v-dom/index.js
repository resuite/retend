export class VNode extends EventTarget {
  /** @type {VNode | null} */
  parentNode = null;
  /** @type {VNode[]} */
  childNodes = [];
  __isVNode = true;
  /** @type {VDocument | null} document */
  ownerDocument = null;

  /** @param {VDocument | null} document */
  constructor(document) {
    super();
    this.ownerDocument = document;
  }

  static ELEMENT_NODE = 1;
  static ATTRIBUTE_NODE = 2;
  static TEXT_NODE = 3;
  static CDATA_SECTION_NODE = 4;
  static ENTITY_REFERENCE_NODE = 5;
  static ENTITY_NODE = 6;
  static PROCESSING_INSTRUCTION_NODE = 7;
  static COMMENT_NODE = 8;
  static DOCUMENT_NODE = 9;
  static DOCUMENT_TYPE_NODE = 10;
  static DOCUMENT_FRAGMENT_NODE = 11;
  static NOTATION_NODE = 12;

  get nodeType() {
    return 0;
  }

  /** @returns {string | null} */
  get tagName() {
    return null;
  }

  /** @returns {string | null} */
  get textContent() {
    const subClass = this.constructor.name;
    throw new Error(`textContent() is not implemented for ${subClass}`);
  }

  /** @returns {VNode | null} */
  get nextSibling() {
    return (
      this.parentNode?.childNodes[
        this.parentNode.childNodes.indexOf(this) + 1
      ] ?? null
    );
  }

  /**
   * The nodes to insert for `after()` and `before()`: a fragment gives its
   * children, a string a text node.
   *
   * @param {(string | VNode)[]} nodes
   * @returns {VNode[]}
   */
  #nodesToInsert(nodes) {
    const { ownerDocument } = this;
    const newNodes = [];
    for (const node of nodes) {
      if (node instanceof VDocumentFragment) {
        newNodes.push(...node.childNodes);
      } else if (node instanceof VNode) {
        newNodes.push(node);
      } else if (ownerDocument) {
        newNodes.push(ownerDocument.createTextNode(node));
      }
    }
    return newNodes;
  }

  /** @param {(string | VNode)[]} nodes */
  after(...nodes) {
    const parent = this.parentNode;
    if (!parent || !this.ownerDocument) return;
    const newNodes = this.#nodesToInsert(nodes);
    // As in the DOM, the nodes go before the first sibling after this one
    // that is not itself being moved, once they have all been taken out.
    let next = this.nextSibling;
    while (next && newNodes.includes(next)) next = next.nextSibling;
    for (const node of newNodes) node.remove();
    const index = next
      ? parent.childNodes.indexOf(next)
      : parent.childNodes.length;
    parent.childNodes.splice(index, 0, ...newNodes);
    for (const node of newNodes) node.parentNode = parent;
  }

  /** @param {(string | VNode)[]} nodes */
  before(...nodes) {
    const parent = this.parentNode;
    if (!parent || !this.ownerDocument) return;
    const newNodes = this.#nodesToInsert(nodes);
    // As in the DOM, the nodes go after the first sibling before this one
    // that is not itself being moved, once they have all been taken out.
    let index = parent.childNodes.indexOf(this) - 1;
    while (index >= 0 && newNodes.includes(parent.childNodes[index])) index--;
    const previous = index >= 0 ? parent.childNodes[index] : null;
    for (const node of newNodes) node.remove();
    const insertAt = previous ? parent.childNodes.indexOf(previous) + 1 : 0;
    parent.childNodes.splice(insertAt, 0, ...newNodes);
    for (const node of newNodes) node.parentNode = parent;
  }

  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.childNodes.indexOf(this);
    // A shadow root points at its host without being one of its children.
    if (index === -1) return;
    this.parentNode.childNodes.splice(index, 1);
    this.parentNode = null;
  }

  /** @param {(string | VNode)[]} nodes */
  replaceWith(...nodes) {
    if (!this.parentNode || !this.ownerDocument) return;

    const { ownerDocument, parentNode } = this;
    const newNodes = [];
    for (const node of nodes) {
      if (node instanceof VDocumentFragment) {
        newNodes.push(...node.childNodes);
      } else if (node instanceof VNode) {
        newNodes.push(node);
      } else {
        newNodes.push(ownerDocument.createTextNode(node));
      }
    }

    for (const node of newNodes) {
      if (node !== this) node.remove();
    }
    const index = parentNode.childNodes.indexOf(this);
    parentNode.childNodes.splice(index, 1, ...newNodes);
    for (const node of newNodes) {
      node.parentNode = parentNode;
    }
    if (!newNodes.includes(this)) this.parentNode = null;
  }

  /** @param {(string | VNode)[]} nodes */
  replaceChildren(...nodes) {
    if (!this.ownerDocument) return;

    const { ownerDocument } = this;
    const newNodes = nodes.flatMap((n) =>
      n instanceof VDocumentFragment
        ? n.childNodes
        : n instanceof VNode
          ? n
          : ownerDocument.createTextNode(n)
    );
    for (const node of newNodes) {
      node.remove();
    }
    for (const node of this.childNodes) {
      node.parentNode = null;
    }
    this.childNodes.splice(0, this.childNodes.length, ...newNodes);
    for (const node of newNodes) {
      node.parentNode = this;
    }
  }

  /** @param {(string | VNode)[]} children */
  append(...children) {
    if (!this.ownerDocument) return;

    for (const child of children) {
      if (child instanceof VNode) {
        child.remove();
      }

      if (child instanceof VDocumentFragment) {
        const nodes = [...child.childNodes];
        for (const childNode of nodes) {
          childNode.remove();
          childNode.parentNode = this;
          this.childNodes.push(childNode);
        }
      } else if (child instanceof VNode) {
        child.parentNode = this;
        this.childNodes.push(child);
      } else {
        const text = this.ownerDocument.createTextNode(child);
        text.parentNode = this;
        this.childNodes.push(text);
      }
    }
  }

  /**
   * @template R
   * @param {(node: VNode) => boolean} predicate
   * @returns {R | null}
   */
  findNode(predicate) {
    // @ts-ignore: The predicate function is generic.
    if (predicate(this)) return this;

    for (const child of this.childNodes) {
      const found = child.findNode(predicate);
      // @ts-ignore: The predicate function is generic.
      if (found) return found;
    }

    return null;
  }

  /**
   * @template R
   * @param {(node: VNode) => boolean} predicate
   * @returns {R[]}
   */
  findNodes(predicate) {
    const nodes = [];
    if (predicate(this)) nodes.push(this);

    for (const child of this.childNodes) {
      const found = child.findNodes(predicate);
      nodes.push(...found);
    }

    // @ts-ignore: The predicate function is generic.
    return nodes;
  }

  // NOTE: only supports id and tag selectors.
  /**
   * @param {string} selector
   * @returns {VElement | null}
   */
  querySelector(selector) {
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.findNode(
        (node) =>
          node !== this &&
          node instanceof VElement &&
          node.getAttribute('id') === id
      );
    }
    if (selector.startsWith("retend-teleport[data-teleport-id='")) {
      const id = selector.slice(34, -2);
      return this.findNode(
        (node) =>
          node !== this &&
          node instanceof VElement &&
          node.tagName === 'RETEND-TELEPORT' &&
          node.getAttribute('data-teleport-id') === id
      );
    }
    const selectorLower = selector.toLowerCase();
    return this.findNode(
      (node) => node !== this && node.tagName?.toLowerCase() === selectorLower
    );
  }

  // NOTE: only supports id and tag selectors.
  /**
   * @param {string} selector
   * @returns {VElement[]}
   */
  querySelectorAll(selector) {
    if (typeof selector !== 'string') return [];
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      return this.findNodes(
        (node) =>
          node !== this &&
          node instanceof VElement &&
          node.getAttribute('id') === id
      );
    }
    const selectorLower = selector.toLowerCase();
    return this.findNodes((node) => {
      return (
        node !== this &&
        node instanceof VElement &&
        node.tagName?.toLowerCase() === selectorLower
      );
    });
  }

  get isConnected() {
    if (!this.ownerDocument) return false;

    const { ownerDocument } = this;
    let parent = this.parentNode;
    while (parent) {
      if (parent === ownerDocument.documentElement) return true;
      parent = parent.parentNode;
    }
    return false;
  }
}

export class VText extends VNode {
  #textContent;
  /**
   * @param {string} text
   * @param {VDocument} document
   */
  constructor(text, document) {
    super(document);
    this.#textContent = text;
  }

  /** @override */
  get textContent() {
    return this.#textContent;
  }

  /** @override */
  set textContent(value) {
    this.#textContent = value;
  }

  /** @override */
  get tagName() {
    return '#text';
  }

  /** @override */
  get nodeType() {
    return 3;
  }
}

export class VDomTokenList {
  /** @param {VElement} element */
  constructor(element) {
    this.element = element;
  }

  /** @param {string[]} tokens */
  add(...tokens) {
    const className = this.element.getAttribute('class') ?? '';
    const classes = className.split(/\s+/).filter((c) => c.length > 0);
    // Each name appears once; empty names add nothing.
    for (const token of tokens) {
      if (token && !classes.includes(token)) classes.push(token);
    }
    this.element.setAttribute('class', classes.join(' '));
  }

  /** @param {string[]} tokens */
  remove(...tokens) {
    const className = this.element.getAttribute('class') ?? '';
    const newClassName = className
      .split(' ')
      .filter((c) => c.length > 0 && !tokens.includes(c))
      .join(' ');
    this.element.setAttribute('class', newClassName);
  }
}

/**
 * A valid attribute name, as the DOM defines it: at least one character, and
 * no ASCII whitespace, NULL, `/`, `=` or `>`.
 */
const INVALID_ATTRIBUTE_NAME_CHARACTERS = new Set([
  '\t',
  '\n',
  '\f',
  '\r',
  ' ',
  '\0',
  '/',
  '=',
  '>',
]);

/** @param {string} name */
function isValidAttributeName(name) {
  if (name.length === 0) return false;
  for (const character of name) {
    if (INVALID_ATTRIBUTE_NAME_CHARACTERS.has(character)) return false;
  }
  return true;
}

/**
 * The inline style of a virtual element, kept in its `style` attribute.
 * Supports the methods the renderer uses.
 */
export class VStyleDeclaration {
  /** @param {VElement} element */
  constructor(element) {
    this.element = element;
  }

  /** @returns {Map<string, string>} */
  #read() {
    const entries = new Map();
    for (const declaration of (this.element.getAttribute('style') ?? '').split(
      ';'
    )) {
      const colon = declaration.indexOf(':');
      if (colon === -1) continue;
      const name = declaration.slice(0, colon).trim();
      if (name) entries.set(name, declaration.slice(colon + 1).trim());
    }
    return entries;
  }

  /** @param {Map<string, string>} entries */
  #write(entries) {
    if (entries.size === 0) {
      this.element.removeAttribute('style');
      return;
    }
    const text = [...entries]
      .map(([name, value]) => `${name}: ${value}`)
      .join('; ');
    this.element.setAttribute('style', text);
  }

  /** @param {string} name */
  getPropertyValue(name) {
    return this.#read().get(name) ?? '';
  }

  /**
   * @param {string} name
   * @param {string | null} value
   */
  setProperty(name, value) {
    const entries = this.#read();
    if (value === null || value === '') entries.delete(name);
    else entries.set(name, String(value));
    this.#write(entries);
  }

  /** @param {string} name */
  removeProperty(name) {
    const entries = this.#read();
    const previous = entries.get(name) ?? '';
    entries.delete(name);
    this.#write(entries);
    return previous;
  }
}

export class VElement extends VNode {
  /** @type {Map<string, string>} */
  #attributes;
  /** @type {Map<string, any>} */
  #hiddenAttributes;
  /** @type {string} */
  #tag;
  /** @type {VShadowRoot | null} */
  #shadowRoot;

  /**
   * @param {string} tagName
   * @param {VDocument} document
   */
  constructor(tagName, document) {
    super(document);

    this.#shadowRoot = null;
    this.#tag = tagName;
    this.#attributes = new Map();
    this.#hiddenAttributes = new Map();
    this.classList = new VDomTokenList(this);
    this.style = new VStyleDeclaration(this);
    this.scrollLeft = 0;
    this.scrollTop = 0;
  }

  /** @override */
  get nodeType() {
    return 1;
  }

  get attributes() {
    return [...this.#attributes.entries()].map(([key, value]) => ({
      name: key,
      value,
    }));
  }

  get hiddenAttributes() {
    return this.#hiddenAttributes;
  }

  get innerHTML() {
    const markupChild = this.childNodes.find(
      (node) => node instanceof MarkupContainerNode
    );
    if (markupChild) return markupChild.html;
    return '';
  }

  /** @param {string} html */
  set innerHTML(html) {
    for (const node of this.childNodes) {
      node.parentNode = null;
    }
    if (!this.ownerDocument) {
      console.trace(
        'Tried to set innerHTML on a node without an ownerDocument'
      );
      return;
    }
    const markup = new MarkupContainerNode(html, this.ownerDocument);
    markup.parentNode = this;
    this.childNodes = [markup];
  }

  /** @param {string} name */
  getAttribute(name) {
    return this.#attributes.get(name) ?? null;
  }

  /**
   * @param {string} name
   *  @param {string} value
   */
  setAttribute(name, value) {
    // The same rule as the DOM: a name that would end the attribute or the
    // tag when written out is refused.
    if (!isValidAttributeName(name)) {
      throw new DOMException(
        `"${name}" is not a valid attribute name.`,
        'InvalidCharacterError'
      );
    }
    this.#attributes.set(name, value);
  }

  /** @param {string} name */
  removeAttribute(name) {
    this.#attributes.delete(name);
  }

  /**
   * @param {string} qualifiedName
   * @param {boolean} [force]
   */
  toggleAttribute(qualifiedName, force) {
    const shouldSetAttribute =
      (force !== undefined && force) ||
      (force === undefined && this.getAttribute(qualifiedName) === null);
    if (shouldSetAttribute) {
      this.setAttribute(qualifiedName, '');
    } else {
      this.removeAttribute(qualifiedName);
    }
  }

  /** @override */
  get tagName() {
    return this.#tag.toUpperCase();
  }

  /** @param {{ mode: string }} _options */
  attachShadow(_options) {
    if (!this.ownerDocument) {
      throw new Error(
        'Cannot attach shadow to a node without an ownerDocument'
      );
    }
    this.#shadowRoot = new VShadowRoot('open', this.ownerDocument);
    this.#shadowRoot.parentNode = this;
    return this.#shadowRoot;
  }

  /** @param {ScrollToOptions} options  */
  scrollTo(options) {
    options;
  }

  get shadowRoot() {
    return this.#shadowRoot;
  }
}

export class VDocumentFragment extends VNode {
  /**
   * @param {VNode[]} children
   * @param {VDocument} document
   */
  constructor(children, document) {
    super(document);
    this.childNodes = children;
  }

  /** @override */
  get nodeType() {
    return 11;
  }

  /** @override */
  get tagName() {
    return '#document-fragment';
  }
}

export class VShadowRoot extends VDocumentFragment {
  /**
   * @param {'open'} mode
   * @param {VDocument} document
   */
  constructor(mode, document) {
    super([], document);
    this.mode = mode;
  }

  /** @override */
  get tagName() {
    return '#shadow-root';
  }
}

export class VComment extends VNode {
  /**
   * @param {string} text
   * @param {VDocument} document
   */
  constructor(text, document) {
    super(document);
    this.text = text;
  }

  /** @override */
  get nodeType() {
    return 8;
  }

  /** @override */
  get textContent() {
    return this.text;
  }

  /** @override */
  get tagName() {
    return '#comment';
  }
}

export class MarkupContainerNode extends VNode {
  /**
   * @param {string} html
   * @param {VDocument} document
   */
  constructor(html, document) {
    super(document);
    this.html = html;
  }

  /** @override */
  get tagName() {
    return '#markup-container';
  }
}

export class VDocument extends VNode {
  constructor() {
    super(null);
    this.title = '';
    this.documentElement = this.createElement('html');
    this.head = this.createElement('head');
    this.body = this.createElement('body');
    this.documentElement.append(this.head, this.body);
    /** @type {Array<() => Promise<*>>} */
    this.teleportMounts = [];
  }

  /** @param {string} text */
  createComment(text) {
    return new VComment(text, this);
  }

  /** @param {string} tagName */
  createElement(tagName) {
    return new VElement(tagName, this);
  }

  /**
   * @override
   * @param {(node: VNode) => boolean} predicate
   */
  findNode(predicate) {
    return this.documentElement.findNode(predicate);
  }

  /**
   * @override
   * @param {(node: VNode) => boolean} predicate
   */
  findNodes(predicate) {
    return this.documentElement.findNodes(predicate);
  }

  // NOTE: only supports id and tag selectors.
  /**
   * Searches from the `<html>` element itself, which is part of the document.
   * @override
   * @param {string} selector
   */
  querySelector(selector) {
    const root = this.documentElement;
    return matchesSelector(root, selector)
      ? root
      : root.querySelector(selector);
  }

  // NOTE: only supports id and tag selectors.
  /**
   * @override
   * @param {string} selector
   */
  querySelectorAll(selector) {
    const root = this.documentElement;
    const found = root.querySelectorAll(selector);
    return matchesSelector(root, selector) ? [root, ...found] : found;
  }

  /**
   * @param {string} tagName
   * @param {string} _ns
   */
  createElementNS(_ns, tagName) {
    return new VElement(tagName, this);
  }

  /** @param {string} text */
  createTextNode(text) {
    return new VText(text, this);
  }

  /** @param {string} html */
  createMarkupNode(html) {
    return new MarkupContainerNode(html, this);
  }

  createDocumentFragment() {
    return new VDocumentFragment([], this);
  }

  /** @override */
  get tagName() {
    return '#document';
  }

  async mountAllTeleports() {
    const mounts = this.teleportMounts.splice(0);
    let resolved = 0;
    for (const mount of mounts) {
      if ((await mount()) === false) this.teleportMounts.push(mount);
      else resolved++;
    }
    return resolved;
  }
}

export class VWindow extends EventTarget {
  #timeouts = new Set();
  #intervals = new Set();

  constructor() {
    super();
    this.document = new VDocument();
    this.HTMLElement = VElement;
    this.Element = VElement;
    this.DocumentFragment = VDocumentFragment;
    this.Comment = VComment;
    this.Document = VDocument;
    this.ShadowRoot = VShadowRoot;
    this.Node = VNode;
    this.Text = VText;
    this.MarkupContainerNode = MarkupContainerNode;
    this.sessionStorage = new VStorage();
    this.localStorage = new VStorage();
    this.scrollX = 0;
    this.scrollY = 0;
    this.innerWidth = 0;
    this.innerHeight = 0;
  }

  /**
   *
   * @param {() => void} callback
   * @param {number} delay
   * @param  {...any} args
   * @returns {number}
   */
  setTimeout(callback, delay, ...args) {
    const timeout = setTimeout(callback, delay, ...args);
    this.#timeouts.add(timeout);
    return timeout;
  }

  /**
   *
   * @param {() => void} callback
   * @param {number} delay
   * @param  {...any} args
   * @returns {number}
   */
  setInterval(callback, delay, ...args) {
    const interval = setInterval(callback, delay, ...args);
    this.#intervals.add(interval);
    return interval;
  }

  /**
   * @param {ReturnType<typeof setTimeout>} timeout
   */
  clearTimeout(timeout) {
    this.#timeouts.delete(timeout);
    clearTimeout(timeout);
  }

  /**
   * @param {ReturnType<typeof setInterval>} interval
   */
  clearInterval(interval) {
    this.#intervals.delete(interval);
    clearInterval(interval);
  }

  /** @param {ScrollToOptions} options  */
  scrollTo(options) {
    options;
  }

  close() {
    for (const timeout of this.#timeouts) {
      clearTimeout(timeout);
    }
    for (const interval of this.#intervals) {
      clearInterval(interval);
    }
    this.#timeouts.clear();
    this.#intervals.clear();
  }
}

/** @implements {Storage} */
export class VStorage {
  #values = new Map();

  get length() {
    return this.#values.size;
  }

  /** @type {Storage['key']} */
  key(index) {
    return [...this.#values.keys()][index] ?? null;
  }

  /** @type {Storage['setItem']} */
  setItem(key, value) {
    this.#values.set(key, value);
  }

  /** @type {Storage['getItem']} */
  getItem(key) {
    return this.#values.get(key) ?? null;
  }

  clear() {
    this.#values.clear();
  }

  /** @type {Storage['removeItem']} */
  removeItem(key) {
    this.#values.delete(key);
  }
}

/**
 * Whether an element matches a selector, by the same id and tag rules as
 * `querySelector`.
 *
 * @param {VElement} element
 * @param {string} selector
 */
function matchesSelector(element, selector) {
  if (typeof selector !== 'string') return false;
  if (selector.startsWith('#')) {
    return element.getAttribute('id') === selector.slice(1);
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

/**
 * Identifies virtual nodes in any environment.
 * Useful for conditional logic that needs to handle both real and virtual DOM nodes.
 * @param {any} node - Node to check
 * @returns {node is VNode}
 */
export function isVNode(node) {
  return (
    typeof node === 'object' &&
    node !== null &&
    '__isVNode' in node &&
    Boolean(node.__isVNode)
  );
}

export * from './renderer.js';
