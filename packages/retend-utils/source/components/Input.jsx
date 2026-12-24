/** @import { SourceCell } from 'retend' */
/** @import { JSX } from 'retend/jsx-runtime' */

import { Cell, onConnected } from 'retend';

/**
 * A reactive input component with two-way data binding support for various HTML input types.
 *
 * @template {JSX.InputTypeHTMLAttribute} T - The input type (extends JSX.InputTypeHTMLAttribute)
 * @param {InputProps<T>} props
 *
 *
 * @example
 * // Text input
 * const text = Cell.source('initial value');
 * <Input type="text" model={text} />
 *
 * @example
 * // Checkbox
 * const checked = Cell.source(false);
 * <Input type="checkbox" model={checked} />
 *
 * @example
 * // File input
 * const files = Cell.source<File[]>([]);
 * <Input type="file" model={files} multiple />
 */
export function Input(props) {
  const { model, ref = Cell.source(null), ...rest } = props;
  // It is derived to prevent explicit binding to the
  // source model, which could have led to memory
  // leaks.
  const derivedModel = Cell.derived(() => {
    return model?.get();
  });

  // From model to input. Every value is written, including "", 0 and
  // false; a value the field already shows is left alone, so typing is not
  // interrupted.
  derivedModel.listen((value) => {
    const input = ref.get();
    if (!input) return;
    writeValueToInput(input, value);
  });

  onConnected(ref, (input) => {
    // The model's value wins, unless it has none yet; then it takes the
    // field's own value.
    if (model) {
      const modelValue = model.get();
      if (modelValue === undefined || modelValue === null) {
        model.set(getValueFromInput(input));
      } else {
        writeValueToInput(input, modelValue);
      }
    }

    /** @param {Event} event */
    const inputToModelBinding = (event) => {
      const input = /** @type {HTMLInputElement} */ (event.currentTarget);
      const value = /** @type {JSX.InputTypeToValueMap[T]} */ (
        getValueFromInput(input)
      );
      if (model) {
        model.set(value);
      }
    };

    input.addEventListener('input', inputToModelBinding);

    return () => {
      input.removeEventListener('input', inputToModelBinding);
    };
  });

  return <input {...rest} ref={ref} />;
}

/**
 * @typedef {JSX.IntrinsicElements['input']} IntrinsicInputProps
 */

/**
 * @template {JSX.InputTypeHTMLAttribute} T - The input type (extends JSX.InputTypeHTMLAttribute)
 *
 * @typedef InputAdditionalProps
 * @property {T} type - The HTML input type
 *
 * @property {SourceCell<HTMLInputElement | null>} [ref]
 * Optional reference to the input element
 *
 * @property {SourceCell<JSX.InputTypeToValueMap[T]>} [model] -
 * Reactive model for two-way data binding
 * The value type depends on the input type:
 * - checkbox/radio: boolean
 * - file: File[]
 * - number/range: number
 * - date/datetime-local: Date
 *
 * All other input types accept string values.
 *
 * @property {T} [type]
 * The HTML input type
 */

/**
 * @template {JSX.InputTypeHTMLAttribute} T - The input type (extends JSX.InputTypeHTMLAttribute)
 * @typedef {Omit<IntrinsicInputProps, 'type' | 'ref'> & InputAdditionalProps<T>} InputProps
 */

/**
 * Extracts the appropriate value from an input element based on its type.
 * An empty number field gives `NaN`, and an empty date field an invalid
 * `Date`.
 *
 * @template {JSX.InputTypeHTMLAttribute} T - The input type (extends JSX.InputTypeHTMLAttribute)
 * @param {HTMLInputElement} element - The input element
 * @returns {JSX.InputTypeToValueMap[T]} The extracted value
 *
 * @private
 */
function getValueFromInput(element) {
  /**
   * @typedef {JSX.InputTypeToValueMap[T]} Value
   */

  const { type, value } = element;

  switch (/** @type {T} **/ (type)) {
    case 'checkbox':
    case 'radio':
      return /** @type {Value} */ (element.checked);
    case 'file':
      return /** @type {Value} */ (Array.from(element.files ?? []));
    case 'number':
    case 'range':
      return /** @type {Value} */ (value === '' ? NaN : Number(value));
    case 'date':
    case 'datetime-local':
      return /** @type {Value} */ (new Date(value));
    default:
      return /** @type {Value} */ (value);
  }
}

/**
 * Shows a model value in an input element, in the form its type expects.
 *
 * @param {HTMLInputElement} input
 * @param {unknown} value
 *
 * @private
 */
function writeValueToInput(input, value) {
  if (isShownByInput(input, value)) return;
  switch (input.type) {
    case 'checkbox':
    case 'radio':
      input.checked = Boolean(value);
      return;
    case 'file': {
      const dataTransfer = new DataTransfer();
      for (const file of /** @type {File[]} */ (value ?? [])) {
        dataTransfer.items.add(file);
      }
      input.files = dataTransfer.files;
      return;
    }
    case 'number':
    case 'range':
      input.value =
        typeof value === 'number' && Number.isNaN(value)
          ? ''
          : String(value ?? '');
      return;
    case 'date':
    case 'datetime-local':
      input.value = value instanceof Date ? formatDate(input.type, value) : '';
      return;
    default:
      input.value = String(value ?? '');
  }
}

/**
 * Whether the input already shows the value, so writing it would only move
 * the caret or drop what is being typed (such as "1." in a number field).
 *
 * @param {HTMLInputElement} input
 * @param {unknown} value
 */
function isShownByInput(input, value) {
  const current = getValueFromInput(input);
  if (current instanceof Date && value instanceof Date) {
    const a = current.getTime();
    const b = value.getTime();
    return a === b || (Number.isNaN(a) && Number.isNaN(b));
  }
  if (Array.isArray(current) && Array.isArray(value)) {
    return (
      current.length === value.length &&
      current.every((file, index) => file === value[index])
    );
  }
  return Object.is(current, value);
}

/**
 * Formats a date the way a date or datetime-local input reads it. Dates are
 * read as UTC midnight and date-times as local time, so they are written back
 * the same way. An invalid date clears the field.
 *
 * @param {string} type
 * @param {Date} date
 */
function formatDate(type, date) {
  if (Number.isNaN(date.getTime())) return '';
  if (type === 'date') return date.toISOString().slice(0, 10);
  /** @param {number} n @param {number} [length] */
  const pad = (n, length = 2) => String(n).padStart(length, '0');
  let text =
    `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date.getSeconds() || date.getMilliseconds()) {
    text += `:${pad(date.getSeconds())}`;
    if (date.getMilliseconds()) text += `.${pad(date.getMilliseconds(), 3)}`;
  }
  return text;
}
