import type { JSX } from 'retend/jsx-runtime';

import type { ComponentTreeNode } from '@/core/devtools-renderer';

const IDENTIFIER_START = /[A-Za-z_$]/;
const IDENTIFIER_PART = /[A-Za-z0-9_$.]/;
// The JSON may name its charset: data:application/json;charset=utf-8;base64,
const SOURCE_MAP_COMMENT =
  /\/\/# sourceMappingURL=data:application\/json(?:;[\w-]+=[\w-]+)*;base64,([A-Za-z0-9+/=]+)/;

function extractIdentifierAt(
  source: string,
  line: number,
  column: number
): string | null {
  const lines = source.split('\n');
  const targetLine = lines[line - 1];
  if (!targetLine) return null;

  let start = Math.max(0, column - 1);
  if (start >= targetLine.length) return null;

  if (targetLine[start] === '<') {
    start += 1;
  }

  while (
    start < targetLine.length &&
    !IDENTIFIER_START.test(targetLine[start])
  ) {
    start += 1;
  }

  if (start >= targetLine.length) return null;

  let end = start + 1;
  while (end < targetLine.length && IDENTIFIER_PART.test(targetLine[end])) {
    end++;
  }

  const identifier = targetLine.slice(start, end);
  if (identifier.endsWith('.')) return identifier.slice(0, -1);
  return identifier;
}

function extractOriginalSource(transformedText: string): string | null {
  const match = transformedText.match(SOURCE_MAP_COMMENT);
  if (!match) return null;

  try {
    // atob gives one character per byte; the map is UTF-8.
    const bytes = Uint8Array.from(atob(match[1]), (character) =>
      character.charCodeAt(0)
    );
    const decoded = new TextDecoder().decode(bytes);
    const sourceMap: Record<string, unknown> = JSON.parse(decoded);
    const sourcesContent = sourceMap.sourcesContent;
    if (!Array.isArray(sourcesContent)) return null;
    const first: unknown = sourcesContent[0];
    if (typeof first !== 'string') return null;
    return first;
  } catch {
    return null;
  }
}

async function fetchOriginalSource(
  fileName: string,
  sourceCache: Map<string, string>
): Promise<string | null> {
  const cached = sourceCache.get(fileName);
  if (cached) return cached;

  try {
    const response = await fetch(fileName);
    // An error page is not the source; leave it uncached to try again.
    if (!response.ok) return null;
    const text = await response.text();

    const original = extractOriginalSource(text) ?? text;
    sourceCache.set(fileName, original);
    return original;
  } catch {
    return null;
  }
}

async function resolveFromSource(
  fileData: JSX.JSXDevFileData,
  sourceCache: Map<string, string>
): Promise<string | null> {
  const source = await fetchOriginalSource(fileData.fileName, sourceCache);
  if (!source) return null;
  return extractIdentifierAt(
    source,
    fileData.lineNumber,
    fileData.columnNumber
  );
}

export function getComponentName(
  node: ComponentTreeNode,
  nameCache: WeakMap<ComponentTreeNode, string>
): string {
  const cached = nameCache.get(node);
  if (cached) return cached;
  return node.component.name || '[Anonymous]';
}

export async function resolveComponentName(
  node: ComponentTreeNode,
  sourceCache: Map<string, string>,
  nameCache: WeakMap<ComponentTreeNode, string>
): Promise<string> {
  const cached = nameCache.get(node);
  if (cached) return cached;

  if (node.fileData) {
    const resolved = await resolveFromSource(node.fileData, sourceCache);
    if (resolved) {
      nameCache.set(node, resolved);
      return resolved;
    }
  }

  const componentName = node.component.name;
  const isAnonymousUnique =
    componentName === 'Unique.Content' &&
    Reflect.get(node.component, '__retendUnique');
  if (componentName && !isAnonymousUnique) {
    nameCache.set(node, componentName);
    return componentName;
  }

  return '[Anonymous]';
}
