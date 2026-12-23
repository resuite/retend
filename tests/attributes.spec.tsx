import {
  Cell,
  For,
  If,
  Switch,
  createUnique,
  runPendingSetupEffects,
} from 'retend';
import { Teleport } from 'retend-web';
import { describe, expect, it } from 'vitest';

import { browserSetup, render, timeout, vDomSetup } from './setup.tsx';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const MATH_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

const runTests = () => {
  it('should set an attribute on an element', () => {
    const element = render(<div class="card">Hello, world!</div>);
    expect(element.getAttribute('class')).toBe('card');
  });

  it('should set a reactive attribute on an element', () => {
    const id = Cell.source('id');
    const element = render(<div id={id}>Hello, world!</div>);
    expect(element.getAttribute('id')).toBe('id');
    id.set('another-id');
    expect(element.getAttribute('id')).toBe('another-id');
  });

  it('should set a reactive transform attribute on an SVG group', () => {
    const offset = Cell.source(10);
    const transform = Cell.derived(() => `translate(${offset.get()} 0)`);
    const element = render(
      <svg>
        <g transform={transform} />
      </svg>
    );
    const group = element.querySelector('g');

    expect(group?.getAttribute('transform')).toBe('translate(10 0)');
    offset.set(20);
    expect(group?.getAttribute('transform')).toBe('translate(20 0)');
  });

  it('should remove a hyphenated attribute when its reactive camelCase prop is cleared', () => {
    const width = Cell.source<number | undefined>(2);
    const element = render(
      <svg>
        <path strokeWidth={width} />
      </svg>
    );
    const path = element.querySelector('path');

    expect(String(path?.getAttribute('stroke-width'))).toBe('2');
    width.set(undefined);
    expect(path?.getAttribute('stroke-width')).toBeNull();
  });

  it('should write camelCase HTML props as their lowercase attributes', () => {
    const element = render(
      <form noValidate encType="text/plain">
        <input readOnly />
        <table>
          <tbody>
            <tr>
              <td colSpan={2} rowSpan={3} />
            </tr>
          </tbody>
        </table>
        <img srcSet="a.png 1x" crossOrigin="anonymous" />
      </form>
    );
    const input = element.querySelector('input');
    const cell = element.querySelector('td');
    const image = element.querySelector('img');

    expect(element.getAttribute('novalidate')).not.toBeNull();
    expect(element.getAttribute('enctype')).toBe('text/plain');
    expect(input?.getAttribute('readonly')).not.toBeNull();
    expect(input?.getAttribute('read-only')).toBeNull();
    expect(String(cell?.getAttribute('colspan'))).toBe('2');
    expect(String(cell?.getAttribute('rowspan'))).toBe('3');
    expect(image?.getAttribute('srcset')).toBe('a.png 1x');
    expect(image?.getAttribute('crossorigin')).toBe('anonymous');
  });
};

