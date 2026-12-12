import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createProjectStructure } from '../source/generation.js';
import * as lifecycle from '../source/lifecycle.js';
import { collectAnswers } from '../source/prompts.js';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const cliPath = path.join(packageRoot, 'index.js');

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

/** Runs the CLI in a folder and returns its exit code and output. */
function runCli(cwd, ...args) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { code: result.status, output: result.stdout + result.stderr };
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

test('copies the AI docs when the CLI is installed in a path with spaces', async () => {
  await inTempDir(async (dir) => {
    const installed = path.join(dir, 'with space', 'retend-start');
    for (const entry of ['source', 'docs', 'package.json', 'config.json']) {
      await cp(path.join(packageRoot, entry), path.join(installed, entry), {
        recursive: true,
      });
    }
    const project = path.join(dir, 'project');
    await mkdir(project);
    const shared = path.join(installed, 'source/generators/shared.js');
    const script = `import(${JSON.stringify(
      new URL(`file://${shared}`).href
    )}).then((m) => m.createDocsFiles(${JSON.stringify(project)}, true, 'web'))`;
    const result = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
    });

    assert.equal(result.status, 0, result.stderr);
    await stat(path.join(project, 'AGENT.md'));
  });
});

test('stops without touching a folder of the same name that is not empty', async () => {
  await inTempDir(async (dir) => {
    await mkdir(path.join(dir, 'taken'));
    await writeFile(path.join(dir, 'taken', 'keep.txt'), 'mine');

    const { code, output } = runCli(dir, '--default', 'taken');

    assert.equal(code, 1);
    assert.match(output, /already exists and is not empty/);
    assert.equal(
      await readFile(path.join(dir, 'taken', 'keep.txt'), 'utf8'),
      'mine'
    );
  });
});

test('stops without touching a file of the same name', async () => {
  await inTempDir(async (dir) => {
    await writeFile(path.join(dir, 'taken'), 'mine');

    const { code, output } = runCli(dir, '--default', 'taken');

    assert.equal(code, 1);
    assert.match(output, /already exists and is not a folder/);
    assert.equal(await readFile(path.join(dir, 'taken'), 'utf8'), 'mine');
  });
});

test('uses --name with --default', async () => {
  const { answers } = await collectAnswers(['--default', '--name=foo']);
  assert.equal(answers.projectName, 'foo');
});

test('does not take the value of --commit for the project name', async () => {
  const { answers, cliOptions } = await collectAnswers([
    '--default',
    '--commit',
    'abc123',
  ]);
  assert.equal(answers.projectName, 'my-app');
  assert.equal(cliOptions.commit, 'abc123');
});

test('prefers --name over a bare name', async () => {
  const { answers } = await collectAnswers([
    'bare',
    '--name=flag',
    '--default',
  ]);
  assert.equal(answers.projectName, 'flag');
});

test('gives GPUI apps whose name starts with a digit a valid identifier', async () => {
  await inTempDir(async (dir) => {
    await createProjectStructure(
      dir,
      {
        projectName: '2048',
        target: 'gpui',
        language: 'TypeScript',
        includeDocs: false,
      },
      {}
    );
    const config = await readFile(path.join(dir, 'vite.config.ts'), 'utf8');
    const identifier = config.match(/identifier:\s*'([^']+)'/)?.[1];
    // The rule retend-gpui checks identifiers against.
    assert.match(identifier ?? '', /^[a-zA-Z][\w-]*(\.[a-zA-Z][\w-]*)+$/);
    assert.equal(identifier, 'dev.retend.app-2048');
  });
});

test('gives only TypeScript GPUI projects a typecheck script', async () => {
  await inTempDir(async (dir) => {
    const js = await readGeneratedPackage(path.join(dir, 'js'), {
      target: 'gpui',
      language: 'JavaScript',
    });
    const ts = await readGeneratedPackage(path.join(dir, 'ts'), {
      target: 'gpui',
      language: 'TypeScript',
    });
    assert.equal(js.scripts.typecheck, undefined);
    assert.equal(ts.scripts.typecheck, 'tsc --noEmit');
  });
});
