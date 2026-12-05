import type { JSX } from 'retend/jsx-runtime';

import { Await, Cell, For, If, Switch, waitForAsyncBoundaries } from 'retend';
import { Teleport, ShadowRoot } from 'retend-web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { browserSetup, timeout } from '../setup.tsx';
import {
  createHydrationClientRenderer,
  renderHydrationServerHtml,
  startHydration,
} from './hydration-helpers.tsx';

type TemplateFn = () => JSX.Template;

const setupAwaitHydration = async (templateFn: TemplateFn) => {
  const html = await renderHydrationServerHtml(templateFn, true);
  const { renderer, document, root, window } =
    createHydrationClientRenderer(html);
  startHydration(renderer, templateFn, true);
  const waitForBoundaries = waitForAsyncBoundaries();
  await Promise.resolve();
  if (vi.isFakeTimers()) await vi.runAllTimersAsync();
  await waitForBoundaries;
  await Promise.resolve();
  const preEndHtml = document.querySelector('#app')?.innerHTML;
  await renderer.endHydration();
  return { html, window, document, root, renderer, preEndHtml };
};

const getHydrationErrors = (spy: ReturnType<typeof vi.spyOn>) =>
  spy.mock.calls.filter((call) => String(call[0]).includes('Hydration error'));