describe('Attributes', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();

    it('should show a reactive value after the user has typed in the field', () => {
      const text = Cell.source('hello');
      const input = render(<input value={text} />) as HTMLInputElement;

      // The user types, so the attribute no longer sets what is shown.
      input.value = 'typed';
      text.set('');
      expect(input.value).toBe('');
      text.set('again');
      expect(input.value).toBe('again');
    });

    it('should keep what the user typed until the value changes', () => {
      const text = Cell.source('hello');
      const label = Cell.source('a');
      const input = render(
        <input value={text} aria-label={label} />
      ) as HTMLInputElement;

      input.value = 'typed';
      label.set('b');
      expect(input.value).toBe('typed');
    });

    it('should check and uncheck a box after the user has clicked it', () => {
      const checked = Cell.source(false);
      const box = render(
        <input type="checkbox" checked={checked} />
      ) as HTMLInputElement;

      box.click();
      expect(box.checked).toBe(true);
      checked.set(true);
      checked.set(false);
      expect(box.checked).toBe(false);
    });

    it('should select the option matching a select value', () => {
      const choice = Cell.source('b');
      const select = render(
        <select value={choice}>
          <option value="a">A</option>
          <option value="b">B</option>
          <option value="c">C</option>
        </select>
      ) as HTMLSelectElement;

      expect(select.value).toBe('b');
      choice.set('c');
      expect(select.value).toBe('c');
    });

    it("should keep the user's choice when the options of a select change", () => {
      const options = Cell.source(['a', 'b']);
      const choice = Cell.source('a');
      const select = render(
        <select value={choice}>
          {For(options, (option) => (
            <option value={option}>{option}</option>
          ))}
        </select>
      ) as HTMLSelectElement;

      select.value = 'b';
      options.set(['a', 'b', 'c']);
      expect(select.value).toBe('b');

      choice.set('c');
      expect(select.value).toBe('c');
    });

    it('should select a value whose option is added later', () => {
      const options = Cell.source(['a']);
      const select = render(
        <select value="b">
          {For(options, (option) => (
            <option value={option}>{option}</option>
          ))}
        </select>
      ) as HTMLSelectElement;

      options.set(['a', 'b']);
      expect(select.value).toBe('b');
    });

    it('should leave elements whose value is not a field without one', () => {
      const element = render(
        <div>
          <progress value={undefined} />
          <ol>
            <li value={undefined}>Item</li>
          </ol>
          <input type="checkbox" value={undefined} />
          <input type="submit" value={undefined} />
        </div>
      ) as HTMLElement;

      expect(element.querySelector('progress')?.position).toBe(-1);
      expect(element.querySelector('li')?.hasAttribute('value')).toBe(false);
      const [checkbox, submit] = element.querySelectorAll('input');
      expect(checkbox.value).toBe('on');
      expect(submit.hasAttribute('value')).toBe(false);
    });

    it('should set the value of a textarea', () => {
      const text = Cell.source('first');
      const textarea = render(<textarea value={text} />) as HTMLTextAreaElement;

      expect(textarea.value).toBe('first');
      textarea.value = 'typed';
      text.set('second');
      expect(textarea.value).toBe('second');
    });

    it('should leave a reactive CSS variable unset while its value is empty', () => {
      const accent = Cell.source<string | undefined>(undefined);
      const element = render(
        <div style={{ '--accent': accent, color: accent }} />
      ) as HTMLElement;
      window.document.body.append(element);

      expect(element.getAttribute('style')).not.toContain('undefined');
      expect(
        getComputedStyle(element).getPropertyValue('--accent').trim()
      ).toBe('');

      accent.set('red');
      expect(element.style.getPropertyValue('--accent')).toBe('red');
    });

    it('should reactively replace and remove event listeners', () => {
      const clicks = Cell.source(0);
      type ClickHandler = (this: HTMLButtonElement, event: MouseEvent) => void;
      const handler = Cell.source<ClickHandler | null | undefined>(function () {
        clicks.set(clicks.get() + 1);
      });
      const element = render(
        <button type="button" onClick={handler}>
          Click
        </button>
      ) as HTMLButtonElement;

      element.dispatchEvent(new MouseEvent('click'));
      expect(clicks.get()).toBe(1);

      handler.set(function () {
        clicks.set(clicks.get() + 10);
      });
      element.dispatchEvent(new MouseEvent('click'));
      expect(clicks.get()).toBe(11);

      handler.set(null);
      element.dispatchEvent(new MouseEvent('click'));
      expect(clicks.get()).toBe(11);
    });

    it('should preserve SVG namespaces and interactivity through component boundaries', () => {
      const clicks = Cell.source(0);
      const IconPart = () => (
        <g id="group">
          <circle
            id="circle"
            cx="10"
            cy="10"
            r="5"
            onClick={() => clicks.set(clicks.get() + 1)}
          />
        </g>
      );
      const element = render(
        <svg id="icon">
          <IconPart />
        </svg>
      );
      const group = element.querySelector('#group');
      const circle = element.querySelector('#circle') as SVGCircleElement;

      expect(element.namespaceURI).toBe(SVG_NAMESPACE);
      expect(group?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(circle.namespaceURI).toBe(SVG_NAMESPACE);

      circle.dispatchEvent(new MouseEvent('click'));
      expect(clicks.get()).toBe(1);
    });

    it('should switch foreignObject descendants back to HTML namespace', () => {
      const ForeignContent = () => <div id="html-content">HTML</div>;
      const element = render(
        <svg id="foreign-root">
          <foreignObject id="foreign-object">
            <ForeignContent />
          </foreignObject>
        </svg>
      );
      const foreignObject = element.querySelector('#foreign-object');
      const content = element.querySelector('#html-content');

      expect(foreignObject?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(content?.namespaceURI).toBe(HTML_NAMESPACE);
      expect(content?.getAttribute('xmlns')).toBeNull();
    });

    it('should preserve MathML namespaces through component boundaries', () => {
      const MathPart = () => (
        <mrow id="math-row">
          <mi id="math-identifier">x</mi>
        </mrow>
      );
      const element = render(
        <math id="math-root">
          <MathPart />
        </math>
      );
      const row = element.querySelector('#math-row');
      const identifier = element.querySelector('#math-identifier');

      expect(element.namespaceURI).toBe(MATH_NAMESPACE);
      expect(row?.namespaceURI).toBe(MATH_NAMESPACE);
      expect(identifier?.namespaceURI).toBe(MATH_NAMESPACE);
    });

    it('should preserve SVG namespaces through reactive If branches', () => {
      const show = Cell.source(true);
      const element = render(
        <svg id="if-svg">
          {If(show, () => (
            <g id="if-group">
              <circle id="if-circle" />
            </g>
          ))}
        </svg>
      );
      let group = element.querySelector('#if-group');
      let circle = element.querySelector('#if-circle');

      expect(group?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(circle?.namespaceURI).toBe(SVG_NAMESPACE);

      show.set(false);
      expect(element.querySelector('#if-group')).toBeNull();

      show.set(true);
      group = element.querySelector('#if-group');
      circle = element.querySelector('#if-circle');
      expect(group?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(circle?.namespaceURI).toBe(SVG_NAMESPACE);
    });

    it('should preserve SVG namespaces through Switch cases', () => {
      const selected = Cell.source('circle');
      const element = render(
        <svg id="switch-svg">
          {Switch(selected, {
            circle: () => <circle id="switch-circle" />,
            rect: () => <rect id="switch-rect" />,
          })}
        </svg>
      );

      expect(element.querySelector('#switch-circle')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );

      selected.set('rect');
      expect(element.querySelector('#switch-rect')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );
    });

    it('should preserve namespaces when teleporting SVG content out of an SVG tree', async () => {
      const target = document.createElement('div');
      target.id = 'svg-teleport-target';
      document.body.append(target);

      const element = render(
        <svg id="teleport-source">
          <Teleport to="#svg-teleport-target">
            <g id="teleported-group">
              <circle id="teleported-circle" />
            </g>
          </Teleport>
        </svg>
      );
      document.body.append(element);
      await runPendingSetupEffects();

      const group = target.querySelector('#teleported-group');
      const circle = target.querySelector('#teleported-circle');

      expect(group?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(circle?.namespaceURI).toBe(SVG_NAMESPACE);
      expect(
        Reflect.get(element.childNodes[0], '__retendTeleportedContainer')
          ?.namespaceURI
      ).toBe(HTML_NAMESPACE);
    });

    it('should preserve SVG namespaces for Unique components after moves', async () => {
      const slot = Cell.source('first');
      const UniqueIcon = createUnique(() => (
        <g id="unique-group">
          <circle id="unique-circle" />
        </g>
      ));

      const element = render(
        <svg id="unique-svg">
          {If(
            Cell.derived(() => slot.get() === 'first'),
            () => (
              <UniqueIcon id="icon" />
            )
          )}
          {If(
            Cell.derived(() => slot.get() === 'second'),
            () => (
              <UniqueIcon id="icon" />
            )
          )}
        </svg>
      );
      await runPendingSetupEffects();

      expect(element.querySelector('#unique-group')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );
      expect(element.querySelector('#unique-circle')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );

      slot.set('second');
      await runPendingSetupEffects();
      await timeout();

      expect(element.querySelector('#unique-group')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );
      expect(element.querySelector('#unique-circle')?.namespaceURI).toBe(
        SVG_NAMESPACE
      );
    });
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
