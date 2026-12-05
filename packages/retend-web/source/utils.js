/** @import { JsxElement } from './dom-renderer.js'; */
import { AsyncCell, Cell, useAwait } from 'retend';

/** @import { DOMRenderer } from './dom-renderer.js'; */

/** @typedef {Comment & { __commentRangeSymbol?: symbol }} ConnectedComment */

/**
 * @typedef {((this: Node, event: Event) => void) & {
 *  __getInnerFunction?: () => (WrapperFn | (() => void) | undefined)
 *  }} WrapperFn
 */

/**
 * @typedef HiddenElementProperties
 * @property {Map<string, (event: Event) => void>} __eventListenerList
 * List of event listeners set as attributes on the element.
 * @property {Map<string, WrapperFn>} __modifiedListenerList
 * List of cell callbacks sets on the element.
 * @property {boolean} __createdByJsx
 * Whether or not the element was created using JSX syntax.
 * @property {string | boolean | number | undefined} __key
 * Unique key for the element.
 * @property {Cell<unknown> | undefined} __ref
 * Cellular reference pointing to the element.
 */

/**
 * Creates a pair of connected comment nodes that can be used to represent a range.
 * @param {DOMRenderer} renderer
 * @returns {[ConnectedComment, ConnectedComment]} A pair of connected comment nodes with a shared symbol.
 */
export function createCommentPair(renderer) {
  const symbol = Symbol();
  const rangeStart = renderer.host.document.createComment('retend:range-start');
  const rangeEnd = renderer.host.document.createComment('retend:range-end');
  Reflect.set(rangeStart, '__commentRangeSymbol', symbol);
  Reflect.set(rangeEnd, '__commentRangeSymbol', symbol);

  return [rangeStart, rangeEnd];
}

/**
 *
 * @param {Node} start
 * @param {Node} end
 */
export function isMatchingCommentPair(start, end) {
  return (
    Reflect.get(start, '__commentRangeSymbol') ===
    Reflect.get(end, '__commentRangeSymbol')
  );
}

/**
 * Consolidates an array of nodes into a single Node or DocumentFragment.
 *
 * If the array contains only one node, that node is returned directly.
 * If the array contains multiple nodes, they are appended to a DocumentFragment,
 * which is then returned.
 *
 * @param {(Node)[]} nodes - The array of nodes to consolidate.
 * @param {DOMRenderer} renderer - The renderer instance.
 */
export function consolidateNodes(nodes, renderer) {
  if (nodes.length === 1) return nodes[0];

  const fragment = renderer.host.document.createDocumentFragment();
  fragment.append(...nodes);
  return fragment;
}

/**
 * @param {string} id
 * @param {string} contents
 * @param {{ staticStyleIds: Set<string>, host: Window }} renderer
 */
export function writeStaticStyle(id, contents, renderer) {
  const { head } = renderer.host.document;
  const formatted = `retend:static-style-ids:${id}`;
  if (renderer.host.document.querySelector(`#${id}`)) {
    renderer.staticStyleIds.add(formatted);
    return;
  }
  if (renderer.staticStyleIds.has(formatted)) return;

  const newStyle = renderer.host.document.createElement('style');
  newStyle.setAttribute('id', id);
  newStyle.innerHTML = contents;
  head.append(newStyle);
  renderer.staticStyleIds.add(formatted);
}

