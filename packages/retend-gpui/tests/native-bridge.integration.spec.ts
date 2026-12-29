import { afterEach, describe, expect, it, vi } from 'vitest';

import { GpuiHost } from '../source/gpui-host';
import {
  loadNativeAddon,
  NativeRendererFatalError,
} from '../source/native/addon';
import { ElementKind, PropertyId } from '../source/native/protocol';

const activeHosts = new Set<GpuiHost>();

interface DebugNode {
  id: number;
  children: number[];
  kind?: string;
  text: string | null;
  src: string | null;
}

interface DebugTree {
  nodes: DebugNode[];
  poisoned: boolean;
}

function createHost(headless = true): GpuiHost {
  const host = new GpuiHost({ headless });
  host.init();
  activeHosts.add(host);
  return host;
}

afterEach(() => {
  for (const host of activeHosts) host.close();
  activeHosts.clear();
  vi.restoreAllMocks();
});

describe('Retend-owned native bridge', () => {
  it('returns null for a headless native menu without opening an OS popup', async () => {
    const host = createHost();
    await expect(
      host.showMenu({
        position: { x: 18, y: 24 },
        items: [
          { id: 'open', label: 'Open' },
          { type: 'separator' },
          { id: 'remove', label: 'Remove', disabled: true },
        ],
      })
    ).resolves.toBeNull();
  });

  it('rejects ambiguous native menu definitions at the bridge boundary', async () => {
    const host = createHost();
    const menu = (items: Parameters<GpuiHost['showMenu']>[0]['items']) =>
      host.showMenu({ position: { x: 0, y: 0 }, items });
    await expect(menu([])).rejects.toThrow('at least one actionable item');
    await expect(menu([{ type: 'separator' }])).rejects.toThrow(
      'at least one actionable item'
    );
    await expect(menu([{ id: '', label: 'Empty' }])).rejects.toThrow(
      'non-empty id'
    );
    await expect(menu([{ id: 'x', label: '' }])).rejects.toThrow(
      'non-empty label'
    );
    await expect(
      menu([
        { id: 'x', label: 'One' },
        { id: 'x', label: 'Two' },
      ])
    ).rejects.toThrow('unique');
    await expect(
      host.showMenu({
        position: { x: Number.NaN, y: 0 },
        items: [{ id: 'x', label: 'One' }],
      })
    ).rejects.toThrow('finite');
    await expect(
      host.showMenu({
        position: { x: 1e60, y: 0 },
        items: [{ id: 'x', label: 'One' }],
      })
    ).rejects.toThrow('Menu coordinates');
  });

  it('fills in and checks the options of the file dialog', async () => {
    const host = createHost(false);
    const binding = loadNativeAddon().NativeRendererBinding.prototype;
    const showOpenDialog = vi
      .spyOn(binding, 'showOpenDialog')
      .mockResolvedValue(null);

    await host.showOpenDialog();
    await host.showOpenDialog({ directories: true, buttonLabel: 'Choose' });
    await host.showOpenDialog({ files: true, directories: true });
    expect(showOpenDialog.mock.calls).toEqual([
      [true, false, false, undefined],
      [false, true, false, 'Choose'],
      [true, true, false, undefined],
    ]);
    await expect(host.showOpenDialog({ files: false })).rejects.toThrow(
      'files or directories'
    );
  });

  it('flushes synchronous mutations in one queued microtask', async () => {
    const host = createHost();
    const node = host.createText('batched');

    expect(
      (host.debugTree() as DebugTree).nodes.some((item) => item.id === node)
    ).toBe(false);
    await Promise.resolve();
    expect(
      (host.debugTree() as DebugTree).nodes.some((item) => item.id === node)
    ).toBe(true);
  });

  it('validates anchored geometry at the native bridge boundary', () => {
    {
      const host = createHost();
      const node = host.createNode(ElementKind.Anchored);
      host.setProperty(node, PropertyId.AnchoredPosition, [300, 200]);
      expect(() => host.flush()).not.toThrow();
    }

    {
      const host = createHost();
      const node = host.createNode(ElementKind.Anchored);
      host.setProperty(node, PropertyId.AnchoredPosition, [Number.NaN, 200]);
      let failure: unknown;
      try {
        host.flush();
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(NativeRendererFatalError);
      expect((failure as NativeRendererFatalError).nativeFailure?.code).toBe(
        'INVALID_PROPERTY_VALUE'
      );
    }

    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const host = createHost();
      const node = host.createNode(ElementKind.Anchored);
      host.setProperty(node, PropertyId.AnchoredSnapMargin, value);
      let failure: unknown;
      try {
        host.flush();
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(NativeRendererFatalError);
      expect((failure as NativeRendererFatalError).nativeFailure?.code).toBe(
        'INVALID_PROPERTY_VALUE'
      );
    }

    for (const value of [0, 12]) {
      const host = createHost();
      const node = host.createNode(ElementKind.Anchored);
      host.setProperty(node, PropertyId.AnchoredSnapMargin, value);
      expect(() => host.flush()).not.toThrow();
    }
  });

  it('creates, mutates, moves, detaches, reattaches, settles, and destroys nodes', () => {
    const host = createHost();
    const parent = host.createNode(ElementKind.Container);
    const image = host.createNode(ElementKind.Image);
    const text = host.createText('second');
    host.insertChild(host.rootId, parent);
    host.insertChild(parent, image);
    host.insertChild(parent, text);
    host.flush();

    host.insertChild(parent, text, image);
    host.removeChild(parent, image);
    host.setProperty(image, PropertyId.Src, 'https://example.com/detached.png');
    host.insertChild(parent, image);
    host.settle();

    const afterMove = host.debugTree() as DebugTree;
    const parentNode = afterMove.nodes.find((node) => node.id === parent);
    expect(parentNode?.children).toEqual([text, image]);
    expect(afterMove.nodes.find((node) => node.id === image)?.src).toBe(
      'https://example.com/detached.png'
    );

    host.removeChild(parent, image);
    host.settle();
    const afterSettle = host.debugTree() as DebugTree;
    expect(afterSettle.nodes.some((node) => node.id === image)).toBe(false);
  });

  it('flushes retained mutations before imperative focus and rejects settled nodes', () => {
    const host = createHost();
    const binding = loadNativeAddon().NativeRendererBinding.prototype;
    const applyBatch = vi.spyOn(binding, 'applyCommandBatch');
    const focusNode = vi.spyOn(binding, 'focusNode');
    const node = host.createNode(ElementKind.Container);
    host.setProperty(node, PropertyId.TabIndex, -1);
    host.insertChild(host.rootId, node);

    host.focusNode(node);
    expect(applyBatch).toHaveBeenCalled();
    expect(focusNode).toHaveBeenCalledWith(node);
    expect(applyBatch.mock.invocationCallOrder.at(-1)).toBeLessThan(
      focusNode.mock.invocationCallOrder.at(-1) ?? 0
    );

    host.removeChild(host.rootId, node);
    expect(() => host.focusNode(node)).not.toThrow();
    expect(focusNode).toHaveBeenCalledTimes(2);
    expect(applyBatch.mock.invocationCallOrder.at(-1)).toBeLessThan(
      focusNode.mock.invocationCallOrder.at(-1) ?? 0
    );

    host.insertChild(host.rootId, node);
    expect(() => host.focusNode(node)).not.toThrow();
    expect(focusNode).toHaveBeenCalledTimes(3);
    expect(applyBatch.mock.invocationCallOrder.at(-1)).toBeLessThan(
      focusNode.mock.invocationCallOrder.at(-1) ?? 0
    );

    host.removeChild(host.rootId, node);
    host.settle();
    expect(() => host.focusNode(node)).toThrow('Node ID');
  });

  it('flushes pending mutations before async measure queries and rejects destroyed nodes', async () => {
    const host = createHost();
    const binding = loadNativeAddon().NativeRendererBinding.prototype;
    const applyBatch = vi.spyOn(binding, 'applyCommandBatch');
    const measureNode = vi.spyOn(binding, 'measureNode');
    const node = host.createNode(ElementKind.Container);
    host.setStyle(node, [[PropertyId.Width, 120]]);
    host.insertChild(host.rootId, node);

    await expect(host.measureNode(node)).resolves.toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      scrollWidth: 0,
      scrollHeight: 0,
    });
    expect(applyBatch).toHaveBeenCalled();
    expect(measureNode).toHaveBeenCalledWith(node);
    expect(applyBatch.mock.invocationCallOrder.at(-1)).toBeLessThan(
      measureNode.mock.invocationCallOrder.at(-1) ?? 0
    );

    host.removeChild(host.rootId, node);
    host.settle();
    await expect(host.measureNode(node)).rejects.toThrow('Node ID');
  });

  it('flushes before scroll commands and scroll-offset queries', async () => {
    const host = createHost();
    const binding = loadNativeAddon().NativeRendererBinding.prototype;
    const applyBatch = vi.spyOn(binding, 'applyCommandBatch');
    const scrollToNode = vi.spyOn(binding, 'scrollToNode');
    const scrollByNode = vi.spyOn(binding, 'scrollByNode');
    const scrollIntoViewNode = vi.spyOn(binding, 'scrollIntoViewNode');
    const getScrollOffsetNode = vi.spyOn(binding, 'getScrollOffsetNode');
    const node = host.createNode(ElementKind.Container);
    host.setStyle(node, [[PropertyId.Overflow, 'scroll']]);
    host.insertChild(host.rootId, node);

    host.scrollToNode(node, 10, 20);
    expect(scrollToNode).toHaveBeenCalledWith(node, 10, 20);
    expect(applyBatch.mock.invocationCallOrder.at(-1)).toBeLessThan(
      scrollToNode.mock.invocationCallOrder.at(-1) ?? 0
    );

    host.scrollByNode(node, -5, 15);
    expect(scrollByNode).toHaveBeenCalledWith(node, -5, 15);
    host.scrollIntoViewNode(node);
    expect(scrollIntoViewNode).toHaveBeenCalledWith(node);
    await expect(host.getScrollOffsetNode(node)).resolves.toEqual({
      x: 0,
      y: 0,
    });
    expect(getScrollOffsetNode).toHaveBeenCalledWith(node);

    host.removeChild(host.rootId, node);
    host.settle();
    expect(() => host.scrollToNode(node, 0, 0)).toThrow('Node ID');
    expect(() => host.scrollIntoViewNode(node)).toThrow('Node ID');
    await expect(host.getScrollOffsetNode(node)).rejects.toThrow('Node ID');
  });

  it('reports exact native presentation state for event stale-target checks', () => {
    const host = createHost();
    const node = host.createNode(ElementKind.Container);
    host.insertChild(host.rootId, node);
    host.flush();

    expect(host.isNodePresented(node)).toBe(true);

    host.removeChild(host.rootId, node);
    host.flush();
    expect(host.isNodePresented(node)).toBe(false);
  });

  it('creates native buttons with retained disabled state', () => {
    const host = createHost();
    const button = host.createNode(ElementKind.Button);
    host.setProperty(button, PropertyId.Disabled, true);
    host.insertChild(host.rootId, button);
    host.flush();

    const nodes = (host.debugTree() as DebugTree).nodes;
    expect(nodes.find((node) => node.id === button)?.kind).toBe('Button');
  });

  it('creates images and replaces their retained source', () => {
    const host = createHost();
    const image = host.createNode(ElementKind.Image);
    host.setProperty(image, PropertyId.Src, 'https://example.com/first.png');
    host.insertChild(host.rootId, image);
    host.flush();

    expect(
      (host.debugTree() as DebugTree).nodes.find((node) => node.id === image)
        ?.src
    ).toBe('https://example.com/first.png');

    host.setProperty(image, PropertyId.Src, 'https://example.com/second.png');
    host.flush();
    expect(
      (host.debugTree() as DebugTree).nodes.find((node) => node.id === image)
        ?.src
    ).toBe('https://example.com/second.png');
  });

  it('leaves node-kind semantic validation to Rust', () => {
    for (const kind of [ElementKind.Root, ElementKind.Text]) {
      const host = createHost();
      host.createNode(kind);
      let failure: NativeRendererFatalError | null = null;
      try {
        host.flush();
      } catch (error) {
        expect(error).toBeInstanceOf(NativeRendererFatalError);
        failure = error as NativeRendererFatalError;
      }
      expect(failure?.nativeFailure?.code).toBe('INVALID_NODE_KIND');
      expect((host.debugTree() as DebugTree).poisoned).toBe(true);
    }
  });

  it('allocates node IDs process-globally across renderer windows', () => {
    const first = createHost();
    const second = createHost();
    const firstChild = first.createNode(ElementKind.Container);
    const secondChild = second.createNode(ElementKind.Container);

    expect(second.rootId).toBeGreaterThan(first.rootId);
    expect(firstChild).not.toBe(secondChild);
    expect(
      new Set([first.rootId, second.rootId, firstChild, secondChild]).size
    ).toBe(4);
  });

  it('rejects cross-window ownership and poisons only the bad renderer', () => {
    const first = createHost();
    const second = createHost();
    const foreignNode = first.createNode(ElementKind.Container);
    first.insertChild(first.rootId, foreignNode);
    first.flush();

    second.insertChild(second.rootId, foreignNode);
    let failure: NativeRendererFatalError | null = null;
    try {
      second.flush();
    } catch (error) {
      expect(error).toBeInstanceOf(NativeRendererFatalError);
      failure = error as NativeRendererFatalError;
    }
    expect(failure?.nativeFailure?.code).toBe('CROSS_WINDOW_NODE');
    expect((second.debugTree() as DebugTree).poisoned).toBe(true);

    const localNode = first.createText('still alive');
    first.insertChild(first.rootId, localNode);
    expect(() => first.flush()).not.toThrow();
    expect((first.debugTree() as DebugTree).poisoned).toBe(false);
  });

  it('retains a valid command prefix when a later command poisons the renderer', () => {
    const host = createHost();
    const node = host.createNode(ElementKind.Container);
    host.insertChild(host.rootId, node);
    host.insertChild(host.rootId, 0xffff_fffe);

    expect(() => host.flush()).toThrow(NativeRendererFatalError);
    const after = host.debugTree() as DebugTree;
    const root = after.nodes.find((item) => item.id === host.rootId);

    expect(after.nodes.some((item) => item.id === node)).toBe(true);
    expect(root?.children).toContain(node);
    expect(after.poisoned).toBe(true);
  });

  it('treats CLOSED_WINDOW as closure instead of a fatal renderer failure', () => {
    const host = createHost();
    const fatal = vi.fn();
    const close = vi.fn();
    host.addEventListener('fatal', fatal);
    host.addEventListener('close', close);
    vi.spyOn(
      loadNativeAddon().NativeRendererBinding.prototype,
      'applyCommandBatch'
    ).mockImplementationOnce(() => {
      throw new Error(
        'RETEND_GPUI_FAILURE:{"code":"CLOSED_WINDOW","message":"Renderer window has already closed."}'
      );
    });

    host.createText('queued');
    let failure: unknown;
    try {
      host.flush();
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(NativeRendererFatalError);
    expect(fatal).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(host.isInitialized).toBe(false);
  });

  it('leaves post-failure rejection to Rust', () => {
    const host = createHost();
    const reportFatal = vi.spyOn(
      loadNativeAddon().NativeRendererBinding.prototype,
      'reportFatal'
    );
    host.createNode(ElementKind.Root);
    expect(() => host.flush()).toThrow(NativeRendererFatalError);

    host.createText('late');
    let failure: unknown;
    try {
      host.flush();
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(NativeRendererFatalError);
    expect((failure as NativeRendererFatalError).nativeFailure?.code).toBe(
      'POISONED_RENDERER'
    );
    expect(reportFatal).toHaveBeenCalledOnce();
  });
});
