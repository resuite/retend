import type { DOMRenderer } from 'retend-web';

import { Cell, If, getActiveRenderer } from 'retend';
import { runPendingSetupEffects } from 'retend';
import { useLocalStorage, useSessionStorage } from 'retend-utils/hooks';
import { describe, expect, it, vi } from 'vitest';

import { vDomSetup, browserSetup, render, timeout } from '../setup';

const localStorageKey = 'test-local-storage';
const sessionStorageKey = 'test-session-storage';

const runTests = () => {
  it('should set and get value from local storage', () => {
    const storageCell = useLocalStorage<string>(
      localStorageKey,
      'initialValue'
    );
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;

    expect(storageCell.get()).toBe('initialValue');

    storageCell.set('newValue');

    expect(storageCell.get()).toBe('newValue');
    expect(window.localStorage.getItem(localStorageKey)).toBe('"newValue"');
  });

  it('should delete value from local storage', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    window.localStorage.setItem(localStorageKey, '"initialValue"');
    const storageCell = useLocalStorage<string | null>(
      localStorageKey,
      'initialValue'
    );

    expect(window.localStorage.getItem(localStorageKey)).toBe('"initialValue"');

    storageCell.set(null);

    expect(storageCell.get()).toBe(null);
    expect(window.localStorage.getItem(localStorageKey)).toBe('null'); // Note: localStorage stores null as "null" string
  });

  it('should set and get value from session storage', () => {
    const storageCell = useSessionStorage<string>(
      sessionStorageKey,
      'initialValue'
    );
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;

    expect(storageCell.get()).toBe('initialValue');

    storageCell.set('newValue');

    expect(storageCell.get()).toBe('newValue');
    expect(window.sessionStorage.getItem(sessionStorageKey)).toBe('"newValue"');
  });

  it('should delete value from session storage', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    window.sessionStorage.setItem(sessionStorageKey, '"initialValue"');
    const storageCell = useSessionStorage<string | null>(
      sessionStorageKey,
      'initialValue'
    );

    expect(window.sessionStorage.getItem(sessionStorageKey)).toBe(
      '"initialValue"'
    );

    storageCell.set(null);

    expect(storageCell.get()).toBe(null);
    expect(window.sessionStorage.getItem(sessionStorageKey)).toBe('null'); // Note: sessionStorage stores null as "null" string
  });
};

describe('useStorage', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();

    it('should update when local storage changes from another window', async () => {
      const storageCell = useLocalStorage(localStorageKey, 'initialValue');
      const renderer = getActiveRenderer() as DOMRenderer;
      const { host: window } = renderer;
      await runPendingSetupEffects();

      expect(storageCell.get()).toBe(
        JSON.parse(window.localStorage.getItem(localStorageKey) as string)
      );

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: localStorageKey,
          newValue: '"newValue"',
          storageArea: window.localStorage,
        })
      );

      expect(storageCell.get()).toBe('newValue');
    });

    it('should update when session storage changes from another window', async () => {
      const storageCell = useSessionStorage(sessionStorageKey, 'initialValue');
      const renderer = getActiveRenderer() as DOMRenderer;
      const { host: window } = renderer;
      await runPendingSetupEffects();

      expect(storageCell.get()).toBe(
        JSON.parse(window.sessionStorage.getItem(sessionStorageKey) as string)
      );

      window.dispatchEvent(
        new StorageEvent('storage', {
          key: sessionStorageKey,
          newValue: '"newValue"',
          storageArea: window.sessionStorage,
        })
      );

      expect(storageCell.get()).toBe('newValue');
    });

    it('keeps saving after the first component using the key unmounts', async () => {
      let second!: ReturnType<typeof useLocalStorage<string>>;
      const First = () => {
        const theme = useLocalStorage('theme', 'light');
        return <span>{theme}</span>;
      };
      const Second = () => {
        second = useLocalStorage('theme', 'light');
        return <span>{second}</span>;
      };
      const showFirst = Cell.source(true);
      const element = render(
        <div>
          {If(showFirst, First)}
          <Second />
        </div>
      );
      window.document.body.append(element);
      await runPendingSetupEffects();

      showFirst.set(false);
      await timeout(10);
      second.set('dark');

      expect(window.localStorage.getItem('theme')).toBe('"dark"');
    });

    it('goes back to the starting value when another tab removes the key, without writing it back', async () => {
      const token = useLocalStorage<string>('token', 'none');
      await runPendingSetupEffects();
      token.set('abc');

      window.localStorage.removeItem('token');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'token',
          oldValue: '"abc"',
          newValue: null,
          storageArea: window.localStorage,
        })
      );

      expect(token.get()).toBe('none');
      expect(window.localStorage.getItem('token')).toBeNull();
    });

    it('goes back to the starting values when another tab clears the storage', async () => {
      const theme = useLocalStorage('theme', 'light');
      const size = useLocalStorage('size', 12);
      await runPendingSetupEffects();
      theme.set('dark');
      size.set(16);

      window.localStorage.clear();
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: null,
          storageArea: window.localStorage,
        })
      );

      expect(theme.get()).toBe('light');
      expect(size.get()).toBe(12);
      expect(window.localStorage.length).toBe(0);
    });

    it('uses the starting value when the stored JSON cannot be read', () => {
      window.localStorage.setItem('prefs', '{not json');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const prefs = useLocalStorage('prefs', { dark: false });
        expect(prefs.get()).toEqual({ dark: false });
      } finally {
        error.mockRestore();
      }
    });

    it('keeps working in memory when the storage refuses to save', () => {
      const setItem = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new DOMException('Full', 'QuotaExceededError');
        });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const draft = useLocalStorage('draft', '');
        draft.set('hello');
        draft.set('hello again');

        expect(draft.get()).toBe('hello again');
        expect(warn).toHaveBeenCalledTimes(1);
      } finally {
        setItem.mockRestore();
        warn.mockRestore();
      }
    });

    it('keeps working in memory when the browser blocks access to storage', () => {
      const getter = vi
        .spyOn(window, 'localStorage', 'get')
        .mockImplementation(() => {
          throw new DOMException('Blocked', 'SecurityError');
        });
      try {
        const draft = useLocalStorage('draft', 'start');
        expect(draft.get()).toBe('start');
        draft.set('next');
        expect(draft.get()).toBe('next');
      } finally {
        getter.mockRestore();
      }
    });

    it('saves a correction made to a value from another tab', async () => {
      const size = useLocalStorage('size', 5);
      size.listen((value) => {
        if (value > 10) size.set(10);
      });
      await runPendingSetupEffects();

      window.localStorage.setItem('size', '99');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'size',
          newValue: '99',
          storageArea: window.localStorage,
        })
      );

      expect(size.get()).toBe(10);
      expect(window.localStorage.getItem('size')).toBe('10');
    });
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
