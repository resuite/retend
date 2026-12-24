import type { DOMRenderer } from 'retend-web';

import {
  Await,
  Cell,
  getActiveRenderer,
  runPendingSetupEffects,
  setActiveRenderer,
  waitForAsyncBoundaries,
} from 'retend';
import { renderToString } from 'retend-server/client';
import { VDOMRenderer, VWindow } from 'retend-server/v-dom';
import { FluidList } from 'retend-utils/components';
import { describe, expect, it, vi } from 'vitest';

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

  it('puts every item in its place after many quick changes', async () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const shuffled = (list: Box[]) => {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    };
    const items = Cell.source<Box[]>(
      Array.from({ length: 14 }, (_, i) => ({ id: i + 1 }))
    );
    const element = render(
      <div>
        <FluidList
          items={items}
          itemKey="id"
          direction="inline"
          maxColumns={4}
          itemWidth="50px"
          itemHeight="50px"
          speed="300ms"
          Template={({ item }) => <div data-id={item.id}>{item.id}</div>}
        />
      </div>
    );
    window.document.body.append(element);
    await runPendingSetupEffects();

    const list = element.querySelector('ul') as HTMLElement;
    const placement = () => {
      const listRect = list.getBoundingClientRect();
      return [...list.children].map((child) => {
        const item = child as HTMLElement;
        const rect = item.getBoundingClientRect();
        return {
          id: Number(item.textContent),
          x: Math.round(rect.left - listRect.left),
          y: Math.round(rect.top - listRect.top),
          held: item.style.translate,
        };
      });
    };
    const expected = () =>
      items.get().map((item, index) => ({
        id: item.id,
        x: (index % 4) * 50,
        y: Math.floor(index / 4) * 50,
        held: '',
      }));

    // How the changes overlap decides whether an item is left behind, so a
    // few rounds are run, each of changes that come before the last move
    // has finished.
    for (let round = 0; round < 3; round++) {
      for (let change = 0; change < 8; change++) {
        items.set(shuffled(items.get()));
        await timeout(60 + random() * 80);
      }
      await timeout(900);
      expect(placement()).toEqual(expected());
    }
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

  describe('with an async list', () => {
    const later = <T,>(value: T, ms: number) =>
      new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

    const mount = async (
      items: Parameters<typeof FluidList<Box>>[0]['items']
    ) => {
      const element = render(
        <div>
          <FluidList
            items={items}
            itemKey="id"
            direction="inline"
            maxColumns={2}
            itemWidth="50px"
            itemHeight="50px"
            Template={({ item }) => <b>{item.id}</b>}
          />
        </div>
      );
      window.document.body.append(element);
      await runPendingSetupEffects();
      return element.querySelector('ul') as HTMLElement;
    };

    it('lays out the list once it loads', async () => {
      const source = Cell.source<Box[]>([{ id: 1 }, { id: 2 }, { id: 3 }]);
      const items = Cell.derivedAsync(async (get) => later(get(source), 20));
      const list = await mount(items);

      await vi.waitFor(() => expect(list.textContent).toBe('123'));
      const style = list.getAttribute('style') ?? '';
      expect(style).not.toContain('NaN');
      expect(style).toContain('grid-template-rows: repeat(2, 50px)');
      expect(style).toContain('grid-template-columns: repeat(2, 50px)');

      source.set([{ id: 4 }, { id: 3 }, { id: 2 }, { id: 1 }, { id: 5 }]);
      await vi.waitFor(() => expect(list.textContent).toBe('43215'));
      expect(list.getAttribute('style')).toContain(
        'grid-template-rows: repeat(3, 50px)'
      );
    });

    it('keeps showing the current items while a new list loads', async () => {
      const source = Cell.source<Box[]>([{ id: 1 }, { id: 2 }]);
      const items = Cell.derivedAsync(async (get) => later(get(source), 80));
      const list = await mount(items);
      await vi.waitFor(() => expect(list.textContent).toBe('12'));

      source.set([{ id: 3 }]);
      await timeout(20);
      expect(list.textContent).toBe('12');
      await vi.waitFor(() => expect(list.textContent).toBe('3'));
    });

    it('shows the newest list when an older one loads after it', async () => {
      const source = Cell.source<{ list: Box[]; delay: number }>({
        list: [{ id: 1 }],
        delay: 0,
      });
      const items = Cell.derivedAsync(async (get) => {
        const { list, delay } = get(source);
        return later(list, delay);
      });
      const list = await mount(items);
      await vi.waitFor(() => expect(list.textContent).toBe('1'));

      source.set({ list: [{ id: 2 }], delay: 150 });
      source.set({ list: [{ id: 3 }], delay: 10 });
      await timeout(250);
      expect(list.textContent).toBe('3');
    });

    it('is waited for by an enclosing Await', async () => {
      const items = Cell.derivedAsync(async () =>
        later<Box[]>([{ id: 1 }, { id: 2 }], 30)
      );
      const element = render(
        <div>
          <Await fallback={<p>loading</p>}>
            <FluidList
              items={items}
              itemKey="id"
              Template={({ item }) => <b>{item.id}</b>}
            />
          </Await>
        </div>
      );
      window.document.body.append(element);
      await runPendingSetupEffects();

      expect(element.textContent).toBe('loading');
      await vi.waitFor(() => expect(element.textContent).toBe('12'));
    });

    it('renders the loaded list on the server', async () => {
      const browserRenderer = getActiveRenderer();
      const serverWindow = new VWindow();
      const serverRenderer = new VDOMRenderer(serverWindow);
      setActiveRenderer(serverRenderer);
      try {
        const items = Cell.derivedAsync(async () =>
          later<Box[]>([{ id: 1 }, { id: 2 }], 20)
        );
        const page = serverRenderer.render(
          <div>
            <Await>
              <FluidList
                items={items}
                itemKey="id"
                itemWidth="50px"
                itemHeight="50px"
                Template={({ item }) => <b>{item.id}</b>}
              />
            </Await>
          </div>
        );
        await waitForAsyncBoundaries();
        const html = renderToString(page as never, serverWindow as never);
        expect(html).toContain('<b>1</b>');
        expect(html).toContain('<b>2</b>');
        expect(html).toContain('grid-template-rows: repeat(2, 50px)');
      } finally {
        setActiveRenderer(browserRenderer);
      }
    });
  });
});
