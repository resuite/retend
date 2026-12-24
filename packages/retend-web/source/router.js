/** @import { RouteLoadCompletedEvent, RouteLockPreventedEvent, Router } from 'retend/router'; */

/**
 * Constructs a path with its hash and search parameters.
 * @param {Window} window
 * @returns {string}
 */
function getFullPath(window) {
  const { location } = window;
  return location.pathname + location.search + location.hash;
}

/**
 * Connects a renderer-independent `Router` to a browser window.
 * Syncs browser history, location, and page titles with router navigation.
 * @param {Router} router
 * @param {Window} window
 * @returns {() => void} A function that detaches the router from the window.
 */
export function attachRouter(router, window) {
  /**
   * A `history.go()` made for `router.back()` that the browser has not
   * finished: the page it goes to, and the navigations completed meanwhile.
   * Traversal is asynchronous, and an entry pushed before it lands would be
   * traversed away from.
   * @type {{ path: string, completed: RouteLoadCompletedEvent[] } | null}
   */
  let traversal = null;

  const handleLocationChange = async () => {
    await router.sync(getFullPath(window));
    // History traversal syncs without `routeloadcompleted`,
    // which is where navigations apply the title; apply it here too.
    if (router.title) {
      window.document.title = router.title;
    }
  };

  const handlePopState = async () => {
    if (traversal) {
      const { path, completed } = traversal;
      traversal = null;
      const isEcho = getFullPath(window) === path;
      for (const event of completed) handleRouteLoadCompleted(event);
      // The router made this move itself. Syncing to it would cancel a
      // navigation that has started since.
      if (isEcho) return;
    }
    await handleLocationChange();
  };

  // Comes after a `popstate` for the same move, which has usually synced it.
  const handleHashChange = () => {
    const { fullPath } = router.getCurrentRoute().get();
    if (fullPath !== getFullPath(window)) void handleLocationChange();
  };

  /**
   * @param {RouteLockPreventedEvent} event
   */
  const handleRoutePrevented = (event) => {
    window.history.replaceState({}, '', event.lockedPath);
  };

  /** @param {RouteLoadCompletedEvent} event */
  const handleRouteLoadCompleted = (event) => {
    const { newHistoryLength, oldHistoryLength, replace, fullPath, title } =
      event;
    if (title) {
      window.document.title = title;
    }
    if (traversal) {
      traversal.completed.push(event);
      return;
    }
    const goingBack = newHistoryLength < oldHistoryLength;
    if (goingBack) {
      traversal = { path: fullPath, completed: [] };
      const negativeDiff = newHistoryLength - oldHistoryLength;
      window.history.go(negativeDiff);
      return;
    }

    const isSamePath = getFullPath(window) === fullPath;
    if (isSamePath) return;

    const nextPath = fullPath;
    if (replace || newHistoryLength === oldHistoryLength) {
      window.history?.replaceState(null, '', nextPath);
    } else window.history?.pushState(null, '', nextPath);
  };

  window?.addEventListener('popstate', handlePopState);
  window?.addEventListener('hashchange', handleHashChange);
  window?.addEventListener('load', handleLocationChange);
  window?.addEventListener('DOMContentLoaded', handleLocationChange);
  router.addEventListener('routelockprevented', handleRoutePrevented);
  router.addEventListener('routeloadcompleted', handleRouteLoadCompleted);

  return () => {
    window?.removeEventListener('popstate', handlePopState);
    window?.removeEventListener('hashchange', handleHashChange);
    window?.removeEventListener('load', handleLocationChange);
    window?.removeEventListener('DOMContentLoaded', handleLocationChange);
    router.removeEventListener('routelockprevented', handleRoutePrevented);
    router.removeEventListener('routeloadcompleted', handleRouteLoadCompleted);
  };
}
