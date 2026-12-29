import { Cell } from 'retend';
import { openWindow, useTray } from 'retend-gpui';

import idle from './tray-icon.svg';

const working = {
  frames: Object.values(
    import.meta.glob<string>('./tray-working/*.svg', {
      eager: true,
      import: 'default',
    })
  ),
  duration: 1100,
};

export default function TrayPanel() {
  const tray = useTray();
  const count = Cell.source(0);

  function increment() {
    count.set(count.get() + 1);
    tray.title.set(String(count.get()));
  }

  function toggleWorking() {
    tray.icon.set(tray.icon.get() === working ? idle : working);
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
      <button onClick={toggleWorking}>Start or stop the icon</button>
      <button onClick={() => void openWindow({ width: 1280, height: 840 })}>
        Open a window
      </button>
      <button onClick={() => tray.hide()}>Hide this panel</button>
    </div>
  );
}
