import { Cell, If, runPendingSetupEffects } from 'retend';
import { useMatchMedia } from 'retend-utils/hooks';
import { describe, expect, it, vi } from 'vitest';

import { browserSetup, render, timeout } from '../setup';

describe('useMatchMedia', () => {
  browserSetup();

  it('removes its change listener when components unmount in any order', async () => {
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const list = {
      matches: false,
      media: '(min-width: 768px)',
      addEventListener: (_type: string, listener: unknown) => {
        added.push(listener);
      },
      removeEventListener: (_type: string, listener: unknown) => {
        removed.push(listener);
      },
    };
    const matchMedia = vi
      .spyOn(window, 'matchMedia')
      .mockReturnValue(list as unknown as MediaQueryList);

    try {
      const showFirst = Cell.source(true);
      const showSecond = Cell.source(true);
      const Consumer = () => {
        const matches = useMatchMedia('(min-width: 768px)');
        return <span>{matches}</span>;
      };
      const element = render(
        <div>
          {If(showFirst, Consumer)}
          {If(showSecond, Consumer)}
        </div>
      );
      window.document.body.append(element);
      await runPendingSetupEffects();

      // The first to mount is the first to go.
      showFirst.set(false);
      await timeout(10);
      showSecond.set(false);
      await timeout(10);

      expect(added).toHaveLength(1);
      expect(removed).toEqual(added);
    } finally {
      matchMedia.mockRestore();
    }
  });
});
