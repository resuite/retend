/** @import { SourceCell } from 'retend' */

import { Cell, getActiveRenderer } from 'retend';

import { createSharedHook } from '../internal/create-shared-hook.js';

const LOCAL_STORAGE_CACHE_KEY = Symbol('hooks:useLocalStorage:cache');
const SESSION_STORAGE_CACHE_KEY = Symbol('hooks:useSessionStorage:cache');

/**
 * Represents primitive JSON values.
 * @typedef {string | number | boolean | null} JSONPrimitive
 */

/**
 * Represents a JSON object (values must be JSONSerializable).
 * Note: This still relies on the final JSONSerializable type.
 * @typedef {{ [key: string]: JSONSerializable }} JSONObject
 */

/**
 * Represents a JSON array (elements must be JSONSerializable).
 * Note: This still relies on the final JSONSerializable type.
 * @typedef {JSONSerializable[]} JSONArray
 */

/**
 * Represents a value that can be safely converted to and from JSON.
 * Uses intermediate types in an attempt to break the direct circularity.
 * @typedef {JSONPrimitive | JSONArray | JSONObject} JSONSerializable
 */
/**
 * Creates a reactive cell synchronized with localStorage.
 * @type {<U extends JSONSerializable>(key: string, initialValue: U) => SourceCell<U>}
 *
 * @remarks
 * - Values are stored as JSON strings. Ensure data is JSON-serializable.
 * - In non-browser environments (like SSR), returns a non-persistent cell initialized with `initialValue`.
 *
 * @example
 * ```tsx
 * import { useLocalStorage } from 'retend-utils/hooks';
 *
 * const theme = useLocalStorage('theme', 'light');
 *
 * console.log(theme.get()); // 'light' or stored value
 * theme.set('dark'); // Updates localStorage
 * ```
 */
export const useLocalStorage = createStorageOptions(
  LOCAL_STORAGE_CACHE_KEY,
  'localStorage'
);

/**
 * Creates a reactive cell synchronized with sessionStorage.
 * @type {<U extends JSONSerializable>(key: string, initialValue: U) => SourceCell<U>}
 *
 * @remarks
 * - Values are stored as JSON strings. Ensure data is JSON-serializable.
 * - Data persists only for the browser session.
 * - In non-browser environments (like SSR), returns a non-persistent cell initialized with `initialValue`.
 *
 * @example
 * ```tsx
 * import { useSessionStorage } from 'retend-utils/hooks';
 *
 * const temporaryToken = useSessionStorage('sessionToken', null);
 *
 * if (!temporaryToken.get()) {
 *   // Fetch and set token
 *   temporaryToken.set(await fetchToken());
 * }
 * ```
 */
export const useSessionStorage = createStorageOptions(
  SESSION_STORAGE_CACHE_KEY,
  'sessionStorage'
);

const PARSE_FAILED = Symbol('parse failed');

/**
 * Parses a stored JSON string, or returns `PARSE_FAILED` if it cannot be read.
 * @param {string} jsonString - The JSON string to parse.
 * @returns {any}
 */
function safeParseJson(jsonString) {
  try {
    return JSON.parse(jsonString);
  } catch (error) {
    console.error('Error parsing JSON:', error);
    return PARSE_FAILED;
  }
}

/**
 * The storage object, or `null` when the browser refuses access to it (for
 * example a `SecurityError` when storage is blocked).
 *
 * @param {any} window
 * @param {'localStorage' | 'sessionStorage'} storageType
 * @returns {Storage | null}
 */
function getStorage(window, storageType) {
  try {
    return window[storageType] ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {symbol} key
 * @param {'localStorage' | 'sessionStorage'} storageType
 * @returns {<T>(key: string, initialValue: T) => SourceCell<T>}
 */
function createStorageOptions(key, storageType) {
  return createSharedHook({
    key,
    initialData: () => ({
      /** @type {Map<string, SourceCell<any>>} */
      cells: new Map(),
      /** @type {Map<string, any>} */
      initialValues: new Map(),
      /**
       * Keys whose cell is being updated from the storage itself, which must
       * not be written back.
       * @type {Set<string>}
       */
      syncing: new Set(),
      // The cells are shared by every caller, so what they do with storage
      // must not end with the first caller. Their effects live in a context
      // of their own that is never destroyed.
      context: Cell.context(),
      warned: false,
    }),
    setup: (data, window) => {
      /**
       * @param {string} key
       * @param {any} value
       */
      const applyFromStorage = (key, value) => {
        const cell = data.cells.get(key);
        if (!cell) return;
        data.syncing.add(key);
        try {
          cell.set(value);
        } finally {
          data.syncing.delete(key);
        }
      };

      data.handleStorageChange = (event) => {
        if (
          !(event instanceof StorageEvent) ||
          event.storageArea !== getStorage(window, storageType)
        ) {
          return;
        }

        // A null key means the whole storage was cleared.
        if (event.key === null) {
          for (const key of data.cells.keys()) {
            applyFromStorage(key, data.initialValues.get(key));
          }
          return;
        }

        if (!data.cells.has(event.key)) return;
        const initialValue = data.initialValues.get(event.key);
        // A removed key, or one that cannot be read, goes back to the
        // starting value, without writing it back to storage.
        const parsed =
          event.newValue === null
            ? PARSE_FAILED
            : safeParseJson(event.newValue);
        applyFromStorage(
          event.key,
          parsed === PARSE_FAILED ? initialValue : parsed
        );
      };
      window.addEventListener('storage', data.handleStorageChange);
    },
    teardown: (data, window) => {
      window.removeEventListener('storage', data.handleStorageChange);
    },
    getValue: (data, key, initialValue) => {
      let coreCell = data.cells.get(key);

      if (!coreCell) {
        const renderer = getActiveRenderer();
        const { host: window } = renderer;
        const storage = getStorage(window, storageType);

        /** @param {any} value */
        const write = (value) => {
          if (!storage) return;
          try {
            storage.setItem(key, JSON.stringify(value));
          } catch (error) {
            // Full or blocked storage: the cell keeps working in memory.
            if (!data.warned) {
              data.warned = true;
              console.warn(
                `[retend-utils] Could not write to ${storageType}; values are kept in memory only.`,
                error
              );
            }
          }
        };

        /** @type {string | null} */
        let valueFromStorage = null;
        try {
          valueFromStorage = storage ? storage.getItem(key) : null;
        } catch {
          valueFromStorage = null;
        }
        const parsed =
          valueFromStorage === null
            ? PARSE_FAILED
            : safeParseJson(valueFromStorage);
        const value = parsed === PARSE_FAILED ? initialValue : parsed;

        coreCell = Cell.source(value);
        data.cells.set(key, coreCell);
        data.initialValues.set(key, initialValue);

        if (parsed === PARSE_FAILED) write(value);

        const cell = coreCell;
        Cell.runWithContext(data.context, () => {
          cell.listen((value) => {
            if (!data.syncing.has(key)) write(value);
          });
        });
      }

      const returnCell = Cell.source(coreCell.get());

      returnCell.listen((value) => {
        coreCell.set(value);
      });

      // coreCell is shared and long-lived, so it must not keep returnCell
      // alive. Hold it weakly and unsubscribe once it has been collected.
      const returnCellRef = new WeakRef(returnCell);
      /** @param {typeof initialValue} value */
      const update = (value) => {
        const cell = returnCellRef.deref();
        if (cell) cell.set(value);
        else coreCell.ignore(update);
      };
      coreCell.listen(update);
      return returnCell;
    },
  });
}
