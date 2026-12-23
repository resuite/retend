import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as retendModule from 'retend';
import { getGlobalContext, setGlobalContext } from 'retend/context';
import * as retendRouterModule from 'retend/router';
import { build } from 'vite';

import { retendSSG } from '../source/plugin.js';
import { HtmlOutputArtifact, buildPath } from '../source/server.js';
import * as vdomModule from '../source/v-dom/index.js';

const testsDir = fileURLToPath(new URL('.', import.meta.url));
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

/** @param {any[]} outputs */
const htmlFiles = (outputs) =>
  outputs.filter((output) => output instanceof HtmlOutputArtifact);

test('a path that no route matches fails instead of replacing index.html', async () => {
  await assert.rejects(
    buildRoutes('/missing-page', [{ path: '/', component: () => 'Home' }]),
    /Could not build the page for \/missing-page\. No route matches path: \/missing-page/
  );
});

test('a redirect to the home page points at /', async () => {
  const outputs = await buildRoutes('/old', [
    { path: '/', component: () => 'Home' },
    { path: '/old', redirect: '/' },
  ]);
  const names = htmlFiles(outputs).map((output) => output.name);
  assert.deepEqual(names.toSorted(), ['index.html', 'old.html']);

  const redirect = htmlFiles(outputs).find((o) => o.name === 'old.html');
  const html = redirect.stringify();
  assert.match(html, /url=\/"/);
  assert.doesNotMatch(html, /\/\.html/);
});

test('a redirect target with a query is built into its own file and linked with the query after .html', async () => {
  const outputs = await buildRoutes('/old', [
    { path: '/target', component: () => 'Target' },
    { path: '/old', redirect: '/target?a=1&b=2' },
  ]);
  const names = htmlFiles(outputs).map((output) => output.name);
  assert.deepEqual(names.toSorted(), ['old.html', 'target.html']);

  const redirect = htmlFiles(outputs).find((o) => o.name === 'old.html');
  const html = redirect.stringify();
  assert.match(html, /url=\/target\.html\?a=1&amp;b=2"/);
  assert.match(html, /href="\/target\.html\?a=1&amp;b=2"/);
});

test('a shell that starts with a doctype but is not a whole document builds clean HTML', async () => {
  const outputs = await buildRoutes(
    '/',
    [{ path: '/', component: () => 'Home' }],
    '<!DOCTYPE html><div id="app"></div>'
  );
  const html = htmlFiles(outputs)[0].stringify();
  assert.doesNotMatch(html, /\[object Object\]/);
  assert.match(html, /Home/);
});

/**
 * Runs a Vite build of a small app with the static build plugin, in a folder
 * inside this package so its imports resolve.
 *
 * @param {string[]} pages
 * @param {string} routes Source of the routes array.
 */
async function buildSite(pages, routes) {
  const root = await mkdtemp(path.join(testsDir, '.site-'));
  try {
    await writeFile(
      path.join(root, 'index.html'),
      '<!DOCTYPE html><html><head><title></title></head><body><div id="app"></div><script type="module" src="./main.js"></script></body></html>'
    );
    await writeFile(path.join(root, 'main.js'), 'export {};\n');
    await writeFile(
      path.join(root, 'router.js'),
      `import { Router } from 'retend/router';\nexport function createRouter() {\n  return new Router({ routes: ${routes} });\n}\n`
    );
    /** @type {string[]} */
    const warnings = [];
    const output = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [
        retendSSG({
          pages,
          routerModulePath: path.join(root, 'router.js'),
          // Retend is linked into this workspace, so the build loads it
          // through Vite too, as one copy.
          inlineEnvironmentImports: true,
        }),
      ],
      build: {
        write: false,
        rollupOptions: {
          onwarn: (warning) => {
            warnings.push(warning.message);
          },
        },
      },
    });
    const bundle = Array.isArray(output) ? output[0] : output;
    return { files: bundle.output.map((file) => file.fileName), warnings };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('a page built by two paths is emitted once', async () => {
  const { files, warnings } = await buildSite(
    ['/', '/a', '/b'],
    `[
      { path: '/', component: () => 'Home' },
      { path: '/a', redirect: '/b' },
      { path: '/b', component: () => 'B' },
    ]`
  );

  assert.ok(files.includes('b.html'));
  assert.ok(files.includes('a.html'));
  assert.deepEqual(
    warnings.filter((message) => message.includes('b.html')),
    []
  );
});

test('a static build reports every page that could not be built', async () => {
  await assert.rejects(
    buildSite(
      ['/', '/one', '/two'],
      `[{ path: '/', component: () => 'Home' }]`
    ),
    (error) => {
      assert.match(error.message, /page for \/one\./);
      assert.match(error.message, /page for \/two\./);
      return true;
    }
  );
});

test('a page with non-ASCII characters gets a decoded file name and no redirect', async () => {
  const outputs = await buildRoutes('/café', [
    { path: '/café', component: () => 'Café' },
  ]);
  assert.deepEqual(
    outputs.map((output) => output.name),
    ['café.html']
  );
});

test('a failed static build puts the global context back', async () => {
  const before = getGlobalContext();
  await assert.rejects(
    buildSite(
      ['/'],
      `[{ path: '/', component: () => { throw new Error('The page failed.'); } }]`
    )
  );
  assert.equal(getGlobalContext(), before);
});
