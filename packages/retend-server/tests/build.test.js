import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { test } from 'node:test';
import * as retendModule from 'retend';
import { getGlobalContext, setGlobalContext } from 'retend/context';
import * as retendRouterModule from 'retend/router';

import { buildPath } from '../source/server.js';
import * as vdomModule from '../source/v-dom/index.js';

const htmlShell =
  '<!DOCTYPE html><html><head><title></title></head><body><div id="app"></div></body></html>';

/**
 * Builds one path the way the static build does, with routes made of plain
 * text components.
 *
 * @param {string} path
 * @param {any[]} routes
 * @param {string} [shell]
 */
async function buildRoutes(path, routes, shell = htmlShell) {
  const asyncLocalStorage = new AsyncLocalStorage();
  const previous = getGlobalContext();
  setGlobalContext({
    get globalData() {
      return asyncLocalStorage.getStore().globalData;
    },
    get renderer() {
      return asyncLocalStorage.getStore().renderer;
    },
    set renderer(renderer) {
      asyncLocalStorage.getStore().renderer = renderer;
    },
  });
  try {
    return await buildPath(path, {
      htmlShell: shell,
      rootSelector: '#app',
      asyncLocalStorage,
      routerModule: {
        createRouter: () => new retendRouterModule.Router({ routes }),
      },
      retendModule,
      retendRouterModule,
      vdomModule,
    });
  } finally {
    setGlobalContext(previous);
  }
}

test('a path that no route matches fails instead of replacing index.html', async () => {
  await assert.rejects(
    buildRoutes('/missing-page', [{ path: '/', component: () => 'Home' }]),
    /Could not build the page for \/missing-page\. No route matches path: \/missing-page/
  );
});
