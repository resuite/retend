import { DOMRenderer } from 'retend-web';
import { describe, expect, it } from 'vitest';

import { browserSetup, render } from './setup.tsx';

describe('DOMRenderer', () => {
  browserSetup();

  it('should recognize nodes from the window it renders into, such as an iframe', () => {
    const iframe = render(
      <iframe sandbox="allow-same-origin" />
    ) as HTMLIFrameElement;
    window.document.body.append(iframe);
    try {
      const frameWindow = iframe.contentWindow as Window & typeof globalThis;
      const renderer = new DOMRenderer(frameWindow);
      const element = frameWindow.document.createElement('div');

      expect(renderer.isNode(element)).toBe(true);
      expect(renderer.isNode(window.document.createElement('div'))).toBe(false);
    } finally {
      iframe.remove();
    }
  });
});
