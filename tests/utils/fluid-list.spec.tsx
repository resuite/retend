import type { DOMRenderer } from 'retend-web';

import {
  Cell,
  getActiveRenderer,
  runPendingSetupEffects,
  setActiveRenderer,
} from 'retend';
import { VDOMRenderer, VWindow } from 'retend-server/v-dom';
import { FluidList } from 'retend-utils/components';
import { describe, expect, it } from 'vitest';

import { browserSetup, render, timeout } from '../setup';

type Box = { id: number };

const nextFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

describe('FluidList', () => {
  browserSetup();

  it('keeps at least one row and column when empty', () => {
    const items = Cell.source<Box[]>([]);
    const element = render(
      <div>
        <FluidList
          items={items}
          itemHeight="40px"
          itemWidth="100px"
          maxRows={3}
          Template={({ item }) => <div>{item.id}</div>}
        />
        <FluidList
          items={items}
          direction="inline"
          itemHeight="40px"
          itemWidth="100px"
          maxColumns={3}
          Template={({ item }) => <div>{item.id}</div>}
        />
      </div>
    );

    for (const list of element.querySelectorAll('ul')) {
      const style = list.getAttribute('style') ?? '';
      expect(style).not.toContain('repeat(0');
      expect(style).not.toContain('* -1');
    }
  });

  it('adds its styles once to every document it renders into', () => {
    const items = Cell.source<Box[]>([{ id: 1 }]);
    const renderer = getActiveRenderer() as DOMRenderer;
    const template = () => (
      <FluidList items={items} Template={({ item }) => <b>{item.id}</b>} />
    );
    const countStyles = (document: { head: { childNodes: unknown[] } }) =>
      [...document.head.childNodes].filter(
        (node) =>
          (node as Element).getAttribute?.('id') === 'retend-fluid-list-styles'
      ).length;

    // Two server-rendered pages, each its own document.
    try {
      for (let page = 0; page < 2; page++) {
        const window = new VWindow();
        const serverRenderer = new VDOMRenderer(window);
        setActiveRenderer(serverRenderer);
        serverRenderer.render(template);
        serverRenderer.render(template);
        expect(countStyles(window.document as never)).toBe(1);
      }
    } finally {
      setActiveRenderer(renderer);
    }

    renderer.render(template);
    renderer.render(template);
    expect(countStyles(window.document as never)).toBe(1);
  });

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