export const camelCasedAttributes = new Set([
  // SVG attributes
  'attributeName',
  'attributeType',
  'baseFrequency',
  'baseProfile',
  'calcMode',
  'clipPathUnits',
  'diffuseConstant',
  'edgeMode',
  'filterUnits',
  'glyphRef',
  'gradientTransform',
  'gradientUnits',
  'kernelMatrix',
  'kernelUnitLength',
  'keyPoints',
  'keySplines',
  'keyTimes',
  'lengthAdjust',
  'limitingConeAngle',
  'markerHeight',
  'markerUnits',
  'markerWidth',
  'maskContentUnits',
  'maskUnits',
  'numOctaves',
  'pathLength',
  'patternContentUnits',
  'patternTransform',
  'patternUnits',
  'pointsAtX',
  'pointsAtY',
  'pointsAtZ',
  'preserveAlpha',
  'preserveAspectRatio',
  'primitiveUnits',
  'refX',
  'refY',
  'repeatCount',
  'repeatDur',
  'requiredExtensions',
  'requiredFeatures',
  'specularConstant',
  'specularExponent',
  'spreadMethod',
  'startOffset',
  'stdDeviation',
  'stitchTiles',
  'surfaceScale',
  'systemLanguage',
  'tableValues',
  'targetX',
  'targetY',
  'textLength',
  'viewBox',
  'viewTarget',
  'xChannelSelector',
  'yChannelSelector',
  'zoomAndPan',

  // MathML attributes
  'columnAlign',
  'columnLines',
  'columnSpacing',
  'displayStyle',
  'equalColumns',
  'equalRows',
  'frameSpacing',
  'labelSpacing',
  'longdivStyle',
  'maxSize',
  'minSize',
  'movablelimits',
  'rowAlign',
  'rowLines',
  'rowSpacing',
  'scriptLevel',
  'scriptMinSize',
  'scriptSizemultiplier',
  'stackAlign',
  'useHeight',

  // HTML attributes (there are no natively camel cased HTML attributes,
  // but including this comment for completeness)
]);

/**
 * HTML props written in camel case whose attribute is the same name in lower
 * case, not hyphenated (`readOnly` is `readonly`, not `read-only`).
 */
const lowerCasedHTMLAttributes = new Set([
  'accessKey',
  'allowFullScreen',
  'charSet',
  'colSpan',
  'contextMenu',
  'crossOrigin',
  'dateTime',
  'encType',
  'hrefLang',
  'isMap',
  'itemProp',
  'itemRef',
  'itemScope',
  'itemType',
  'noValidate',
  'radioGroup',
  'readOnly',
  'referrerPolicy',
  'rowSpan',
  'srcLang',
  'srcSet',
  'useMap',
]);

/**
 * @template T
 * @template [This=Node]
 * @template [R=void]
 * @typedef {((this: This, argument: T) => R)} ReactiveCellFunction
 */

/**
 * @template T
 * @template This
 * @param {This} element
 * @param {Cell<T>} cell
 * @param {ReactiveCellFunction<T, This>} callback
 * @param {boolean} [runImmediately]
 */
export function addCellListener(
  element,
  cell,
  callback,
  runImmediately = true
) {
  const boundCallback = callback.bind(element);
  if (runImmediately) {
    cell.runAndListen(boundCallback);
  } else {
    cell.listen(boundCallback);
  }
}

/**
 * Converts an object of styles to a CSS stylesheet string.
 *
 * @param {Partial<CSSStyleDeclaration>} styles - An object where the keys are CSS property names and the values are CSS property values.
 * @param {boolean} [useHost] - Whether to include the `:host` selector in the stylesheet.
 * @param {any} [element] The target element, if any.
 * @returns {string} A CSS stylesheet string that can be applied as a style to an HTML element.
 */
export function convertObjectToCssStylesheet(styles, useHost, element) {
  return `${useHost ? ':host{' : ''}${Object.entries(styles)
    .map(([key, value]) => {
      const styleKey = normalizeStyleKey(key);
      if (Cell.isCell(/** @type any */ (value)) && element) {
        if (value instanceof AsyncCell) useAwait()?.waitUntil(value);
        /**
         * @this HTMLElement
         * @param {string | Promise<any>} newValue
         */
        function applyStyle(newValue) {
          if (newValue instanceof Promise) {
            newValue.then((resolvedValue) => {
              applyStyle.bind(this)(resolvedValue);
            });
          } else if (!isSomewhatFalsy(newValue)) {
            // optional because the style property does not exist in the vDOM.
            this.style?.setProperty(styleKey, newValue);
          } else this.style?.removeProperty(styleKey);
        }
        addCellListener(element, value, applyStyle, false);
        const raw = value.peek();
        if (raw instanceof Promise) {
          raw.then((resolvedValue) => applyStyle.bind(element)(resolvedValue));
          const currentValue = element.style?.getPropertyValue(styleKey);
          return currentValue ? `${styleKey}: ${currentValue}` : '';
        } else if (isSomewhatFalsy(value)) return '';
        return `${styleKey}: ${raw}`;
      }
      if (isSomewhatFalsy(value)) return '';
      return `${styleKey}: ${value}`;
    })
    .join('; ')}${useHost ? '}' : ''}`;
}

