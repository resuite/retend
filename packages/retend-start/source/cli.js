import chalk from 'chalk';
import path from 'node:path';
import process from 'node:process';
import ora from 'ora';

import { createProjectStructure } from './generation.js';
import {
  checkNodeVersion,
  checkProjectDir,
  cleanupProject,
  displayCompletionMessage,
  formatProject,
  initializeGit,
} from './lifecycle.js';
import { collectAnswers } from './prompts.js';

export async function main() {
  /** @type {string | undefined} */
  let projectDir;
  let createdFolder = false;
  try {
    checkNodeVersion();

    const { answers, cliOptions } = await collectAnswers();
    const targetDir = path.join(process.cwd(), answers.projectName);
    // Nothing is written until the folder is known to be free, so a failure
    // never removes anything that was there before.
    createdFolder = await checkProjectDir(targetDir);
    projectDir = targetDir;

    const spinner = ora({
      text: 'Creating project structure...',
      spinner: 'aesthetic',
      color: 'cyan',
    }).start();

    await createProjectStructure(projectDir, answers, cliOptions);
    formatProject(projectDir);
    await initializeGit(projectDir);

    spinner.succeed(
      chalk.green(`Project ${answers.projectName} created successfully!`)
    );

    displayCompletionMessage(answers.projectName, answers.target);
    process.exit(0);
  } catch (/** @type {any} */ error) {
    if (error.isTtyError) {
      console.error(
        chalk.red("Prompt couldn't be rendered in the current environment")
      );
    } else if (error.name === 'UserQuitError') {
      console.log(chalk.yellow('\nProject creation cancelled.'));
    } else if (error.name === 'ProjectSetupError') {
      console.error(chalk.red(error.message));
    } else {
      console.error(chalk.red('An error occurred:'), error);
    }
    if (projectDir) await cleanupProject(projectDir, { createdFolder });
    process.exit(1);
  }
}
