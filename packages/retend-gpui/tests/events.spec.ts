import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  GpuiFocusEvent,
  GpuiElementResizeEvent,
  GpuiFileDragEvent,
  GpuiResourceEvent,
  GpuiInputEvent,
  GpuiKeyboardEvent,
  GpuiMouseEvent,
  GpuiScrollEvent,
  GpuiTransitionEvent,
  GpuiWheelEvent,
  createNativeEvent,
} from '../source/events';
import { RetendGpuiRenderer } from '../source/gpui-renderer';
import { NativeEventId } from '../source/native/protocol.generated';
import { GpuiDivElement, type GpuiElement } from '../source/tree/nodes';
import { appendNodes } from '../source/tree/operations';
import { createRenderer, disposeRenderers } from './helpers';

afterEach(disposeRenderers);

/** Detached `<div>` elements created the way the renderer creates them. */
function divs(count: number): GpuiElement[] {
  const renderer = createRenderer();
  return Array.from({ length: count }, () => renderer.createContainer('div'));
}

function div(): GpuiElement {
  return divs(1)[0];
}

function tree(): [GpuiElement, GpuiElement, GpuiElement] {
  const [root, parent, target] = divs(3);
  appendNodes(root, parent);
  appendNodes(parent, target);
  return [root, parent, target];
}

