import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it.runIf(process.platform === 'darwin')(
  'adds, changes and removes a menu bar icon without any window',
  () => {
    const addonUrl = new URL('../dist/native/addon.js', import.meta.url).href;
    const icon = fileURLToPath(
      new URL('./fixtures/windows-smoke/icon.svg', import.meta.url)
    );
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `
          import { loadNativeAddon } from ${JSON.stringify(addonUrl)};
          const addon = loadNativeAddon();
          const icon = ${JSON.stringify(icon)};
          const tray = new addon.NativeTrayBinding(
            {
              icon: { frames: [icon], duration: 0 },
              template: true,
              tooltip: 'Test',
              title: '2',
              visible: true,
              popover: false,
            },
            () => {}
          );
          addon.startEventPump(() => {});
          tray.setIcon({ frames: [icon, icon, icon], duration: 90 });
          tray.setTitle('');
          tray.setTooltip('');
          tray.setMenu([{ id: 'quit', label: 'Quit' }, { separator: true }]);
          tray.setVisible(false);
          tray.setVisible(true);
          await new Promise((resolve) => setTimeout(resolve, 200));
          tray.close();
          addon.stopEventPump();
          console.log('removed');
          process.exit(0);
        `,
      ],
      { encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' }
    );
    expect(output.trim()).toBe('removed');
  },
  25_000
);
