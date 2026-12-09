import chalk from 'chalk';
import { createPromptModule } from 'inquirer';
import process from 'node:process';

import { args } from './runtime.js';

export const questions = [
  {
    type: 'list',
    name: 'target',
    message: chalk.magenta('Which platform are you targeting?'),
    choices: [
      { name: 'Web (DOM + Vite)', value: 'web' },
      { name: 'Native Desktop (GPUI)', value: 'gpui' },
    ],
    default: 'web',
    argKey: 'target',
    /** @param {string} value */
    processArg: (value) => (value === 'gpui' ? 'gpui' : 'web'),
  },
  {
    type: 'input',
    name: 'projectName',
    message: chalk.magenta('What is the name of your project?'),
    default: 'my-app',
    argKey: 'name',
    validate: (/** @type {string} */ input) =>
      /^[a-z0-9-]+$/.test(input) ||
      chalk.red(
        'Project name can only contain lowercase letters, numbers, and hyphens'
      ),
  },
  {
    type: 'confirm',
    name: 'useTailwind',
    message: chalk.magenta('Do you want to use Tailwind CSS?'),
    default: false,
    argKey: 'tailwind',
    /** @param {Record<string, any>} answers */
    when: (answers) => answers.target !== 'gpui',
  },
  {
    type: 'list',
    name: 'language',
    message: chalk.magenta('Which language would you like to use?'),
    choices: ['TypeScript', 'JavaScript'],
    default: 'TypeScript',
    argKey: 'javascript',
    /** @param {string} value */
    processArg: (value) => (value ? 'JavaScript' : 'TypeScript'),
  },
  {
    type: 'confirm',
    name: 'useSSG',
    message: chalk.magenta('Do you want to use Static Site Generation (SSG)?'),
    default: false,
    argKey: 'ssg',
    /** @param {Record<string, any>} answers */
    when: (answers) => answers.target !== 'gpui',
  },
  {
    type: 'confirm',
    name: 'includeDocs',
    message: chalk.magenta('Include .docs folder for AI assistants?'),
    default: false,
    argKey: 'docs',
  },
];

/**
 * Reads `--key=value` and `--flag` options, and the bare words between them.
 * `--commit` also takes the word after it as its value, so that word is not
 * a bare word.
 *
 * @param {string[]} [argv]
 * @returns {{ options: Record<string, any>, positionals: string[] }}
 */
export function parseArgs(argv = args) {
  /** @type {Record<string, any>} */
  const options = {};
  /** @type {string[]} */
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const [key, value] = arg.slice(2).split('=');
      if (value) {
        options[key] = value;
      } else if (
        key === 'commit' &&
        argv[i + 1] &&
        !argv[i + 1].startsWith('-')
      ) {
        options[key] = argv[i + 1];
        i++;
      } else {
        options[key] = true;
      }
    } else if (!arg.startsWith('-')) {
      positionals.push(arg);
    }
  }
  return { options, positionals };
}

/**
 * @param {string[]} [argv]
 */
export async function collectAnswers(argv = args) {
  const { options: cliOptions, positionals } = parseArgs(argv);
  if (cliOptions.template && !cliOptions.target) {
    cliOptions.target = cliOptions.template;
  }
  // `--name` is the explicit option, so it wins over a bare name. A `--name`
  // with no value counts as not given.
  if (typeof cliOptions.name !== 'string') {
    delete cliOptions.name;
    if (positionals[0]) cliOptions.name = positionals[0];
  }
  /** @type {Record<string, any>} */
  const answers = {};

  if (cliOptions.default) {
    for (const q of questions) {
      if (q.argKey && q.argKey in cliOptions) {
        const value = cliOptions[q.argKey];
        answers[q.name] = q.processArg ? q.processArg(value) : value;
      } else {
        answers[q.name] = q.default;
      }
    }
  } else {
    const questionsToAsk = questions.filter((q) => {
      if (q.argKey && q.argKey in cliOptions) {
        const value = cliOptions[q.argKey];
        answers[q.name] = q.processArg ? q.processArg(value) : value;
        return false;
      }
      return true;
    });

    if (questionsToAsk.length > 0) {
      const prompt = createPromptModule({ output: process.stdout });
      // Pass the CLI-provided answers so `when` conditions (such as skipping
      // web-only questions for --target=gpui) can see them.
      const promptAnswers = await prompt(questionsToAsk, answers);
      Object.assign(answers, promptAnswers);
    }
  }

  answers.cssPreprocessor = 'CSS';
  if (answers.target === 'gpui') {
    answers.useTailwind = false;
    answers.useSSG = false;
  }

  return { answers, cliOptions };
}
