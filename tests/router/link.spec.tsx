import type { DOMRenderer } from 'retend-web';
import type { JSX } from 'retend/jsx-runtime';

import { getActiveRenderer } from 'retend';
import { Link, Router, createRouterRoot, defineRoutes } from 'retend/router';
import { describe, expect, it, vi } from 'vitest';

import { getTextContent, routerSetupBrowser, timeout } from '../setup.tsx';

/**
 * Renders `links` on every page of a small site, opens `startAt`, and returns
 * the router and a way to click the link with the given text. A click returns
 * whether the link prevented the browser's own handling of it; the browser
 * never follows the link, so the test page stays where it is.
 */
const setup = async (links: () => JSX.Template, startAt: string) => {
  const { host: window } = getActiveRenderer() as DOMRenderer;
  const router = new Router({
    routes: defineRoutes([
      { name: 'home', path: '/', component: links },
      { name: 'about', path: '/about', component: links },
      { name: 'docs', path: '/docs', component: links },
      { name: 'docs-page', path: '/docs/:page', component: links },
      { name: 'docs-old', path: '/docs-old', component: links },
      { name: 'any', path: '/:folder/:page', component: links },
    ]),
  });
  window.document.body.append(createRouterRoot(router));
  await router.navigate(startAt);

  const findLink = (text: string) => {
    const anchors = Array.from(window.document.querySelectorAll('a'));
    const anchor = anchors.find((a) => getTextContent(a) === text);
    if (!anchor) throw new Error(`No link with the text ${text}.`);
    return anchor;
  };
  const click = async (text: string, init: MouseEventInit = {}) => {
    let prevented = false;
    const stopBrowser = (event: Event) => {
      prevented = event.defaultPrevented;
      event.preventDefault();
    };
    // Runs after the link's own handler, which is on the anchor.
    window.addEventListener('click', stopBrowser, { once: true });
    findLink(text).dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
    );
    await timeout(10);
    return prevented;
  };
  return { router, click, findLink };
};

describe('Link', () => {
  routerSetupBrowser();

  it('calls its own onClick handler and still navigates', async () => {
    const onClick = vi.fn();
    const { router, click } = await setup(
      () => (
        <Link href="/about" onClick={onClick}>
          About
        </Link>
      ),
      '/'
    );

    await click('About');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(router.getCurrentRoute().get().fullPath).toBe('/about');
  });

  it('does not navigate when its onClick handler prevents the default', async () => {
    const { router, click } = await setup(
      () => (
        <Link href="/about" onClick={(event: Event) => event.preventDefault()}>
          About
        </Link>
      ),
      '/'
    );

    await click('About');
    expect(router.getCurrentRoute().get().fullPath).toBe('/');
  });

  it('leaves clicks with a modifier key or another mouse button to the browser', async () => {
    const { router, click } = await setup(
      () => <Link href="/about">About</Link>,
      '/'
    );
    const navigate = vi.spyOn(router, 'navigate');

    for (const init of [
      { metaKey: true },
      { ctrlKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
    ]) {
      expect(await click('About', init)).toBe(false);
    }
    expect(navigate).not.toHaveBeenCalled();
    expect(router.getCurrentRoute().get().fullPath).toBe('/');
  });

  it('leaves links with a target or a download attribute to the browser', async () => {
    const { router, click } = await setup(
      () => (
        <>
          <Link href="/about" target="_blank">
            New tab
          </Link>
          <Link href="/about" download>
            Download
          </Link>
          <Link href="/about" target="_self">
            Same tab
          </Link>
        </>
      ),
      '/'
    );

    expect(await click('New tab')).toBe(false);
    expect(await click('Download')).toBe(false);
    expect(router.getCurrentRoute().get().fullPath).toBe('/');

    await click('Same tab');
    expect(router.getCurrentRoute().get().fullPath).toBe('/about');
  });

  it('leaves a link to a part of the same page to the browser', async () => {
    const onClick = vi.fn();
    const { router, click } = await setup(
      () => (
        <Link href="#install" onClick={onClick}>
          Install
        </Link>
      ),
      '/docs'
    );
    const navigate = vi.spyOn(router, 'navigate');

    expect(await click('Install')).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(router.getCurrentRoute().get().path).toBe('/docs');
  });

  it('resolves a relative link against the current page', async () => {
    const { router, click } = await setup(
      () => (
        <>
          <Link href="api">API</Link>
          <Link href="?tab=2">Tab</Link>
        </>
      ),
      '/docs/intro'
    );

    await click('Tab');
    expect(router.getCurrentRoute().get().fullPath).toBe('/docs/intro?tab=2');

    await click('API');
    expect(router.getCurrentRoute().get().fullPath).toBe('/docs/api');
  });

  it('is active on its own page and the pages under it', async () => {
    const { router, findLink } = await setup(
      () => (
        <>
          <Link href="/">Home</Link>
          <Link href="/docs">Docs</Link>
        </>
      ),
      '/'
    );
    const isActive = (text: string) => findLink(text).hasAttribute('active');

    expect(isActive('Home')).toBe(true);
    expect(isActive('Docs')).toBe(false);

    await router.navigate('/docs');
    expect(isActive('Home')).toBe(false);
    expect(isActive('Docs')).toBe(true);

    await router.navigate('/docs/api?tab=2');
    expect(isActive('Home')).toBe(false);
    expect(isActive('Docs')).toBe(true);

    await router.navigate('/docs-old');
    expect(isActive('Docs')).toBe(false);
  });

  it('is active only while the page has the query and hash it names', async () => {
    const { router, findLink } = await setup(
      () => (
        <>
          <Link href="/docs">All</Link>
          <Link href="/docs?tab=1">One</Link>
          <Link href="?tab=2">Two</Link>
          <Link href="#part">Part</Link>
        </>
      ),
      '/docs?tab=1&sort=name'
    );
    const active = () =>
      ['All', 'One', 'Two', 'Part'].filter((text) =>
        findLink(text).hasAttribute('active')
      );

    expect(active()).toEqual(['All', 'One']);
    await router.navigate('/docs?tab=2#part');
    expect(active()).toEqual(['All', 'Two', 'Part']);
  });

  it('keeps the escapes of the current path in a relative link', async () => {
    const { router, click } = await setup(
      () => <Link href="next">Next</Link>,
      '/docs'
    );
    const navigate = vi.spyOn(router, 'navigate');
    await router.navigate('/50%25/page');
    navigate.mockClear();
    await click('Next');
    expect(navigate.mock.calls[0]?.[0]).toBe('/50%25/next');
  });
});
