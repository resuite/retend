import type { VElement, VNode } from 'retend-server/v-dom';
import type { DOMRenderer } from 'retend-web';

import { Cell, If, Switch, getActiveRenderer } from 'retend';
import { describe, expect, it } from 'vitest';

import {
  type NodeLike,
  browserSetup,
  getTextContent,
  vDomSetup,
} from './setup.tsx';

const runTests = () => {
  it('should render matching case', () => {
    const renderer = getActiveRenderer();
    const App = () =>
      Switch('A' as 'A' | 'B', {
        A: () => <div>Case A</div>,
        B: () => <div>Case B</div>,
      });
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('Case A');
  });

  it('should handle Cell values', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const value = Cell.source('A');
    const App = () => (
      <div id="test-node">
        {Switch(value, {
          A: () => <div>Case A</div>,
          B: () => <div>Case B</div>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    window.document.body.append(result as Node & VNode);
    expect(getTextContent(result)).toBe('Case A');

    value.set('B');
    expect(getTextContent(result)).toBe('Case B');
  });

  it('should use default case when no match found', () => {
    const renderer = getActiveRenderer();
    const App = () =>
      Switch(
        'C' as 'A' | 'B' | 'C',
        {
          A: () => <div>Case A</div>,
          B: () => <div>Case B</div>,
        },
        (value) => <div>Default: {value}</div>
      );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('Default: C');
  });

  it('should return undefined when no match and no default', () => {
    const template = Switch('C' as 'A' | 'B', {
      A: () => <div>Case A</div>,
      B: () => <div>Case B</div>,
    });

    const result = template();
    expect(result).toBeUndefined();
  });

  it('should handle number cases', () => {
    const renderer = getActiveRenderer();
    const value = Cell.source(1);
    const App = () => (
      <div>
        {Switch(value, {
          1: () => <div>One</div>,
          2: () => <div>Two</div>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('One');

    value.set(2);
    expect(getTextContent(result)).toBe('Two');
  });

  it('should handle nested switches', () => {
    const renderer = getActiveRenderer();
    const outer = Cell.source('A');
    const inner = Cell.source(1);

    const App = () => (
      <div>
        {Switch(outer, {
          A: () =>
            Switch(inner, {
              1: () => <div>A1</div>,
              2: () => <div>A2</div>,
            }),
          B: () => <div>B</div>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('A1');

    inner.set(2);
    expect(getTextContent(result)).toBe('A2');

    outer.set('B');
    expect(getTextContent(result)).toBe('B');
  });

  it('should handle null and undefined values', () => {
    const renderer = getActiveRenderer();
    const App = () =>
      Switch(
        null,
        {
          A: () => <div>Case A</div>,
        },
        () => <div>Default Case</div>
      );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('Default Case');

    const App2 = () =>
      Switch(
        undefined,
        {
          A: () => <div>Case A</div>,
        },
        () => <div>Default Case</div>
      );
    const result2 = renderer.render(App2) as NodeLike;

    expect(getTextContent(result2)).toBe('Default Case');
  });

  it('should handle complex case values', () => {
    const renderer = getActiveRenderer();
    const status = Cell.source('loading');
    const error = Cell.source<Error | null>(null);

    const App = () => (
      <div>
        {Switch(status, {
          loading: () => <div>Loading...</div>,
          error: () =>
            If(error, (err) => (
              <div>Error: {err?.message ?? 'Unknown error'}</div>
            )),
          success: () => <div>Success!</div>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('Loading...');

    status.set('error');
    error.set(new Error('Test error'));
    expect(getTextContent(result)).toBe('Error: Test error');

    status.set('success');
    expect(getTextContent(result)).toBe('Success!');
  });

  it('should not maintain element identity across updates', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const value = Cell.source('A');
    const App = () => (
      <div>
        {Switch(value, {
          A: () => <span>Case A</span>,
          B: () => <span>Case B</span>,
        })}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    window.document.body.append(result as Node & VNode);
    const firstSpan = result.querySelector('span');

    value.set('B');
    const secondSpan = result.querySelector('span');

    expect(firstSpan).not.toBe(secondSpan);
  });

  it('should type narrow based on property', () => {
    const renderer = getActiveRenderer();
    type Action = { type: 'Action'; label: string };
    type Separator = { type: 'Separator' };
    type Item = Action | Separator;

    const item = Cell.source<Item>({ type: 'Action', label: 'Click Me' });

    const App = () => (
      <div>
        {Switch.OnProperty(item, 'type', {
          Action: (actionItem) => <div>Action: {actionItem.label}</div>,
          Separator: () => <div>Separator</div>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('Action: Click Me');

    item.set({ type: 'Separator' });
    expect(getTextContent(result)).toBe('Separator');
  });

  it('should ignore a promise that settles after a newer value', async () => {
    const renderer = getActiveRenderer();
    let resolveSlow!: (value: string) => void;
    const slow = new Promise<string>((resolve) => {
      resolveSlow = resolve;
    });
    const cell = Cell.source<Promise<string> | string>(slow);
    const App = () => (
      <div>
        {Switch(cell, {
          fresh: () => <span>fresh</span>,
          stale: () => <span>stale</span>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    cell.set('fresh');
    expect(getTextContent(result)).toBe('fresh');

    resolveSlow('stale');
    await slow;
    expect(getTextContent(result)).toBe('fresh');
  });

  it('should render the default case when OnProperty is given null', () => {
    const renderer = getActiveRenderer();
    const user = Cell.source<{ role: string } | null>(null);
    const App = () => (
      <div>
        {Switch.OnProperty(
          user,
          'role',
          { admin: () => <span>Admin</span> },
          () => (
            <span>None</span>
          )
        )}
      </div>
    );
    const result = renderer.render(App) as NodeLike;
    expect(getTextContent(result)).toBe('None');

    user.set({ role: 'admin' });
    expect(getTextContent(result)).toBe('Admin');

    user.set(null);
    expect(getTextContent(result)).toBe('None');
  });

  it('should not treat inherited object properties as cases', () => {
    const renderer = getActiveRenderer();
    const route = Cell.source('toString');
    const App = () => (
      <div>
        {Switch(route, { home: () => <span>Home</span> }, () => (
          <span>404</span>
        ))}
        {Switch('constructor', { home: () => <span>Home</span> }, () => (
          <span>404</span>
        ))}
      </div>
    );
    const result = renderer.render(App) as NodeLike;
    expect(getTextContent(result)).toBe('404404');

    route.set('home');
    expect(getTextContent(result)).toBe('Home404');
  });
  it('should call a reactive case without arguments, and the default with the value', () => {
    const renderer = getActiveRenderer();
    function HomeView(props = { title: 'Home' }) {
      return <h1>{props.title}</h1>;
    }
    const route = Cell.source('home');
    const App = () => (
      <div>
        {Switch(route, { home: HomeView }, (value) => (
          <span>{value}</span>
        ))}
      </div>
    );
    const result = renderer.render(App) as NodeLike;
    expect(getTextContent(result)).toBe('Home');

    route.set('about');
    expect(getTextContent(result)).toBe('about');

    route.set('home');
    expect(getTextContent(result)).toBe('Home');
  });

  it('should pass the object to a reactive OnProperty case', () => {
    const renderer = getActiveRenderer();
    const user = Cell.source({ role: 'admin', name: 'Ada' });
    const App = () => (
      <div>
        {Switch.OnProperty(user, 'role', {
          admin: (current) => <span>{current.name}</span>,
        })}
      </div>
    );
    const result = renderer.render(App) as NodeLike;
    expect(getTextContent(result)).toBe('Ada');
  });
};

describe('Switch', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
