import type { DOMRenderer } from 'retend-web';

import { getActiveRenderer } from 'retend';
import {
  Router,
  createRouterRoot,
  defineRouterMiddleware,
  defineRoutes,
} from 'retend/router';
import { describe, expect, it } from 'vitest';

import { getTextContent, timeout, vDomSetup } from '../setup.tsx';

/** A middleware that holds up navigations to `path`. */
const slowTo = (path: string, ms = 50) =>
  defineRouterMiddleware(async ({ to }) => {
    if (to.fullPath === path) await timeout(ms);
  });

const createRouter = (slowPath: string) =>
  new Router({
    routes: defineRoutes([
      { name: 'home', path: '/home', component: () => 'Home' },
      { name: 'slow', path: '/slow', component: () => 'Slow' },
      { name: 'fast', path: '/fast', component: () => 'Fast' },
    ]),
    middlewares: [slowTo(slowPath)],
  });

describe('Overlapping navigations', () => {
  vDomSetup();

  it('keeps the newest navigation when an older one finishes later', async () => {
    const { host: window } = getActiveRenderer() as DOMRenderer;
    const router = createRouter('/slow');
    window.document.body.append(createRouterRoot(router));
    const completed: string[] = [];
    router.addEventListener('routeloadcompleted', (event) => {
      completed.push(event.fullPath);
    });

    const slow = router.navigate('/slow');
    const fast = router.navigate('/fast');
    await fast;
    expect(router.getCurrentRoute().get().fullPath).toBe('/fast');

    await slow;
    expect(router.getCurrentRoute().get().fullPath).toBe('/fast');
    expect(getTextContent(window.document.body)).toBe('Fast');
    expect(completed).toEqual(['/fast']);
  });

  it('lets a sync take over from a navigation that is still loading', async () => {
    const router = createRouter('/slow');

    await router.navigate('/home');
    const slow = router.navigate('/slow');
    // The browser went back to /home while /slow was loading.
    const sync = router.sync('/home');
    await Promise.all([slow, sync]);

    expect(router.getCurrentRoute().get().fullPath).toBe('/home');
  });

  it('reports isNavigating until every overlapping navigation has finished', async () => {
    const router = createRouter('/slow');

    const slow = router.navigate('/slow');
    // /slow is now waiting in its middleware.
    await timeout(10);
    const fast = router.navigate('/fast');
    await fast;
    expect(router.isNavigating).toBe(true);

    await slow;
    expect(router.isNavigating).toBe(false);
  });

  it('waits for a navigation already going to the same path instead of starting it again', async () => {
    let middlewareCalls = 0;
    const router = new Router({
      routes: defineRoutes([
        { name: 'slow', path: '/slow', component: () => 'Slow' },
      ]),
      middlewares: [
        defineRouterMiddleware(async () => {
          middlewareCalls++;
          await timeout(20);
        }),
      ],
    });

    // The page's `DOMContentLoaded` and `load` events both sync.
    await Promise.all([router.sync('/slow'), router.sync('/slow')]);
    expect(router.getCurrentRoute().get().fullPath).toBe('/slow');
    expect(middlewareCalls).toBe(1);
  });

  it('does not wait for itself when a middleware navigates to the page being loaded', async () => {
    let navigated = false;
    const router: Router = new Router({
      routes: defineRoutes([
        { name: 'page', path: '/page', component: () => 'Page' },
      ]),
      middlewares: [
        defineRouterMiddleware(async () => {
          if (navigated) return;
          navigated = true;
          await router.navigate('/page');
        }),
      ],
    });

    await router.navigate('/page');
    expect(router.getCurrentRoute().get().fullPath).toBe('/page');
    expect(router.isNavigating).toBe(false);
  });

  it('can load a path again after a routechange listener left it for another', async () => {
    const router = createRouter('/slow');
    let left = false;
    router.addEventListener('routechange', () => {
      if (left) return;
      left = true;
      void router.navigate('/slow');
    });

    await router.navigate('/home');
    // /slow is still loading; asking for /home again takes over from it.
    await router.navigate('/home');
    await timeout(80);
    expect(router.getCurrentRoute().get().fullPath).toBe('/home');
  });
});
