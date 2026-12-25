import assert from 'node:assert/strict';

const closures = {
  local: 8, shadow: 8, mutate: 17, capture: 8, nested: 9, iife: 9, block: 9, map: 8, reduce: 9, loop: 7, rest: 9, named: 7,
  sibling: 14, defaults: 9, shared: 8, pair: 14, inner: 3, alias: 14, curry: 10, branches: 7, recursive: 13,
  destructured: 7, object: 16, before: 10, callback: 14, filter: 2, shadowed: 10, sharedLoop: 10,
};
const expressions = {
  literal: 9, conditional: 7, coalesce: 7, array: 7, nested: 4, object: 7, exponent: 49, remainder: 1, arrow: 8,
  shift: 0, template: 'n=7', logical: 8,
};
const severity = {
  shifted: 3, mask: 7, xor: 4, now: 123456, date: { milliseconds: 7 }, satisfies: 7, symbol: 'key', weak: ['hs_Map', 0],
  logical: 7, coalesce: 7, not: -8, promise: ['fulfilled', 7, null],
};
const modules = { function: 9, alias: 9, value: 10, enum: 9, typed: 7, shape: 7, factory: 7, generic: 7, callback: 8 };
const syntax = {
  loop: '0', computed: { key: 7 }, iife: 7, object: false, number: Number.EPSILON, unsafe: 9007199254740992, void: 7, regex: true,
  json: '7', order: 2, string: 'A', extra: 8,
};
const narrowing = { text: 'CAFÉ', number: 8, array: 3, typed: 7, callback: 42, compound: 'hello', union: 5, defined: 7 };
const union = {
  discriminant: 8, primitive: 8, text: 5, array: 7, optional: 14, predicate: 7, nullable: 'YES', tuple: 7, three: 2, literal: 3,
};
const asyncValues = {
  direct: 7, bound: 7, assign: 7, sum: 8, chain: 8, callback: 7, branch: 7, test: 0, ternary: 7, logical: 7,
  loop: 7, forOf: 7, while: 0, switch: 0, catch: 7, finally: 7, multi: 9, object: { n: 7 }, destructure: 7,
  array: [7, 8], spread: [1, 7], call: 7, promise: 7, expression: 7,
};
const answers = { closures, maps: expressions, bom: expressions, severity, modules, syntax, narrowing, union };

export function initializesOnly(fixture) {
  return !!fixture.declarations || fixture.id.startsWith('suppression-platform-');
}

export function answersFor(fixture, step) {
  const { id, group, expected, resultIfAccepted, editedExpected, repairedExpected } = fixture;
  if (initializesOnly(fixture)) return;
  const [kind, owner, mode] = id.slice(group.length + 1).split('-');
  if (group === 'hs-order') return Array(mode === 'repeats' ? 4 : 2).fill(null);
  if (group === 'suppression') return [null];
  if (group === 'narrowing' && owner === 'alternate') return [null];
  if (group === 'union' && owner === 'outside') return [null];
  if (group === 'modules' && kind === 'resolution') return [owner === 'unused' ? 7 : 9];
  if (group === 'async' && Object.hasOwn(asyncValues, kind)) return [['fulfilled', asyncValues[kind], null]];
  let answer = expected ?? resultIfAccepted ?? answers[group]?.[kind];
  if (/edited$/i.test(step)) answer = editedExpected;
  if (/repaired$/i.test(step)) answer = repairedExpected;
  assert(answer !== undefined, 'Missing expected return value for ' + id + ' / ' + step);
  return [answer];
}
