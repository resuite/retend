import assert from 'node:assert/strict';
import test from 'node:test';

import { plugin } from '../index.js';
import { lint } from './lint.mjs';

/** The lines a rule reports in a piece of code. */
const reportedLines = (rule, code, options) =>
  lint(rule, code, options).map((report) => report.line);

test('no-derived-in-jsx allows a hook to return a derived cell', () => {
  const code = `import { Cell } from 'retend';
export function useDouble(count) {
  return Cell.derived(() => count.get() * 2);
}
`;
  assert.deepEqual(reportedLines('no-derived-in-jsx', code), []);
});

test('no-derived-in-jsx still reports a derived cell made in what a component returns', () => {
  const code = `import { Cell, For } from 'retend';
export function List(props) {
  const { items } = props;
  return For(items, (item) => {
    const label = Cell.derived(() => item.name);
    return <li>{label}</li>;
  });
}
`;
  assert.deepEqual(reportedLines('no-derived-in-jsx', code), [5]);
});

test('no-get-in-jsx allows get(key) on maps and search params', () => {
  const code = `export function Item(props) {
  const { names, params } = props;
  return <p>{names.get('a')}{params.get('q')}</p>;
}
`;
  assert.deepEqual(reportedLines('no-get-in-jsx', code), []);
});

test('no-get-in-derived-async allows get(key) on maps and search params', () => {
  const code = `import { Cell } from 'retend';
export function Results(props) {
  const { params, id } = props;
  const data = Cell.derivedAsync(async (get) => {
    const query = params.get('q');
    return get(id) + query;
  });
  return <p>{data}</p>;
}
`;
  assert.deepEqual(reportedLines('no-get-in-derived-async', code), []);
});

test('no-cell-set-in-derived allows building a map inside a derived cell', () => {
  const code = `import { Cell } from 'retend';
export function Index(props) {
  const { list } = props;
  const byId = Cell.derived(() => {
    const map = new Map();
    for (const item of list.get()) map.set(item.id, item);
    return map;
  });
  return <p>{byId}</p>;
}
`;
  assert.deepEqual(reportedLines('no-cell-set-in-derived', code), []);
});

test('no-get-in-jsx reports .get() in the branches of an object-form If', () => {
  const code = `import { If } from 'retend';
export function Greeting(props) {
  const { show, name } = props;
  return <div>{If(show, { true: () => name.get(), false: () => 'no' })}</div>;
}
`;
  assert.deepEqual(reportedLines('no-get-in-jsx', code), [4]);
});

test('no-get-in-jsx reports .get() in Switch and Switch.OnProperty cases', () => {
  const code = `import { Switch } from 'retend';
export function Mode(props) {
  const { mode, value, name } = props;
  return (
    <div>
      {Switch(mode, { a: () => name.get() })}
      {Switch.OnProperty(value, 'kind', { b: () => name.get() })}
    </div>
  );
}
`;
  assert.deepEqual(reportedLines('no-get-in-jsx', code), [6, 7]);
});

test('no-get-in-jsx still allows .get() in an event handler inside a branch', () => {
  const code = `import { If } from 'retend';
export function Toggle(props) {
  const { show, name } = props;
  return (
    <div>
      {If(show, {
        true: () => <button onClick={() => console.log(name.get())}>x</button>,
      })}
    </div>
  );
}
`;
  assert.deepEqual(reportedLines('no-get-in-jsx', code), []);
});

test("no-cell-mutation-without-set allows a cell's value as a key", () => {
  const code = `export function bump(counts, key) {
  counts[key.get()] = 1;
  counts[key.get()]++;
  delete counts[key.get()];
  counts[key.get()].push(1);
}
`;
  assert.deepEqual(reportedLines('no-cell-mutation-without-set', code), []);
});

test("no-cell-mutation-without-set still reports changing a cell's value", () => {
  const code = `export function change(items) {
  items.get()[0] = 1;
  items.get().list.push(2);
  items.get().filter(Boolean)[0].done = true;
}
`;
  assert.deepEqual(
    reportedLines('no-cell-mutation-without-set', code),
    [2, 3, 4]
  );
});

test('props-destructure-first checks every component in a file', () => {
  const code = `export function A(props) {
  const { x } = props;
  return <p>{props.y}{x}</p>;
}
export function B(props) {
  const { x } = props;
  return <p>{props.y}{x}</p>;
}
`;
  assert.deepEqual(reportedLines('props-destructure-first', code), [3, 7]);
});

test('component-statement-order checks every component in a file', () => {
  const code = `import { Cell } from 'retend';
export function A() {
  const onClick = () => {};
  const a = Cell.source(1);
  return <p onClick={onClick}>{a}</p>;
}
export function B() {
  const onClick = () => {};
  const b = Cell.source(1);
  return <p onClick={onClick}>{b}</p>;
}
`;
  assert.deepEqual(reportedLines('component-statement-order', code), [4, 9]);
});

test('no-inline-object-type reports variables and declared function parameters', () => {
  const code = `export const point: { x: number } = { x: 1 };
declare function move(to: { x: number }): void;
export { move };
`;
  assert.deepEqual(
    reportedLines('no-inline-object-type', code, { filename: 'sample.ts' }),
    [1, 2]
  );
});

test('no-inline-object-type reports a parameter once', () => {
  const code = `export function move(to: { x: number }, by: { y: number } = { y: 1 }) {
  return [to, by];
}
`;
  assert.deepEqual(
    reportedLines('no-inline-object-type', code, { filename: 'sample.ts' }),
    [1, 1]
  );
});

test('prefer-router-navigation reads paths from string values', () => {
  const reports = [];
  const visitors = plugin.rules['prefer-router-navigation'].createOnce({
    report: (report) => reports.push(report),
  });
  const location = {
    type: 'MemberExpression',
    computed: false,
    object: { type: 'Identifier', name: 'window' },
    property: { type: 'Identifier', name: 'location' },
  };
  // Some parsers give no source text (raw) for literals.
  const assign = (value) => ({
    type: 'AssignmentExpression',
    left: {
      type: 'MemberExpression',
      computed: false,
      object: location,
      property: { type: 'Identifier', name: 'href' },
    },
    right: { type: 'Literal', value },
  });

  visitors.AssignmentExpression(assign('/about'));
  visitors.AssignmentExpression(assign('//cdn.example.com'));
  visitors.AssignmentExpression(assign(null));

  assert.equal(reports.length, 1);
});
