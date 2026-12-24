import type { DOMRenderer } from 'retend-web';

import { getActiveRenderer } from 'retend';
import {
  Router,
  createRouterRoot,
  defineRouterMiddleware,
  defineRoutes,
  redirect,
} from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { getTextContent, vDomSetup } from '../setup.tsx';

describe('Router Redirects', () => {
  vDomSetup();

  it('should redirect from one path to another', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/old-path',
          name: 'old-path',
          redirect: '/new-path',
          component: () => 'Redirecting...',
        },
        { path: '/new-path', name: 'new-path', component: () => 'New Path' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/old-path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/new-path');
    expect(getTextContent(window.document.body)).toBe('New Path');
  });

  it('should redirect from a route with no component', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/old-path', redirect: '/new-path' },
        { path: '/new-path', name: 'new-path', component: () => 'New Path' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/old-path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/new-path');
    expect(getTextContent(window.document.body)).toBe('New Path');
  });

  it('should redirect from an index child with no component', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/settings',
          children: [
            { path: '', redirect: '/settings/general' },
            { path: 'general', name: 'general', component: () => 'General' },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/settings');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('general');
    expect(route.get().fullPath).toBe('/settings/general');
    expect(getTextContent(window.document.body)).toBe('General');
  });

  it('should handle redirect with path parameters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/old/:id',
          name: 'old-path',
          redirect: '/new/:id',
          component: () => 'Redirecting...',
        },
        { path: '/new/:id', name: 'new-path', component: () => 'New Path' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/old/123');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/new/123');
    expect(route.get().params.get('id')).toBe('123');
  });

  it('should handle nested route redirects', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/app',
          children: [
            {
              path: 'old',
              name: 'old-path',
              redirect: '/app/new',
              component: () => 'Redirecting...',
            },
            { path: 'new', name: 'new-path', component: () => 'New Path' },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/app/old');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/app/new');
  });

  it('should prevent redirect loops', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const consoleWarnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => {});

    const router = new Router({
      maxRedirects: 3,
      routes: defineRoutes([
        { path: '/a', name: 'a', redirect: '/b', component: () => 'A' },
        { path: '/b', name: 'b', redirect: '/a', component: () => 'B' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/a');
    // Should not navigate and should warn about redirect loop
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('redirected too many times')
    );

    consoleWarnSpy.mockRestore();
  });

  it('should ignore redirect to the same path', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/same',
          redirect: '/same',
          name: 'same',
          component: () => 'Same',
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/same');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('same');
    expect(route.get().fullPath).toBe('/same');
  });

  it('should redirect with query parameters preserved', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/old',
          name: 'old-path',
          redirect: '/new',
          component: () => 'Redirecting...',
        },
        { path: '/new', name: 'new-path', component: () => 'New Path' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/old?param=value');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/new?param=value');
    expect(route.get().query.get('param')).toBe('value');
  });

  it('should redirect with hash preserved', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/old',
          name: 'old-path',
          redirect: '/new',
          component: () => 'Redirecting...',
        },
        { path: '/new', name: 'new-path', component: () => 'New Path' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/old#section');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('new-path');
    expect(route.get().fullPath).toBe('/new#section');
    expect(route.get().hash).toBe('section');
  });

  it('should keep the page before a redirect in history when navigating with a push', async () => {
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        { path: '/old', redirect: '/new' },
        { path: '/new', name: 'new', component: () => 'New' },
      ]),
    });

    await router.navigate('/home');
    await router.navigate('/old');
    expect(router.getCurrentRoute().get().fullPath).toBe('/new');

    await router.back();
    expect(router.getCurrentRoute().get().fullPath).toBe('/home');
  });

  it('should replace the current page when a replacement is redirected', async () => {
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        { path: '/about', name: 'about', component: () => 'About' },
        { path: '/old', redirect: '/new' },
        { path: '/new', name: 'new', component: () => 'New' },
      ]),
    });

    await router.navigate('/home');
    await router.navigate('/about');
    await router.replace('/old');
    expect(router.getCurrentRoute().get().fullPath).toBe('/new');

    await router.back();
    expect(router.getCurrentRoute().get().fullPath).toBe('/home');
  });

  it('should stop a loop between a route redirect and a middleware redirect at maxRedirects', async () => {
    let bounces = 0;
    const bounce = defineRouterMiddleware(({ to }) => {
      if (to.fullPath !== '/b') return;
      bounces++;
      if (bounces > 20) throw new Error('The redirect loop did not stop.');
      return redirect('/a');
    });
    const router = new Router({
      maxRedirects: 3,
      routes: defineRoutes([
        { path: '/a', redirect: '/b' },
        { path: '/b', component: () => 'B' },
      ]),
      middlewares: [bounce],
    });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await router.navigate('/a');
    } finally {
      warn.mockRestore();
    }
    // /a redirects to /b (1), /b to /a (2) and /a to /b (3); the middleware
    // asks once more from /b, and that redirect is over the limit.
    expect(bounces).toBe(2);
  });

  it('should keep the requested query when the redirect target has its own', async () => {
    const router = new Router({
      routes: defineRoutes([
        { path: '/old', redirect: '/new?foo=1' },
        { path: '/new', name: 'new', component: () => 'New' },
      ]),
    });

    await router.navigate('/old?foo=9&bar=2');
    const route = router.getCurrentRoute().get();
    expect(route.fullPath).toBe('/new?bar=2&foo=1');
    expect(route.query.get('foo')).toBe('1');
    expect(route.query.get('bar')).toBe('2');
  });

  it('should use the hash of the redirect target when it has one', async () => {
    const router = new Router({
      routes: defineRoutes([
        { path: '/old', redirect: '/new#top' },
        { path: '/new', name: 'new', component: () => 'New' },
      ]),
    });

    await router.navigate('/old#other');
    const route = router.getCurrentRoute().get();
    expect(route.fullPath).toBe('/new#top');
    expect(route.hash).toBe('top');
  });

  it('should fill hyphenated parameters into a redirect target', async () => {
    const router = new Router({
      routes: defineRoutes([
        { path: '/users/:user-id', redirect: '/people/:user-id' },
        { path: '/people/:user-id', name: 'person', component: () => 'Person' },
      ]),
    });

    await router.navigate('/users/42');
    expect(router.getCurrentRoute().get().fullPath).toBe('/people/42');
  });

  it('ignores a middleware redirect to another spelling of the same path', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'about', path: '/about', component: () => 'About' },
      ]),
      middlewares: [defineRouterMiddleware(() => redirect('/about.html?'))],
    });

    await router.navigate('/about');
    expect(router.getCurrentRoute().get().fullPath).toBe('/about');
  });
});
