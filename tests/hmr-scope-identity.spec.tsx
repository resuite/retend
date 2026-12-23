import type { DOMRenderer } from 'retend-web';
import type { JSX } from 'retend/jsx-runtime';

import {
  Cell,
  If,
  MissingScopeError,
  createScope,
  getActiveRenderer,
  useScopeContext,
} from 'retend';
import { hotReloadModule, withHMRBoundaries } from 'retend-web/plugins/hmr';
import { describe, expect, it } from 'vitest';

import { browserSetup } from './setup.tsx';

browserSetup();

type Scope = ReturnType<typeof createScope>;

/**
 * A hot update re-evaluates a module in a later task, so scopes defined by the
 * same code are recreated on a fresh definition-tracking tick.
 */
const nextEvaluation = () =>
  new Promise<void>((resolve) => queueMicrotask(() => resolve()));

const currentRenderer = () => getActiveRenderer() as DOMRenderer;

/** Renders `template` and puts the result in the document. */
const mount = (template: () => JSX.Template) => {
  const renderer = currentRenderer();
  const rendered = renderer.render(template);
  const nodes = Array.isArray(rendered) ? rendered : [rendered];
  renderer.host.document.body.append(...(nodes as Node[]));
  return renderer;
};

const bodyText = (renderer: DOMRenderer) =>
  renderer.host.document.body.textContent;

/**
 * A consumer living in a module that HMR does not re-execute: it keeps the
 * scope object it was created with, even after the scope's own module reloads.
 */
const consumerOf = (scope: Scope) =>
  function Consumer() {
    return <span>{String(useScopeContext(scope))}</span>;
  };

const providerOf = (
  scope: Scope,
  value: string,
  children: () => JSX.Template
) =>
  function Provider() {
    return withHMRBoundaries(
      scope.Provider,
      [{ value, children }],
      undefined,
      currentRenderer()
    );
  };

