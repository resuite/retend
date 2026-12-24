import { Cell, If, getActiveRenderer, setActiveRenderer } from 'retend';
import { getGlobalContext, resetGlobalContext } from 'retend/context';
import { describe, expect, it } from 'vitest';

import {
  type NodeLike,
  browserSetup,
  getTextContent,
  vDomSetup,
} from './setup.tsx';

const runTests = () => {
  it('leaves a usable context after resetGlobalContext()', () => {
    const renderer = getActiveRenderer();
    resetGlobalContext();
    expect(getGlobalContext().globalData).toBeInstanceOf(Map);

    // The active renderer lives in the context too, so it is set again.
    setActiveRenderer(renderer);
    const count = Cell.source(1);
    const App = () => (
      <div>
        {If(count, () => (
          <span>{count}</span>
        ))}
      </div>
    );
    const result = renderer.render(App) as NodeLike;

    expect(getTextContent(result)).toBe('1');
  });
};

describe('global context', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
