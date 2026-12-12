const marker = 'retend-rspack-hmr-proxy';

// A default export written as `export default …` or in an export list, such as
// `export { App as default }`.
const defaultExportPattern =
  /\bexport\s+default\b|\bexport\s*\{[^}]*\bas\s+default\b/;

/**
 * @this {{ resourcePath: string, resourceQuery: string, mode: string }}
 * @param {string} source
 * @returns {string}
 */
module.exports = function retendRspackLoader(source) {
  if (this.mode !== 'development') {
    return source;
  }

  const params = new URLSearchParams(this.resourceQuery.replace(/^\?/, ''));
  if (params.has(marker)) {
    return source;
  }

  if (this.resourcePath.includes('node_modules')) {
    return source;
  }

  const isJsx =
    this.resourcePath.endsWith('.jsx') ||
    this.resourcePath.endsWith('.tsx') ||
    this.resourcePath.endsWith('.mdx');

  if (!isJsx) {
    return source;
  }

  // The proxy keeps the module's own query, so the module it loads is the
  // same one that was imported.
  const proxyQuery = this.resourceQuery
    ? `${this.resourceQuery}&${marker}`
    : `?${marker}`;
  const proxy = JSON.stringify(`${this.resourcePath}${proxyQuery}`);
  const hasDefaultExport = defaultExportPattern.test(source);
  const defaultExport = hasDefaultExport
    ? `export default __RETEND_HMR_MODULE__.default;`
    : '';

  return `
import * as __RETEND_HMR_MODULE__ from ${proxy};
import { queueHotReload as __HMR____ } from 'retend-web/plugins/hmr';

export * from ${proxy};
${defaultExport}

let __RETEND_PREVIOUS_MODULE__ = { ...__RETEND_HMR_MODULE__ };

if (import.meta.webpackHot) {
  import.meta.webpackHot.accept(${proxy}, () => {
    const __RETEND_NEXT_MODULE__ = { ...__RETEND_HMR_MODULE__ };
    const __RETEND_UPDATE__ = __HMR____(
      __RETEND_NEXT_MODULE__,
      __RETEND_PREVIOUS_MODULE__
    );
    __RETEND_PREVIOUS_MODULE__ = __RETEND_NEXT_MODULE__;
    return __RETEND_UPDATE__;
  });
}
`;
};
