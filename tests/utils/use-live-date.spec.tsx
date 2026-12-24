import { Cell, If, runPendingSetupEffects } from 'retend';
import { useLiveDate } from 'retend-utils/hooks';
import { describe, expect, it, vi } from 'vitest';

import { browserSetup, render, timeout, vDomSetup } from '../setup';

describe('useLiveDate', () => {
  describe('VDom', () => {
    vDomSetup();

    it('should return a Cell containing the current date and time', () => {
      const now = useLiveDate(100);
      expect(now).toBeInstanceOf(Cell);
      expect(now.get()).toBeInstanceOf(Date);
    });

    it('starts no timer during server rendering', async () => {
      const setInterval = vi.spyOn(globalThis, 'setInterval');
      try {
        useLiveDate(100);
        await runPendingSetupEffects();
        expect(setInterval).not.toHaveBeenCalled();
      } finally {
        setInterval.mockRestore();
      }
    });
  });

  describe('Browser', () => {
    browserSetup();

    it('should update the date and time at the specified interval', async () => {
      const now = useLiveDate(100);
      await runPendingSetupEffects();
      const initialDate = now.get().getTime();

      // Wait for at least 150ms to allow the date to update
      await new Promise((resolve) => setTimeout(resolve, 150));

      expect(now.get().getTime()).toBeGreaterThan(initialDate);
    });

    it('stops its timer when the last component using it unmounts, and starts it again when one mounts', async () => {
      const setInterval = vi.spyOn(window, 'setInterval');
      const clearInterval = vi.spyOn(window, 'clearInterval');
      try {
        const showFirst = Cell.source(true);
        const showSecond = Cell.source(true);
        const Clock = () => {
          const now = useLiveDate(500);
          return <span>{Cell.derived(() => now.get().getTime())}</span>;
        };
        const element = render(
          <div>
            {If(showFirst, Clock)}
            {If(showSecond, Clock)}
          </div>
        );
        window.document.body.append(element);
        await runPendingSetupEffects();
        expect(setInterval).toHaveBeenCalledTimes(1);

        showFirst.set(false);
        await timeout(10);
        expect(clearInterval).not.toHaveBeenCalled();

        showSecond.set(false);
        await timeout(10);
        expect(clearInterval).toHaveBeenCalledTimes(1);
        expect(clearInterval).toHaveBeenCalledWith(
          setInterval.mock.results[0].value
        );

        showFirst.set(true);
        await timeout(10);
        expect(setInterval).toHaveBeenCalledTimes(2);
      } finally {
        setInterval.mockRestore();
        clearInterval.mockRestore();
      }
    });
  });
});
