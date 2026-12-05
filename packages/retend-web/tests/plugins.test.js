import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pluginsDir = fileURLToPath(new URL('../source/plugins', import.meta.url));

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
