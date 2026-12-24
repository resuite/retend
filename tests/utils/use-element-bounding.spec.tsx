import { Cell, If, runPendingSetupEffects } from 'retend';
import { useElementBounding } from 'retend-utils/hooks';
import { describe, expect, it, vi } from 'vitest';

import { browserSetup, render, timeout } from '../setup';

describe('useElementBounding', () => {
  browserSetup();

  it('goes back to 0 when the element is removed', async () => {
    const show = Cell.source(true);
    let bounding!: ReturnType<typeof useElementBounding>;
    const Box = () => {
      const ref = Cell.source<HTMLDivElement | null>(null);
      bounding = useElementBounding(ref);
      return <div ref={ref} style={{ width: '120px', height: '60px' }} />;
    };
    const element = render(<div>{If(show, Box)}</div>);
    window.document.body.append(element);
    await runPendingSetupEffects();
    await vi.waitFor(() => expect(bounding.width.get()).toBe(120));

    show.set(false);
    await timeout(30);

    expect(bounding.width.get()).toBe(0);
    expect(bounding.height.get()).toBe(0);
  });

  it('keeps the last values with reset: false when a frame update is still waiting', async () => {
    // Frames run only when the test says, so none can slip in before the
    // element is removed.
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    const requestFrame = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        frames.set(nextFrame, callback);
        return nextFrame++;
      });
    const cancelFrame = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((id) => {
        frames.delete(id);
      });
    const runFrames = () => {
      const waiting = [...frames.values()];
      frames.clear();
      for (const callback of waiting) callback(performance.now());
    };

    try {
      const show = Cell.source(true);
      let bounding!: ReturnType<typeof useElementBounding>;
      const Box = () => {
        const ref = Cell.source<HTMLDivElement | null>(null);
        bounding = useElementBounding(ref, {
          reset: false,
          updateTiming: 'next-frame',
        });
        return <div ref={ref} style={{ width: '120px', height: '60px' }} />;
      };
      const element = render(<div>{If(show, Box)}</div>);
      window.document.body.append(element);
      await runPendingSetupEffects();
      runFrames();
      expect(bounding.width.get()).toBe(120);
      const box = element.querySelector('div') as HTMLDivElement;

      // A style change asks for an update on the next frame, and the element
      // goes away before that frame.
      box.style.width = '200px';
      await vi.waitFor(() => expect(frames.size).toBeGreaterThan(0));
      show.set(false);
      runFrames();

      expect(bounding.width.get()).toBe(120);
    } finally {
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
    }
  });
});
