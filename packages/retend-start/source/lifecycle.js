import chalk from 'chalk';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import semver from 'semver';

import { CONFIG, isBun, isPnpm, require } from './runtime.js';

/**
 * @returns {void}
 */
export function checkNodeVersion() {
  const currentVersion = process.version;
  if (!semver.satisfies(currentVersion, CONFIG.minNodeVersion)) {
    throw new Error(
      `Node.js version ${CONFIG.minNodeVersion} is required. Current version: ${currentVersion}`
    );
  }
}

/**
 * @param {string} projectDir
 * @returns {void}
 */
export function formatProject(projectDir) {
  const { file, args } = getFormatCommand(projectDir);
  execFileSync(file, args, { stdio: 'ignore' });
}

/**
 * The command that formats a new project. oxfmt's bin is a Node script, which
 * Windows cannot run by itself, so it is run through Node.
 *
 * @param {string} projectDir
 * @returns {{ file: string, args: string[] }}
 */
export function getFormatCommand(projectDir) {
  const packageDir = path.dirname(require.resolve('oxfmt/package.json'));
  const oxfmtBin = path.join(packageDir, 'bin/oxfmt');
  return { file: process.execPath, args: [oxfmtBin, '--write', projectDir] };
}

/**
 * @param {string} projectDir
 * @returns {Promise<void>}
 */
export async function initializeGit(projectDir) {
  try {
    execSync('git init', { cwd: projectDir, stdio: 'ignore' });
    await fs.writeFile(
      path.join(projectDir, '.gitignore'),
      'node_modules\ndist\n.DS_Store'
    );
  } catch (error) {
    console.error(error);
    console.warn(
      chalk.yellow(
        'Failed to initialize git repository. You can do it manually later.'
      )
    );
  }
}

/**
 * An error the CLI shows as a plain message, without a stack trace.
 */
export class ProjectSetupError extends Error {
  name = 'ProjectSetupError';
}

/**
 * Checks that the project can be created at `projectDir`: either nothing is
 * there yet, or an empty folder is. Anything else is left alone.
 *
 * @param {string} projectDir
 * @returns {Promise<boolean>} Whether the folder still has to be created.
 */
export async function checkProjectDir(projectDir) {
  const name = path.basename(projectDir);
  let stats;
  try {
    stats = await fs.stat(projectDir);
  } catch {
    return true;
  }
  if (!stats.isDirectory()) {
    throw new ProjectSetupError(
      `${name} already exists and is not a folder. Choose another name.`
    );
  }
  if ((await fs.readdir(projectDir)).length > 0) {
    throw new ProjectSetupError(
      `The folder ${name} already exists and is not empty. Choose another name or remove it first.`
    );
  }
  return false;
}

/**
 * Removes what a failed run created: the whole folder if the run created it,
 * otherwise only what it put in the (until then empty) folder.
 *
 * @param {string} projectDir
 * @param {{ createdFolder: boolean }} options
 * @returns {Promise<void>}
 */
export async function cleanupProject(projectDir, options) {
  try {
    if (options.createdFolder) {
      await fs.rm(projectDir, { recursive: true, force: true });
    } else {
      for (const entry of await fs.readdir(projectDir)) {
        await fs.rm(path.join(projectDir, entry), {
          recursive: true,
          force: true,
        });
      }
    }
    console.log(
      chalk.yellow('Cleaned up partially created project directory.')
    );
  } catch (error) {
    console.error(chalk.red('Failed to clean up project directory:'), error);
  }
}

/**
 * @param {string} projectName
 * @param {string} [target]
 * @returns {void}
 */
export function displayCompletionMessage(projectName, target = 'web') {
  const installCommand = isBun
    ? 'bun install'
    : isPnpm
      ? 'pnpm install'
      : 'npm install';
  const devCommand = isBun
    ? 'bun run dev'
    : isPnpm
      ? 'pnpm run dev'
      : 'npm run dev';

  console.log(chalk.green('\n✨ Your project is ready! ✨'));
  console.log(chalk.yellow('\nNext steps:'));
  console.log(chalk.cyan('1. Navigate to your project folder:'));
  console.log(chalk.white(`   cd ${projectName}`));
  console.log(chalk.cyan('2. Install project dependencies:'));
  console.log(chalk.white(`   ${installCommand}`));

  if (target === 'gpui') {
    console.log(chalk.cyan('3. Launch the native desktop window:'));
    console.log(chalk.white(`   ${devCommand}`));
    console.log(
      chalk.cyan(
        `4. Begin editing your project files in the 'source' directory`
      )
    );
    console.log(chalk.blue('\nHappy coding! 🚀'));
    return;
  }

  const buildCommand = isBun
    ? 'bun run build'
    : isPnpm
      ? 'pnpm run build'
      : 'npm run build';

  console.log(chalk.cyan('3. Start the development server:'));
  console.log(chalk.white(`   ${devCommand}`));
  console.log(chalk.cyan('4. Open your browser and visit:'));
  console.log(chalk.white('   http://localhost:5229'));
  console.log(
    chalk.cyan(`5. Begin editing your project files in the 'source' directory`)
  );
  console.log(chalk.cyan('6. To build for production, run:'));
  console.log(chalk.white(buildCommand));
  console.log(chalk.blue('\nHappy coding! 🚀'));
}
