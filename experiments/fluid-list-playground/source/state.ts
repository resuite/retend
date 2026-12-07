import type { AsyncCell, SourceCell } from 'retend';

import { Cell, createScope, useScopeContext } from 'retend';

import { createActions, type Action } from './actions';

export interface Tile {
  id: number;
}

export type Direction = 'block' | 'inline';

export const EASINGS = {
  ease: 'ease',
  linear: 'linear',
  'ease-in-out': 'ease-in-out',
  springy: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

export type EasingName = keyof typeof EASINGS;

/** The options set with a slider. */
export interface NumberSettings {
  itemSize: SourceCell<number>;
  gap: SourceCell<number>;
  maxLines: SourceCell<number>;
  speed: SourceCell<number>;
  stagger: SourceCell<number>;
  loadDelay: SourceCell<number>;
}

/** The options set with a checkbox. */
export interface ToggleSettings {
  wideItems: SourceCell<boolean>;
  animateSizing: SourceCell<boolean>;
  asyncMode: SourceCell<boolean>;
}

export type NumberSetting = keyof NumberSettings;
export type ToggleSetting = keyof ToggleSettings;

export interface LogEntry {
  id: number;
  text: string;
}

/** Everything the playground's components share. */
export interface Playground {
  tiles: SourceCell<Tile[]>;
  /** The same tiles, reaching the list a while after each change. */
  asyncTiles: AsyncCell<Tile[]>;
  direction: SourceCell<Direction>;
  easing: SourceCell<EasingName>;
  numbers: NumberSettings;
  toggles: ToggleSettings;
  log: Cell<LogEntry[]>;
  note: (text: string) => void;
  actions: Action[];
}

export const PlaygroundScope = createScope<Playground>('FluidListPlayground');

const wait = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Creates the playground's state, for the scope's provider. */
export function usePlaygroundData(): Playground {
  let nextId = 1;
  let nextLogId = 1;
  const makeTiles = (count: number) =>
    Array.from({ length: count }, () => ({ id: nextId++ }));
  const resetIds = () => {
    nextId = 1;
  };

  const tiles = Cell.source<Tile[]>(makeTiles(8));
  const direction = Cell.source<Direction>('inline');
  const easing = Cell.source<EasingName>('ease');
  const log = Cell.source<LogEntry[]>([]);
  const numbers: NumberSettings = {
    itemSize: Cell.source(64),
    gap: Cell.source(8),
    maxLines: Cell.source(4),
    speed: Cell.source(400),
    stagger: Cell.source(0),
    loadDelay: Cell.source(500),
  };
  const toggles: ToggleSettings = {
    wideItems: Cell.source(false),
    animateSizing: Cell.source(true),
    asyncMode: Cell.source(false),
  };
  const asyncTiles = Cell.derivedAsync(async (get) => {
    const list = get(tiles);
    await wait(get(numbers.loadDelay));
    return list;
  });

  const note = (text: string) => {
    const time = new Date().toLocaleTimeString();
    const entry = { id: nextLogId++, text: `${time}  ${text}` };
    log.set([entry, ...log.get()].slice(0, 8));
  };
  const actions = createActions({
    tiles,
    speed: numbers.speed,
    note,
    makeTiles,
    resetIds,
  });

  return {
    tiles,
    asyncTiles,
    direction,
    easing,
    numbers,
    toggles,
    log,
    note,
    actions,
  };
}

export function usePlayground(): Playground {
  return useScopeContext(PlaygroundScope);
}
