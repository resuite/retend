import type { VElement, VNode } from 'retend-server/v-dom';
import type { DOMRenderer } from 'retend-web';

import {
  Await,
  Cell,
  For,
  If,
  getActiveRenderer,
  waitForAsyncBoundaries,
} from 'retend';
import { describe, expect, it } from 'vitest';

import {
  browserSetup,
  getTextContent,
  render,
  timeout,
  vDomSetup,
} from './setup.tsx';

const runTests = () => {
  it('should render a list of elements', () => {
    const items = ['A', 'B', 'C'];
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('ABC');
  });

  it('should handle empty arrays', () => {
    const items: string[] = [];
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');
  });

  it('should update only when Cell array changes', () => {
    const items = Cell.source(['A', 'B', 'C']);
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('ABC');

    items.set(['A', 'B', 'C']);
    expect(getTextContent(result)).toBe('ABC');

    items.set(['D', 'E', 'F']);
    expect(getTextContent(result)).toBe('DEF');
  });

  it('should update when given lists that can only be read once', () => {
    const items = Cell.source<Iterable<string>>(
      new Map([
        [1, 'a'],
        [2, 'b'],
      ]).values()
    );

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);
    expect(getTextContent(result)).toBe('ab');

    items.set(
      new Map([
        [3, 'c'],
        [4, 'd'],
      ]).values()
    );
    expect(getTextContent(result)).toBe('cd');

    items.set(new Set(['e', 'f']).values());
    expect(getTextContent(result)).toBe('ef');

    function* letters() {
      yield 'g';
      yield 'h';
    }
    items.set(letters());
    expect(getTextContent(result)).toBe('gh');
  });

  it('should provide correct indices', () => {
    const items = ['First', 'Second', 'Third'];
    const indices: number[] = [];

    const App = () => (
      <div>
        {For(items, (item, index) => {
          indices.push(index.get());
          return <span>{item}</span>;
        })}
      </div>
    );
    const result = render(App);

    expect(indices).toEqual([0, 1, 2]);
    expect(getTextContent(result)).toBe('FirstSecondThird');
  });

  it('should handle complex objects', () => {
    const items = [
      { id: 1, text: 'First' },
      { id: 2, text: 'Second' },
      { id: 3, text: 'Third' },
    ];

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item.text}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('FirstSecondThird');
  });

  it('should handle nested For loops', () => {
    const matrix = [
      [1, 2],
      [3, 4],
    ];

    const App = () => (
      <div>
        {For(matrix, (row) => (
          <div>
            {For(row, (cell) => (
              <span>{cell}</span>
            ))}
          </div>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('1234');
  });

  it('should call onBeforeNodesMove when keyed items move', () => {
    const items = Cell.source([
      { id: 1, text: 'First' },
      { id: 2, text: 'Second' },
    ]);
    const movedNodes: unknown[][] = [];
    const App = () => (
      <div>
        {For(
          items,
          (item) => (
            <span>{item.text}</span>
          ),
          { key: 'id', onBeforeNodesMove: (nodes) => movedNodes.push(nodes) }
        )}
      </div>
    );
    render(App);

    items.set([...items.get()].toReversed());

    expect(movedNodes.length).toBeGreaterThan(0);
    expect(movedNodes[0].length).toBe(1);
  });

  it('should give onBeforeNodesMove the nodes of the item that actually moves', () => {
    const a = { id: 'A' };
    const b = { id: 'B' };
    const c = { id: 'C' };
    const items = Cell.source([a, b, c]);
    const moved: string[][] = [];
    const App = () => (
      <ul>
        {For(
          items,
          (item) => (
            <li>{item.id}</li>
          ),
          {
            key: 'id',
            onBeforeNodesMove: (nodes) => {
              moved.push(nodes.map((node) => getTextContent(node as Node)));
            },
          }
        )}
      </ul>
    );
    render(App);

    // A is moved once, from the front to the end; B and C stay in place.
    items.set([b, c, a]);
    expect(moved).toEqual([['A']]);
  });

  it('should maintain element identity when items are reordered', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const items = Cell.source([
      { id: 1, text: 'First' },
      { id: 2, text: 'Second' },
    ]);

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item.text}</span>
        ))}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    window.document.body.append(result as unknown as Node & VNode);
    const firstSpans = Array.from(result.querySelectorAll('span'));

    items.set([...items.get()].toReversed());
    const secondSpans = Array.from(result.querySelectorAll('span'));

    // The DOM nodes should be the same but reordered

    expect(firstSpans.length).toBe(2);
    expect(secondSpans.length).toBe(2);
    expect(firstSpans[0]).toBe(secondSpans[1]);
    expect(firstSpans[1]).toBe(secondSpans[0]);
  });

  it('should handle dynamic item updates', () => {
    const items = Cell.source([
      { id: 1, text: Cell.source('First') },
      { id: 2, text: Cell.source('Second') },
    ]);

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item.text}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('FirstSecond');

    items.get()[0].text.set('Updated');
    expect(getTextContent(result)).toBe('UpdatedSecond');
  });

  it('should handle null and undefined values', () => {
    const items = [null, undefined, 'Valid'];
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('Valid');
  });

  it('should handle null list', () => {
    const App = () => (
      <div>
        {For(null, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');
  });

  it('should handle undefined list', () => {
    const App = () => (
      <div>
        {For(undefined, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');
  });

  it('should handle Cell with null value', () => {
    const items = Cell.source(null);
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');
  });

  it('should handle Cell with undefined value', () => {
    const items = Cell.source(undefined);
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');
  });

  it('should handle Cell changing from array to null', () => {
    const items = Cell.source<string[] | null>(['A', 'B']);
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('AB');

    items.set(null);
    expect(getTextContent(result)).toBe('');
  });

  it('should handle Cell changing from null to array', () => {
    const items = Cell.source<string[] | null>(null);
    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item}</span>
        ))}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('');

    items.set(['C', 'D']);
    expect(getTextContent(result)).toBe('CD');
  });

  it('should use property key for object items', () => {
    const items = Cell.source([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Charlie' },
    ]);

    let callbackCount = 0;
    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            callbackCount++;
            return <span>{item.name}</span>;
          },
          { key: 'id' }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('AliceBobCharlie');
    expect(callbackCount).toBe(3); // Called once for each initial item

    items.set([
      { id: 3, name: 'Charlie' },
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);

    expect(getTextContent(result)).toBe('CharlieAliceBob');
    expect(callbackCount).toBe(3); // No additional calls - items reused due to same keys
  });

  it('should use function key for object items', () => {
    const items = Cell.source([
      { uuid: 'a1b2-c3d4', name: 'First' },
      { uuid: 'e5f6-g7h8', name: 'Second' },
      { uuid: 'i9j0-k1l2', name: 'Third' },
    ]);

    let callbackCount = 0;
    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            callbackCount++;
            return <span>{item.name}</span>;
          },
          { key: (item) => item.uuid }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('FirstSecondThird');
    expect(callbackCount).toBe(3); // Called once for each initial item

    items.set([
      { uuid: 'i9j0-k1l2', name: 'Third' },
      { uuid: 'a1b2-c3d4', name: 'First' },
      { uuid: 'e5f6-g7h8', name: 'Second' },
    ]);

    expect(getTextContent(result)).toBe('ThirdFirstSecond');
    expect(callbackCount).toBe(3); // No additional calls - items reused due to same keys
  });

  it('should handle function key returning different types', () => {
    const items = Cell.source([
      { id: 1, category: 'A', value: 'Item1' },
      { id: 2, category: 'B', value: 'Item2' },
      { id: 3, category: 'A', value: 'Item3' },
    ]);

    let callbackCount = 0;
    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            callbackCount++;
            return <span>{item.value}</span>;
          },
          { key: (item) => `${item.category}-${item.id}` }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('Item1Item2Item3');
    expect(callbackCount).toBe(3); // Called once for each initial item

    // Reorder by changing the array order
    items.set([
      { id: 3, category: 'A', value: 'Item3' },
      { id: 1, category: 'A', value: 'Item1' },
      { id: 2, category: 'B', value: 'Item2' },
    ]);

    expect(getTextContent(result)).toBe('Item3Item1Item2');
    expect(callbackCount).toBe(3); // No additional calls - items reused due to same keys
  });

  it('should maintain element identity with function keys when reordering', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    let callbackCount = 0;
    const items = Cell.source([
      { id: 'alpha', text: 'First' },
      { id: 'beta', text: 'Second' },
      { id: 'gamma', text: 'Third' },
    ]);

    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            callbackCount++;
            return <span data-id={item.id}>{item.text}</span>;
          },
          { key: (item) => item.id }
        )}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;

    window.document.body.append(result as unknown as Node & VNode);
    expect(callbackCount).toBe(3); // Initial render
    const firstSpans = Array.from(result.querySelectorAll('span'));

    items.set([
      { id: 'gamma', text: 'Third' },
      { id: 'beta', text: 'Second' },
      { id: 'alpha', text: 'First' },
    ]);
    expect(callbackCount).toBe(3);

    const secondSpans = Array.from(result.querySelectorAll('span'));

    expect(firstSpans.length).toBe(3);
    expect(secondSpans.length).toBe(3);
    expect(firstSpans[0]).toBe(secondSpans[2]); // alpha moved to end
    expect(firstSpans[1]).toBe(secondSpans[1]); // beta stayed in middle
    expect(firstSpans[2]).toBe(secondSpans[0]); // gamma moved to start
  });

  it('should handle function key with primitive items', () => {
    const items = Cell.source(['apple', 'banana', 'cherry']);
    const rendered: string[] = [];

    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            rendered.push(item);
            return <span>{item}</span>;
          },
          { key: (item) => item.toUpperCase() }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('applebananacherry');

    items.set(['APPLE', 'banana', 'cherry', 'date']);

    // 'APPLE' has the same key as 'apple', so the existing item is kept, as
    // it would be for objects; only 'date' is new.
    expect(getTextContent(result)).toBe('applebananacherrydate');
    expect(rendered).toEqual(['apple', 'banana', 'cherry', 'date']);
  });

  it('should keep the elements of primitive items whose function key is unchanged', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const items = Cell.source(['a', 'b']);

    const App = () => (
      <div>
        {For(
          items,
          (item) => (
            <span>{item}</span>
          ),
          { key: (item) => item }
        )}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    window.document.body.append(result as unknown as Node & VNode);
    const [spanA, spanB] = Array.from(result.querySelectorAll('span'));

    items.set(['z', 'a', 'b']);

    const spans = Array.from(result.querySelectorAll('span'));
    expect(getTextContent(result)).toBe('zab');
    expect(spans[1]).toBe(spanA);
    expect(spans[2]).toBe(spanB);
  });

  it('should render registered symbols', () => {
    const first = Symbol.for('retend-for-first');
    const second = Symbol.for('retend-for-second');
    const items = Cell.source([first]);

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{String(item)}</span>
        ))}
      </div>
    );
    const result = render(App);
    expect(getTextContent(result)).toBe('Symbol(retend-for-first)');

    items.set([first, second]);
    expect(getTextContent(result)).toBe(
      'Symbol(retend-for-first)Symbol(retend-for-second)'
    );
  });

  it('should not mistake values of different types for the same item', () => {
    const items = Cell.source<unknown[]>([1, null]);

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{`${typeof item}:${String(item)} `}</span>
        ))}
      </div>
    );
    const result = render(App);
    expect(getTextContent(result)).toBe('number:1 object:null ');

    items.set(['1', undefined]);
    expect(getTextContent(result)).toBe('string:1 undefined:undefined ');
  });

  it('should remove every element of a repeated item when the list is cleared', () => {
    const a = { name: 'A' };
    const items = Cell.source([a, a]);

    const App = () => (
      <div>
        {For(items, (item) => (
          <span>{item.name}</span>
        ))}
      </div>
    );
    const result = render(App);
    expect(getTextContent(result)).toBe('AA');

    items.set([]);
    expect(getTextContent(result)).toBe('');
  });

  it('should keep the elements of a repeated item across updates', () => {
    const renderer = getActiveRenderer() as DOMRenderer;
    const { host: window } = renderer;
    const a = { name: 'A' };
    const b = { name: 'B' };
    const items = Cell.source([a, a]);
    let calls = 0;

    const App = () => (
      <div>
        {For(items, (item) => {
          calls++;
          return <span>{item.name}</span>;
        })}
      </div>
    );
    const result = renderer.render(App) as HTMLElement & VElement;
    window.document.body.append(result as unknown as Node & VNode);
    const before = Array.from(result.querySelectorAll('span'));

    items.set([a, a, b]);

    const after = Array.from(result.querySelectorAll('span'));
    expect(getTextContent(result)).toBe('AAB');
    expect(calls).toBe(3);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });

  it('should render and clear items whose key function returns the same key', () => {
    const items = Cell.source([
      { id: 1, name: 'X' },
      { id: 1, name: 'Y' },
    ]);

    const App = () => (
      <div>
        {For(
          items,
          (item) => (
            <span>{item.name}</span>
          ),
          { key: (item) => item.id }
        )}
      </div>
    );
    const result = render(App);
    expect(getTextContent(result)).toBe('XY');

    items.set([]);
    expect(getTextContent(result)).toBe('');
  });

  it('should handle function key that returns null/undefined', () => {
    const items = Cell.source([
      { id: 1, name: 'Item1' },
      { id: null, name: 'Item2' },
      { id: undefined, name: 'Item3' },
    ]);

    const App = () => (
      <div>
        {For(
          items,
          (item) => (
            <span>{item.name}</span>
          ),
          { key: (item) => item.id ?? `fallback-${item.name}` }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('Item1Item2Item3');
  });

  it('should use auto keys when no key option is provided', () => {
    const items = Cell.source([{ name: 'First' }, { name: 'Second' }]);

    let callbackCount = 0;
    const App = () => (
      <div>
        {For(items, (item) => {
          callbackCount++;
          return <span>{item.name}</span>;
        })}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('FirstSecond');
    expect(callbackCount).toBe(2); // Called once for each initial item

    // Replace with new objects having same structure
    items.set([{ name: 'Updated First' }, { name: 'Updated Second' }]);

    expect(getTextContent(result)).toBe('Updated FirstUpdated Second');
    expect(callbackCount).toBe(4); // Called again for new objects (different references)
  });

  it('should call callback for new items with different keys but reuse existing ones', () => {
    const items = Cell.source([
      { id: 1, name: 'Alice' },
      { id: 2, name: 'Bob' },
    ]);

    let callbackCount = 0;
    const App = () => (
      <div>
        {For(
          items,
          (item) => {
            callbackCount++;
            return <span>{item.name}</span>;
          },
          { key: 'id' }
        )}
      </div>
    );
    const result = render(App);

    expect(getTextContent(result)).toBe('AliceBob');
    expect(callbackCount).toBe(2); // Called once for each initial item

    // Add new item and reorder existing ones
    items.set([
      { id: 3, name: 'Charlie' }, // New item - should trigger callback
      { id: 1, name: 'Alice' }, // Existing item - should reuse
      { id: 2, name: 'Bob' }, // Existing item - should reuse
    ]);

    expect(getTextContent(result)).toBe('CharlieAliceBob');
    expect(callbackCount).toBe(3); // Only called once for the new item
  });

  describe('items whose root is a group that changes after mount', () => {
    const setup = () => {
      const items = Cell.source([{ id: 1 }, { id: 2 }, { id: 3 }]);
      const loaded = Cell.source(false);
      const App = () => (
        <div>
          {For(
            items,
            (item) =>
              If(
                loaded,
                () => <span>Item {item.id}</span>,
                () => <span>Loading</span>
              ),
            { key: 'id' }
          )}
        </div>
      );
      const result = render(App);
      expect(getTextContent(result)).toBe('LoadingLoadingLoading');
      loaded.set(true);
      expect(getTextContent(result)).toBe('Item 1Item 2Item 3');
      return { items, result };
    };

    it('removes the current content, not the content from mount', () => {
      const { items, result } = setup();
      items.set([{ id: 1 }, { id: 3 }]);
      expect(getTextContent(result)).toBe('Item 1Item 3');
      items.set([]);
      expect(getTextContent(result)).toBe('');
    });

    it('moves the current content when items are reordered', () => {
      const { items, result } = setup();
      items.set([{ id: 3 }, { id: 1 }, { id: 2 }]);
      expect(getTextContent(result)).toBe('Item 3Item 1Item 2');
      items.set([{ id: 2 }, { id: 3 }, { id: 1 }]);
      expect(getTextContent(result)).toBe('Item 2Item 3Item 1');
    });

    it('replaces an item whose Await root resolved after mount', async () => {
      const items = Cell.source([{ id: 'a' }]);
      const App = () => (
        <div>
          {For(
            items,
            (item) => {
              const label = Cell.derivedAsync(async () => {
                await timeout(5);
                return `Item ${item.id}`;
              });
              return (
                <Await fallback={<span>Loading</span>}>
                  <span>{label}</span>
                </Await>
              );
            },
            { key: 'id' }
          )}
        </div>
      );
      const result = render(App);
      expect(getTextContent(result)).toBe('Loading');
      await waitForAsyncBoundaries();
      await timeout(20);
      expect(getTextContent(result)).toBe('Item a');

      items.set([{ id: 'b' }]);
      await waitForAsyncBoundaries();
      await timeout(20);
      expect(getTextContent(result)).toBe('Item b');
    });
  });
};

describe('For', () => {
  describe('Browser', () => {
    browserSetup();
    runTests();
  });

  describe('VDom', () => {
    vDomSetup();
    runTests();
  });
});
