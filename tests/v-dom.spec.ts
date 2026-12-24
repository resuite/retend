import { renderToString } from 'retend-server/client';
import { VWindow } from 'retend-server/v-dom';
import { describe, expect, it } from 'vitest';

import { updatePageMeta } from '../packages/retend-server/source/meta.js';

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

  it('leaves the host alone when a shadow root is removed', () => {
    const window = new VWindow();
    const host = window.document.createElement('div');
    const child = window.document.createElement('span');
    host.append(child);
    const shadowRoot = host.attachShadow({ mode: 'open' });

    shadowRoot.remove();

    expect(host.childNodes).toEqual([child]);
    expect(host.shadowRoot).toBe(shadowRoot);
  });

  it('links content set with innerHTML to its element', () => {
    const window = new VWindow();
    const div = window.document.createElement('div');
    div.innerHTML = '<b>hi</b>';

    expect(div.childNodes[0].parentNode).toBe(div);
  });
});

describe('VDOM elements', () => {
  it('refuses attribute names that would end the attribute or the tag', () => {
    const window = new VWindow();
    const div = window.document.createElement('div');

    for (const name of [
      '"><script>alert(1)</script><x',
      'a b',
      'a=b',
      'a/b',
      '',
    ]) {
      expect(() => div.setAttribute(name, '')).toThrow();
    }
    div.setAttribute('data-ok', '1');
    div.setAttribute('xlink:href', '#a');
    expect(renderToString(div, window)).toBe(
      '<div data-ok="1" xlink:href="#a"></div>'
    );
  });

  it('keeps class names unique and leaves out empty ones', () => {
    const window = new VWindow();
    const div = window.document.createElement('div');
    div.classList.add('foo');
    div.classList.add('foo', '', 'bar');

    expect(div.getAttribute('class')).toBe('foo bar');
  });

  it('reads and writes inline styles through style', () => {
    const window = new VWindow();
    const div = window.document.createElement('div');

    div.style.setProperty('color', 'red');
    div.style.setProperty('--gap', '4px');
    expect(div.getAttribute('style')).toBe('color: red; --gap: 4px');
    expect(div.style.getPropertyValue('--gap')).toBe('4px');

    div.style.removeProperty('color');
    expect(div.getAttribute('style')).toBe('--gap: 4px');
    div.style.removeProperty('--gap');
    expect(div.getAttribute('style')).toBeNull();
  });

  it('finds the html element with querySelector', () => {
    const window = new VWindow();
    const { document } = window;

    expect(document.querySelector('html')).toBe(document.documentElement);
    expect(document.querySelectorAll('html')).toEqual([
      document.documentElement,
    ]);
  });

  it('adds a charset meta tag as the first child of the head', () => {
    const window = new VWindow();
    const { document } = window;
    const title = document.createElement('title');
    document.head.append(title);

    updatePageMeta({ charset: 'utf-8' }, document);

    const [first] = document.head.childNodes;
    expect(first.tagName).toBe('META');
    expect(first.parentNode).toBe(document.head);
    expect(document.head.childNodes).toHaveLength(2);
  });
});

describe('Server HTML of text-only elements', () => {
  it('keeps </script> in script text from ending the script', () => {
    const window = new VWindow();
    const script = window.document.createElement('script');
    script.setAttribute('type', 'application/json');
    script.append(
      JSON.stringify({ x: '</script><img src=x onerror=alert(1)>' })
    );

    const html = renderToString(script, window);
    expect(html).not.toContain('</script><img');
    expect(html).toContain('<\\/script><img');
    // The escaped text still reads as the same JSON.
    const text = html.slice(
      html.indexOf('>') + 1,
      html.lastIndexOf('</script>')
    );
    expect(JSON.parse(text).x).toBe('</script><img src=x onerror=alert(1)>');
  });

  it('keeps </style> in style text from ending the style', () => {
    const window = new VWindow();
    const style = window.document.createElement('style');
    style.append('a::after { content: "</STYLE><b>x</b>"; }');

    const html = renderToString(style, window);
    expect(html).not.toContain('</STYLE><b>');
    expect(html.match(/<\/style>/gi)).toHaveLength(1);
  });

  it('leaves comments out of title, textarea, script and style', () => {
    const window = new VWindow();
    for (const tag of ['title', 'textarea', 'script', 'style']) {
      const element = window.document.createElement(tag);
      element.append(
        window.document.createComment('retend:range-start'),
        'Home',
        window.document.createComment('retend:range-end')
      );
      expect(renderToString(element, window)).toBe(`<${tag}>Home</${tag}>`);
    }
  });

  it('keeps script text from swallowing the rest of the page', () => {
    const window = new VWindow();
    const page = window.document.createElement('div');
    const script = window.document.createElement('script');
    script.setAttribute('type', 'application/json');
    const text = '{"bio":"<!--<script></script>"}';
    // The tags are split over text nodes, which the parser joins.
    script.append(text.slice(0, 16), text.slice(16));
    const after = window.document.createElement('p');
    page.append(script, after);

    const html = renderToString(page as never, window);
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    expect(parsed.querySelector('div > p')).not.toBeNull();
    const parsedText = parsed.querySelector('script')?.textContent ?? '';
    expect(JSON.parse(parsedText)).toEqual(JSON.parse(text));
  });

  it('keeps a data URI whole when another style changes', () => {
    const window = new VWindow();
    const element = window.document.createElement('div');
    const image = 'url(data:image/png;base64,AAAA)';
    const quoted = 'url("data:image/svg+xml;utf8,<svg>)</svg>")';
    element.setAttribute('style', `background: ${image}; mask: ${quoted}`);

    element.style.setProperty('color', 'red');
    expect(element.style.getPropertyValue('background')).toBe(image);
    expect(element.getAttribute('style')).toBe(
      `background: ${image}; mask: ${quoted}; color: red`
    );
  });
});
