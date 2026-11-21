import { createScope, useScopeContext } from 'retend';
import { afterEach, expect, it } from 'vitest';

import { hotReloadModule, queueHotReload } from '../source/plugins/hmr';
import {
  collectText,
  createRenderer,
  debugTree,
  disposeRenderers,
} from './helpers';

afterEach(disposeRenderers);

it('keeps hot updates working after two versions of a module share a batch', async () => {
  const renderer = createRenderer({ hmr: true });
  function V1() {
    return <div>v1</div>;
  }
  function V2() {
    return <div>v2</div>;
  }
  function V3() {
    return <div>v3</div>;
  }
  function V4() {
    return <div>v4</div>;
  }

  renderer.render(() => <V1 />);
  // Two saves of the same module before the batch is applied.
  await Promise.all([
    queueHotReload({ default: V2 }, { default: V1 }),
    queueHotReload({ default: V3 }, { default: V2 }),
  ]);
  expect(collectText(debugTree(renderer))).toEqual(['v3']);

  hotReloadModule({ default: V4 }, { default: V3 });
  expect(collectText(debugTree(renderer))).toEqual(['v4']);
});

it('links a hot-updated scope export to a provider that holds the old one', () => {
  const renderer = createRenderer({ hmr: true });
  const ThemeV1 = createScope<string>('Theme');
  const ThemeV2 = createScope<string>('Theme');
  function Consumer() {
    return <div>{useScopeContext(ThemeV1)}</div>;
  }
  function NextConsumer() {
    return <div>next-{useScopeContext(ThemeV2)}</div>;
  }

  // The provider belongs to a module the update does not touch.
  renderer.render(() => (
    <ThemeV1.Provider value="dark">
      <Consumer />
    </ThemeV1.Provider>
  ));
  hotReloadModule(
    { Theme: ThemeV2, Consumer: NextConsumer },
    { Theme: ThemeV1, Consumer }
  );
  expect(collectText(debugTree(renderer)).join('')).toBe('next-dark');
});

it('rejects the queued update when a rendered export is removed', async () => {
  const renderer = createRenderer({ hmr: true });
  function App() {
    return <div>app</div>;
  }

  renderer.render(() => <App />);
  await expect(queueHotReload({}, { Panel: App })).rejects.toThrow(
    'replacement module no longer exports a component function'
  );
  expect(collectText(debugTree(renderer))).toEqual(['app']);
});
