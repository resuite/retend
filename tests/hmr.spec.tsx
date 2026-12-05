import type { DOMRenderer } from 'retend-web';
import type { JSX } from 'retend/jsx-runtime';

import {
  Await,
  Cell,
  For,
  Fragment,
  If,
  Switch,
  createScope,
  createUnique,
  getActiveRenderer,
  onMove,
  onSetup,
  runPendingSetupEffects,
  useScopeContext,
  __HMR_RUNTIME,
} from 'retend';
import { ShadowRoot } from 'retend-web';
import {
  hotReloadModule,
  queueHotReload,
  withHMRBoundaries,
} from 'retend-web/plugins/hmr';
import { describe, expect, it, vi } from 'vitest';

import { browserSetup, timeout } from './setup.tsx';

browserSetup();

/** Mounts templates and wraps components in HMR boundaries explicitly. */
const setupDom = () => {
  const renderer = getActiveRenderer() as DOMRenderer;
  const { document } = renderer.host;
  const hmr = (component: (...args: any[]) => unknown, props: unknown[] = []) =>
    withHMRBoundaries(component as any, props, undefined, renderer);
  const mount = (template: JSX.Template) => {
    const rendered = renderer.render(template);
    document.body.append(...(Array.isArray(rendered) ? rendered : [rendered]));
  };
  return { document, hmr, mount };
};

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('retend-web component HMR boundaries', () => {
  it('does not pass extra arguments to a component rendered without props', () => {
    const { hmr, mount } = setupDom();
    let received: unknown[] | null = null;
    function Panel(...args: unknown[]) {
      received = args;
      return <div>panel</div>;
    }

    mount(() => hmr(Panel));
    expect(received).toEqual([]);
  });

  it('applies each queued module update with the options it was queued with', async () => {
    const { hmr, mount } = setupDom();
    function Panel() {
      return <div>panel</div>;
    }
    function Other() {
      return <div>other</div>;
    }
    function NextOther() {
      return <div>next</div>;
    }
    mount(() => hmr(Panel));

    // Queued in one batch: the first without options, the second strict.
    const first = __HMR_RUNTIME.queueHotReload({ Other: NextOther }, { Other });
    const second = __HMR_RUNTIME.queueHotReload(
      {},
      { Panel },
      { strict: true }
    );

    await expect(second).rejects.toThrow(
      'Cannot hot-reload rendered export `Panel`'
    );
    await expect(first).rejects.toThrow();
  });

  it('keeps the previous component alive after a failed HMR render', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { document } = renderer.host;

    const counter = Cell.source(0);
    function App() {
      return <div>{counter}</div>;
    }
    function BrokenApp(): unknown {
      throw new Error('broken update');
    }
    function FixedApp() {
      return <div>after</div>;
    }

    const rendered = renderer.render(() =>
      withHMRBoundaries(App, [], undefined, renderer)
    );
    document.body.append(...(Array.isArray(rendered) ? rendered : [rendered]));

    expect(document.body.textContent).toBe('0');

    await hotReloadModule({ default: BrokenApp }, { default: App });
    expect(document.body.textContent).toBe('0');

    counter.set(1);
    expect(document.body.textContent).toBe('1');

    await hotReloadModule({ default: FixedApp }, { default: BrokenApp });
    expect(document.body.textContent).toBe('after');
  });

  it('updates every component exported by a hot-updated module', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { document } = renderer.host;

    function First() {
      return <span>first</span>;
    }
    function Second() {
      return <span>second</span>;
    }
    function NextFirst() {
      return <span>next-first</span>;
    }
    function NextSecond() {
      return <span>next-second</span>;
    }

    for (const component of [First, Second]) {
      const rendered = renderer.render(() =>
        withHMRBoundaries(component, [], undefined, renderer)
      );
      document.body.append(
        ...(Array.isArray(rendered) ? rendered : [rendered])
      );
    }
    expect(document.body.textContent).toBe('firstsecond');

    await hotReloadModule(
      { First: NextFirst, Second: NextSecond },
      { First, Second }
    );
    expect(document.body.textContent).toBe('next-firstnext-second');
  });

  it('keeps the update context when a render starts another update', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { document } = renderer.host;

    function NestedOld() {
      return <span>nested-old</span>;
    }
    function NestedNew() {
      return <span>nested-new</span>;
    }
    function First() {
      return <span>first</span>;
    }
    function NextFirst() {
      // Another module is replaced while this render is still in flight.
      void hotReloadModule({ default: NestedNew }, { default: NestedOld });
      return <span>next-first</span>;
    }
    function Second() {
      return <span>second</span>;
    }
    function NextSecond() {
      return <span>next-second</span>;
    }

    for (const component of [First, Second]) {
      const rendered = renderer.render(() =>
        withHMRBoundaries(component, [], undefined, renderer)
      );
      document.body.append(
        ...(Array.isArray(rendered) ? rendered : [rendered])
      );
    }
    expect(document.body.textContent).toBe('firstsecond');

    await hotReloadModule(
      { First: NextFirst, Second: NextSecond },
      { First, Second }
    );
    expect(document.body.textContent).toBe('next-firstnext-second');
  });

  it('updates an ancestor after a pass-through child was hot-updated', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { document } = renderer.host;

    function Leaf() {
      return <div>leaf</div>;
    }
    function Middle() {
      return withHMRBoundaries(Leaf, [], undefined, renderer);
    }
    function Top() {
      return withHMRBoundaries(Middle, [], undefined, renderer);
    }
    // Re-renders Middle, which replaces the Leaf instance Top was anchored to.
    function NextMiddle() {
      return withHMRBoundaries(Leaf, [], undefined, renderer);
    }
    function NextTop() {
      return <p>top</p>;
    }

    const rendered = renderer.render(() =>
      withHMRBoundaries(Top, [], undefined, renderer)
    );
    document.body.append(...(Array.isArray(rendered) ? rendered : [rendered]));
    expect(document.body.textContent).toBe('leaf');

    await hotReloadModule({ Middle: NextMiddle }, { Middle });
    expect(document.body.textContent).toBe('leaf');

    await hotReloadModule({ Top: NextTop }, { Top });
    expect(document.body.textContent).toBe('top');
  });

  it('handles a module reverted to an earlier version', async () => {
    const { document, hmr, mount } = setupDom();
    function A() {
      return <i>a</i>;
    }
    function B() {
      return <i>b</i>;
    }

    mount(() => hmr(A));
    await hotReloadModule({ default: B }, { default: A });
    expect(document.body.textContent).toBe('b');
    await hotReloadModule({ default: A }, { default: B });
    expect(document.body.textContent).toBe('a');
  });
});

