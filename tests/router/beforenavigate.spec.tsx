import type { DOMRenderer } from 'retend-web';

import { getActiveRenderer } from 'retend';
import { Router, createRouterRoot, defineRoutes } from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { getTextContent, vDomSetup } from '../setup.tsx';

describe('beforenavigate event', () => {
  vDomSetup();

  it('beforenavigate event is dispatched before navigation', async () => {
    const listener = vi.fn();
    const Home = () => <div>Home</div>;
    const About = () => <div>About</div>;

    const routes = defineRoutes([
      { name: 'home', path: '/', component: Home },
      { name: 'about', path: '/about', component: About },
    ]);

    const router = new Router({ routes });

    router.addEventListener('beforenavigate', listener);

    await router.navigate('/');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].from).toBeUndefined();
    expect(listener.mock.calls[0][0].to).toBe('/');

    await router.navigate('/about');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1][0].from).toBe('/');
    expect(listener.mock.calls[1][0].to).toBe('/about');

    router.removeEventListener('beforenavigate', listener);
  });

  it('beforenavigate event can be prevented to cancel navigation', async () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const listener = vi.fn((event) => {
      if (event.to === '/about') {
        event.preventDefault();
      }
    });
    const Home = () => <div>Home</div>;
    const About = () => <div>About</div>;

    const routes = defineRoutes([
      { name: 'home', path: '/', component: Home },
      { name: 'about', path: '/about', component: About },
    ]);

    const router = new Router({ routes });
    window.document.body.append(createRouterRoot(router));

    router.addEventListener('beforenavigate', listener);

    await router.navigate('/');
    expect(getTextContent(window.document.body)).toBe('Home');

    await router.navigate('/about');
    expect(getTextContent(window.document.body)).toBe('Home'); // Navigation prevented

    router.removeEventListener('beforenavigate', listener);
  });

  it('beforenavigate event is dispatched in replace()', async () => {
    const listener = vi.fn();
    const Home = () => <div>Home</div>;
    const About = () => <div>About</div>;

    const routes = defineRoutes([
      { name: 'home', path: '/', component: Home },
      { name: 'about', path: '/about', component: About },
    ]);

    const router = new Router({ routes });

    router.addEventListener('beforenavigate', listener);

    await router.navigate('/');
    expect(listener).toHaveBeenCalledTimes(1);

    router.replace('/about');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1][0].from).toBe('/');
    expect(listener.mock.calls[1][0].to).toBe('/about');

    router.removeEventListener('beforenavigate', listener);
  });

  it('beforenavigate event can cancel router.back()', async () => {
    const router = new Router({
      routes: defineRoutes([
        { name: 'a', path: '/a', component: () => 'A' },
        { name: 'b', path: '/b', component: () => 'B' },
      ]),
    });

    await router.navigate('/a');
    await router.navigate('/b');

    const listener = vi.fn((event: Event) => event.preventDefault());
    router.addEventListener('beforenavigate', listener);
    await router.back();
    router.removeEventListener('beforenavigate', listener);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(router.getCurrentRoute().get().fullPath).toBe('/b');

    // The cancelled back() left the history as it was.
    await router.back();
    expect(router.getCurrentRoute().get().fullPath).toBe('/a');
  });
});
