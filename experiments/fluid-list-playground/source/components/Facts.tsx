import { Cell, For } from 'retend';

import { usePlayground } from '../state';

export function Facts() {
  const { tiles } = usePlayground();
  const count = Cell.derived(() => tiles.get().length);
  const order = Cell.derived(() => {
    const ids = tiles.get().map((tile) => tile.id);
    return ids.join(', ') || '(empty)';
  });

  return (
    <dl class="facts">
      <dt>Tiles</dt>
      <dd>{count}</dd>
      <dt>Order</dt>
      <dd>{order}</dd>
    </dl>
  );
}

export function EventLog() {
  const { log } = usePlayground();

  return (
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
  );
}
