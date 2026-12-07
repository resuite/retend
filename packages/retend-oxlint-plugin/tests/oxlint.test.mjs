import assert from 'node:assert/strict';
import test from 'node:test';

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
