import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

import {
  resolveAssetFile,
  resolveAssetSource,
  setAssetBase,
} from '../source/assets.js';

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

it('finds the files behind public and imported assets', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'retend-gpui-assets-'));
  try {
    const imported = path.join(root, 'source', 'busy.svg');
    const shared = path.join(root, 'public', 'idle.svg');
    for (const file of [imported, shared]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '<svg/>');
    }

    // Development imports are URLs below the Vite root, not the public one.
    setAssetBase(path.join(root, 'public'), root);
    expect(resolveAssetFile('/idle.svg')).toBe(shared);
    expect(resolveAssetFile('/source/busy.svg')).toBe(imported);
    expect(resolveAssetFile('/missing.svg')).toBeNull();
    expect(resolveAssetFile('./source/busy.svg')).toBeNull();

    setAssetBase(path.join(root, 'public'));
    expect(resolveAssetFile('/source/busy.svg')).toBeNull();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
