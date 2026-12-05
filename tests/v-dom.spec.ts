import { VWindow } from 'retend-server/v-dom';
import { describe, expect, it } from 'vitest';

describe('VDOM node ownership', () => {
  it('detaches moved nodes before replaceWith()', () => {
    const window = new VWindow();
    const source = window.document.createElement('div');
    const targetParent = window.document.createElement('section');
    const moved = window.document.createElement('span');
    const target = window.document.createElement('p');

    source.append(moved);
    targetParent.append(target);

    target.replaceWith(moved);

    expect(source.childNodes).toEqual([]);
    expect(targetParent.childNodes).toEqual([moved]);
    expect(moved.parentNode).toBe(targetParent);
    expect(target.parentNode).toBeNull();
  });

  it('detaches moved nodes before replaceChildren()', () => {
    const window = new VWindow();
    const source = window.document.createElement('div');
    const target = window.document.createElement('section');
    const moved = window.document.createElement('span');
    const oldChild = window.document.createElement('p');

    source.append(moved);
    target.append(oldChild);

    target.replaceChildren(moved);

    expect(source.childNodes).toEqual([]);
    expect(target.childNodes).toEqual([moved]);
    expect(moved.parentNode).toBe(target);
    expect(oldChild.parentNode).toBeNull();
  });

  it('moves a later sibling earlier with after()', () => {
    const window = new VWindow();
    const parent = window.document.createElement('div');
    const a = window.document.createElement('a');
    const b = window.document.createElement('b');
    const c = window.document.createElement('i');
    parent.append(a, b, c);

    a.after(c);

    expect(parent.childNodes).toEqual([a, c, b]);
    expect(c.parentNode).toBe(parent);
  });

  it('keeps every node in place when after() is given the node itself', () => {
    const window = new VWindow();
    const parent = window.document.createElement('div');
    const a = window.document.createElement('a');
    const b = window.document.createElement('b');
    const c = window.document.createElement('i');
    parent.append(a, b, c);

    a.after(a, c);

    expect(parent.childNodes).toEqual([a, c, b]);
    expect(a.parentNode).toBe(parent);
    expect(c.parentNode).toBe(parent);
  });

  it('moves nodes with before(), including the node itself', () => {
    const window = new VWindow();
    const parent = window.document.createElement('div');
    const a = window.document.createElement('a');
    const b = window.document.createElement('b');
    const c = window.document.createElement('i');
    parent.append(a, b, c);

    c.before(c, a);
    expect(parent.childNodes).toEqual([b, c, a]);

    b.before(a);
    expect(parent.childNodes).toEqual([a, b, c]);
    expect(a.parentNode).toBe(parent);
  });
});
