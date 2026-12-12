import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pluginDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pluginPath = path.join(pluginDir, 'index.js');
const oxlintPath = path.resolve(pluginDir, '../../node_modules/.bin/oxlint');

/**
 * Runs oxlint with one rule of this plugin on a piece of code, and returns
 * what it reports, with the line of each report.
 *
 * @param {string} rule The rule's name, without `retend/`.
 * @param {string} code
 * @param {{ filename?: string }} [options]
 * @returns {{ line: number, message: string }[]}
 */
export function lint(rule, code, options = {}) {
  const { filename = 'sample.tsx' } = options;
  const dir = mkdtempSync(path.join(tmpdir(), 'retend-lint-'));
  try {
    const config = {
      jsPlugins: [pluginPath],
      plugins: [],
      categories: {
        correctness: 'off',
        suspicious: 'off',
        perf: 'off',
        style: 'off',
        pedantic: 'off',
        restriction: 'off',
        nursery: 'off',
      },
      rules: { [`retend/${rule}`]: 'error' },
    };
    writeFileSync(path.join(dir, '.oxlintrc.json'), JSON.stringify(config));
    writeFileSync(path.join(dir, filename), code);
    const result = spawnSync(
      oxlintPath,
      ['-c', '.oxlintrc.json', '-f', 'json', filename],
      { cwd: dir, encoding: 'utf8' }
    );
    if (result.error) throw result.error;
    /** @type {{ diagnostics: any[] }} */
    let output;
    try {
      output = JSON.parse(result.stdout);
    } catch {
      throw new Error(`oxlint failed:\n${result.stdout}\n${result.stderr}`);
    }
    return output.diagnostics.map((diagnostic) => {
      const line = diagnostic.labels?.[0]?.span?.line ?? 0;
      if (!String(diagnostic.code).startsWith('retend(')) {
        throw new Error(
          `oxlint reported a problem running the rule: ${diagnostic.message}`
        );
      }
      return { line, message: diagnostic.message };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