describe('retend-web HMR and shadow roots', () => {
  // https://github.com/resuite/retend/issues/74
  it('attaches a ShadowRoot rendered through an HMR boundary', () => {
    const { document, hmr, mount } = setupDom();
    mount(() => (
      <div class="host">
        <span>light</span>
        {hmr(ShadowRoot, [{ children: <span>shadow</span> }])}
      </div>
    ));

    const host = document.querySelector('.host')!;
    expect(host.shadowRoot?.textContent).toBe('shadow');
    expect(host.textContent).toBe('light');
  });

  it('attaches the shadow root of a component that renders one at its root', () => {
    const { document, hmr, mount } = setupDom();
    function Panel() {
      return (
        <ShadowRoot>
          <span>panel</span>
        </ShadowRoot>
      );
    }

    mount(() => <div class="host">{hmr(Panel)}</div>);

    const host = document.querySelector('.host')!;
    expect(host.shadowRoot?.textContent).toBe('panel');
    expect(host.textContent).toBe('');
  });

  it('updates a shadow-root component in place', async () => {
    const { document, hmr, mount } = setupDom();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    function Panel() {
      return (
        <ShadowRoot>
          <span>panel</span>
        </ShadowRoot>
      );
    }
    function NextPanel() {
      return (
        <ShadowRoot>
          <span>next-panel</span>
        </ShadowRoot>
      );
    }

    mount(() => <div class="host">{hmr(Panel)}</div>);
    const host = document.querySelector('.host')!;
    const shadowRoot = host.shadowRoot;
    await hotReloadModule({ Panel: NextPanel }, { Panel });

    expect(host.shadowRoot).toBe(shadowRoot);
    expect(host.shadowRoot?.textContent).toBe('next-panel');
    expect(host.textContent).toBe('');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('updates a component in place when it starts rendering a ShadowRoot', async () => {
    const { document, hmr, mount } = setupDom();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    function Panel() {
      return <span>light</span>;
    }
    function NextPanel() {
      return (
        <ShadowRoot>
          <span>shadow</span>
        </ShadowRoot>
      );
    }

    mount(() => <div class="host">{hmr(Panel)}</div>);
    await hotReloadModule({ Panel: NextPanel }, { Panel });

    const host = document.querySelector('.host')!;
    expect(host.textContent).toBe('');
    expect(host.shadowRoot?.textContent).toBe('shadow');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('re-renders a shadow-root component when its parent is replaced', async () => {
    const { document, hmr, mount } = setupDom();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    function Panel() {
      return (
        <ShadowRoot>
          <span>panel</span>
        </ShadowRoot>
      );
    }
    function NextPanel() {
      return (
        <ShadowRoot>
          <span>next-panel</span>
        </ShadowRoot>
      );
    }
    function App() {
      return <div class="host">{hmr(Panel)}</div>;
    }
    function NextApp() {
      return <div class="host next">{hmr(Panel)}</div>;
    }

    mount(() => hmr(App));
    await hotReloadModule({ App: NextApp, Panel: NextPanel }, { App, Panel });

    const host = document.querySelector('.host')!;
    expect(host.classList.contains('next')).toBe(true);
    expect(host.shadowRoot?.textContent).toBe('next-panel');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('retend-web HMR and scopes', () => {
  it('keeps a consumer connected when its scope export is hot-updated', async () => {
    const { document, hmr, mount } = setupDom();
    const ThemeV1 = createScope<string>('Theme');
    const ThemeV2 = createScope<string>('Theme');
    function Consumer() {
      return <span>{useScopeContext(ThemeV1)}</span>;
    }
    function NextConsumer() {
      return <span>next-{useScopeContext(ThemeV2)}</span>;
    }
    const ConsumerBoundary = () => hmr(Consumer);

    // The provider lives in a module the update does not touch.
    mount(() => (
      <ThemeV1.Provider value="dark">
        <ConsumerBoundary />
      </ThemeV1.Provider>
    ));
    expect(document.body.textContent).toBe('dark');

    await hotReloadModule(
      { Theme: ThemeV2, Consumer: NextConsumer },
      { Theme: ThemeV1, Consumer }
    );
    expect(document.body.textContent).toBe('next-dark');
  });

  it('gives an unchanged consumer the value of a hot-updated provider', async () => {
    const { document, hmr, mount } = setupDom();
    const ThemeV1 = createScope<string>('Theme');
    const ThemeV2 = createScope<string>('Theme');
    // From a module the update does not touch, so it still holds ThemeV1.
    function Consumer() {
      return <span>{useScopeContext(ThemeV1)}</span>;
    }
    const ConsumerBoundary = () => hmr(Consumer);
    function Provider() {
      return (
        <ThemeV1.Provider value="v1">
          <ConsumerBoundary />
        </ThemeV1.Provider>
      );
    }
    function NextProvider() {
      return (
        <ThemeV2.Provider value="v2">
          <ConsumerBoundary />
        </ThemeV2.Provider>
      );
    }

    mount(() => hmr(Provider));
    expect(document.body.textContent).toBe('v1');

    await hotReloadModule(
      { Theme: ThemeV2, Provider: NextProvider },
      { Theme: ThemeV1, Provider }
    );
    expect(document.body.textContent).toBe('v2');
  });

  it('resolves a linked scope in content rendered after the hot update', async () => {
    const { document, mount } = setupDom();
    const ThemeV1 = createScope<string>('Theme');
    const ThemeV2 = createScope<string>('Theme');
    await hotReloadModule({ Theme: ThemeV2 }, { Theme: ThemeV1 });

    const gate = deferred();
    const ready = Cell.derivedAsync(async () => {
      await gate.promise;
      return true;
    });
    function Consumer() {
      return <span>{useScopeContext(ThemeV2)}</span>;
    }

    mount(() => (
      <ThemeV1.Provider value="late">
        {If(ready, () => (
          <Consumer />
        ))}
      </ThemeV1.Provider>
    ));
    gate.resolve();
    await timeout();
    expect(document.body.textContent).toBe('late');
  });
});

describe('retend-web HMR and scope definitions', () => {
  it('links a module-private scope recreated at the same definition', async () => {
    const { document, mount } = setupDom();
    // Stands in for a module evaluated again by a hot update: the same
    // definition, run in a later tick, followed by the update being applied.
    // (The same definition run again without an update is a dynamic
    // createScope call, which stays a separate scope.)
    const definePrivateTheme = () => createScope<string>('PrivateTheme');
    const ThemeV1 = definePrivateTheme();
    await timeout();
    const ThemeV2 = definePrivateTheme();
    await hotReloadModule({ version: 2 }, { version: 1 });
    function Consumer() {
      return <span>{useScopeContext(ThemeV2)}</span>;
    }

    mount(() => (
      <ThemeV1.Provider value="private">
        <Consumer />
      </ThemeV1.Provider>
    ));
    expect(document.body.textContent).toBe('private');
  });

  it('keeps same-named scopes from one evaluation apart', async () => {
    const { mount } = setupDom();
    const defineTwins = () =>
      [createScope<string>('Twin'), createScope<string>('Twin')] as const;
    const [FirstV1] = defineTwins();
    await timeout();
    const [, SecondV2] = defineTwins();
    function Consumer() {
      return <span>{useScopeContext(SecondV2)}</span>;
    }

    expect(() =>
      mount(() => (
        <FirstV1.Provider value="first">
          <Consumer />
        </FirstV1.Provider>
      ))
    ).toThrow('No parent scope found');
  });
});

describe('retend-web HMR update ordering', () => {
  it('shares one invalidator when a module exports a parent before its child', async () => {
    const { document, hmr, mount } = setupDom();
    const childRenders = vi.fn();
    const nextChildRenders = vi.fn();
    function Child() {
      childRenders();
      return <i>child</i>;
    }
    function Parent() {
      return <b>{hmr(Child)}</b>;
    }
    function NextChild() {
      nextChildRenders();
      return <i>child-2</i>;
    }
    function NextParent() {
      return <b>parent-2 {hmr(NextChild)}</b>;
    }

    mount(() => hmr(Parent));
    childRenders.mockClear();
    await hotReloadModule(
      { Parent: NextParent, Child: NextChild },
      { Parent, Child }
    );
    expect(document.body.textContent).toBe('parent-2 child-2');
    // The new parent renders the new child directly, exactly once.
    expect(childRenders).not.toHaveBeenCalled();
    expect(nextChildRenders).toHaveBeenCalledTimes(1);

    function ThirdChild() {
      return <i>child-3</i>;
    }
    await hotReloadModule({ Child: ThirdChild }, { Child: NextChild });
    expect(document.body.textContent).toBe('parent-2 child-3');
  });

  it('updates a child whose ancestor export was removed', async () => {
    const { document, hmr, mount } = setupDom();
    function Child() {
      return <i>child</i>;
    }
    function Parent() {
      return <b>{hmr(Child)}</b>;
    }
    function NextChild() {
      return <i>child-2</i>;
    }

    mount(() => hmr(Parent));
    await hotReloadModule({ Child: NextChild }, { Parent, Child });
    expect(document.body.textContent).toBe('child-2');
  });

  it('updates a child when its replaced ancestor fails to render', async () => {
    const { document, hmr, mount } = setupDom();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Child() {
      return <i>child</i>;
    }
    function Parent() {
      return <b>{hmr(Child)}</b>;
    }
    function BrokenParent(): unknown {
      throw new Error('broken parent');
    }
    function NextChild() {
      return <i>child-2</i>;
    }

    mount(() => hmr(Parent));
    await hotReloadModule(
      { Parent: BrokenParent, Child: NextChild },
      { Parent, Child }
    );
    expect(document.body.textContent).toBe('child-2');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('applies modules replaced by one update together', async () => {
    const { document, hmr, mount } = setupDom();
    const childRenders = vi.fn();
    function Child() {
      return <i>child</i>;
    }
    function Parent() {
      return <b>{hmr(Child)}</b>;
    }
    function NextChild() {
      childRenders();
      return <i>child-2</i>;
    }
    function NextParent() {
      return <b>parent-2 {hmr(NextChild)}</b>;
    }

    mount(() => hmr(Parent));
    // The child's module is applied first, as a bundler may do.
    const child = queueHotReload({ Child: NextChild }, { Child });
    const parent = queueHotReload(
      { Parent: NextParent },
      Promise.resolve({ Parent })
    );
    await Promise.all([child, parent]);

    expect(document.body.textContent).toBe('parent-2 child-2');
    // Only the parent re-rendered the child, under the new parent.
    expect(childRenders).toHaveBeenCalledTimes(1);
  });
});

describe('retend-web HMR and async content', () => {
  it('applies an update made while the component waits inside <Await>', async () => {
    const { document, hmr, mount } = setupDom();
    const gate = deferred();
    const text = Cell.derivedAsync(async () => {
      await gate.promise;
      return 'loaded';
    });
    function Leaf() {
      return <span>leaf {text}</span>;
    }
    function NextLeaf() {
      return <span>next-leaf {text}</span>;
    }
    const LeafBoundary = () => hmr(Leaf);

    mount(() => (
      <Await fallback={<span>loading</span>}>
        <LeafBoundary />
      </Await>
    ));
    expect(document.body.textContent).toBe('loading');

    await hotReloadModule({ Leaf: NextLeaf }, { Leaf });
    gate.resolve();
    await timeout();
    await timeout();
    expect(document.body.textContent).toBe('next-leaf loaded');
  });

  it('does not run the setup of a version replaced inside <Await>', async () => {
    const { document, hmr, mount } = setupDom();
    const gate = deferred();
    const text = Cell.derivedAsync(async () => {
      await gate.promise;
      return 'loaded';
    });
    const staleSetup = vi.fn();
    const freshSetup = vi.fn();
    function Leaf() {
      onSetup(staleSetup);
      return <span>leaf {text}</span>;
    }
    function NextLeaf() {
      onSetup(freshSetup);
      return <span>next-leaf {text}</span>;
    }
    const LeafBoundary = () => hmr(Leaf);

    mount(() => (
      <Await fallback={<span>loading</span>}>
        <LeafBoundary />
      </Await>
    ));
    // Setup effects run only under an activated root, as after renderToDOM.
    await runPendingSetupEffects();
    await hotReloadModule({ Leaf: NextLeaf }, { Leaf });
    gate.resolve();
    await timeout();
    await timeout();

    expect(document.body.textContent).toBe('next-leaf loaded');
    expect(staleSetup).not.toHaveBeenCalled();
    expect(freshSetup).toHaveBeenCalledTimes(1);
  });

  it('does not render a stale If branch after its component was replaced', async () => {
    const { document, hmr, mount } = setupDom();
    const gate = deferred();
    const ready = Cell.derivedAsync(async () => {
      await gate.promise;
      return true;
    });
    const staleBranch = vi.fn();
    function Panel() {
      return (
        <div>
          {If(ready, () => {
            staleBranch();
            return <span>old</span>;
          })}
        </div>
      );
    }
    function NextPanel() {
      return <div>next</div>;
    }

    mount(() => hmr(Panel));
    await hotReloadModule({ Panel: NextPanel }, { Panel });
    gate.resolve();
    await timeout();

    expect(staleBranch).not.toHaveBeenCalled();
    expect(document.body.textContent).toBe('next');
  });

  it('does not render a stale Switch case after its component was replaced', async () => {
    const { document, hmr, mount } = setupDom();
    const gate = deferred();
    const mode = Cell.derivedAsync(async () => {
      await gate.promise;
      return 'ready';
    });
    const staleCase = vi.fn();
    function Panel() {
      return (
        <div>
          {Switch(mode, {
            ready: () => {
              staleCase();
              return <span>old</span>;
            },
          })}
        </div>
      );
    }
    function NextPanel() {
      return <div>next</div>;
    }

    mount(() => hmr(Panel));
    await hotReloadModule({ Panel: NextPanel }, { Panel });
    gate.resolve();
    await timeout();

    expect(staleCase).not.toHaveBeenCalled();
    expect(document.body.textContent).toBe('next');
  });

  it('does not render stale For items after their component was replaced', async () => {
    const { document, hmr, mount } = setupDom();
    const gate = deferred();
    const items = Cell.derivedAsync(async () => {
      await gate.promise;
      return ['a'];
    });
    const staleItem = vi.fn();
    function Panel() {
      return (
        <ul>
          {For(items, (item) => {
            staleItem();
            return <li>{item}</li>;
          })}
        </ul>
      );
    }
    function NextPanel() {
      return <ul>next</ul>;
    }

    mount(() => hmr(Panel));
    await hotReloadModule({ Panel: NextPanel }, { Panel });
    gate.resolve();
    await timeout();

    expect(staleItem).not.toHaveBeenCalled();
    expect(document.body.textContent).toBe('next');
  });

  it('runs the cleanup of an async setup that settles after disposal', async () => {
    const { mount } = setupDom();
    const gate = deferred();
    const cleanup = vi.fn();
    const show = Cell.source(true);
    const Effectful = () => {
      onSetup(async () => {
        await gate.promise;
        return cleanup;
      });
      return <span>effect</span>;
    };

    mount(() => (
      <div>
        {If(show, () => (
          <Effectful />
        ))}
      </div>
    ));
    const activation = runPendingSetupEffects();
    await timeout();

    show.set(false);
    gate.resolve();
    await activation;
    await timeout();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe('retend-web HMR and retained nodes', () => {
  it('keeps a Unique instance alive when its parent is hot-updated', async () => {
    const { document, hmr, mount } = setupDom();
    const count = Cell.source(0);
    const Box = createUnique(() => <span>count-{count}</span>);
    function Parent() {
      return (
        <div>
          <Box />
        </div>
      );
    }
    function NextParent() {
      return (
        <section>
          <Box />
        </section>
      );
    }

    mount(() => hmr(Parent));
    await runPendingSetupEffects();
    await hotReloadModule({ Parent: NextParent }, { Parent });
    await timeout();

    count.set(1);
    expect(document.querySelector('section')?.textContent).toBe('count-1');
    expect(document.body.textContent).toBe('count-1');
  });

  it('replaces a hot-updated Unique that its module does not export', async () => {
    const { document, hmr, mount } = setupDom();
    // Module-private definitions: no export links the two versions.
    const Box = createUnique(() => <span>box-v1</span>);
    const NextBox = createUnique(() => <span>box-v2</span>);
    function Parent() {
      return (
        <div>
          <Box id="private" />
        </div>
      );
    }
    function NextParent() {
      return (
        <div>
          <NextBox id="private" />
        </div>
      );
    }

    mount(() => hmr(Parent));
    await runPendingSetupEffects();
    await hotReloadModule({ Parent: NextParent }, { Parent });
    await timeout();

    expect(document.body.textContent).toBe('box-v2');
  });

  it('replaces a hot-updated Unique without running its move callbacks', async () => {
    const { document, hmr, mount } = setupDom();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const count = Cell.source(0);
    const moved = vi.fn();
    const Box = createUnique(() => {
      onMove(moved);
      return <span>count-{count}</span>;
    });
    const BrokenBox = createUnique((): JSX.Template => {
      throw new Error('broken box');
    });
    const FixedBox = createUnique(() => <span>fixed-{count}</span>);

    mount(() => <div>{hmr(Box, [{ id: 'box' }])}</div>);
    await runPendingSetupEffects();

    await hotReloadModule({ Box: BrokenBox }, { Box });
    await timeout();
    count.set(1);
    expect(document.body.textContent).toBe('count-1');

    await hotReloadModule({ Box: FixedBox }, { Box: BrokenBox });
    await timeout();
    expect(document.body.textContent).toBe('fixed-1');
    // Replacing the instance tears it down; it is not a move.
    expect(moved).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('keeps For in sync with a hot-updated item component', async () => {
    const { document, hmr, mount } = setupDom();
    const items = Cell.source(['a', 'b', 'c']);
    function Item(props: { name: string }) {
      return <li>{props.name}</li>;
    }
    function NextItem(props: { name: string }) {
      return <li>new-{props.name}</li>;
    }
    const texts = () =>
      [...document.querySelectorAll('li')].map((li) => li.textContent);

    mount(() => <ul>{For(items, (name) => hmr(Item, [{ name }]))}</ul>);
    await hotReloadModule({ Item: NextItem }, { Item });
    expect(texts()).toEqual(['new-a', 'new-b', 'new-c']);

    items.set(['c', 'a']);
    expect(texts()).toEqual(['new-c', 'new-a']);
  });

  it('updates a fragment ref after a hot update replaces its content', async () => {
    const { hmr, mount } = setupDom();
    const ref = Cell.source<Node[] | null>(null);
    function Item() {
      return <p>before</p>;
    }
    function NextItem() {
      return <p>after</p>;
    }
    const ItemBoundary = () => hmr(Item);

    mount(() => (
      <Fragment ref={ref}>
        <ItemBoundary />
      </Fragment>
    ));
    expect(ref.get()?.map((node) => node.textContent)).toEqual(['before']);

    await hotReloadModule({ Item: NextItem }, { Item });
    expect(ref.get()?.map((node) => node.textContent)).toEqual(['after']);
    expect(ref.get()?.[0].isConnected).toBe(true);
  });
});
