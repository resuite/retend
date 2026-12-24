import type { DOMRenderer } from 'retend-web';

import { createUnique, getActiveRenderer } from 'retend';
import {
  EagerRoute,
  MatchResult,
  MatchedRoute,
  Outlet,
  Router,
  createRouterRoot,
  defineRoutes,
  useRouter,
} from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { getTextContent, vDomSetup } from '../setup.tsx';

describe('Router Matching', () => {
  vDomSetup();

  it('should match simple empty path', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/',
          name: 'home',
          children: [{ path: '', name: 'home-child', component: () => 'Home' }],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/');
    const route2 = router.getCurrentRoute();
    expect(route2.get().name).toBe('home-child');
    expect(getTextContent(window.document.body)).toBe('Home');
  });

  it('should match empty path with nested fallthroughs', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/',
          name: 'home',
          children: [
            {
              path: '',
              name: 'home-child',
              children: [
                { path: '', name: 'home-child-child', component: () => 'Home' },
              ],
            },
            { path: 'about', name: 'about', component: () => 'About' },
          ],
        },
      ]),
    });

    window.document.body.append(createRouterRoot(router));

    await router.navigate('/');
    const route2 = router.getCurrentRoute();
    expect(route2.get().name).toBe('home-child-child');
  });

  it('should match empty path in between nested fallthroughs', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/app',
          name: 'home',
          children: [
            {
              path: '',
              name: 'home-child',
              children: [
                { path: '/nested', name: 'nested', component: () => 'Nested' },
              ],
            },
          ],
        },
      ]),
    });

    window.document.body.append(createRouterRoot(router));

    await router.navigate('/app');
    const route2 = router.getCurrentRoute();
    expect(route2.get().name).toBeNull(); // No resolvable component.

    await router.navigate('/app/nested');
    expect(route2.get().name).toBe('nested');
  });

  it('should match exact path', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        { path: '/about', name: 'about', component: () => 'About' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/home');
    const route = router.getCurrentRoute();
    expect(route.get().path).toBe('/home');
    expect(route.get().name).toBe('home');
  });

  it('should prioritize closest match', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        {
          path: '/home',
          name: 'home-alt',
          component: () => {
            const { Outlet } = useRouter();
            return (
              <>
                Home
                <Outlet />
              </>
            );
          },
          children: [
            { path: '/about', name: 'about-alt', component: () => 'About' },
          ],
        },
        { path: '/about', name: 'about', component: () => 'About' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/home/about');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('about-alt');
  });

  it('should match path parameters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const callback = vi.fn();
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/users/:id',
          name: 'user-detail',
          component: () => {
            const router = useRouter();
            const route = router.getCurrentRoute();
            const params = route.get().params;
            const id = params.get('id');
            callback(id);
            return <>User {id}</>;
          },
        },
      ]),
    });

    window.document.body.append(createRouterRoot(router));

    await router.navigate('/users/123');
    const route = router.getCurrentRoute();
    const params = route.get().params;
    expect(Object.fromEntries(params.entries())).toEqual({ id: '123' });
    expect(route.get().path).toBe('/users/123');
    expect(route.get().name).toBe('user-detail');
    expect(callback).toHaveBeenCalledWith('123');
    expect(callback).toHaveBeenCalledTimes(1);

    await router.navigate('/users/456');
    expect(callback).toHaveBeenCalledWith('456');
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it('should match nested routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/posts',
          name: 'posts',
          component: () => 'Posts',
          children: [
            {
              path: ':id',
              name: 'post-detail',
              component: () => 'Post Detail',
            },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/posts/456');
    const route = router.getCurrentRoute();
    const params = route.get().params;
    expect(Object.fromEntries(params.entries())).toEqual({ id: '456' });
  });

  it('should not keep params from failed sibling routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/users/:id',
          name: 'user',
          children: [
            {
              path: ':tab/settings',
              name: 'settings',
              component: () => 'Settings',
            },
            { path: 'profile', name: 'profile', component: () => 'Profile' },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/users/123/profile');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('profile');
    expect(Object.fromEntries(route.get().params.entries())).toEqual({
      id: '123',
    });
  });

  it('should not match invalid paths', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
      ]),
    });

    window.document.body.append(createRouterRoot(router));

    await router.navigate('/invalid');
    expect(router.getCurrentRoute().get().name).toBeNull();
  });

  it('should handle query parameters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/search', name: 'search', component: () => 'Search' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/search?q=test&page=2');
    const route = router.getCurrentRoute();
    const query = route.get().query;
    expect(query.get('q')).toBe('test');
    expect(query.get('page')).toBe('2');
    expect(route.get().fullPath).toBe('/search?q=test&page=2');

    expect(route.get().name).toBe('search');
  });

  it('should handle hash fragments', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/article', name: 'article', component: () => 'Article' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/article#section1');
    const route = router.getCurrentRoute();
    expect(route.get().fullPath).toBe('/article#section1');
    expect(route.get().name).toBe('article');
    expect(route.get().hash).toBe('section1');
  });

  it('should match multiple path parameters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/org/:orgId/repo/:repoId',
          name: 'repo',
          component: () => 'Repo',
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/org/github/repo/retend');
    const route = router.getCurrentRoute();
    const params = route.get().params;
    expect(Object.fromEntries(params.entries())).toEqual({
      orgId: 'github',
      repoId: 'retend',
    });
    expect(route.get().name).toBe('repo');
  });

  it('should match wildcard routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        { path: '*', name: 'not-found', component: () => '404' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/non/existent/path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('not-found');
  });

  it('should match nested wildcard routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/docs',
          name: 'docs',
          component: () => {
            const { Outlet } = useRouter();
            return (
              <>
                There is the docs page.
                <Outlet />
              </>
            );
          },
          children: [
            { path: '*', name: 'doc-catch-all', component: () => 'Doc Page' },
          ],
        },
        {
          path: '*',
          name: 'catch-all',
          component: () => '404',
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/docs/any/nested/path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('doc-catch-all');

    await router.navigate('/any/other/invalid/path');
    const route2 = router.getCurrentRoute();
    expect(route2.get().name).toBe('catch-all');
  });

  it('should match wildcard with parameters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/products/:category/*',
          name: 'product-category',
          component: () => 'Products',
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/products/electronics/phones/android');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('product-category');
    expect(route.get().params.get('category')).toBe('electronics');
  });

  it('should handle deep catch-all routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        {
          path: '/:pathMatch*',
          name: 'not-found',
          component: () => '404',
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/very/deep/nested/path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('not-found');
    expect(route.get().params.get('pathMatch')).toBe('very/deep/nested/path');
  });

  it('should match nested deep catch-all routes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { path: '/home', name: 'home', component: () => 'Home' },
        {
          path: '/:pathMatch/deep',
          name: 'not-found-top',
          component: () => {
            const router = useRouter();
            return (
              <>
                404
                <router.Outlet />
              </>
            );
          },
          children: [
            {
              path: '/:pathMatch2*',
              name: 'not-found',
              component: () => <>404</>,
            },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/very/deep/nested/path');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('not-found');
    expect(route.get().params.get('pathMatch')).toBe('very');
    expect(route.get().params.get('pathMatch2')).toBe('nested/path');
  });

  it('should properly flush out nested child outlets', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const routes = defineRoutes([
      {
        name: 'home',
        path: '/home',
        component: () => {
          const { Outlet } = useRouter();
          return (
            <>
              This is the home page. Content: <Outlet />
            </>
          );
        },
        children: [
          {
            name: 'info',
            path: 'info',
            component: () => {
              return <>This is the info page.</>;
            },
          },
        ],
      },
    ]);
    const router = new Router({ routes });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/home');
    const route = router.getCurrentRoute();
    expect(route.get().name).toBe('home');
    expect(getTextContent(window.document.body)).toBe(
      'This is the home page. Content: '
    );

    await router.navigate('/home/info');
    expect(route.get().name).toBe('info');
    expect(getTextContent(window.document.body)).toBe(
      'This is the home page. Content: This is the info page.'
    );

    await router.navigate('/home');
    expect(route.get().name).toBe('home');
    expect(getTextContent(window.document.body)).toBe(
      'This is the home page. Content: '
    );
  });

  it('should move Unique components across routing layers and outlets', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const UniqueContent = createUnique(() => {
      return <>Unique Data</>;
    });
    const routes = defineRoutes([
      {
        name: 'parent',
        path: '/',
        component: () => {
          const { Outlet } = useRouter();
          return (
            <>
              Parent:[
              <UniqueContent id="unique-route" />]
              <Outlet />
            </>
          );
        },
        children: [
          {
            name: 'child',
            path: 'child',
            component: () => {
              const { Outlet } = useRouter();
              return (
                <>
                  Child:[
                  <Outlet />]
                </>
              );
            },
            children: [
              {
                name: 'child-index',
                path: '',
                component: () => <>Index</>,
              },
              {
                name: 'grandchild',
                path: 'grandchild',
                component: () => (
                  <>
                    Grandchild:[
                    <UniqueContent id="unique-route" />]
                  </>
                ),
              },
            ],
          },
        ],
      },
    ]);
    const router = new Router({ routes });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/child/grandchild');
    expect(getTextContent(window.document.body)).toBe(
      'Parent:[]Child:[Grandchild:[Unique Data]]'
    );
  });

  it('should build the full path of catch-all, wildcard and hyphenated routes', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'docs', path: '/docs/:slug*', component: () => 'Docs' },
        { name: 'user', path: '/users/:user-id', component: () => 'User' },
        { name: 'not-found', path: '*', component: () => 'Not Found' },
      ]),
    });

    await router.navigate('/docs/a/b');
    let route = router.getCurrentRoute().get();
    expect(route.fullPath).toBe('/docs/a/b');
    expect(route.params.get('slug')).toBe('a/b');

    await router.navigate('/users/42');
    route = router.getCurrentRoute().get();
    expect(route.fullPath).toBe('/users/42');
    expect(route.params.get('user-id')).toBe('42');

    await router.navigate('/missing/page?from=home');
    route = router.getCurrentRoute().get();
    expect(route.name).toBe('not-found');
    expect(route.fullPath).toBe('/missing/page?from=home');
  });

  it('should switch layouts between sibling routes that share a path', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const AuthLayout = () => (
      <div>
        Auth: <Outlet />
      </div>
    );
    const MainLayout = () => (
      <div>
        Main: <Outlet />
      </div>
    );
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/',
          component: AuthLayout,
          children: [{ path: 'login', component: () => 'Login' }],
        },
        {
          path: '/',
          component: MainLayout,
          children: [{ path: 'dashboard', component: () => 'Dashboard' }],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/login');
    expect(getTextContent(window.document.body)).toBe('Auth: Login');

    await router.navigate('/dashboard');
    expect(getTextContent(window.document.body)).toBe('Main: Dashboard');
  });

  it('should keep the rendered layout when only its child route changes', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    let layoutRenders = 0;
    const Layout = () => {
      layoutRenders++;
      return (
        <div>
          Layout: <Outlet />
        </div>
      );
    };
    const router = new Router({
      routes: defineRoutes([
        {
          path: '/',
          component: Layout,
          children: [
            { path: 'one', component: () => 'One' },
            { path: 'two', component: () => 'Two' },
          ],
        },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/one');
    await router.navigate('/two');
    expect(getTextContent(window.document.body)).toBe('Layout: Two');
    expect(layoutRenders).toBe(1);
  });

  it('should keep a query value that contains a question mark', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'login', path: '/login', component: () => 'Login' },
      ]),
    });

    await router.navigate('/login?next=/app?tab=2');
    expect(router.getCurrentRoute().get().query.get('next')).toBe('/app?tab=2');
  });

  it('should strip .html only from the pathname', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'guide', path: '/guide', component: () => 'Guide' },
      ]),
    });

    await router.navigate('/guide.html#intro');
    let route = router.getCurrentRoute().get();
    expect(route.name).toBe('guide');
    expect(route.hash).toBe('intro');

    await router.navigate('/guide#part.html');
    route = router.getCurrentRoute().get();
    expect(route.fullPath).toBe('/guide#part.html');
    expect(route.hash).toBe('part.html');
  });

  it('should match static routes with non-ASCII characters', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const router = new Router({
      routes: defineRoutes([
        { name: 'cafe', path: '/café', component: () => 'Café' },
      ]),
    });
    window.document.body.append(createRouterRoot(router));

    await router.navigate('/café');
    expect(router.getCurrentRoute().get().path).toBe('/café');
    expect(getTextContent(window.document.body)).toBe('Café');
  });

  it('should skip consecutive transient routes when flattening a match', () => {
    const matched = (path: string, options: Partial<EagerRoute<unknown>>) =>
      new MatchedRoute(Object.assign(new EagerRoute<unknown>(path), options));
    const layout = matched('/', { component: () => 'Layout' });
    const first = matched('/a', { isTransient: true });
    const second = matched('/a/b', { isTransient: true });
    const page = matched('/a/b/c', { component: () => 'Page' });
    layout.child = first;
    first.child = second;
    second.child = page;

    const result = new MatchResult(
      new Map(),
      layout,
      '/a/b/c',
      new URLSearchParams(),
      null
    );
    result.flattenTransientRoutes();

    expect(result.subTree).toBe(layout);
    expect(layout.child).toBe(page);
  });

  it('should keep percent-encoding in the full path of a wildcard route', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'file', path: '/files/*', component: () => 'File' },
      ]),
    });

    for (const path of ['/files/a%3Fb', '/files/100%25', '/files/a%2Fb']) {
      await router.navigate(path);
      expect(router.getCurrentRoute().get().fullPath).toBe(path);
    }
  });
});
