import { runPendingSetupEffects, setActiveRenderer } from 'retend';
import { DOMRenderer } from 'retend-web';
import { hotReloadModule, withHMRBoundaries } from 'retend-web/plugins/hmr';
import { describe, expect, it, vi } from 'vitest';

import type { ComponentTreeNode } from '@/core/devtools-renderer';

import { InspectorPropValue } from '@/components/InspectorPropValue';
import { DevToolsDOMRenderer } from '@/core/devtools-renderer';
import { DevToolsRendererScope } from '@/core/DevToolsRendererScope';
import { useComponentTreeSearch } from '@/hooks/useComponentTreeSearch';
import { matchToComponentNode } from '@/utils/componentMatching';
import { copyComponentScreenshot } from '@/utils/copyComponentScreenshot';
import { resolveComponentName } from '@/utils/sourceMapUtils';

import { browserSetup, timeout } from '../setup';

const treeNode = (name: string, output?: Node | Node[]): ComponentTreeNode => {
  const component = { [name]: () => null }[name];
  return { component, output } as ComponentTreeNode;
};

/** A renderer of the kind DevTools installs, made active for the test. */
const useDevRenderer = () => {
  const renderer = new DevToolsDOMRenderer(window);
  setActiveRenderer(renderer);
  return renderer;
};

const base64 = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)));

