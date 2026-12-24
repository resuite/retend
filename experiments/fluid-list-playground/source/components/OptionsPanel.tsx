import { Cell, If } from 'retend';

import type { Direction } from '../state';

import { usePlayground } from '../state';
import { Checkbox, Slider } from './controls';
import { EasingPicker } from './EasingPicker';

export function OptionsPanel() {
  const { direction, toggles } = usePlayground();
  const maxLinesLabel = Cell.derived(() =>
    direction.get() === 'inline' ? 'Max columns' : 'Max rows'
  );

  return (
    <aside class="panel">
      <h2>Options</h2>
      <DirectionToggle />
      <Slider
        label={maxLinesLabel}
        max={10}
        min={0}
        note="0 means no limit."
        setting="maxLines"
        unit=""
      />
      <Slider
        label="Item size"
        max={140}
        min={24}
        setting="itemSize"
        unit="px"
      />
      <Checkbox label="Wide items (twice as wide)" setting="wideItems" />
      <Slider label="Gap" max={40} min={0} setting="gap" unit="px" />
      <Slider
        label="Speed"
        max={4000}
        min={50}
        setting="speed"
        step={50}
        unit="ms"
      />
      <Slider
        label="Stagger"
        max={200}
        min={0}
        note="Delay added per item, by position."
        setting="stagger"
        step={5}
        unit="ms"
      />
      <EasingPicker />
      <Checkbox label="Animate size changes" setting="animateSizing" />
      <Checkbox label="Load the list asynchronously" setting="asyncMode" />
      {If(toggles.asyncMode, () => (
        <Slider
          label="Load delay"
          max={3000}
          min={0}
          note="Each change reaches the list this long after it is made."
          setting="loadDelay"
          step={50}
          unit="ms"
        />
      ))}
    </aside>
  );
}

function DirectionToggle() {
  const { direction, note } = usePlayground();
  const isInline = Cell.derived(() => direction.get() === 'inline');
  const isBlock = Cell.derived(() => direction.get() === 'block');

  const choose = (value: Direction) => {
    direction.set(value);
    note(`direction: ${value}`);
  };
  const chooseInline = () => choose('inline');
  const chooseBlock = () => choose('block');

  return (
    <div class="control">
      <span class="control-label">Direction</span>
      <div class="segments">
        <button
          type="button"
          class={{ segment: true, active: isInline }}
          onClick={chooseInline}
        >
          inline (rows)
        </button>
        <button
          type="button"
          class={{ segment: true, active: isBlock }}
          onClick={chooseBlock}
        >
          block (columns)
        </button>
      </div>
    </div>
  );
}
