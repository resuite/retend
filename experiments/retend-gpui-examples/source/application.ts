import {
  openWindow,
  quitApp,
  useTray,
  type GpuiApplication,
} from 'retend-gpui';

interface ApplicationContext {
  startedAt: Date;
}

export default class Application implements GpuiApplication<ApplicationContext> {
  readonly context: ApplicationContext = {
    startedAt: new Date(),
  };

  init(): void {
    useTray().setMenu(
      [
        { id: 'open', label: 'Open a window' },
        { type: 'separator' },
        { id: 'quit', label: 'Quit' },
      ],
      (id) => {
        if (id === 'open') void openWindow({ width: 1280, height: 840 });
        else quitApp();
      }
    );
  }

  cleanup(): void {}
}
