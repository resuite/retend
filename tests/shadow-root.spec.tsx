import type { VElement, VNode } from 'retend-server/v-dom';
import type { DOMRenderer } from 'retend-web';

import {
  Await,
  Cell,
  For,
  If,
  Switch,
  getActiveRenderer,
  waitForAsyncBoundaries,
} from 'retend';
import { ShadowRoot } from 'retend-web';
import { assert, describe, expect, it } from 'vitest';

import { browserSetup, getTextContent, timeout, vDomSetup } from './setup.tsx';

const runTests = () => {
  it('should create a shadow root with default mode "open"', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const App = () => (
      <div>
        <ShadowRoot>
          <div>Shadow content</div>
        </ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    expect(result instanceof window.HTMLElement).toBe(true);
    const shadowRoot = result.shadowRoot;
    assert(shadowRoot);
    expect(shadowRoot?.mode).toBe('open');
    expect(getTextContent(shadowRoot)).toBe('Shadow content');
  });

  it('should encapsulate styles within shadow root', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const App = () => (
      <div>
        <div class="test">Light DOM</div>
        <ShadowRoot>
          <style>{'.test { color: red; }'}</style>
          <div class="test">Shadow DOM</div>
        </ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    window.document.body.append(result as Node & VNode);

    expect(result.querySelector('style')).toBeNull();
  });

  it('should handle Cell children updates', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const content = Cell.source('Initial');
    const App = () => (
      <div>
        <ShadowRoot>
          <div>{content}</div>
        </ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    window.document.body.append(result as Node & VNode);
    const shadowRoot = result.shadowRoot;

    assert(shadowRoot);
    expect(getTextContent(shadowRoot)).toBe('Initial');

    content.set('Updated');
    expect(getTextContent(shadowRoot)).toBe('Updated');
  });

  it('should handle nested shadow roots', () => {
    const renderer = getActiveRenderer();
    const App = () => (
      <div>
        <ShadowRoot>
          <div>
            Outer Shadow
            <ShadowRoot>
              <div>Inner Shadow</div>
            </ShadowRoot>
          </div>
        </ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    const outerShadow = result.shadowRoot;
    const innerShadow = outerShadow?.querySelector('div')?.shadowRoot;

    assert(outerShadow);
    assert(innerShadow);
    expect(getTextContent(outerShadow)).toContain('Outer Shadow');
    expect(getTextContent(innerShadow)).toBe('Inner Shadow');
  });

  it('should render fragment children in shadow roots', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const App = () => (
      <div>
        <ShadowRoot>
          <>
            <span id="fragment-first">First</span>
            <span id="fragment-second">Second</span>
          </>
        </ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    const shadowRoot = result.shadowRoot;

    assert(shadowRoot);
    const first = shadowRoot.querySelector('#fragment-first');
    const second = shadowRoot.querySelector('#fragment-second');

    assert(first);
    assert(second);
    expect(getTextContent(first)).toBe('First');
    expect(getTextContent(second)).toBe('Second');
  });

  it('should render 0 inside a shadow root', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const App = () => (
      <div>
        <section>
          <ShadowRoot>{0}</ShadowRoot>
        </section>
        <article>
          <ShadowRoot>
            {0}
            <span> items</span>
          </ShadowRoot>
        </article>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    const alone = result.querySelector('section')?.shadowRoot;
    const withSibling = result.querySelector('article')?.shadowRoot;

    assert(alone);
    assert(withSibling);
    expect(getTextContent(alone)).toBe('0');
    expect(getTextContent(withSibling)).toBe('0 items');
  });

  it('should attach a shadow root rendered inside If, and empty it when the branch goes away', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const show = Cell.source(true);
    const App = () => (
      <div>
        {If(show, () => (
          <ShadowRoot>
            <p>shadow</p>
          </ShadowRoot>
        ))}
        <span>light</span>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    const shadowRoot = result.shadowRoot;

    assert(shadowRoot);
    expect(getTextContent(shadowRoot)).toBe('shadow');
    expect(getTextContent(result)).toBe('light');

    show.set(false);
    // The browser never removes a shadow root, so it stays, empty.
    expect(result.shadowRoot).toBe(shadowRoot);
    expect(getTextContent(shadowRoot)).toBe('');

    show.set(true);
    expect(getTextContent(shadowRoot)).toBe('shadow');
    expect(getTextContent(result)).toBe('light');
  });

  it('should switch the shadow root content between Switch branches', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const tab = Cell.source<'first' | 'second'>('first');
    const App = () => (
      <div>
        {Switch(tab, {
          first: () => <ShadowRoot>First</ShadowRoot>,
          second: () => <ShadowRoot>Second</ShadowRoot>,
        })}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    assert(result.shadowRoot);
    expect(getTextContent(result.shadowRoot)).toBe('First');

    tab.set('second');
    expect(getTextContent(result.shadowRoot)).toBe('Second');
  });

  it('should render a shadow root from inside a fragment', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const App = () => (
      <div>
        <>
          <ShadowRoot>inside</ShadowRoot>
          <span>light</span>
        </>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    assert(result.shadowRoot);
    expect(getTextContent(result.shadowRoot)).toBe('inside');
    expect(getTextContent(result)).toBe('light');
  });

  it('should render a shadow root returned by a component', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const Shadow = () => <ShadowRoot>from a component</ShadowRoot>;
    const App = () => (
      <div>
        <Shadow />
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    assert(result.shadowRoot);
    expect(getTextContent(result.shadowRoot)).toBe('from a component');
  });

  it('should keep several shadow roots on one element in order as one comes and goes', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const show = Cell.source(true);
    const App = () => (
      <div>
        <ShadowRoot>first </ShadowRoot>
        {If(show, () => (
          <ShadowRoot>second </ShadowRoot>
        ))}
        <ShadowRoot>third</ShadowRoot>
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    const shadowRoot = result.shadowRoot;

    assert(shadowRoot);
    expect(getTextContent(shadowRoot)).toBe('first second third');

    show.set(false);
    expect(getTextContent(shadowRoot)).toBe('first third');

    show.set(true);
    expect(getTextContent(shadowRoot)).toBe('first second third');
  });

  it('should follow the order of For items that render shadow roots', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const items = Cell.source(['a', 'b', 'c']);
    const App = () => (
      <div>
        {For(items, (item) => (
          <ShadowRoot>{item}</ShadowRoot>
        ))}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    const shadowRoot = result.shadowRoot;

    assert(shadowRoot);
    expect(getTextContent(shadowRoot)).toBe('abc');

    items.set(['c', 'a', 'b']);
    expect(getTextContent(shadowRoot)).toBe('cab');

    items.set(['c', 'b']);
    expect(getTextContent(shadowRoot)).toBe('cb');
  });
};

describe('ShadowRoot', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();

    it('should render a shadow root placed directly inside Await once it resolves', async () => {
      const renderer = getActiveRenderer() as DOMRenderer;
      const text = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'resolved';
      });
      const App = () => (
        <div>
          <Await fallback={<span>loading</span>}>
            <ShadowRoot>{text}</ShadowRoot>
          </Await>
        </div>
      );
      const result = renderer.render(App) as HTMLElement & VElement;
      expect(getTextContent(result)).toBe('loading');

      await waitForAsyncBoundaries();
      assert(result.shadowRoot);
      expect(getTextContent(result.shadowRoot)).toBe('resolved');
      expect(getTextContent(result)).toBe('');
    });

    // Event listeners are not supported in the VDom.
    it('should maintain event listeners in shadow DOM', () => {
      const renderer = getActiveRenderer() as DOMRenderer;
      const { host: window } = renderer;
      const clicked = Cell.source(false);
      const handleClick = () => {
        clicked.set(true);
      };

      const App = () => (
        <div>
          <ShadowRoot>
            <button type="button" onClick={handleClick}>
              Click me
            </button>
          </ShadowRoot>
        </div>
      );
      const result = renderer.render(App) as HTMLElement & VElement;

      window.document.body.append(result as Node & VNode);
      const button = result.shadowRoot?.querySelector('button');

      expect(clicked.get()).toBe(false);
      button?.click();
      expect(clicked.get()).toBe(true);
    });
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