describe('scope identity across hot updates', () => {
  it('resolves the replacing scope for a consumer in an unchanged module', async () => {
    const renderer = currentRenderer();
    const UserV1 = createScope<string>('ExportedUser');
    const UserV2 = createScope<string>('ExportedUser');
    const Consumer = consumerOf(UserV1);
    const PageV1 = providerOf(UserV1, 'alice', () => <Consumer />);
    const PageV2 = providerOf(UserV2, 'bob', () => <Consumer />);

    mount(() => withHMRBoundaries(PageV1, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('alice');

    await hotReloadModule(
      { User: UserV2, default: PageV2 },
      { User: UserV1, default: PageV1 }
    );

    expect(bodyText(renderer)).toBe('bob');
  });

  it('resolves for a consumer that first renders after the update finished', async () => {
    const renderer = currentRenderer();
    const defineUser = () => createScope<string>('LateUser');
    const UserV1 = defineUser();
    const showConsumer = Cell.source(false);
    const Consumer = consumerOf(UserV1);
    const children = () => If(showConsumer, () => <Consumer />);
    const PageV1 = providerOf(UserV1, 'alice', children);

    mount(() => withHMRBoundaries(PageV1, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('');

    await nextEvaluation();
    const UserV2 = defineUser();
    const PageV2 = providerOf(UserV2, 'bob', children);
    await hotReloadModule({ default: PageV2 }, { default: PageV1 });

    // Mounting here must not depend on the update still being in flight.
    showConsumer.set(true);
    expect(bodyText(renderer)).toBe('bob');
  });

  it('keeps resolving across successive reloads of the scope module', async () => {
    const renderer = currentRenderer();
    const defineUser = () => createScope<string>('ReloadedUser');
    const FirstScope = defineUser();
    const Consumer = consumerOf(FirstScope);
    let Page = providerOf(FirstScope, 'v1', () => <Consumer />);

    mount(() => withHMRBoundaries(Page, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('v1');

    for (let version = 2; version <= 4; version++) {
      await nextEvaluation();
      const NextPage = providerOf(defineUser(), `v${version}`, () => (
        <Consumer />
      ));
      await hotReloadModule({ default: NextPage }, { default: Page });
      expect(bodyText(renderer)).toBe(`v${version}`);
      Page = NextPage;
    }
  });

  it('keeps resolving after the boundary that registered the provider is re-rendered', async () => {
    const renderer = currentRenderer();
    const defineUser = () => createScope<string>('LayoutUser');
    const UserV1 = defineUser();
    const Consumer = consumerOf(UserV1);
    const LayoutV1 = providerOf(UserV1, 'v1', () => <Consumer />);
    const RootV1 = () => withHMRBoundaries(LayoutV1, [], undefined, renderer);

    mount(() => withHMRBoundaries(RootV1, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('v1');

    // A parent-level update disposes the nodes the provider rendered into.
    const RootV2 = () => withHMRBoundaries(LayoutV1, [], undefined, renderer);
    await hotReloadModule({ default: RootV2 }, { default: RootV1 });
    expect(bodyText(renderer)).toBe('v1');

    await nextEvaluation();
    const UserV2 = defineUser();
    const LayoutV2 = providerOf(UserV2, 'v2', () => <Consumer />);
    await hotReloadModule({ default: LayoutV2 }, { default: LayoutV1 });

    expect(bodyText(renderer)).toBe('v2');
  });

  it('can replace one scope used as a provider from multiple files', async () => {
    const renderer = currentRenderer();
    const defineUser = () => createScope<string>('SharedUser');
    const UserV1 = defineUser();
    const Consumer = consumerOf(UserV1);
    const First = providerOf(UserV1, 'first', () => <Consumer />);
    const Second = providerOf(UserV1, 'second', () => <Consumer />);
    mount(() => withHMRBoundaries(First, [], undefined, renderer));
    mount(() => withHMRBoundaries(Second, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('firstsecond');

    await nextEvaluation();
    const UserV2 = defineUser();
    const NextFirst = providerOf(UserV2, 'next', () => <Consumer />);
    await hotReloadModule({ default: NextFirst }, { default: First });
    expect(bodyText(renderer)).toBe('nextsecond');
  });

  it('continues resolving after more than 32 successive replacements', async () => {
    const renderer = currentRenderer();
    const defineUser = () => createScope<string>('LongLivedUser');
    const originalScope = defineUser();
    const Consumer = consumerOf(originalScope);
    let Page = providerOf(originalScope, 'v0', () => <Consumer />);
    mount(() => withHMRBoundaries(Page, [], undefined, renderer));

    for (let index = 1; index <= 40; index++) {
      await nextEvaluation();
      const NextPage = providerOf(defineUser(), `v${index}`, () => (
        <Consumer />
      ));
      await hotReloadModule({ default: NextPage }, { default: Page });
      Page = NextPage;
    }
    expect(bodyText(renderer)).toBe('v40');
  });

  it('does not resolve scopes with different names created at one definition', () => {
    const renderer = currentRenderer();
    const define = (name: string) => createScope<string>(name);
    const userScope = define('NamedUser');
    const themeScope = define('NamedTheme');
    const Consumer = consumerOf(userScope);
    const Page = providerOf(themeScope, 'dark', () => <Consumer />);

    expect(() =>
      mount(() => withHMRBoundaries(Page, [], undefined, renderer))
    ).toThrow(MissingScopeError);
  });

  it('keeps two same-named scopes from one evaluation distinct', () => {
    const renderer = currentRenderer();
    const defineTwins = () =>
      [
        createScope<string>('TwinUser'),
        createScope<string>('TwinUser'),
      ] as const;
    const [firstScope, secondScope] = defineTwins();
    const Consumer = consumerOf(firstScope);
    const Page = providerOf(secondScope, 'second', () => <Consumer />);

    expect(() =>
      mount(() => withHMRBoundaries(Page, [], undefined, renderer))
    ).toThrow(MissingScopeError);
  });

  it('keeps scopes from repeated calls distinct when no update is applied', async () => {
    const renderer = currentRenderer();
    const defineForm = () => createScope<string>('DynamicForm');
    const firstForm = defineForm();
    await nextEvaluation();
    const secondForm = defineForm();
    const Consumer = consumerOf(secondForm);
    const Page = providerOf(firstForm, 'first', () => <Consumer />);

    expect(() =>
      mount(() => withHMRBoundaries(Page, [], undefined, renderer))
    ).toThrow(MissingScopeError);
  });

  it('keeps scopes from repeated calls distinct after an unrelated update', async () => {
    const renderer = currentRenderer();
    const defineForm = () => createScope<string>('NestedForm');
    const outerForm = defineForm();
    await nextEvaluation();
    const innerForm = defineForm();
    const Old = () => <i>old</i>;
    const New = () => <i>new</i>;
    await hotReloadModule({ default: New }, { default: Old });

    const Consumer = consumerOf(outerForm);
    const Inner = providerOf(innerForm, 'inner', () => <Consumer />);
    const Outer = providerOf(outerForm, 'outer', () => <Inner />);

    mount(() => withHMRBoundaries(Outer, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('outer');
  });

  it('uses the nearest provider when versions of a scope are nested', async () => {
    const renderer = currentRenderer();
    const ThemeV1 = createScope<string>('NestedTheme');
    const ThemeV2 = createScope<string>('NestedTheme');
    await hotReloadModule({ Theme: ThemeV2 }, { Theme: ThemeV1 });

    const Consumer = consumerOf(ThemeV1);
    const Inner = providerOf(ThemeV2, 'inner', () => <Consumer />);
    const Outer = providerOf(ThemeV1, 'outer', () => <Inner />);

    mount(() => withHMRBoundaries(Outer, [], undefined, renderer));
    expect(bodyText(renderer)).toBe('inner');
  });

  it('still throws when no provider is mounted', () => {
    const renderer = currentRenderer();
    const userScope = createScope<string>('OrphanUser');
    const Consumer = consumerOf(userScope);

    expect(() =>
      mount(() => withHMRBoundaries(Consumer, [], undefined, renderer))
    ).toThrow(MissingScopeError);
  });
});
