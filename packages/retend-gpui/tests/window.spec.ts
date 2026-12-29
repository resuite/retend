import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import type { RetendGpuiRenderer } from '../source/gpui-renderer';
import type { GpuiWindowHandle, GpuiWindowOptions } from '../source/window';

import { GpuiResizeEvent } from '../source/events';
import { RuntimeGpuiWindow } from '../source/window';

class TestWindowHandle extends EventTarget implements GpuiWindowHandle {
  readonly close = vi.fn(() => this.dispatchEvent(new Event('close')));
}

function createWindow(
  open: (options?: GpuiWindowOptions) => Promise<GpuiWindowHandle> = async () =>
    new TestWindowHandle(),
  setWindowTitle = vi.fn(),
  title = 'Parent'
): RuntimeGpuiWindow {
  const renderer = {
    host: Object.assign(new EventTarget(), { setWindowTitle }),
  } as unknown as RetendGpuiRenderer;
  return new RuntimeGpuiWindow({
    title,
    width: 800,
    height: 600,
    initialPath: '/books/42',
    renderer,
    runtime: { close() {}, open },
  });
}

describe('GPUI runtime window', () => {
  it('forwards native popup selections and refuses menus after disposal', async () => {
    const window = createWindow();
    const showMenu = vi.fn().mockResolvedValue('rename');
    Object.assign(window.host, { showMenu });
    const options = {
      position: { x: 24, y: 40 },
      items: [
        { id: 'open', label: 'Open' },
        { id: 'rename', label: 'Rename' },
      ],
    } as const;

    const selection = window.showMenu(options);
    expectTypeOf(selection).toEqualTypeOf<Promise<'open' | 'rename' | null>>();
    await expect(selection).resolves.toBe('rename');
    expect(showMenu).toHaveBeenCalledExactlyOnceWith(options);
    window.dispose();
    await expect(window.showMenu(options)).rejects.toThrow(
      'closed GPUI window'
    );
    expect(showMenu).toHaveBeenCalledTimes(1);
  });

  it('forwards the file dialog and refuses it after disposal', async () => {
    const window = createWindow();
    const showOpenDialog = vi.fn().mockResolvedValue(['/tmp/a.txt']);
    Object.assign(window.host, { showOpenDialog });

    const options = { multiple: true };
    await expect(window.showOpenDialog(options)).resolves.toEqual([
      '/tmp/a.txt',
    ]);
    expect(showOpenDialog).toHaveBeenCalledExactlyOnceWith(options);
    window.dispose();
    await expect(window.showOpenDialog()).rejects.toThrow('closed GPUI window');
  });

  it('tracks native size and focus while keeping title writable', () => {
    const setTitle = vi.fn();
    const runtimeWindow = createWindow(undefined, setTitle, 'Initial');
    const focus = vi.fn();
    const blur = vi.fn();
    runtimeWindow.addEventListener('focus', focus);
    runtimeWindow.addEventListener('blur', blur);

    expect(runtimeWindow.width.get()).toBe(800);
    expect(runtimeWindow.height.get()).toBe(600);
    expect(runtimeWindow.orientation.get()).toBe('landscape');

    runtimeWindow.width.set(1024);
    runtimeWindow.height.set(720);
    expect(runtimeWindow.width.get()).toBe(1024);
    expect(runtimeWindow.height.get()).toBe(720);
    expect(runtimeWindow.orientation.get()).toBe('landscape');

    const orientations: string[] = [];
    const detach = runtimeWindow.orientation.listen((value) =>
      orientations.push(value)
    );
    runtimeWindow.host.dispatchEvent(new GpuiResizeEvent(600, 900));
    expect(runtimeWindow.orientation.get()).toBe('portrait');

    runtimeWindow.host.dispatchEvent(new GpuiResizeEvent(600, 600));
    expect(runtimeWindow.orientation.get()).toBe('portrait');
    expect(orientations).toEqual(['portrait']);
    detach();

    runtimeWindow.dispatchEvent(new Event('focus'));
    runtimeWindow.dispatchEvent(new Event('blur'));
    expect(focus).toHaveBeenCalledOnce();
    expect(blur).toHaveBeenCalledOnce();

    runtimeWindow.title.set('Updated');
    expect(setTitle).toHaveBeenCalledWith('Updated');
    expect(runtimeWindow.initialPath).toBe('/books/42');
    runtimeWindow.dispose();
  });

  it('closes owned child windows with their opener but leaves detached windows alive', async () => {
    const owned = new TestWindowHandle();
    const detached = new TestWindowHandle();
    const open = vi
      .fn()
      .mockResolvedValueOnce(owned)
      .mockResolvedValueOnce(detached);
    const runtimeWindow = createWindow(open);

    await runtimeWindow.open();
    await runtimeWindow.open({ closeWithOpener: false });
    runtimeWindow.dispose();

    expect(owned.close).toHaveBeenCalledOnce();
    expect(detached.close).not.toHaveBeenCalled();
  });

  it('closes and rejects an owned child that finishes opening after its opener closes', async () => {
    const child = new TestWindowHandle();
    let resolve!: (handle: GpuiWindowHandle) => void;
    const open = new Promise<GpuiWindowHandle>((done) => {
      resolve = done;
    });
    const runtimeWindow = createWindow(() => open);

    const pending = runtimeWindow.open();
    runtimeWindow.dispose();
    resolve(child);

    await expect(pending).rejects.toThrow('opener closed');
    expect(child.close).toHaveBeenCalledOnce();
  });

  it('rejects opening from a window that is already closed', async () => {
    const open = vi.fn(async () => new TestWindowHandle());
    const runtimeWindow = createWindow(open);
    runtimeWindow.dispose();

    await expect(runtimeWindow.open()).rejects.toThrow('closed GPUI window');
    expect(open).not.toHaveBeenCalled();
  });
});