/**
 * @param {string} key
 * @returns {string}
 */
function normalizeStyleKey(key) {
  return key.startsWith('--') ? key : toKebabCase(key);
}

/**
 * Converts a string to kebab-case.
 * @param {string} str - The input string to convert.
 * @returns {string} The input string converted to kebab-case.
 */
export function toKebabCase(str) {
  return str
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}

/**
 * Checks if the given value is not an object.
 *
 * @param {any} value - The value to check.
 * @returns {boolean} `true` if the value is not an object, `false` otherwise.
 */
export function isNotObject(value) {
  return (
    !value.toString || !/function|object/.test(typeof value) || value === null
  );
}

/**
 * Checks if a value is somewhat falsy.
 * @param {any} value
 * @returns {value is undefined | null | false}
 */
export function isSomewhatFalsy(value) {
  return value === undefined || value === null || value === false;
}

export const listenerModifiers = ['self', 'prevent', 'once', 'passive', 'stop'];

/**
 * Splits a class value into class names: a string on any whitespace, an array
 * item by item. Empty names, and values that are not strings (`false`,
 * `null`), give none.
 *
 * @param {unknown} value
 * @returns {string[]}
 */
function toClassNames(value) {
  if (typeof value === 'string') return value.split(/\s+/).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap(toClassNames);
  return [];
}

/**
 * Normalizes a JSX class attribute value to a string.
 *
 * Handles various input types for class values, including strings, arrays, objects, and cells.
 *
 * @param {string | string[] | Promise<string | string[]> | Cell<string | string[] | Promise<string | string[]>> | Record<string, boolean | Cell<boolean | Promise<boolean>>> | undefined} val - The class value to normalize.
 * @param {JsxElement} [element] The target element with the class.
 * @returns {string} The normalized class value as a string.
 */
export function normalizeClassValue(val, element) {
  if (typeof val === 'string') {
    return val;
  }

  if (Array.isArray(val)) {
    let result = '';
    for (const value of val) {
      const normalized = normalizeClassValue(value, element);
      if (normalized) {
        if (result) result += ' ';
        result += normalized;
      }
    }
    return result;
  }

  if (Cell.isCell(val) && element) {
    if (val instanceof AsyncCell) useAwait()?.waitUntil(val);
    /** @type {string[]} */
    let currentClasses = [];
    /**
     *
     * @param {unknown} newValue
     * @param {Element} element
     */
    const setClasses = (newValue, element) => {
      const classes = toClassNames(newValue);
      element.classList.remove(...currentClasses);
      element.classList.add(...classes);
      currentClasses = classes;
    };
    /**
     * @this Element
     * @param {string | Promise<string | string[]> | string[]} newValue
     */
    function applyValue(newValue) {
      if (newValue instanceof Promise) {
        newValue.then((newValue) => setClasses(newValue, this));
        return;
      }
      setClasses(newValue, this);
    }

    addCellListener(element, val, applyValue, false);
    const value = val.get();
    if (value instanceof Promise) {
      value.then((resolvedValue) => {
        const token = normalizeClassValue(resolvedValue, element);
        applyValue.bind(element)(token);
      });
      return '';
    }
    const token = normalizeClassValue(value, element);
    currentClasses = toClassNames(token);
    return token;
  }

  if (typeof val === 'object' && val !== null && element) {
    let result = '';
    for (const [key, value] of Object.entries(val)) {
      if (!Cell.isCell(value)) {
        if (value) {
          if (result) result += ' ';
          result += key;
        }
        continue;
      }

      /**
       * @this {Element}
       * @param {any} newVal
       */
      function applyValue(newVal) {
        if (newVal instanceof Promise) {
          newVal.then((newValue) => applyValue.call(this, newValue));
          return;
        }
        if (newVal) this.classList.add(...toClassNames(key));
        else this.classList.remove(...toClassNames(key));
      }

      addCellListener(element, value, applyValue, false);
      const currentValue = value.get();
      if (currentValue instanceof Promise) {
        currentValue.then((newValue) => applyValue.bind(element)(newValue));
        continue;
      }
      if (currentValue) {
        if (result) result += ' ';
        result += key;
      }
    }
    return result;
  }

  return '';
}

