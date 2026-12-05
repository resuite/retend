import type { JSX } from 'retend/jsx-runtime';

import { Cell, If, createUnique, runPendingSetupEffects } from 'retend';
import { UniqueTransition } from 'retend-utils/components';
import { describe, expect, it, vi } from 'vitest';

import { browserSetup, render, timeout } from '../setup';

type Slot = 'a' | 'b';

/**
 * Renders a unique box in slot "a", with `wrapB` around slot "b", and returns
 * a function that moves it.
 */
const setUp = async (
  Box: (props: { id: string }) => JSX.Template,
  wrapB: (children: JSX.Template) => JSX.Template = (children) => children
) => {
  const id = crypto.randomUUID();
  const slot = Cell.source<Slot>('a');
  const at = (name: Slot) => Cell.derived(() => slot.get() === name);
  const element = render(
    <div>
      <div class="a">
        {If(at('a'), () => (
          <Box id={id} />
        ))}
      </div>
      {wrapB(
        <div class="b">
          {If(at('b'), () => (
            <Box id={id} />
          ))}
        </div>
      )}
    </div>
  );
  window.document.body.append(element);
  await runPendingSetupEffects();
  const box = () => element.querySelector('.box') as HTMLElement;
  return {
    box,
    moveToB: async () => {
      slot.set('b');
      await runPendingSetupEffects();
    },
  };
};

describe('UniqueTransition', () => {
  browserSetup();

  it('cleans up after a transition with a duration of 0', async () => {
    const Box = createUnique(() => (
      <UniqueTransition transitionDuration="0ms" topLayer>
        <div class="box" style={{ width: '50px', height: '50px' }} />
      </UniqueTransition>
    ));
    const { box, moveToB } = await setUp(Box);

    await moveToB();
    await timeout(100);

    expect(box().hasAttribute('data-transitioning')).toBe(false);
    expect(box().hasAttribute('popover')).toBe(false);
  });

  it('undoes parent transforms from the outermost in', async () => {
    const Box = createUnique(() => (
      <UniqueTransition transitionDuration="2s">
        <div class="box" style={{ width: '50px', height: '50px' }} />
      </UniqueTransition>
    ));
    const { box, moveToB } = await setUp(Box, (children) => (
      <div style={{ transform: 'scale(2, 1)' }}>
        <div style={{ transform: 'rotate(90deg)' }}>{children}</div>
      </div>
    ));

    await moveToB();
    await vi.waitFor(() =>
      expect(box().hasAttribute('data-transitioning')).toBe(true)
    );

    const id = box().getAttribute('data-transitioning');
    let from = '';
    for (const sheet of window.document.adoptedStyleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSKeyframesRule && rule.name === `animate-${id}`) {
          from = (rule.cssRules[0] as CSSKeyframeRule).style.transform;
        }
      }
    }
    const parentPart = new DOMMatrix(
      from.slice(0, from.indexOf(' translate('))
    );
    const expected = new DOMMatrix('scale(2, 1)')
      .multiply(new DOMMatrix('rotate(90deg)'))
      .inverse();

    for (const key of ['a', 'b', 'c', 'd'] as const) {
      expect(parentPart[key]).toBeCloseTo(expected[key]);
    }
  });

  it('works out a duration given with calc()', async () => {
    const Box = createUnique(() => (
      <UniqueTransition transitionDuration="calc(100ms + 0.1s)">
        <div class="box" style={{ width: '50px', height: '50px' }} />
      </UniqueTransition>
    ));
    const { box, moveToB } = await setUp(Box, (children) => (
      <div class="moving-parent">{children}</div>
    ));
    // A parent animation, which is scrubbed forward by the duration.
    const parent = document.querySelector('.moving-parent') as HTMLElement;
    const parentAnimation = parent.animate([{ opacity: 1 }, { opacity: 0.9 }], {
      duration: 10_000,
    });

    try {
      await moveToB();
      await vi.waitFor(() =>
        expect(box().hasAttribute('data-transitioning')).toBe(true)
      );
      expect(Number.isFinite(Number(parentAnimation.currentTime))).toBe(true);
    } finally {
      parentAnimation.cancel();
    }
  });
});
