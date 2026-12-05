/** @import { JSX } from 'retend/jsx-runtime' */

import { ShadowRootFragment } from './dom-ops.js';

/**
 * @typedef ShadowRootProps
 *
 * @property {unknown} [children]
 * The children to render in the shadow root.
 */

/**
 * Provides an interface to append nodes to the shadow root of a parent component.
 *
 * @param {ShadowRootProps} props - The properties for the ShadowRoot component.
 * @returns {JSX.Template} A container with the children that will be rendered in the shadow root.
 *
 * @example
 * // Usage in JSX
 * <some-web-component>
 *   <ShadowRoot>
 *     <div>Content inside shadow DOM</div>
 *   </ShadowRoot>
 * </some-web-component>
 *
 * @note
 * A `ShadowRoot` can sit anywhere among an element's children, including
 * inside fragments, `If`, `For` and components; its content renders into the
 * shadow root of that element. Several `ShadowRoot`s in one element share its
 * shadow root, in the order they appear. When the branch holding one goes
 * away its content is removed, but the element keeps its (empty) shadow root,
 * because the browser never removes one.
 */
export function ShadowRoot(props) {
  return new ShadowRootFragment(props);
}
