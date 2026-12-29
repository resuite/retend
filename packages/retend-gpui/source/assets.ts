import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

let assetBase: string | undefined;
let sourceRoot: string | undefined;

/**
 * Sets the directory root-relative asset URLs resolve against: the resource
 * directory in a packaged app, Vite's `publicDir` in development (the Vite
 * root when the public directory is disabled). In development, `root` is the
 * Vite root, where imported assets still are.
 *
 * @internal
 */
export function setAssetBase(
  directory: string | undefined,
  root?: string
): void {
  assetBase = directory;
  sourceRoot = root;
}

/**
 * The path that a root-relative URL names. Vite encodes the URLs of imported
 * assets and, in development, adds a query once a file has changed.
 */
function decodeAssetUrl(url: string): string {
  const [encoded] = url.split('?', 1);
  try {
    return decodeURIComponent(encoded);
  } catch {
    // Not encoded: a public path that contains a `%`.
    return encoded;
  }
}

/** Finds the file that a root-relative URL names, if there is an asset base. */
function assetPath(url: string): string | null {
  if (!assetBase) return null;
  const source = decodeAssetUrl(url);
  const file = path.join(assetBase, source);
  if (!sourceRoot || fs.existsSync(file)) return file;
  // In development, an imported asset is a URL below the Vite root, or an
  // absolute path if the file is outside of it.
  const imported = source.startsWith('/@fs/')
    ? source.slice(process.platform === 'win32' ? 5 : 4)
    : path.join(sourceRoot, source);
  return fs.existsSync(imported) ? imported : file;
}

/**
 * Resolves a root-relative asset source (`/assets/icon.png`) to a `file:` URL.
 * Remote, `data:`, and `file:` sources pass through unchanged.
 */
export function resolveAssetSource(source: string): string {
  const file = source.startsWith('/') ? assetPath(source) : null;
  return file ? pathToFileURL(file).href : source;
}
