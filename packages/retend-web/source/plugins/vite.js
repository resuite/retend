import { annotateComponentDefinitions } from './component-definitions.js';

/**
 * Vite integration for Retend development. Component-definition metadata runs
 * before JSX is compiled; HMR injection retains its normal plugin ordering.
 */
export const retend = () => {
  let command = 'serve';
  let root = '';

  return [
    {
      name: 'vite-plugin-retend-component-definitions',
      enforce: /** @type {'pre'} */ ('pre'),
      apply: /** @type {'serve'} */ ('serve'),
      /** @param {{root: string}} config */
      configResolved(config) {
        root = config.root;
      },
      /**
       * @param {string} code
       * @param {string} id
       */
      transform(code, id) {
        if (id.includes('node_modules')) return null;
        const annotated = annotateComponentDefinitions(code, id, root);
        return annotated === code ? null : { code: annotated, map: null };
      },
    },
    {
      name: 'vite-plugin-retend',
      /** @param {{command: string}} config */
      configResolved(config) {
        command = config.command;
      },
      /**
       * @param {string} code
       * @param {string} id
       */
      transform(code, id) {
        if (command === 'build' || id.includes('node_modules')) return null;
        // Ids can carry a query (`App.tsx?v=1`); the file type is before it.
        // Imports as text, a URL or a worker are not component modules.
        const [path, query = ''] = id.split('?');
        if (
          /(?:^|&)(?:raw|url|inline|worker|sharedworker)(?:[&=]|$)/.test(query)
        )
          return null;
        const isJsx =
          path.endsWith('.jsx') ||
          path.endsWith('.tsx') ||
          path.endsWith('.mdx');
        if (!isJsx) return null;

        return {
          code: `
import { queueHotReload as __HMR____ } from 'retend-web/plugins/hmr';

${code}

if (import.meta.hot) {
  import.meta.hot.accept((newModule) =>
    __HMR____(newModule, import(/* @vite-ignore */ import.meta.url))
  );
}
          `,
          map: null,
        };
      },
      /**
       * Vite names dev CSS modules from a hash of the stylesheet contents plus each rule's line
       * number, so editing a module renames every class in it. The stylesheet is swapped on HMR
       * while the rendered DOM keeps the old names, which leaves components unstyled until a
       * reload. Hashing only the path and local name keeps names stable across edits.
       *
       * The default only applies when the app has not named its own CSS modules: config returned
       * from a plugin wins over the app config, so an unconditional value would take that choice
       * away. Builds keep Vite's content-hashed defaults.
       * @this {{ meta?: { rolldownVersion?: string } } | void}
       * @param {{ css?: { modules?: { generateScopedName?: unknown } } }} config
       * @param {{ command: string }} env
       */
      config(config, env) {
        const appScopedName = config.css?.modules?.generateScopedName;
        const devScopedName =
          env.command === 'serve' && appScopedName === undefined
            ? {
                modules: {
                  generateScopedName: '[name]_[local]_[hash:base64:5]',
                },
              }
            : undefined;
        return {
          ...jsxConfig(this?.meta?.rolldownVersion),
          css: devScopedName,
        };
      },
    },
  ];
};

/**
 * Compiles JSX with Retend's runtime.
 *
 * Vite 8 compiles with Oxc and pre-bundles dependencies with Rolldown. It
 * still maps the old `esbuild` option onto its transforms (with a deprecation
 * warning), but its dependency scanner does not read it: the scanner would
 * treat `.jsx` and `.tsx` files as React, fail to resolve
 * `react/jsx-dev-runtime`, and skip pre-bundling. Earlier versions of Vite
 * use esbuild for both.
 *
 * @param {string | undefined} rolldownVersion Set by Vite 8 and later.
 */
function jsxConfig(rolldownVersion) {
  if (rolldownVersion) {
    const jsx = {
      runtime: /** @type {'automatic'} */ ('automatic'),
      importSource: 'retend',
    };
    return {
      oxc: { jsx },
      optimizeDeps: { rolldownOptions: { transform: { jsx } } },
    };
  }
  return {
    esbuild: {
      jsx: /** @type {'automatic' | 'preserve'} */ ('automatic'),
      jsxImportSource: 'retend',
    },
  };
}
