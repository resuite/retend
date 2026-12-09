import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { createProjectStructure } from '../source/generation.js';
import * as lifecycle from '../source/lifecycle.js';

/** @param {(dir: string) => Promise<void>} fn */
async function inTempDir(fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'retend-start-'));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * @param {string} dir
 * @param {Record<string, any>} answers
 */
async function readGeneratedPackage(dir, answers) {
  await createProjectStructure(
    dir,
    { projectName: 'app', includeDocs: false, ...answers },
    {}
  );
  return JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
}

test('web projects do not depend on retend-gpui', async () => {
  await inTempDir(async (dir) => {
    const pkg = await readGeneratedPackage(dir, {
      target: 'web',
      language: 'TypeScript',
    });
    assert.ok(pkg.dependencies.retend);
    assert.equal(pkg.dependencies['retend-gpui'], undefined);
  });
});

test('formats the new project by running oxfmt through Node', () => {
  assert.equal(typeof lifecycle.getFormatCommand, 'function');
  const { file, args } = lifecycle.getFormatCommand('/some/project');
  assert.equal(file, process.execPath);
  assert.match(args[0], /oxfmt[\\/]bin[\\/]oxfmt$/);
  assert.deepEqual(args.slice(1), ['--write', '/some/project']);
});