describe('Hydration Await', () => {
  browserSetup();

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hydrates server-resolved Await content without showing fallback', async () => {
    const name = Cell.source('Ada');

    const template = () => {
      const greeting = Cell.derivedAsync(async (get) => {
        const value = get(name);
        await timeout(20);
        return `Hello ${value}`;
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <p id="await-text">{greeting}</p>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#await-text')?.textContent).toBe(
        'Hello Ada'
      );

      await vi.advanceTimersByTimeAsync(30);
      expect(document.querySelector('#await-text')?.textContent).toBe(
        'Hello Ada'
      );

      name.set('Lin');
      await vi.advanceTimersByTimeAsync(30);
      expect(document.querySelector('#await-text')?.textContent).toBe(
        'Hello Lin'
      );

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('shows server-resolved content immediately after hydration', async () => {
    const template = () => {
      const asyncText = Cell.derivedAsync(async () => {
        await timeout(20);
        return 'Loaded';
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <p id="await-text">{asyncText}</p>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#await-text')?.textContent).toBe('Loaded');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('shows all server-resolved content when multiple async children resolve', async () => {
    const template = () => {
      const first = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'First';
      });
      const second = Cell.derivedAsync(async () => {
        await timeout(25);
        return 'Second';
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <p id="first">{first}</p>
            <p id="second">{second}</p>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document, preEndHtml } = await setupAwaitHydration(template);

      const hydratedHtml = document.querySelector('#app')?.innerHTML;
      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(
        document.querySelector('#first')?.textContent,
        `pre-end DOM: ${preEndHtml}; hydrated DOM: ${hydratedHtml}`
      ).toBe('First');
      expect(
        document.querySelector('#second')?.textContent,
        `pre-end DOM: ${preEndHtml}; hydrated DOM: ${hydratedHtml}`
      ).toBe('Second');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles nested Await boundaries with server-resolved content', async () => {
    const template = () => {
      const outerText = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'Outer';
      });
      const innerText = Cell.derivedAsync(async () => {
        await timeout(25);
        return 'Inner';
      });

      return (
        <div>
          <Await fallback={<span id="outer-fallback">Outer Loading</span>}>
            <span id="outer">{outerText}</span>
            <Await fallback={<span id="inner-fallback">Inner Loading</span>}>
              <span id="inner">{innerText}</span>
            </Await>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#outer-fallback')).toBeNull();
      expect(document.querySelector('#inner-fallback')).toBeNull();
      expect(document.querySelector('#outer')?.textContent).toBe('Outer');
      expect(document.querySelector('#inner')?.textContent).toBe('Inner');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles multiple sibling Await boundaries with server-resolved content', async () => {
    const template = () => {
      const first = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'First';
      });
      const second = Cell.derivedAsync(async () => {
        await timeout(25);
        return 'Second';
      });

      return (
        <div>
          <Await fallback={<span id="fallback-a">Loading A</span>}>
            <span id="text-a">{first}</span>
          </Await>
          <span id="separator">|</span>
          <Await fallback={<span id="fallback-b">Loading B</span>}>
            <span id="text-b">{second}</span>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#fallback-a')).toBeNull();
      expect(document.querySelector('#fallback-b')).toBeNull();
      expect(document.querySelector('#text-a')?.textContent).toBe('First');
      expect(document.querySelector('#text-b')?.textContent).toBe('Second');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles async For lists within Await with server-resolved content', async () => {
    const template = () => {
      const items = Cell.derivedAsync(async () => {
        await timeout(10);
        return ['A', 'B', 'C'];
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <div id="list">
              {For(items, (item) => (
                <span class="item">{item}</span>
              ))}
            </div>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      const itemElements = document.querySelectorAll('.item');
      expect(itemElements.length).toBe(3);
      expect(itemElements[0]?.textContent).toBe('A');
      expect(itemElements[1]?.textContent).toBe('B');
      expect(itemElements[2]?.textContent).toBe('C');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles async content created inside component body during hydration', async () => {
    const template = () => {
      const App = () => {
        const asyncText = Cell.derivedAsync(async () => {
          await timeout(20);
          return 'Inner';
        });

        return (
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <div id="content">{asyncText}</div>
          </Await>
        );
      };

      return <App />;
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#content')?.textContent).toBe('Inner');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles If conditions within Await during hydration', async () => {
    const template = () => {
      const condition = Cell.derivedAsync(async () => {
        await timeout(10);
        return true;
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            {If(
              condition,
              () => (
                <span id="yes">Yes</span>
              ),
              () => (
                <span id="no">No</span>
              )
            )}
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#yes')?.textContent).toBe('Yes');
      expect(document.querySelector('#no')).toBeNull();

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles Switch cases within Await during hydration', async () => {
    const template = () => {
      const status = Cell.source('loading');
      const message = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'Loaded';
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            {Switch(status, {
              loading: () => <span id="loading">{message}</span>,
              done: () => <span id="done">Done</span>,
            })}
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#loading')?.textContent).toBe('Loaded');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('updates correctly when reactive cells change after hydration', async () => {
    const trigger = Cell.source('First');

    const template = () => {
      const asyncText = Cell.derivedAsync(async (get) => {
        const value = get(trigger);
        await timeout(10);
        return value;
      });

      return (
        <div>
          <Await fallback={<span id="await-fallback">Loading</span>}>
            <p id="await-text">{asyncText}</p>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#await-fallback')).toBeNull();
      expect(document.querySelector('#await-text')?.textContent).toBe('First');

      trigger.set('Second');

      await vi.advanceTimersByTimeAsync(20);
      expect(document.querySelector('#await-text')?.textContent).toBe('Second');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles Await nested within For during hydration', async () => {
    const template = () => {
      const items = Cell.source(['A', 'B']);
      return (
        <div id="list">
          {For(items, (item) => (
            <Await fallback={<span class="loading">Loading {item}</span>}>
              <span class="item">{item}</span>
            </Await>
          ))}
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelectorAll('.loading').length).toBe(0);
      const items = document.querySelectorAll('.item');
      expect(items.length).toBe(2);
      expect(items[0]?.textContent).toBe('A');
      expect(items[1]?.textContent).toBe('B');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles Await nested within If during hydration', async () => {
    const template = () => {
      const condition = Cell.source(true);
      return (
        <div id="container">
          {If(condition, () => (
            <Await fallback={<span id="loading">Loading...</span>}>
              <span id="content">Content</span>
            </Await>
          ))}
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#loading')).toBeNull();
      expect(document.querySelector('#content')?.textContent).toBe('Content');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles refs within Await during hydration', async () => {
    const ref = Cell.source<HTMLElement | null>(null);
    const template = () => {
      const asyncText = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'Loaded';
      });
      return (
        <Await fallback={<span>Loading</span>}>
          <div id="content" ref={ref}>
            {asyncText}
          </div>
        </Await>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      expect(document.querySelector('#content')?.textContent).toBe('Loaded');
      expect(ref.get()).not.toBeNull();
      expect(ref.get()?.id).toBe('content');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles Teleport within Await during hydration', async () => {
    const template = () => {
      const asyncText = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'Teleported';
      });
      return (
        <div>
          <div id="target"></div>
          <Await fallback={<span>Loading</span>}>
            <Teleport to="#target">
              <span id="teleported-content">{asyncText}</span>
            </Teleport>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      await vi.advanceTimersByTimeAsync(20);

      const teleported = document.querySelector('#teleported-content');
      expect(teleported).not.toBeNull();
      expect(teleported?.textContent).toBe('Teleported');
      expect(document.querySelector('#target')?.contains(teleported!)).toBe(
        true
      );

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('completes hydration after async work created by a deferred Teleport', async () => {
    const text = Cell.source('Server');
    const template = () => (
      <>
        <div id="deferred-async-target" />
        <Teleport to="#deferred-async-target">
          {() => {
            const asyncText = Cell.derivedAsync(async (get) => {
              const value = get(text);
              await Promise.resolve();
              return value;
            });
            return <span id="deferred-async-text">{asyncText}</span>;
          }}
        </Teleport>
      </>
    );
    const html = await renderHydrationServerHtml(template, true);
    text.set('Client');
    const { renderer, document, window } = createHydrationClientRenderer(html);
    let completedText = '';
    window.addEventListener(
      'hydrationcompleted',
      () => {
        completedText =
          document.querySelector('#deferred-async-text')?.textContent ?? '';
      },
      { once: true }
    );

    startHydration(renderer, template, true);
    await renderer.endHydration();

    expect(completedText).toBe('Client');
    expect(document.querySelector('#deferred-async-text')?.textContent).toBe(
      'Client'
    );
  });

  it('retries a Teleport after async work creates its target', async () => {
    vi.useRealTimers();
    const template = () => (
      <>
        <div id="outer-teleport-target" />
        <Teleport to="#outer-teleport-target">
          {() => {
            const ready = Cell.derivedAsync(async () => {
              await timeout(10);
              return true;
            });
            return (
              <Await fallback={null}>
                {If(ready, () => (
                  <div id="late-teleport-target" />
                ))}
              </Await>
            );
          }}
        </Teleport>
        <Teleport to="#late-teleport-target">
          <span id="late-teleport-content">Mounted</span>
        </Teleport>
      </>
    );

    const { document } = await setupAwaitHydration(template);

    expect(document.querySelector('#late-teleport-content')?.textContent).toBe(
      'Mounted'
    );
  });

  it('hydrates sibling Teleports that resolve in a different client order', async () => {
    let client = false;
    const template = () => {
      const first = Cell.derivedAsync(async () => {
        await timeout(client ? 5 : 20);
        return true;
      });
      const second = Cell.derivedAsync(async () => {
        await timeout(client ? 20 : 5);
        return true;
      });
      return (
        <>
          <div id="ordered-teleport-target" />
          <Await fallback={null}>
            {If(first, () => (
              <Teleport to="#ordered-teleport-target">
                <span id="first-ordered-teleport">First</span>
              </Teleport>
            ))}
          </Await>
          <Await fallback={null}>
            {If(second, () => (
              <Teleport to="#ordered-teleport-target">
                <span id="second-ordered-teleport">Second</span>
              </Teleport>
            ))}
          </Await>
        </>
      );
    };

    const html = await renderHydrationServerHtml(template, true);
    client = true;
    const { renderer, document } = createHydrationClientRenderer(html);
    startHydration(renderer, template, true);
    const waiting = waitForAsyncBoundaries();
    await vi.runAllTimersAsync();
    await waiting;
    await renderer.endHydration();

    const target = document.querySelector('#ordered-teleport-target');
    expect(target?.querySelectorAll('#first-ordered-teleport').length).toBe(1);
    expect(target?.querySelectorAll('#second-ordered-teleport').length).toBe(1);
  });

  it('hydrates a ShadowRoot placed directly inside Await', async () => {
    const template = () => {
      const asyncText = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'In Shadow';
      });
      return (
        <div id="await-shadow-host">
          <Await fallback={<span>Loading</span>}>
            <ShadowRoot>
              <span id="await-shadow-content">{asyncText}</span>
            </ShadowRoot>
            <p>Light</p>
          </Await>
        </div>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      const host = document.querySelector('#await-shadow-host');
      expect(
        host?.shadowRoot?.querySelector('#await-shadow-content')?.textContent
      ).toBe('In Shadow');
      expect(host?.textContent).toBe('Light');
      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('handles ShadowRoot within Await during hydration', async () => {
    const template = () => {
      const asyncText = Cell.derivedAsync(async () => {
        await timeout(10);
        return 'In Shadow';
      });
      return (
        <Await fallback={<span>Loading</span>}>
          <div id="shadow-host">
            <ShadowRoot>
              <span id="shadow-content">{asyncText}</span>
            </ShadowRoot>
          </div>
        </Await>
      );
    };

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { document } = await setupAwaitHydration(template);

      const host = document.querySelector('#shadow-host');
      expect(host).not.toBeNull();
      expect(host?.shadowRoot).not.toBeNull();
      const shadowContent = host?.shadowRoot?.querySelector('#shadow-content');
      expect(shadowContent).not.toBeNull();
      expect(shadowContent?.textContent).toBe('In Shadow');

      expect(getHydrationErrors(errorSpy).length).toBe(0);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
