import type { AsyncCell } from 'retend';
import type { ListTemplateProps } from 'retend-utils/components';

import { Cell } from 'retend';
import { FluidList } from 'retend-utils/components';

import { EASINGS, usePlayground, type Tile } from '../state';

interface ListViewProps {
  items: Cell<Tile[]> | AsyncCell<Tile[]>;
}

export function ListView(props: ListViewProps) {
  const { items } = props;
  const { direction, easing, numbers, toggles } = usePlayground();
  const limit = Cell.derived(() => numbers.maxLines.get() || undefined);
  const itemWidth = Cell.derived(() => {
    const size = numbers.itemSize.get();
    return `${toggles.wideItems.get() ? size * 2 : size}px`;
  });
  const itemHeight = Cell.derived(() => `${numbers.itemSize.get()}px`);
  const gap = Cell.derived(() => `${numbers.gap.get()}px`);
  const speed = Cell.derived(() => `${numbers.speed.get()}ms`);
  const stagger = Cell.derived(() => `${numbers.stagger.get()}ms`);
  const easingValue = Cell.derived(() => EASINGS[easing.get()]);

  return (
    <FluidList
      animateSizing={toggles.animateSizing}
      direction={direction}
      easing={easingValue}
      gap={gap}
      itemHeight={itemHeight}
      itemKey="id"
      items={items}
      itemWidth={itemWidth}
      maxColumns={limit as Cell<number>}
      maxRows={limit as Cell<number>}
      speed={speed}
      staggeredDelay={stagger}
      Template={TileView}
    />
  );
}

function TileView(props: ListTemplateProps<Tile>) {
  const { item, index } = props;
  const { tiles, note } = usePlayground();
  const position = Cell.derived(() => index.get() + 1);
  const tileStyle = { '--hue': String((item.id * 47) % 360) };

  const remove = () => {
    tiles.set(tiles.get().filter((tile) => tile !== item));
    note(`removed ${item.id}`);
  };

  return (
    <button
      type="button"
      title="Click to remove"
      class="tile"
      onClick={remove}
      style={tileStyle}
    >
      <span class="tile-id">{item.id}</span>
      <span class="tile-index">#{position}</span>
    </button>
  );
}
