import type { DOMRenderer } from 'retend-web';

import { getActiveRenderer } from 'retend';
import {
  Router,
  createRouterRoot,
  defineRouterMiddleware,
  defineRoutes,
} from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { getTextContent, routerSetupBrowser } from '../setup.tsx';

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

  it('runs a redirect inside the view transition of the navigation it came from', async () => {
    const { host: window } = getActiveRenderer() as DOMRenderer;
    const router = new Router({
      useViewTransitions: true,
      routes: defineRoutes([
        { path: '/old', redirect: '/new' },
        { name: 'new', path: '/new', component: () => 'New' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));
    const { transitions, restore } = watchTransitions(window.document);

    try {
      await router.navigate('/old');
    } finally {
      restore();
    }

    expect(transitions).toHaveLength(1);
    expect(router.getCurrentRoute().get().fullPath).toBe('/new');
    expect(getTextContent(window.document.body)).toBe('New');
  });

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

  // A failed update also rejects the transition's other promises; the test
  // run reports any of them that is left unhandled.
  it('fails the navigation with the error of the update', async () => {
    const { host: window } = getActiveRenderer() as DOMRenderer;
    const router = new Router({
      useViewTransitions: true,
      routes: defineRoutes([{ name: 'a', path: '/a', component: () => 'A' }]),
      middlewares: [
        defineRouterMiddleware(() => {
          throw new Error('The update failed.');
        }),
      ],
    });
    window.document.body.append(createRouterRoot(router));

    await expect(router.navigate('/a')).rejects.toThrow('The update failed.');
  });
});