describe('DevTools', () => {
  browserSetup();

  it('copies a screenshot of a range component without moving the page', async () => {
    const parent = document.createElement('div');
    parent.style.width = '200px';
    const start = document.createComment('start');
    const end = document.createComment('end');
    const first = document.createElement('p');
    const second = document.createElement('p');
    for (const line of [first, second]) {
      line.style.cssText = 'height: 20px; margin: 0; background: teal;';
    }
    parent.append(start, first, second, end);
    document.body.append(parent);
    const before = [...parent.childNodes];
    const write = vi
      .spyOn(navigator.clipboard, 'write')
      .mockResolvedValue(undefined);

    try {
      await copyComponentScreenshot(treeNode('List', [start, end]));

      expect([...parent.childNodes]).toEqual(before);
      const [[item]] = write.mock.calls[0];
      const image = await createImageBitmap(await item.getType('image/png'));
      const ratio = window.devicePixelRatio || 1;
      expect(image.width).toBe(Math.round(200 * ratio));
      expect(image.height).toBe(Math.round(40 * ratio));
    } finally {
      write.mockRestore();
    }
  });

  it('follows a component through a hot update', async () => {
    const renderer = useDevRenderer();
    // As in development, every component gets a hot-reload boundary.
    const handleComponent = DOMRenderer.prototype.handleComponent;
    DOMRenderer.prototype.handleComponent = function (tag, props, _, fileData) {
      return withHMRBoundaries(tag, props, fileData, this);
    };
    try {
      function Panel() {
        return <b>old</b>;
      }
      function NextPanel() {
        return <b>new</b>;
      }
      const page = renderer.render(() => (
        <div>
          <Panel />
        </div>
      )) as HTMLElement;
      document.body.append(page);
      await runPendingSetupEffects();
      const node = renderer.outputs.get(page.querySelector('b') as Node);
      expect(node?.component).toBe(Panel);

      await hotReloadModule({ default: NextPanel }, { default: Panel });

      const updated = page.querySelector('b') as HTMLElement;
      expect(updated.textContent).toBe('new');
      expect(renderer.outputs.get(updated)).toBe(node);
      expect(node?.output).toContain(updated);
      expect(node?.component).toBe(NextPanel);
    } finally {
      DOMRenderer.prototype.handleComponent = handleComponent;
    }
  });

  it('shows props that refer back to themselves or have no prototype', () => {
    const renderer = useDevRenderer();
    const bare = Object.create(null);
    bare.self = bare;
    const element = renderer.render(() => (
      <div>
        <InspectorPropValue value={bare} />
        <InspectorPropValue value={{ constructor: 5, name: 'x' }} />
      </div>
    )) as HTMLElement;

    expect(element.textContent).toContain('[Circular]');
    expect(element.textContent).toContain('"x"');
  });

  it('picks components through display: contents and positioned overlays', () => {
    const renderer = useDevRenderer();
    const node = treeNode('Owner');
    const owner = document.createElement('div');
    owner.style.cssText = 'display: contents;';
    const inside = document.createElement('button');
    inside.textContent = 'inside';
    owner.append(inside);

    const box = document.createElement('div');
    box.style.cssText = 'position: relative; width: 50px; height: 50px;';
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position: absolute; left: 200px; top: 0; width: 40px; height: 40px;';
    box.append(overlay);
    document.body.append(owner, box);
    renderer.outputs.set(owner, node);
    renderer.outputs.set(box, node);

    for (const target of [inside, overlay]) {
      const rect = target.getBoundingClientRect();
      const options = {
        target,
        devRenderer: renderer,
        cursorX: rect.left + rect.width / 2,
        cursorY: rect.top + rect.height / 2,
      } as Parameters<typeof matchToComponentNode>[0];
      expect(matchToComponentNode(options)).toBe(node);
    }
  });

  describe('component names from source', () => {
    const at = (fileName: string, line: number, column: number) => ({
      ...treeNode('Fallback'),
      fileData: { fileName, lineNumber: line, columnNumber: column },
    });
    const respond = (body: string, status = 200) =>
      vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(body, { status }));

    it('reads source maps that name their charset', async () => {
      const map = { sourcesContent: ['const x = 1;\n<Card />'] };
      const fetch = respond(
        `jsx(Card);\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${base64(JSON.stringify(map))}`
      );
      try {
        const name = await resolveComponentName(
          at('/a.tsx', 2, 1),
          new Map(),
          new WeakMap()
        );
        expect(name).toBe('Card');
      } finally {
        fetch.mockRestore();
      }
    });

    it('decodes source maps as UTF-8', async () => {
      const map = { sourcesContent: ['éxCard'] };
      const fetch = respond(
        `x;\n//# sourceMappingURL=data:application/json;base64,${base64(JSON.stringify(map))}`
      );
      try {
        const name = await resolveComponentName(
          at('/b.tsx', 1, 3),
          new Map(),
          new WeakMap()
        );
        expect(name).toBe('Card');
      } finally {
        fetch.mockRestore();
      }
    });

    it('fetches the source again after a failed request', async () => {
      const sources = new Map<string, string>();
      const failed = respond('Not found', 404);
      try {
        await resolveComponentName(at('/c.tsx', 1, 1), sources, new WeakMap());
      } finally {
        failed.mockRestore();
      }
      const fetch = respond('Card();');
      try {
        const name = await resolveComponentName(
          at('/c.tsx', 1, 1),
          sources,
          new WeakMap()
        );
        expect(name).toBe('Card');
      } finally {
        fetch.mockRestore();
      }
    });
  });

  it('updates search results when a component mounts during a search', async () => {
    const renderer = useDevRenderer();
    const root = treeNode('App');
    renderer.attachTreeNode(root, undefined);
    renderer.nameCache.set(root, 'App');
    let search!: ReturnType<typeof useComponentTreeSearch>;
    const Search = () => {
      search = useComponentTreeSearch({
        roots: renderer.rootNodes,
        getNodeChildren: (node) => renderer.getNodeChildren(node),
      });
      return <p />;
    };
    renderer.render(() => (
      <DevToolsRendererScope.Provider value={renderer}>
        <Search />
      </DevToolsRendererScope.Provider>
    ));

    search.searchQuery.set('panel');
    await timeout(150);
    expect(search.matchCount.get()).toBe(0);

    const panel = treeNode('Panel');
    renderer.nameCache.set(panel, 'Panel');
    renderer.attachTreeNode(panel, root);
    await vi.waitFor(() => expect(search.matchCount.get()).toBe(1));
    expect(search.visibleNodes.get().has(panel)).toBe(true);
  });
});
