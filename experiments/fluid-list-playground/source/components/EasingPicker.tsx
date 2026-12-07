import { For } from 'retend';

import { EASINGS, usePlayground, type EasingName } from '../state';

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
      <select value={easing} onChange={handleChange}>
        {For(EASING_NAMES, (name) => (
          <option value={name}>{name}</option>
        ))}
      </select>
    </label>
  );
}
