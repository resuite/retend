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
 * Finds the file behind an imported or public asset path. Returns `null` for
 * anything that is not a root-relative path to an existing file.
 *
 * @internal
 */
export function resolveAssetFile(source: string): string | null {
  if (!source.startsWith('/')) return null;
  // Vite serves files outside its root by their absolute path.
  const candidates = source.startsWith('/@fs/')
    ? [source.slice(process.platform === 'win32' ? 5 : 4)]
    : [assetBase, sourceRoot].flatMap((directory) =>
        directory ? [path.join(directory, source)] : []
      );
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

/**
 * Resolves a root-relative asset source (`/assets/icon.png`) to a `file:` URL.
 * Remote, `data:`, and `file:` sources pass through unchanged.
 */
export function resolveAssetSource(source: string): string {
  if (!source.startsWith('/') || !assetBase) return source;
  return pathToFileURL(path.join(assetBase, source)).href;
}
