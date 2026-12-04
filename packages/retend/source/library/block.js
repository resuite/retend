/** @import { Renderer } from './renderer.js' */
import { AsyncCell, SourceCell } from '@adbl/cells';

import { useAwait } from './await.js';
import { Fragment, FragmentPlaceholder, useFragmentCtx } from './fragment.js';
import { createNodesFromTemplate, linkNodes } from './utils.js';

export class Block {
  /**
   * @param {string | Function | FragmentPlaceholder} tagOrFn
   * @param {any} props
   * @param {*} fileData
   */
  constructor(tagOrFn, props, fileData) {
    this.kind =
      tagOrFn === FragmentPlaceholder
        ? 2
        : typeof tagOrFn === 'function'
          ? 1
          : 0;
    this.tagOrFn = tagOrFn;
    this.props = props;
    this.fileData = fileData;
  }

  /** @param {Renderer<any>} renderer */
  instantiate(renderer) {
    const { fileData, kind, props, tagOrFn } = this;

    if (kind === 2) {
      if (!('ref' in props && props.ref instanceof SourceCell)) {
        const group = renderer.createGroup();
        const children = createNodesFromTemplate(props?.children, renderer);
        linkNodes(group, children, renderer);
        const parentFragmentRefCtx = useFragmentCtx();
        parentFragmentRefCtx?.correlate(group, children);
        return group;
      }
      return Fragment(props, renderer);
    }

    if (kind === 1) {
      return renderer.handleComponent(
        /** @type {import('./index.js').__HMR_UpdatableFn} */ (tagOrFn),
        props === undefined ? [] : [props],
        undefined,
        fileData
      );
    }

    // A template can be instantiated any number of times (rendered twice, or
    // remounted by an If), and renderers rewrite the props they are given
    // (createContainer wraps `children`, for one). Each instantiation works on
    // its own copy so the template keeps its original, reactive children.
    const ownProps = { ...props };
    const tagname = /** @type {string} */ (tagOrFn);
    let container = renderer.createContainer(tagname, ownProps);
    const children = createNodesFromTemplate(ownProps.children, renderer);

    for (const key in ownProps) {
      if (key === 'children') continue;
      const value = ownProps[key];
      if (value instanceof AsyncCell) useAwait()?.waitUntil(value);
      container = renderer.setProperty(container, key, value);
    }

    return linkNodes(container, children, renderer);
  }
}