/**
 * Sets an event Listener on an element.
 * @param {Element} el - The element to set the attribute on.
 * @param {string} key - The name of the attribute.
 * @param {any} value - The value of the attribute.
 */
function setDOMEventListener(el, key, value) {
  const createdByJsx = true;
  const element = /** @type {JsxElement} */ (el);

  if (createdByJsx && key[2].toLowerCase() === key[2]) {
    return;
  }
  const rawEventName = /** @type {keyof ElementEventMap} */ (
    key.slice(2).toLowerCase()
  );
  const [eventName, ...modifiers] = rawEventName.split('--');
  for (const modifier of modifiers) {
    if (!listenerModifiers.includes(modifier)) {
      console.warn(`Unknown event listener modifier: ${modifier}`);
    }
  }

  if (!element.__eventListenerList) {
    element.__eventListenerList = new Map();
  }
  if (!element.__modifiedListenerList) {
    element.__modifiedListenerList = new Map();
  }

  // remove stale listeners
  if (!modifiers.length) {
    element.removeEventListener(eventName, value);
    const oldValue = element.__eventListenerList.get(eventName);
    if (oldValue !== undefined && oldValue !== value) {
      element.removeEventListener(eventName, oldValue);
      element.__eventListenerList.delete(eventName);
    }

    if (typeof value === 'function') {
      element.addEventListener(eventName, value);
      element.__eventListenerList.set(eventName, value);
      return;
    }
  } else {
    // The listener added to the element is a wrapper around the handler, so
    // that wrapper is what has to be removed.
    const oldListener = element.__modifiedListenerList.get(rawEventName);
    if (oldListener !== undefined) {
      if (oldListener.__getInnerFunction?.() === value) return;
      element.removeEventListener(eventName, oldListener);
      element.__modifiedListenerList.delete(rawEventName);
    }

    if (typeof value === 'function') {
      /** @type {WrapperFn} */
      let wrapper = function (event) {
        return value.call(this, event);
      };

      /** @type {Record<string, unknown>} */
      const options = {};
      for (const modifier of modifiers) {
        const inner = wrapper;
        if (modifier === 'self') {
          wrapper = function (event) {
            if (event.target !== event.currentTarget) return;
            return inner.call(this, event);
          };
        } else if (modifier === 'prevent') {
          wrapper = function (event) {
            event.preventDefault();
            return inner.call(this, event);
          };
        } else if (modifier === 'once') {
          options.once = true;
          wrapper = function (event) {
            // The browser removes a `once` listener after it runs.
            if (
              element.__modifiedListenerList?.get(rawEventName) === listener
            ) {
              element.__modifiedListenerList.delete(rawEventName);
            }
            return inner.call(this, event);
          };
        } else if (modifier === 'stop') {
          wrapper = function (event) {
            event.stopPropagation();
            return inner.call(this, event);
          };
        } else if (modifier === 'passive') {
          options.passive = true;
        }
      }

      const listener = wrapper;
      listener.__getInnerFunction = () => value;
      element.addEventListener(eventName, listener, options);
      element.__modifiedListenerList.set(rawEventName, listener);
    }
  }
}

/**
 * Sets an attribute on an element.
 * @param {Element} el - The element to set the attribute on.
 * @param {string} key - The name of the attribute.
 * @param {any} value - The value of the attribute.
 * @param {(el: Element, key: string, value: any) => void} [setEventListener=setDOMEventListener]
 */
