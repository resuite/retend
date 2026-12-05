import { Cell, runPendingSetupEffects } from 'retend';
import { FluidList } from 'retend-utils/components';
import { describe, expect, it } from 'vitest';

import { browserSetup, render, timeout } from '../setup';

type Box = { id: number };

const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

describe('FluidList', () => {
  browserSetup();

  it('continues an interrupted move from where the item was', async () => {
    const items = Cell.source<Box[]>([
      { id: 1 },
      { id: 2 },
      { id: 3 },
      { id: 4 },
    ]);
    const element = render(
      <div>
        <FluidList
          items={items}
          itemKey="id"
          direction="inline"
          itemWidth="50px"
          itemHeight="50px"
          speed="1s"
          easing="linear"
          Template={({ item }) => <div data-id={item.id}>{item.id}</div>}
        />
      </div>
    );
    window.document.body.append(element);
    await runPendingSetupEffects();
    const itemFor = (id: number) =>
      element.querySelector(`[data-id="${id}"]`)?.parentElement as HTMLElement;

    // Reverse the list, and halfway through the move, reverse it again.
    items.set(items.get().toReversed());
    await timeout(500);
    const before = itemFor(4).getBoundingClientRect().left;
    items.set(items.get().toReversed());
    await nextFrame();
    await nextFrame();
    const after = itemFor(4).getBoundingClientRect().left;

    // Item 4 was on its way from the end to the start; it carries on from
    // there instead of jumping.
    expect(Math.abs(after - before)).toBeLessThan(20);
  });
});
