import type { JSX } from 'retend/jsx-runtime';

import { Cell, If } from 'retend';
import { Input } from 'retend-utils/components';

import {
  usePlayground,
  type NumberSetting,
  type ToggleSetting,
} from '../state';

interface SliderProps {
  label: JSX.ValueOrCell<string>;
  setting: NumberSetting;
  min: number;
  max: number;
  step?: number;
  /** Shown after the value; with no unit, 0 reads "none". */
  unit: string;
  note?: string;
}

interface CheckboxProps {
  label: string;
  setting: ToggleSetting;
}

export function Slider(props: SliderProps) {
  const { label, setting, min, max, step = 1, unit, note } = props;
  const { numbers } = usePlayground();
  const model = numbers[setting];
  const shown = Cell.derived(() => {
    const value = model.get();
    return value === 0 && unit === '' ? 'none' : `${value}${unit}`;
  });

  return (
    <label class="control">
      <span class="control-label">
        {label}
        <output>{shown}</output>
      </span>
      <Input type="range" max={max} min={min} model={model} step={step} />
      {If(note, () => (
        <small>{note}</small>
      ))}
    </label>
  );
}

export function Checkbox(props: CheckboxProps) {
  const { label, setting } = props;
  const { toggles } = usePlayground();
  const model = toggles[setting];

  return (
    <label class="control checkbox">
      <Input type="checkbox" model={model} />
      {label}
    </label>
  );
}
