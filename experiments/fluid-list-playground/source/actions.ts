import type { Cell, SourceCell } from 'retend';

import type { Tile } from './state';

export interface Action {
  label: string;
  hint: string;
  run: () => void;
}

export interface ActionContext {
  tiles: SourceCell<Tile[]>;
  speed: Cell<number>;
  note: (text: string) => void;
  makeTiles: (count: number) => Tile[];
  resetIds: () => void;
}

const randomIndex = (length: number) => Math.floor(Math.random() * length);

const shuffled = (list: Tile[]) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/** The buttons above the list, each with what it does. */
export function createActions(context: ActionContext): Action[] {
  const { tiles, speed, note, makeTiles, resetIds } = context;
  const shuffle = () => tiles.set(shuffled(tiles.get()));

  return [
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
        resetIds();
        tiles.set(makeTiles(8));
        note('reset');
      },
    },
  ];
}
