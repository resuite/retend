import type { JSX } from 'retend/jsx-runtime';

import { Cell, If, createUnique, runPendingSetupEffects } from 'retend';
import { UniqueTransition } from 'retend-utils/components';
import { describe, expect, it } from 'vitest';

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
});
