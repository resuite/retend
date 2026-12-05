import type { JSX } from 'retend/jsx-runtime';

import { Cell, runPendingSetupEffects } from 'retend';
import { Input } from 'retend-utils/components';
import { describe, expect, it } from 'vitest';

import { browserSetup, render } from '../setup';

const mount = async (template: JSX.Template) => {
  const element = render(<div>{template}</div>);
  window.document.body.append(element);
  await runPendingSetupEffects();
  return element.querySelector('input') as HTMLInputElement;
};

const type = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
};

describe('Input', () => {
  browserSetup();

  it('shows empty text, 0 and false from the model', async () => {
    const text = Cell.source('hello');
    const textInput = await mount(<Input type="text" model={text} />);
    text.set('');
    expect(textInput.value).toBe('');

    const count = Cell.source(5);
    const numberInput = await mount(<Input type="number" model={count} />);
    count.set(0);
    expect(numberInput.value).toBe('0');
  });

  it('binds a checkbox to its checked state', async () => {
    const checked = Cell.source(true);
    const checkbox = await mount(<Input type="checkbox" model={checked} />);
    expect(checkbox.checked).toBe(true);

    checked.set(false);
    expect(checkbox.checked).toBe(false);

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('input'));
    expect(checked.get()).toBe(true);
  });

  it("uses the model's value over the field's own, even when it is empty", async () => {
    const text = Cell.source('');
    const input = await mount(
      <Input type="text" model={text} value="from the field" />
    );
    expect(input.value).toBe('');
    expect(text.get()).toBe('');
  });

  it('gives NaN for an empty number field', async () => {
    const count = Cell.source(3);
    const input = await mount(<Input type="number" model={count} />);
    type(input, '');
    expect(count.get()).toBeNaN();
    expect(input.value).toBe('');
  });

  it('writes dates in the form date fields read', async () => {
    const day = Cell.source(new Date('2024-03-09'));
    const dateInput = await mount(<Input type="date" model={day} />);
    expect(dateInput.value).toBe('2024-03-09');

    type(dateInput, '2025-01-31');
    expect(day.get().getTime()).toBe(new Date('2025-01-31').getTime());

    const moment = Cell.source(new Date(2024, 2, 9, 14, 30));
    const dateTimeInput = await mount(
      <Input type="datetime-local" model={moment} />
    );
    expect(dateTimeInput.value).toBe('2024-03-09T14:30');
  });

  it('sets the files of a file field from the model, from the start', async () => {
    const first = new File(['hi'], 'hi.txt', { type: 'text/plain' });
    const second = new File(['yo'], 'yo.txt', { type: 'text/plain' });
    const files = Cell.source<File[]>([first]);
    const input = await mount(<Input type="file" model={files} />);
    expect(input.files?.[0]).toBe(first);

    files.set([second]);
    expect(input.files?.[0]).toBe(second);
  });
});
