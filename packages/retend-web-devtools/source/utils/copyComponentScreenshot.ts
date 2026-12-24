import { toBlob, toCanvas } from 'html-to-image';

import type { ComponentTreeNode } from '@/core/devtools-renderer';

const screenshotErrorMessage =
  'Could not copy screenshot for selected component.';

/**
 * Copies a picture of a component's output to the clipboard. The page is
 * never changed: an output of several nodes, or a range such as an If's, is
 * captured by drawing its parent and cropping to the area it covers.
 */
export async function copyComponentScreenshot(node: ComponentTreeNode) {
  if (!node.output) {
    throw new Error(screenshotErrorMessage);
  }

  const nodes = Array.isArray(node.output) ? node.output : [node.output];
  if (nodes.length === 0) {
    throw new Error(screenshotErrorMessage);
  }

  const blob = await captureNodes(nodes);
  if (!blob) {
    throw new Error(screenshotErrorMessage);
  }

  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

async function captureNodes(nodes: Node[]): Promise<Blob | null> {
  if (nodes.length === 1) {
    const [outputNode] = nodes;
    if (outputNode instanceof Comment) {
      const teleportedContainer = Reflect.get(
        outputNode,
        '__retendTeleportedContainer'
      );
      if (teleportedContainer instanceof HTMLElement) {
        return toBlob(teleportedContainer);
      }
    }
    if (outputNode instanceof HTMLElement) {
      return toBlob(outputNode);
    }
  }

  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const parent = first.parentElement;
  if (!(parent instanceof HTMLElement)) {
    throw new Error(screenshotErrorMessage);
  }
  for (const outputNode of nodes) {
    if (outputNode.parentNode !== parent) {
      throw new Error(screenshotErrorMessage);
    }
  }

  // Everything from the first output node to the last, including what a
  // dynamic range holds between its markers.
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  const area = range.getBoundingClientRect();
  if (area.width === 0 || area.height === 0) {
    throw new Error(screenshotErrorMessage);
  }

  const parentArea = parent.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  const drawn = await toCanvas(parent, { pixelRatio });
  const scale = drawn.width / parentArea.width;

  const cropped = document.createElement('canvas');
  cropped.width = Math.round(area.width * scale);
  cropped.height = Math.round(area.height * scale);
  const context = cropped.getContext('2d');
  if (!context) {
    throw new Error(screenshotErrorMessage);
  }
  context.drawImage(
    drawn,
    Math.round((area.left - parentArea.left) * scale),
    Math.round((area.top - parentArea.top) * scale),
    cropped.width,
    cropped.height,
    0,
    0,
    cropped.width,
    cropped.height
  );

  return new Promise((resolve) => {
    cropped.toBlob(resolve, 'image/png');
  });
}