describe('Retend GPUI event dispatch', () => {
  it('dispatches capture, target, and bubble over a snapshotted logical path', () => {
    const [root, parent, target] = tree();
    const order: string[] = [];
    const path: EventTarget[][] = [];

    root.addEventListener(
      'click',
      (event) => {
        order.push('root-capture');
        path.push(event.composedPath());
        parent.parent = null;
      },
      true
    );
    parent.addEventListener('click', () => order.push('parent-capture'), true);
    target.addEventListener('click', (event) => {
      order.push(`target-${event.eventPhase}`);
      expect(event.target).toBe(target);
      expect(event.currentTarget).toBe(target);
    });
    parent.addEventListener('click', () => order.push('parent-bubble'));
    root.addEventListener('click', () => order.push('root-bubble'));

    target.dispatchEvent(new Event('click', { bubbles: true }));

    expect(order).toEqual([
      'root-capture',
      'parent-capture',
      `target-${Event.AT_TARGET}`,
      'parent-bubble',
      'root-bubble',
    ]);
    expect(path[0]).toEqual([target, parent, root]);
  });

  it('snapshots each node listener list while honoring removals before their turn', () => {
    const target = div();
    const calls: string[] = [];
    const removed = () => calls.push('removed');
    const added = () => calls.push('added');

    target.addEventListener('custom', () => {
      calls.push('first');
      target.removeEventListener('custom', removed);
      target.addEventListener('custom', added);
    });
    target.addEventListener('custom', removed);

    target.dispatchEvent(new Event('custom'));
    expect(calls).toEqual(['first']);

    target.dispatchEvent(new Event('custom'));
    expect(calls).toEqual(['first', 'first', 'added']);
  });

  it('implements stopPropagation and stopImmediatePropagation independently', () => {
    const [root, parent, target] = tree();
    const calls: string[] = [];

    parent.addEventListener('click', (event) => {
      calls.push('parent-1');
      event.stopPropagation();
    });
    parent.addEventListener('click', () => calls.push('parent-2'));
    root.addEventListener('click', () => calls.push('root'));
    target.dispatchEvent(new Event('click', { bubbles: true }));
    expect(calls).toEqual(['parent-1', 'parent-2']);

    calls.length = 0;
    const target2 = div();
    target2.addEventListener('click', (event) => {
      calls.push('target-1');
      event.stopImmediatePropagation();
    });
    target2.addEventListener('click', () => calls.push('target-2'));
    target2.dispatchEvent(new Event('click', { bubbles: true }));
    expect(calls).toEqual(['target-1']);
  });

  it('captures but does not bubble non-bubbling native events', () => {
    const [root, , target] = tree();
    const calls: string[] = [];

    root.addEventListener('mouseenter', () => calls.push('capture'), true);
    root.addEventListener('mouseenter', () => calls.push('bubble'));
    target.addEventListener('mouseenter', () => calls.push('target'));
    target.dispatchEvent(new Event('mouseenter', { bubbles: true }));

    expect(calls).toEqual(['capture', 'target']);
  });

  it('returns false only when a cancelable Retend-side default is prevented', () => {
    const target = div();
    target.addEventListener('custom', (event) => event.preventDefault());

    expect(
      target.dispatchEvent(new Event('custom', { cancelable: true }))
    ).toBe(false);
    expect(target.dispatchEvent(new Event('custom'))).toBe(true);
  });

  it('restores dispatch state so the same Event can be dispatched again', () => {
    const [first, second] = divs(2);
    const event = new Event('custom');

    first.dispatchEvent(event);
    expect(event.target).toBe(first);
    expect(event.currentTarget).toBeNull();
    expect(event.eventPhase).toBe(Event.NONE);
    expect(event.composedPath()).toEqual([]);

    second.dispatchEvent(event);
    expect(event.target).toBe(second);
    expect(event.eventPhase).toBe(Event.NONE);
  });

  it('reports listener exceptions and continues the remaining listeners', () => {
    const renderer = new RetendGpuiRenderer();
    const reportListenerError = vi
      .spyOn(renderer, 'reportListenerError')
      .mockImplementation(() => {});
    const target = new GpuiDivElement(1, renderer.host, renderer);
    const second = vi.fn();
    target.addEventListener('custom', () => {
      throw new Error('listener failed');
    });
    target.addEventListener('custom', second);

    target.dispatchEvent(new Event('custom'));

    expect(reportListenerError).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
  });

  it('creates typed native events with pointer and keyboard payloads', () => {
    const mouse = createNativeEvent({
      eventId: NativeEventId.MouseDown,
      targetId: 1,
      timeStamp: 12.5,
      clientX: 20,
      clientY: 30,
      button: 2,
      buttons: 2,
      detail: 3,
      altKey: true,
      ctrlKey: false,
      metaKey: true,
      shiftKey: true,
    });
    expect(mouse).toBeInstanceOf(GpuiMouseEvent);
    expect(mouse?.bubbles).toBe(true);
    expect((mouse as GpuiMouseEvent).clientX).toBe(20);
    expect((mouse as GpuiMouseEvent).clientY).toBe(30);
    expect((mouse as GpuiMouseEvent).button).toBe(2);
    expect((mouse as GpuiMouseEvent).buttons).toBe(2);
    expect((mouse as GpuiMouseEvent).detail).toBe(3);
    expect(mouse?.timeStamp).toBe(12.5);

    const keyboard = createNativeEvent({
      eventId: NativeEventId.KeyDown,
      targetId: 1,
      timeStamp: 15,
      key: 'a',
      keyChar: 'A',
      repeat: true,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: true,
    });
    expect(keyboard).toBeInstanceOf(GpuiKeyboardEvent);
    expect((keyboard as GpuiKeyboardEvent).key).toBe('a');
    expect((keyboard as GpuiKeyboardEvent).keyChar).toBe('A');
    expect((keyboard as GpuiKeyboardEvent).repeat).toBe(true);
    expect((keyboard as GpuiKeyboardEvent).shiftKey).toBe(true);

    const input = createNativeEvent({
      eventId: NativeEventId.Input,
      targetId: 1,
      timeStamp: 15.5,
      value: 'edited',
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(input).toBeInstanceOf(GpuiInputEvent);
    expect(input.type).toBe('input');
    expect(input.bubbles).toBe(true);
    expect(input.cancelable).toBe(false);
    expect((input as GpuiInputEvent).value).toBe('edited');

    const focus = createNativeEvent({
      eventId: NativeEventId.Focus,
      targetId: 1,
      timeStamp: 16,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(focus).toBeInstanceOf(GpuiFocusEvent);
    expect(focus.bubbles).toBe(false);
    expect(focus.cancelable).toBe(false);
    expect(focus.timeStamp).toBe(16);

    const scroll = createNativeEvent({
      eventId: NativeEventId.Scroll,
      targetId: 1,
      timeStamp: 17,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      scrollX: 12,
      scrollY: 34,
    });
    expect(scroll).toBeInstanceOf(GpuiScrollEvent);
    expect(scroll.type).toBe('scroll');
    expect(scroll.bubbles).toBe(false);
    expect(scroll.cancelable).toBe(false);
    expect(scroll.timeStamp).toBe(17);
    expect((scroll as GpuiScrollEvent).scrollX).toBe(12);
    expect((scroll as GpuiScrollEvent).scrollY).toBe(34);
  });

  it('makes passive listeners unable to prevent default', () => {
    const target = div();
    const event = new Event('custom', { cancelable: true });
    target.addEventListener('custom', (current) => current.preventDefault(), {
      passive: true,
    });

    expect(target.dispatchEvent(event)).toBe(true);
    expect(event.defaultPrevented).toBe(false);
  });

  it('keeps mousedownoutside target-only even with ancestor capture listeners', () => {
    const [root, parent, target] = tree();
    const calls: string[] = [];
    root.addEventListener(
      'mousedownoutside',
      () => calls.push('root-capture'),
      true
    );
    parent.addEventListener(
      'mousedownoutside',
      () => calls.push('parent-capture'),
      true
    );
    parent.addEventListener('mousedownoutside', () =>
      calls.push('parent-bubble')
    );
    target.addEventListener('mousedownoutside', () => calls.push('target'));

    target.dispatchEvent(new Event('mousedownoutside', { bubbles: true }));

    expect(calls).toEqual(['target']);
  });

  it('synchronizes only the first and last listener for native-backed types', () => {
    const renderer = new RetendGpuiRenderer();
    const nativeSubscriptionChanged = vi
      .spyOn(renderer, 'nativeSubscriptionChanged')
      .mockImplementation(() => {});
    const target = new GpuiDivElement(1, renderer.host, renderer);
    const first = () => {};
    const second = () => {};

    target.addEventListener('click', first);
    target.addEventListener('click', second);
    target.removeEventListener('click', first);
    target.removeEventListener('click', second);
    target.addEventListener('scroll', first);
    target.removeEventListener('scroll', first);
    target.addEventListener('wheel', first);
    target.removeEventListener('wheel', first);
    target.addEventListener('custom', first);

    expect(nativeSubscriptionChanged.mock.calls).toEqual([
      [target, NativeEventId.Click, true],
      [target, NativeEventId.Click, false],
      [target, NativeEventId.Scroll, true],
      [target, NativeEventId.Scroll, false],
      [target, NativeEventId.Wheel, true],
      [target, NativeEventId.Wheel, false],
    ]);
  });

  it('creates wheel events with raw deltas, units, phase and modifiers', () => {
    const event = createNativeEvent({
      eventId: NativeEventId.Wheel,
      targetId: 1,
      timeStamp: 42,
      clientX: 20,
      clientY: 30,
      deltaX: -1.5,
      deltaY: 2.5,
      deltaMode: 1,
      touchPhase: 'ended',
      altKey: true,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    });
    expect(event).toBeInstanceOf(GpuiWheelEvent);
    expect(event).toMatchObject({
      type: 'wheel',
      timeStamp: 42,
      bubbles: true,
      cancelable: false,
      clientX: 20,
      clientY: 30,
      deltaX: -1.5,
      deltaY: 2.5,
      deltaMode: 1,
      touchPhase: 'ended',
      altKey: true,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    });
    event.preventDefault();
    expect(event.defaultPrevented).toBe(false);
  });

  it('creates typed transition events with property and elapsed payloads', () => {
    const run = createNativeEvent({
      eventId: NativeEventId.TransitionRun,
      targetId: 1,
      timeStamp: 20,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      propertyName: 'opacity',
      elapsedTime: 0,
    });
    expect(run).toBeInstanceOf(GpuiTransitionEvent);
    expect(run.type).toBe('transitionrun');
    expect(run.bubbles).toBe(true);
    expect((run as GpuiTransitionEvent).propertyName).toBe('opacity');
    expect((run as GpuiTransitionEvent).elapsedTime).toBe(0);
    expect(run.timeStamp).toBe(20);

    const end = createNativeEvent({
      eventId: NativeEventId.TransitionEnd,
      targetId: 1,
      timeStamp: 21,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      propertyName: 'width',
      elapsedTime: 0.2,
    });
    expect(end).toBeInstanceOf(GpuiTransitionEvent);
    expect(end.type).toBe('transitionend');
    expect((end as GpuiTransitionEvent).propertyName).toBe('width');
    expect((end as GpuiTransitionEvent).elapsedTime).toBe(0.2);
  });

  it('synchronizes native subscriptions for transition event types', () => {
    const renderer = new RetendGpuiRenderer();
    const nativeSubscriptionChanged = vi
      .spyOn(renderer, 'nativeSubscriptionChanged')
      .mockImplementation(() => {});
    const target = new GpuiDivElement(1, renderer.host, renderer);
    const listener = () => {};

    target.addEventListener('transitionrun', listener);
    target.addEventListener('transitionstart', listener);
    target.addEventListener('transitionend', listener);
    target.addEventListener('transitioncancel', listener);
    target.removeEventListener('transitionrun', listener);
    target.removeEventListener('transitionstart', listener);
    target.removeEventListener('transitionend', listener);
    target.removeEventListener('transitioncancel', listener);

    expect(nativeSubscriptionChanged.mock.calls).toEqual([
      [target, NativeEventId.TransitionRun, true],
      [target, NativeEventId.TransitionStart, true],
      [target, NativeEventId.TransitionEnd, true],
      [target, NativeEventId.TransitionCancel, true],
      [target, NativeEventId.TransitionRun, false],
      [target, NativeEventId.TransitionStart, false],
      [target, NativeEventId.TransitionEnd, false],
      [target, NativeEventId.TransitionCancel, false],
    ]);
  });

  it('creates typed image load/error events without bubbling', () => {
    const load = createNativeEvent({
      eventId: NativeEventId.Load,
      targetId: 1,
      timeStamp: 22,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(load).toBeInstanceOf(GpuiResourceEvent);
    expect(load.type).toBe('load');
    expect(load.bubbles).toBe(false);
    expect(load.cancelable).toBe(false);
    expect(load.timeStamp).toBe(22);

    const error = createNativeEvent({
      eventId: NativeEventId.Error,
      targetId: 2,
      timeStamp: 23,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(error).toBeInstanceOf(GpuiResourceEvent);
    expect(error.type).toBe('error');
    expect(error.bubbles).toBe(false);
  });

  it('creates resize and file drag events for the listening element only', () => {
    const base = {
      targetId: 1,
      timeStamp: 5,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    };
    const resize = createNativeEvent({
      ...base,
      eventId: NativeEventId.Resize,
      width: 40,
      height: 20,
    });
    expect(resize).toBeInstanceOf(GpuiElementResizeEvent);
    expect(resize).toMatchObject({ width: 40, height: 20, bubbles: false });

    for (const [eventId, type] of [
      [NativeEventId.DragEnter, 'dragenter'],
      [NativeEventId.DragLeave, 'dragleave'],
      [NativeEventId.Drop, 'drop'],
    ] as const) {
      const files = ['/tmp/a.txt'];
      const event = createNativeEvent({ ...base, eventId, files });
      expect(event).toBeInstanceOf(GpuiFileDragEvent);
      expect(event).toMatchObject({
        type,
        files,
        bubbles: false,
        cancelable: type !== 'dragleave',
      });
      event.preventDefault();
      expect(event.defaultPrevented).toBe(type !== 'dragleave');
    }
  });

  it('uses the shared resource event for audio completion', () => {
    const ended = createNativeEvent({
      eventId: NativeEventId.Ended,
      targetId: 3,
      timeStamp: 24,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(ended).toBeInstanceOf(GpuiResourceEvent);
    expect(ended.type).toBe('ended');
    expect(ended.bubbles).toBe(false);
    expect(ended.cancelable).toBe(false);
    expect(ended.timeStamp).toBe(24);
  });

  it('captures but does not bubble image load/error events', () => {
    const [root, , target] = tree();
    const calls: string[] = [];

    root.addEventListener('load', () => calls.push('capture'), true);
    root.addEventListener('load', () => calls.push('bubble'));
    target.addEventListener('load', () => calls.push('target'));
    target.dispatchEvent(new Event('load', { bubbles: true }));

    expect(calls).toEqual(['capture', 'target']);
  });

  it('synchronizes native subscriptions for image event types', () => {
    const renderer = new RetendGpuiRenderer();
    const nativeSubscriptionChanged = vi
      .spyOn(renderer, 'nativeSubscriptionChanged')
      .mockImplementation(() => {});
    const target = new GpuiDivElement(1, renderer.host, renderer);
    const listener = () => {};

    target.addEventListener('load', listener);
    target.addEventListener('error', listener);
    target.removeEventListener('load', listener);
    target.removeEventListener('error', listener);

    expect(nativeSubscriptionChanged.mock.calls).toEqual([
      [target, NativeEventId.Load, true],
      [target, NativeEventId.Error, true],
      [target, NativeEventId.Load, false],
      [target, NativeEventId.Error, false],
    ]);
  });
});
