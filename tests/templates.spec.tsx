import { Cell, Fragment, If, getActiveRenderer, h } from 'retend';
import { describe, expect, it } from 'vitest';

import {
  type NodeLike,
  browserSetup,
  getTextContent,
  vDomSetup,
} from './setup.tsx';

const runTests = () => {
  it('renders a template used twice in full both times', () => {
    const renderer = getActiveRenderer();
    const badge = (
      <div>
        <span>star</span>
      </div>
    );
    const App = () => (
      <section>
        {badge}
        {badge}
      </section>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('starstar');
  });

  it('keeps a template reactive when it is shown again', () => {
    const renderer = getActiveRenderer();
    const count = Cell.source(0);
    const show = Cell.source(true);
    const content = <span>{count}</span>;
    const App = () => <div>{If(show, () => content)}</div>;
    const result = renderer.render(App) as NodeLike;
    expect(getTextContent(result)).toBe('0');

    show.set(false);
    expect(getTextContent(result)).toBe('');

    show.set(true);
    count.set(1);
    expect(getTextContent(result)).toBe('1');
  });

  it('renders elements and fragments created without props', () => {
    const renderer = getActiveRenderer();
    const App = () => (
      <section>
        {h('span', undefined)}
        {h(Fragment, null)}
      </section>
    );
    const result = renderer.render(App) as NodeLike;
    expect(result.querySelectorAll('span')).toHaveLength(1);
  });
};

describe('JSX templates', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
