import type { DOMRenderer } from 'retend-web';

import { getActiveRenderer } from 'retend';
import { Router, createRouterRoot, defineRoutes } from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { routerSetupBrowser } from '../setup.tsx';

describe('Router view transitions', () => {
  routerSetupBrowser();

  /** Records the view transitions the document starts. */
  const watchTransitions = (document: Document) => {
    const transitions: ViewTransition[] = [];
    const start = document.startViewTransition.bind(document);
    const spy = vi
      .spyOn(document, 'startViewTransition')
      .mockImplementation((callback) => {
        const transition = start(callback);
        transitions.push(transition);
        return transition;
      });
    return { transitions, restore: () => spy.mockRestore() };
  };

  it('marks going back as a backwards transition', async () => {
    const { host: window } = getActiveRenderer() as DOMRenderer;
    const router = new Router({
      useViewTransitions: true,
      routes: defineRoutes([
        { name: 'a', path: '/a', component: () => 'A' },
        { name: 'b', path: '/b', component: () => 'B' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/a');
    await router.navigate('/b');
    const { transitions, restore } = watchTransitions(window.document);
    try {
      await router.back();
    } finally {
      restore();
    }

    expect(transitions).toHaveLength(1);
    expect([...transitions[0].types]).toContain('backwards');
    expect(router.getCurrentRoute().get().fullPath).toBe('/a');
  });
});
