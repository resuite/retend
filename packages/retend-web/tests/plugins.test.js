import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { retend } from '../source/plugins/vite.js';

const pluginsDir = fileURLToPath(new URL('../source/plugins', import.meta.url));
const require = createRequire(import.meta.url);
const rspackLoader = require('../source/plugins/rspack-loader.cjs');

/**
 * Runs the Rspack loader the way Rspack calls it in development.
 * @param {string} source
 * @param {string} [resourceQuery]
 */
const runRspackLoader = (source, resourceQuery = '') =>
  rspackLoader.call(
    { resourcePath: '/app/src/App.tsx', resourceQuery, mode: 'development' },
    source
  );

test('the Rspack plugin points at a loader file that exists when its folder has a space in its name', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'retend web '));
  try {
    const dir = path.join(temp, 'my plugins');
    await mkdir(dir);
    await copyFile(
      path.join(pluginsDir, 'rspack.js'),
      path.join(dir, 'rspack.js')
    );
    await copyFile(
      path.join(pluginsDir, 'rspack-loader.cjs'),
      path.join(dir, 'rspack-loader.cjs')
    );
    const { pluginRetend } = await import(
      pathToFileURL(path.join(dir, 'rspack.js')).href
    );

    /** @type {{ options: { module?: { rules?: any[] } } }} */
    const compiler = { options: {} };
    pluginRetend().apply(compiler);
    const loaders = (compiler.options.module?.rules ?? [])
      .flatMap((rule) => rule.use ?? [])
      .map((entry) => entry.loader);
    const loader = loaders.find((name) => name.endsWith('rspack-loader.cjs'));

    assert.ok(loader);
    assert.ok(existsSync(loader), `${loader} does not exist`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('the Rspack loader keeps a default export written in an export list', () => {
  const output = runRspackLoader(
    'function App() {}\nexport { App as default };\n'
  );

  assert.match(output, /export default __RETEND_HMR_MODULE__\.default;/);
});

test('the Rspack loader keeps the query of the module it wraps', () => {
  const output = runRspackLoader('export default 1;', '?variant=small');

  assert.match(
    output,
    /"\/app\/src\/App\.tsx\?variant=small&retend-rspack-hmr-proxy"/
  );
  // The wrapped module itself, loaded with that query, is left as it is.
  const source = 'export default 1;';
  assert.equal(
    runRspackLoader(source, '?variant=small&retend-rspack-hmr-proxy'),
    source
  );
});

test('the Vite plugin adds hot reloading to a component module whose id has a query', () => {
  const [, plugin] = retend();
  plugin.configResolved({ command: 'serve' });

  const result = plugin.transform(
    'export const App = () => null;',
    '/src/App.tsx?v=1'
  );
  assert.ok(result);
  assert.match(result.code, /import\.meta\.hot/);

  // Imports as text are not component modules.
  assert.equal(
    plugin.transform('export default "";', '/src/App.tsx?raw'),
    null
  );
});

test('the Vite plugin sets the JSX runtime through esbuild before Vite 8', () => {
  const [, plugin] = retend();
  const config = plugin.config.call(
    { meta: { rollupVersion: '4.0.0' } },
    {},
    { command: 'serve' }
  );

  assert.deepEqual(config.esbuild, {
    jsx: 'automatic',
    jsxImportSource: 'retend',
  });
  assert.equal(config.oxc, undefined);
  assert.equal(config.optimizeDeps, undefined);
});

test('the Vite plugin sets the JSX runtime for Oxc and the dependency scanner on Vite 8', () => {
  const [, plugin] = retend();
  const config = plugin.config.call(
    { meta: { rolldownVersion: '1.0.0' } },
    {},
    { command: 'serve' }
  );
  const jsx = { runtime: 'automatic', importSource: 'retend' };

  // The dependency scanner does not read `esbuild`; without its own JSX
  // options it scans components as React and skips pre-bundling.
  assert.equal(config.esbuild, undefined);
  assert.deepEqual(config.oxc, { jsx });
  assert.deepEqual(config.optimizeDeps, {
    rolldownOptions: { transform: { jsx } },
  });
});
