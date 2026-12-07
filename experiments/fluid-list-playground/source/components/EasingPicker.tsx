import { Cell, For } from 'retend';

import { EASINGS, usePlayground, type EasingName } from '../state';

interface EasingOptionProps {
  name: EasingName;
}

const EASING_NAMES = Object.keys(EASINGS) as EasingName[];

export function EasingPicker() {
  const { easing } = usePlayground();

  const handleChange = (event: Event) => {
    const select = event.currentTarget as HTMLSelectElement;
    easing.set(select.value as EasingName);
  };

  return (
    <label class="control">
      <span class="control-label">Easing</span>
      <select onChange={handleChange}>
        {For(EASING_NAMES, (name) => (
          <EasingOption name={name} />
        ))}
      </select>
    </label>
  );
}

function EasingOption(props: EasingOptionProps) {
  const { name } = props;
  const { easing } = usePlayground();
  const selected = Cell.derived(() => easing.get() === name);

  return (
    <option selected={selected} value={name}>
      {name}
    </option>
  );
}
