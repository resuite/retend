import type { AsyncCell } from 'retend';
import type { ListTemplateProps } from 'retend-utils/components';
import type { JSX } from 'retend/jsx-runtime';

import { Cell, For, If } from 'retend';
import { FluidList, Input } from 'retend-utils/components';

interface Tile {
  id: number;
}

type Direction = 'block' | 'inline';

const EASINGS = {
  ease: 'ease',
  linear: 'linear',
  'ease-in-out': 'ease-in-out',
  springy: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

// ---- State ----

let nextId = 1;
const makeTiles = (count: number) =>
  Array.from({ length: count }, () => ({ id: nextId++ }));

const tiles = Cell.source<Tile[]>(makeTiles(8));

const direction = Cell.source<Direction>('inline');
const itemSize = Cell.source(64);
const wideItems = Cell.source(false);
const gap = Cell.source(8);
const maxLines = Cell.source(4);
const speed = Cell.source(400);
const stagger = Cell.source(0);
const easing = Cell.source<keyof typeof EASINGS>('ease');
const animateSizing = Cell.source(true);
const asyncMode = Cell.source(false);
const loadDelay = Cell.source(500);

// The same tiles, handed to the list by an async cell that takes a while to
// load each change.
const asyncTiles = Cell.derivedAsync(async (get) => {
  const list = get(tiles);
  const delay = get(loadDelay);
  await new Promise((resolve) => setTimeout(resolve, delay));
  return list;
});

const log = Cell.source<{ id: number; text: string }[]>([]);
let nextLogId = 1;
const note = (text: string) => {
  const time = new Date().toLocaleTimeString();
  log.set(
    [{ id: nextLogId++, text: `${time}  ${text}` }, ...log.get()].slice(0, 8)
  );
};

// ---- Actions ----

const randomIndex = (length: number) => Math.floor(Math.random() * length);

const shuffle = () => {
  const list = [...tiles.get()];
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  tiles.set(list);
};

const actions: { label: string; hint: string; run: () => void }[] = [
  {
    label: 'Add',
    hint: 'Adds a tile at the end.',
    run: () => {
      const [tile] = makeTiles(1);
      tiles.set([...tiles.get(), tile]);
      note(`added ${tile.id} at the end`);
    },
  },
  {
    label: 'Insert',
    hint: 'Adds a tile at a random place.',
    run: () => {
      const [tile] = makeTiles(1);
      const list = [...tiles.get()];
      const at = randomIndex(list.length + 1);
      list.splice(at, 0, tile);
      tiles.set(list);
      note(`inserted ${tile.id} at position ${at + 1}`);
    },
  },
  {
    label: 'Remove random',
    hint: 'Removes a random tile. Clicking a tile removes it too.',
    run: () => {
      const list = tiles.get();
      if (!list.length) return;
      const removed = list[randomIndex(list.length)];
      tiles.set(list.filter((tile) => tile !== removed));
      note(`removed ${removed.id}`);
    },
  },
  {
    label: 'Shuffle',
    hint: 'Puts the tiles in a random order.',
    run: () => {
      shuffle();
      note('shuffled');
    },
  },
  {
    label: 'Reverse',
    hint: 'Reverses the order.',
    run: () => {
      tiles.set(tiles.get().toReversed());
      note('reversed');
    },
  },
  {
    label: 'Sort',
    hint: 'Puts the tiles back in number order.',
    run: () => {
      tiles.set(tiles.get().toSorted((a, b) => a.id - b.id));
      note('sorted');
    },
  },
  {
    label: 'Interrupt',
    hint: 'Reverses, then reverses again halfway through the move. Tiles should turn around where they are, not jump.',
    run: () => {
      tiles.set(tiles.get().toReversed());
      note('reversed, turning back halfway…');
      setTimeout(() => {
        tiles.set(tiles.get().toReversed());
        note('turned back');
      }, speed.get() / 2);
    },
  },
  {
    label: 'Rapid fire',
    hint: 'Shuffles five times, each before the last move has finished.',
    run: () => {
      note('rapid fire: 5 shuffles');
      for (let i = 0; i < 5; i++) {
        setTimeout(shuffle, (i * speed.get()) / 3);
      }
    },
  },
  {
    label: 'Clear',
    hint: 'Removes every tile, to see the empty list.',
    run: () => {
      tiles.set([]);
      note('cleared');
    },
  },
  {
    label: 'Reset',
    hint: 'Eight fresh tiles.',
    run: () => {
      nextId = 1;
      tiles.set(makeTiles(8));
      note('reset');
    },
  },
];

// ---- Pieces ----

const px = (cell: Cell<number>) => Cell.derived(() => `${cell.get()}px`);
const ms = (cell: Cell<number>) => Cell.derived(() => `${cell.get()}ms`);

const TileView = (props: ListTemplateProps<Tile>) => {
  const { item, index } = props;
  const remove = () => {
    tiles.set(tiles.get().filter((tile) => tile !== item));
    note(`removed ${item.id}`);
  };
  return (
    <button
      type="button"
      class="tile"
      style={{ '--hue': String((item.id * 47) % 360) }}
      title="Click to remove"
      onClick={remove}
    >
      <span class="tile-id">{item.id}</span>
      <span class="tile-index">#{Cell.derived(() => index.get() + 1)}</span>
    </button>
  );
};

const Slider = (props: {
  label: string;
  model: Cell<number>;
  min: number;
  max: number;
  step?: number;
  unit: string;
  note?: JSX.Template;
}) => (
  <label class="control">
    <span class="control-label">
      {props.label}
      <output>
        {Cell.derived(() => {
          const value = props.model.get();
          return value === 0 && props.unit === ''
            ? 'none'
            : `${value}${props.unit}`;
        })}
      </output>
    </span>
    <Input
      type="range"
      model={props.model as never}
      min={props.min}
      max={props.max}
      step={props.step ?? 1}
    />
    {props.note}
  </label>
);

const DirectionToggle = () => {
  const option = (value: Direction, label: string) => (
    <button
      type="button"
      class={{
        segment: true,
        active: Cell.derived(() => direction.get() === value),
      }}
      onClick={() => {
        direction.set(value);
        note(`direction: ${value}`);
      }}
    >
      {label}
    </button>
  );
  return (
    <div class="control">
      <span class="control-label">Direction</span>
      <div class="segments">
        {option('inline', 'inline (rows)')}
        {option('block', 'block (columns)')}
      </div>
    </div>
  );
};

const EasingPicker = () => (
  <label class="control">
    <span class="control-label">Easing</span>
    <select
      onChange={(event) => {
        const value = (event.currentTarget as HTMLSelectElement)
          .value as keyof typeof EASINGS;
        easing.set(value);
      }}
    >
      {Object.keys(EASINGS).map((name) => (
        <option value={name} selected={name === easing.get()}>
          {name}
        </option>
      ))}
    </select>
  </label>
);

const Checkbox = (props: { label: string; model: Cell<boolean> }) => (
  <label class="control checkbox">
    <Input type="checkbox" model={props.model as never} />
    {props.label}
  </label>
);

// ---- Page ----

export const App = () => {
  const isInline = Cell.derived(() => direction.get() === 'inline');
  const maxLinesLabel = Cell.derived(() =>
    isInline.get() ? 'Max columns' : 'Max rows'
  );
  const limit = Cell.derived(() => maxLines.get() || undefined);
  const itemWidth = Cell.derived(
    () => `${wideItems.get() ? itemSize.get() * 2 : itemSize.get()}px`
  );
  const count = Cell.derived(() => tiles.get().length);
  const listOf = (items: Cell<Tile[]> | AsyncCell<Tile[]>) => (
    <FluidList
      items={items}
      itemKey="id"
      direction={direction}
      itemWidth={itemWidth}
      itemHeight={px(itemSize)}
      gap={px(gap)}
      maxColumns={limit as never}
      maxRows={limit as never}
      speed={ms(speed)}
      staggeredDelay={ms(stagger)}
      easing={Cell.derived(() => EASINGS[easing.get()])}
      animateSizing={animateSizing}
      Template={TileView}
    />
  );
  const order = Cell.derived(
    () =>
      tiles
        .get()
        .map((tile) => tile.id)
        .join(', ') || '(empty)'
  );

  return (
    <main class="page">
      <header>
        <h1>FluidList playground</h1>
        <p>
          Change the options on the left and use the buttons to change the list.
          Click a tile to remove it. Turn the speed up to watch moves in slow
          motion.
        </p>
      </header>

      <aside class="panel">
        <h2>Options</h2>
        <DirectionToggle />
        <Slider
          label={maxLinesLabel as never}
          model={maxLines}
          min={0}
          max={10}
          unit=""
          note={<small>0 means no limit.</small>}
        />
        <Slider
          label="Item size"
          model={itemSize}
          min={24}
          max={140}
          unit="px"
        />
        <Checkbox label="Wide items (twice as wide)" model={wideItems} />
        <Slider label="Gap" model={gap} min={0} max={40} unit="px" />
        <Slider
          label="Speed"
          model={speed}
          min={50}
          max={4000}
          step={50}
          unit="ms"
        />
        <Slider
          label="Stagger"
          model={stagger}
          min={0}
          max={200}
          step={5}
          unit="ms"
          note={<small>Delay added per item, by position.</small>}
        />
        <EasingPicker />
        <Checkbox label="Animate size changes" model={animateSizing} />
        <Checkbox label="Load the list asynchronously" model={asyncMode} />
        {If(asyncMode, () => (
          <Slider
            label="Load delay"
            model={loadDelay}
            min={0}
            max={3000}
            step={50}
            unit="ms"
            note={
              <small>
                Each change reaches the list this long after it is made.
              </small>
            }
          />
        ))}
      </aside>

      <section class="stage">
        <div class="actions">
          {actions.map((action) => (
            <button type="button" title={action.hint} onClick={action.run}>
              {action.label}
            </button>
          ))}
        </div>

        <div class="list-frame">
          {If(
            asyncMode,
            () => listOf(asyncTiles),
            () => listOf(tiles)
          )}
          {If(
            Cell.derived(() => asyncMode.get() && asyncTiles.pending.get()),
            () => (
              <p class="loading">Loading…</p>
            )
          )}
          {If(
            Cell.derived(() => count.get() === 0),
            () => (
              <p class="empty">The list is empty. Press Add or Reset.</p>
            )
          )}
        </div>

        <dl class="facts">
          <dt>Tiles</dt>
          <dd>{count}</dd>
          <dt>Order</dt>
          <dd>{order}</dd>
        </dl>

        <div class="log">
          <h2>What happened</h2>
          <ol>
            {For(
              log,
              (entry) => (
                <li>{entry.text}</li>
              ),
              { key: 'id' }
            )}
          </ol>
        </div>
      </section>
    </main>
  );
};
