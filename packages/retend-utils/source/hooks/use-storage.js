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

/**
 * The cell for one storage key, shared by every caller.
 * @typedef StorageEntry
 * @property {SourceCell<any>} cell
 * @property {any} initialValue What the cell holds when storage has no value.
 * @property {boolean} syncing Whether the cell's next change came from the
 * storage itself, so that it must not be written back.
 */

/**
 * Reads a stored JSON string.
 * @param {string | null} stored
 * @returns {{ value: any } | null} `null` when nothing is stored, or when it
 * cannot be read.
 */
function parseStored(stored) {
  if (stored === null) return null;
  try {
    return { value: JSON.parse(stored) };
  } catch (error) {
    console.error('Error parsing JSON:', error);
    return null;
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
      /** @type {Map<string, StorageEntry>} */
      entries: new Map(),
      // The cells are shared by every caller, so what they do with storage
      // must not end with the first caller. Their effects live in a context
      // of their own that is never destroyed.
      context: Cell.context(),
      warned: false,
    }),
    setup: (data, window) => {
      /**
       * A removed value, or one that cannot be read, gives the starting value,
       * without writing it back to storage.
       * @param {StorageEntry} entry
       * @param {string | null} stored
       */
      const applyFromStorage = (entry, stored) => {
        const parsed = parseStored(stored);
        entry.syncing = true;
        try {
          entry.cell.set(parsed ? parsed.value : entry.initialValue);
        } finally {
          entry.syncing = false;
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
          for (const entry of data.entries.values()) {
            applyFromStorage(entry, null);
          }
          return;
        }

        const entry = data.entries.get(event.key);
        if (entry) applyFromStorage(entry, event.newValue);
      };
      window.addEventListener('storage', data.handleStorageChange);
    },
    teardown: (data, window) => {
      window.removeEventListener('storage', data.handleStorageChange);
    },
    getValue: (data, key, initialValue) => {
      const existing = data.entries.get(key);
      if (existing) return existing.cell;

      const { host: window } = getActiveRenderer();
      const storage = getStorage(window, storageType);

      /** @param {any} value */
      const write = (value) => {
        try {
          storage?.setItem(key, JSON.stringify(value));
        } catch (error) {
          // Full storage: the cell keeps working in memory.
          if (data.warned) return;
          data.warned = true;
          console.warn(
            `[retend-utils] Could not write to ${storageType}; values are kept in memory only.`,
            error
          );
        }
      };

      const parsed = parseStored(storage ? storage.getItem(key) : null);
      const cell = Cell.source(parsed ? parsed.value : initialValue);
      /** @type {StorageEntry} */
      const entry = { cell, initialValue, syncing: false };
      data.entries.set(key, entry);
      if (!parsed) write(initialValue);

      // The first listener, so a change made by another one, such as a
      // correction of the synced value, comes after and is written.
      Cell.runWithContext(data.context, () => {
        cell.listen((value) => {
          if (entry.syncing) entry.syncing = false;
          else write(value);
        });
      });
      return cell;
    },
  });
}
