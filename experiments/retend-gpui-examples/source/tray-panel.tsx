import { Cell } from 'retend';
import { openWindow, useTray } from 'retend-gpui';

export default function TrayPanel() {
  const tray = useTray();
  const count = Cell.source(0);

  function increment() {
    count.set(count.get() + 1);
    tray.title.set(String(count.get()));
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        padding: 20,
        width: '100%',
        height: '100%',
        fontSize: 14,
      }}
    >
      <input placeholder="This text stays while the panel is hidden" />
      <button onClick={increment}>Show {count} beside the icon</button>
      <button onClick={() => void openWindow({ width: 1280, height: 840 })}>
        Open a window
      </button>
      <button onClick={() => tray.hide()}>Hide this panel</button>
    </div>
  );
}
