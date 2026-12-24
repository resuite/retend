import { Cell } from 'retend';
import { describe, expect, it } from 'vitest';

import { browserSetup, render, timeout, vDomSetup } from './setup.tsx';

const runTests = () => {
  it('should handle single class string', () => {
    const element = render(<div class="container" />);
    expect(element.getAttribute('class')).toBe('container');
  });

  it('should handle multiple classes string', () => {
    const element = render(<div class="main-content container" />);
    expect(element.getAttribute('class')).toBe('main-content container');
  });

  it('should handle class as array of strings', () => {
    const element = render(<div class={['container', 'main-content']} />);
    expect(element.getAttribute('class')).toBe('container main-content');
  });

  it('should handle class as object with truthy values', () => {
    const element = render(<div class={{ container: true }} />);
    expect(element.getAttribute('class')).toBe('container');
  });

  it('should handle class as object with falsy values', () => {
    const element = render(<div class={{ container: false }} />);
    const cls = element.getAttribute('class');
    expect(cls === null || cls === '').toBe(true);
  });

  it('should handle reactive class name', () => {
    const className = Cell.source('container');
    const element = render(<div class={className} />);
    expect(element.getAttribute('class')).toBe('container');

    className.set('updated');
    expect(element.getAttribute('class')).toBe('updated');
  });

  it('should handle nested reactive class array', () => {
    const className = Cell.source('container');
    const activityClass = Cell.derived(() =>
      className.get() === 'container' ? 'active' : 'inactive'
    );
    const element = render(
      <div
        class={[className, activityClass, 'main-content', { hidden: false }]}
      />
    );
    expect(element.getAttribute('class')).toBe('container active main-content');

    className.set('changed');
    const classes = element.getAttribute('class')?.split(' ') || [];
    expect(classes).toContain('changed');
    expect(classes).toContain('inactive');
    expect(classes).toContain('main-content');
    expect(classes.length).toBe(3);
  });

  it('should ignore falsy values in class array', () => {
    const element = render(
      <div
        class={[
          'container',
          false,
          'main-content',
          null,
          undefined,
          'extra-style',
        ]}
      />
    );
    expect(element.getAttribute('class')).toBe(
      'container main-content extra-style'
    );
  });

  it('should ignore falsy values in reactive class object', async () => {
    const isContainer = Cell.source(true);
    const isCard = Cell.source(false);
    const element = render(
      <div
        class={[
          { isCard },
          {
            container: isContainer,
            hidden: false,
            'another-false': null,
            'yet-another': undefined,
          },
        ]}
      />
    );

    expect(element.getAttribute('class')).toBe('container');

    isContainer.set(false);
    isCard.set(true);
    await timeout();

    expect(element.getAttribute('class')).toBe('isCard');
  });

  it('should handle div with no class attribute', () => {
    const element = render(<div />);
    expect(element.getAttribute('class')).toBeNull();
  });

  it('should handle div with empty class attribute', () => {
    const element = render(<div class="" />);
    const cls = element.getAttribute('class');
    expect(cls === null || cls === '').toBe(true);
  });

  it('should handle nested arrays flattened', () => {
    //@ts-ignore
    const element = render(<div class={['container', ['nested', 'array']]} />);
    expect(element.getAttribute('class')).toBe('container nested array');
  });

  it('should handle object with number keys', () => {
    //@ts-ignore
    const element = render(<div class={{ 123: true, container: true }} />);
    expect(element.getAttribute('class')).toBe('123 container');
  });

  it('should handle special characters in class names', () => {
    const element = render(<div class="class-with-!@#$%^&*_chars" />);
    expect(element.getAttribute('class')).toBe('class-with-!@#$%^&*_chars');
  });

  it('should handle mixed array and object', () => {
    const element = render(
      <div class={['container', { 'main-content': true }, 'extra-class']} />
    );
    expect(element.getAttribute('class')).toBe(
      'container main-content extra-class'
    );
  });

  it('should handle span with single class', () => {
    const element = render(<span class="text-primary" />);
    expect(element.getAttribute('class')).toBe('text-primary');
  });

  it('should handle span with multiple classes', () => {
    const element = render(<span class="text-primary bold" />);
    expect(element.getAttribute('class')).toBe('text-primary bold');
  });

  it('should handle span with class array', () => {
    const element = render(<span class={['text-secondary', 'italic']} />);
    expect(element.getAttribute('class')).toBe('text-secondary italic');
  });

  it('should handle span with class object primary true', () => {
    const element = render(<span class={{ 'text-primary': true }} />);
    expect(element.getAttribute('class')).toBe('text-primary');
  });

  it('should handle span with class object secondary false', () => {
    const element = render(<span class={{ 'text-secondary': false }} />);
    const cls = element.getAttribute('class');
    expect(cls === null || cls === '').toBe(true);
  });

  it('should handle span with class object primary and bold', () => {
    const element = render(
      <span class={{ 'text-primary': true, bold: true }} />
    );
    expect(element.getAttribute('class')).toBe('text-primary bold');
  });

  it('should handle span with class object secondary true italic false', () => {
    const element = render(
      <span class={{ 'text-secondary': true, italic: false }} />
    );
    expect(element.getAttribute('class')).toBe('text-secondary');
  });

  it('should handle span class array and single string', () => {
    const element = render(<span class={['text-primary', 'bold']} />);
    expect(element.getAttribute('class')).toBe('text-primary bold');
  });

  it('should handle span class object with many styles', () => {
    const element = render(
      <span class={{ 'text-primary': true, bold: true, italic: true }} />
    );
    expect(element.getAttribute('class')).toBe('text-primary bold italic');
  });

  it('should handle span class array falsy and strings', () => {
    const element = render(
      <span class={['text-primary', null, 'bold', undefined, false]} />
    );
    expect(element.getAttribute('class')).toBe('text-primary bold');
  });
};

