import { describe, expect, it, vi } from 'vitest';

import type { ComponentTreeNode } from '@/core/devtools-renderer';

import { copyComponentScreenshot } from '@/utils/copyComponentScreenshot';

import { browserSetup } from '../setup';

const treeNode = (name: string, output?: Node | Node[]): ComponentTreeNode => {
  const component = { [name]: () => null }[name];
  return { component, output } as ComponentTreeNode;
};

describe('DevTools', () => {
  browserSetup();

  it('copies a screenshot of a range component without moving the page', async () => {
    const parent = document.createElement('div');
    parent.style.width = '200px';
    const start = document.createComment('start');
    const end = document.createComment('end');
    const first = document.createElement('p');
    const second = document.createElement('p');
    for (const line of [first, second]) {
      line.style.cssText = 'height: 20px; margin: 0; background: teal;';
    }
    parent.append(start, first, second, end);
    document.body.append(parent);
    const before = [...parent.childNodes];
    const write = vi
      .spyOn(navigator.clipboard, 'write')
      .mockResolvedValue(undefined);

    try {
      await copyComponentScreenshot(treeNode('List', [start, end]));

      expect([...parent.childNodes]).toEqual(before);
      const [[item]] = write.mock.calls[0];
      const image = await createImageBitmap(await item.getType('image/png'));
      const ratio = window.devicePixelRatio || 1;
      expect(image.width).toBe(Math.round(200 * ratio));
      expect(image.height).toBe(Math.round(40 * ratio));
    } finally {
      write.mockRestore();
    }
  });
});
