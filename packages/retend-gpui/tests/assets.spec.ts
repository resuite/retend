import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

import { resolveAssetSource, setAssetBase } from '../source/assets.js';

it('passes remote, data, and file sources through unchanged', () => {
  setAssetBase('/tmp/resources');
  expect(resolveAssetSource('https://example.com/a.png')).toBe(
    'https://example.com/a.png'
  );
  expect(resolveAssetSource('data:image/png;base64,AAAA')).toBe(
    'data:image/png;base64,AAAA'
  );
  expect(resolveAssetSource('file:///tmp/a.png')).toBe('file:///tmp/a.png');
});

it('resolves root-relative asset URLs against the asset base', () => {
  // Asset bases are OS paths (bundle resource dirs), so expectations differ
  // by platform: POSIX joins keep the path intact, while Windows joins
  // resolve the drive.
  if (process.platform === 'win32') {
    setAssetBase('C:\\Demo\\Resources');
    expect(resolveAssetSource('/assets/icon-abc.svg')).toBe(
      'file:///C:/Demo/Resources/assets/icon-abc.svg'
    );
  } else {
    setAssetBase('/Applications/Demo.app/Contents/Resources');
    expect(resolveAssetSource('/assets/icon-abc.svg')).toBe(
      'file:///Applications/Demo.app/Contents/Resources/assets/icon-abc.svg'
    );
  }
});

it('leaves sources alone when no base is set or the path is relative', () => {
  setAssetBase(undefined);
  expect(resolveAssetSource('/assets/icon.svg')).toBe('/assets/icon.svg');

  setAssetBase('/tmp/resources');
  expect(resolveAssetSource('relative.png')).toBe('relative.png');
});

it('finds public and imported assets in development', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'retend-gpui-assets-'));
  try {
    const imported = path.join(root, 'source', 'busy.svg');
    const shared = path.join(root, 'public', 'idle.svg');
    for (const file of [imported, shared]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '<svg/>');
    }

    // Development imports are URLs below the Vite root, not the public one,
    // or absolute paths for files outside of it.
    const url = (file: string): string => pathToFileURL(file).href;
    setAssetBase(path.join(root, 'public'), root);
    expect(resolveAssetSource('/idle.svg')).toBe(url(shared));
    expect(resolveAssetSource('/source/busy.svg')).toBe(url(imported));
    expect(resolveAssetSource(path.posix.join('/@fs/', imported))).toBe(
      url(imported)
    );
    // Vite marks a changed file with a query, and encodes its URLs.
    expect(resolveAssetSource('/source/busy.svg?t=1798527925289')).toBe(
      url(imported)
    );
    const spaced = path.join(root, 'source', 'my icon.svg');
    fs.writeFileSync(spaced, '<svg/>');
    expect(resolveAssetSource('/source/my%20icon.svg')).toBe(url(spaced));
    expect(resolveAssetSource('/missing.svg')).toBe(
      url(path.join(root, 'public', 'missing.svg'))
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('decodes the URLs of packaged assets, and accepts unencoded public paths', () => {
  setAssetBase('/app');
  const url = (file: string): string => pathToFileURL(file).href;
  expect(resolveAssetSource('/assets/my%20icon-abc.svg')).toBe(
    url('/app/assets/my icon-abc.svg')
  );
  expect(resolveAssetSource('/my icon.svg')).toBe(url('/app/my icon.svg'));
  expect(resolveAssetSource('/100%.svg')).toBe(url('/app/100%.svg'));
});
