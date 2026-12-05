import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setActiveRenderer } from 'retend';
import { getGlobalContext, setGlobalContext } from 'retend/context';

import { useDocumentVisibility } from '../source/hooks/use-document-visibility.js';

test('useDocumentVisibility reads visible where there is no document', () => {
  const previous = getGlobalContext();
  setGlobalContext({ globalData: new Map() });
  // A renderer without a browser window, as during server rendering.
  setActiveRenderer(
    /** @type {any} */ ({
      host: {},
      capabilities: {},
    })
  );
  try {
    assert.equal(useDocumentVisibility().get(), 'visible');
  } finally {
    setGlobalContext(previous);
  }
});