/** The element's class names, read in a way the browser and the VDom share. */
const classesOf = (element: Element) =>
  (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);

const runClassListTests = () => {
  it('should handle a reactive class that becomes false or a list of names', () => {
    const isActive = Cell.source(true);
    const activeClass = Cell.derived(() => isActive.get() && 'active');
    const listClass = Cell.source<string[]>(['a']);
    const element = render(
      <div class={['btn', activeClass, listClass]} />
    ) as HTMLElement;

    isActive.set(false);
    listClass.set(['b', 'c']);

    expect(classesOf(element)).toContain('btn');
    expect(classesOf(element)).not.toContain('active');
    expect(classesOf(element)).not.toContain('a');
    expect(classesOf(element)).toContain('b');
    expect(classesOf(element)).toContain('c');
  });

  it('should keep updating a reactive class after a value with extra spaces', () => {
    const className = Cell.source('foo');
    const element = render(<div class={[className]} />) as HTMLElement;

    className.set(' bar  baz ');
    expect(classesOf(element)).toContain('bar');
    expect(classesOf(element)).toContain('baz');

    className.set('qux');
    expect(classesOf(element)).not.toContain('bar');
    expect(classesOf(element)).not.toContain('baz');
    expect(classesOf(element)).toContain('qux');
  });

  it('should toggle a class object key that has extra spaces', () => {
    const on = Cell.source(true);
    const element = render(
      <div class={{ 'first second': on }} />
    ) as HTMLElement;

    on.set(false);
    expect(classesOf(element)).not.toContain('first');
    on.set(true);
    expect(classesOf(element)).toContain('first');
    expect(classesOf(element)).toContain('second');
  });
};

describe('Class Attribute', () => {
  describe('Class lists', () => {
    describe('Browser', () => {
      browserSetup();
      runClassListTests();
    });

    describe('VDom', () => {
      vDomSetup();
      runClassListTests();
    });
  });

  describe('Browser', () => {
    browserSetup();
    runTests();
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
