import { Cell, For, If } from 'retend';

import { usePlayground } from '../state';
import { EventLog, Facts } from './Facts';
import { ListView } from './ListView';

export function Stage() {
  const { tiles, asyncTiles, toggles } = usePlayground();
  const isEmpty = Cell.derived(() => tiles.get().length === 0);
  const isLoading = Cell.derived(
    () => toggles.asyncMode.get() && asyncTiles.pending.get()
  );

  return (
    <section class="stage">
      <ActionBar />
      <div class="list-frame">
        {If(toggles.asyncMode, {
          true: () => <ListView items={asyncTiles} />,
          false: () => <ListView items={tiles} />,
        })}
        {If(isLoading, () => (
          <p class="loading">Loading…</p>
        ))}
        {If(isEmpty, () => (
          <p class="empty">The list is empty. Press Add or Reset.</p>
        ))}
      </div>
      <Facts />
      <EventLog />
    </section>
  );
}

function ActionBar() {
  const { actions } = usePlayground();

  return (
    <div class="actions">
      {For(
        actions,
        (action) => (
          <button type="button" title={action.hint} onClick={action.run}>
            {action.label}
          </button>
        ),
        { key: 'label' }
      )}
    </div>
  );
}