export function setAttribute(
  el,
  key,
  value,
  setEventListener = setDOMEventListener
) {
  const element = /** @type {JsxElement} */ (el);

  // store element event listeners.
  if (key.startsWith('on') && key.length > 2) {
    setEventListener(el, key, value);
    return;
  }

  if (key === 'children') {
    return;
  }

  if (key.startsWith('aria')) {
    let ariaKey;
    if (key.startsWith('aria-')) {
      ariaKey = key.toLowerCase();
    } else {
      ariaKey = `aria-${key.slice(4).toLowerCase()}`;
    }

    if (isSomewhatFalsy(value)) {
      element.removeAttribute(ariaKey);
    } else {
      element.setAttribute(ariaKey, value);
    }
    return;
  }

  if (
    key.startsWith('form') ||
    key.startsWith('popover') ||
    key.startsWith('auto') ||
    key === 'tabIndex'
  ) {
    const attrKey = key.toLowerCase();

    if (isSomewhatFalsy(value)) {
      element.removeAttribute(attrKey);
    } else {
      element.setAttribute(attrKey, value);
    }

    return;
  }

  if (
    key === 'dangerouslySetInnerHTML' &&
    typeof value === 'object' &&
    value !== null &&
    '__html' in value
  ) {
    const html = value.__html;
    if (Cell.isCell(html)) {
      if (html instanceof AsyncCell) useAwait()?.waitUntil(html);
      /**
       * @this {Element}
       * @param {string | Promise<string>} newValue
       */
      function applyInnerHTML(newValue) {
        if (newValue instanceof Promise) {
          newValue.then((resolved) => applyInnerHTML.bind(this)(resolved));
        } else if (this.innerHTML !== newValue) {
          this.innerHTML = newValue;
        }
      }
      addCellListener(element, html, applyInnerHTML);
    } else if (typeof html === 'string' && element.innerHTML !== html) {
      element.innerHTML = html;
    }
    return;
  }

  if (key === 'style' && typeof value === 'object' && value !== null) {
    element.setAttribute(
      'style',
      convertObjectToCssStylesheet(value, false, element)
    );
    return;
  }

  if (key === 'key') {
    element.__key = value;
    return;
  }

  if (camelCasedAttributes.has(key)) {
    if (isSomewhatFalsy(value)) {
      element.removeAttribute(key);
    } else {
      element.setAttribute(key, value);
    }
    return;
  }

  const attributeName = lowerCasedHTMLAttributes.has(key)
    ? key.toLowerCase()
    : key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

  if (attributeName === 'class-name' || attributeName === 'class') {
    const normalizedClass = normalizeClassValue(value, element);
    if (normalizedClass) {
      element.setAttribute('class', normalizedClass);
    } else {
      element.removeAttribute('class');
    }
    return;
  }

  if (isSomewhatFalsy(value)) {
    element.removeAttribute(attributeName);
  } else {
    element.setAttribute(attributeName, value);
  }

  // Once the user edits a field, its attribute no longer sets what it shows;
  // the property does. The attribute is still set above, for server output.
  if (key === 'value' && 'value' in element) {
    const nextValue = isSomewhatFalsy(value) ? '' : String(value);
    // Writing the same value again would move the caret to the end.
    if (element.value !== nextValue) element.value = nextValue;
    // A select can only take a value its options have; it is applied again
    // once they are added.
    if (element.localName === 'select') {
      /** @type {any} */ (element).__selectValue = nextValue;
    }
  } else if (key === 'checked' && 'checked' in element) {
    element.checked = !isSomewhatFalsy(value);
  }
}

/**
 * Applies the `value` a select was given once its options are in place.
 * @param {any} element
 */
export function restoreSelectValue(element) {
  const select =
    element?.localName === 'optgroup' ? element.parentNode : element;
  if (
    select?.localName === 'select' &&
    select.__selectValue !== undefined &&
    select.value !== select.__selectValue
  ) {
    select.value = select.__selectValue;
  }
}
