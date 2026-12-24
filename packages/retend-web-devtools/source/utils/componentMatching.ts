import type {
  DevToolsDOMRenderer,
  ComponentTreeNode,
} from '@/core/devtools-renderer';

interface FindMatchingNodeOptions {
  target: Element;
  devRenderer: DevToolsDOMRenderer;
}

/**
 * Finds the nearest mapped component tree node for the hovered DOM element:
 * the closest ancestor that a component rendered. Ancestors need not cover
 * the cursor, as with `display: contents` elements such as teleports, or
 * containers of positioned overlays.
 */
export function matchToComponentNode(
  options: FindMatchingNodeOptions
): ComponentTreeNode | null {
  const { target, devRenderer } = options;
  let current: Element | null = target;

  while (current) {
    const matchedNode = devRenderer.outputs.get(current);
    if (matchedNode) return matchedNode;

    current = current.parentElement;
  }

  return null;
}
