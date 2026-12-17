import { describe, expect, it } from 'vitest';
import type { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('string expansion in array spreads', () => {
  it('matches TypeScript for keycaps, empty strings, Unicode characters, and adjacent spreads', async () => {
    const tsKeycaps = (input: string) => [...input, 'delete'];
    const tsAdjacent = (left: string, right: string) => [...left, ...right];
    const tsAdjacentWithEmpty = (left: string, right: string) => [...'', ...left, ...'', 'sep', ...right, ...''];
    const tsUnicode = (word: string, emoji: string) => ['start', ...word, ...emoji, 'end'];
    const tsMarkerLiteral = (input: string) => [...input, 'tail'];

    const expected = {
      abc: tsKeycaps('abc'),
      empty: tsKeycaps(''),
      unicodeAccent: tsKeycaps('café'),
      unicodeSymbol: tsKeycaps('€1'),
      unicodeEmoji: tsKeycaps('a😀b'),
      adjacent: tsAdjacent('ab', 'cd'),
      adjacentWithEmpty: tsAdjacentWithEmpty('xy', 'z'),
      unicodeCombined: tsUnicode('é€', '😀'),
      markerLiteral: tsMarkerLiteral('§H1'),
      inlineLiteral: [...'hi', '!', ...''],
    };

    expect(expected.abc).toEqual(['a', 'b', 'c', 'delete']);
    expect(expected.empty).toEqual(['delete']);
    expect(expected.unicodeAccent).toEqual(['c', 'a', 'f', 'é', 'delete']);
    expect(expected.unicodeSymbol).toEqual(['€', '1', 'delete']);
    expect(expected.unicodeEmoji).toEqual(['a', '😀', 'b', 'delete']);
    expect(expected.adjacent).toEqual(['a', 'b', 'c', 'd']);
    expect(expected.adjacentWithEmpty).toEqual(['x', 'y', 'sep', 'z']);
    expect(expected.unicodeCombined).toEqual(['start', 'é', '€', '😀', 'end']);
    expect(expected.markerLiteral).toEqual(['§', 'H', '1', 'tail']);
    expect(expected.inlineLiteral).toEqual(['h', 'i', '!']);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/keycaps.ts',
        `export function keycaps(input: string) {
  return [...input, 'delete'];
}

export function adjacent(left: string, right: string) {
  return [...left, ...right];
}

export function adjacentWithEmpty(left: string, right: string) {
  return [...'', ...left, ...'', 'sep', ...right, ...''];
}

export function unicodeSpread(word: string, emoji: string) {
  return ['start', ...word, ...emoji, 'end'];
}

export function markerSpread(input: string) {
  return [...input, 'tail'];
}

export function inlineLiteralSpread() {
  return [...'hi', '!', ...''];
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  keycaps,
  adjacent,
  adjacentWithEmpty,
  unicodeSpread,
  markerSpread,
  inlineLiteralSpread,
} from './keycaps';

function _main() {
  ht_return([
    ht_testResult(keycaps('abc'), ${JSON.stringify(expected.abc)}, 'keycaps("abc")'),
    ht_testResult(keycaps(''), ${JSON.stringify(expected.empty)}, 'keycaps("")'),
    ht_testResult(keycaps('café'), ${JSON.stringify(expected.unicodeAccent)}, 'keycaps("café")'),
    ht_testResult(keycaps('€1'), ${JSON.stringify(expected.unicodeSymbol)}, 'keycaps("€1")'),
    ht_testResult(keycaps('a😀b'), ${JSON.stringify(expected.unicodeEmoji)}, 'keycaps("a😀b")'),
    ht_testResult(adjacent('ab', 'cd'), ${JSON.stringify(expected.adjacent)}, 'adjacent spreads'),
    ht_testResult(adjacentWithEmpty('xy', 'z'), ${JSON.stringify(expected.adjacentWithEmpty)}, 'adjacent spreads with empty strings'),
    ht_testResult(unicodeSpread('é€', '😀'), ${JSON.stringify(expected.unicodeCombined)}, 'adjacent Unicode spreads'),
    ht_testResult(markerSpread('§H1'), ${JSON.stringify(expected.markerLiteral)}, 'spread of marker string'),
    ht_testResult(inlineLiteralSpread(), ${JSON.stringify(expected.inlineLiteral)}, 'inline string literal spreads'),
  ]);
}
`
      ),
    ]);

    const keycapsBrs = getBrsFile(suite.files, 'source/keycaps.brs');
    expect(keycapsBrs).toContain('hs_spread_array(["§H1", input, "delete"])');
  });

  it('evaluates each spread operand once and retains ordinary array and Set spreads', async () => {
    const runTs = () => {
      const trace: string[] = [];
      const nextString = (label: string, value: string): string => {
        trace.push(`str:${label}`);
        return value;
      };
      const nextArray = (label: string, value: string[]): string[] => {
        trace.push(`arr:${label}`);
        return value;
      };
      const nextSet = (label: string, value: string[]): Set<string> => {
        trace.push(`set:${label}`);
        return new Set(value);
      };

      const mixed = [
        'head',
        ...nextString('1', 'ab'),
        ...nextArray('2', ['c', 'd']),
        ...nextSet('3', ['e', 'f', 'e']),
        ...nextString('4', ''),
        ...nextString('5', 'é'),
        'tail',
      ];

      const unionSpread = (value: string | string[]) => [...value, 'end'];
      const nested = [...[...nextString('6', 'xy')], ...nextArray('7', ['z'])];
      const parsed = JSON.parse('{"s":"abc"}') as { s: string };

      return {
        mixed,
        fromUnionString: unionSpread('pq'),
        fromUnionArray: unionSpread(['r', 's']),
        fromParsedString: [...parsed.s, 'delete'],
        nested,
        plainArray: [0, ...[1, 2], 3],
        plainSet: [...new Set(['u', 'v', 'u']), 'w'],
        trace,
      };
    };

    const expected = runTs();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/operands.ts',
        `export function runMixedSpreads() {
  const trace: string[] = [];
  const nextString = (label: string, value: string): string => {
    trace.push('str:' + label);
    return value;
  };
  const nextArray = (label: string, value: string[]): string[] => {
    trace.push('arr:' + label);
    return value;
  };
  const nextSet = (label: string, value: string[]): Set<string> => {
    trace.push('set:' + label);
    return new Set(value);
  };

  const mixed = [
    'head',
    ...nextString('1', 'ab'),
    ...nextArray('2', ['c', 'd']),
    ...nextSet('3', ['e', 'f', 'e']),
    ...nextString('4', ''),
    ...nextString('5', 'é'),
    'tail',
  ];

  const unionSpread = (value: string | string[]) => [...value, 'end'];
  const nested = [...[...nextString('6', 'xy')], ...nextArray('7', ['z'])];
  const parsed = JSON.parse('{"s":"abc"}') as { s: string };

  return {
    mixed,
    fromUnionString: unionSpread('pq'),
    fromUnionArray: unionSpread(['r', 's']),
    fromParsedString: [...parsed.s, 'delete'],
    nested,
    plainArray: [0, ...[1, 2], 3],
    plainSet: [...new Set(['u', 'v', 'u']), 'w'],
    trace,
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runMixedSpreads } from './operands';

function _main() {
  const result = runMixedSpreads();
  ht_return([
    ht_testResult(result.mixed, ${JSON.stringify(expected.mixed)}, 'mixed string/array/Set spread'),
    ht_testResult(result.fromUnionString, ${JSON.stringify(expected.fromUnionString)}, 'union holding string'),
    ht_testResult(result.fromUnionArray, ${JSON.stringify(expected.fromUnionArray)}, 'union holding array'),
    ht_testResult(result.fromParsedString, ${JSON.stringify(expected.fromParsedString)}, 'parsed JSON string spread'),
    ht_testResult(result.nested, ${JSON.stringify(expected.nested)}, 'nested string/array spread'),
    ht_testResult(result.plainArray, ${JSON.stringify(expected.plainArray)}, 'ordinary array spread'),
    ht_testResult(result.plainSet, ${JSON.stringify(expected.plainSet)}, 'ordinary Set spread'),
    ht_testResult(result.trace, ${JSON.stringify(expected.trace)}, 'each spread operand evaluated once in order'),
  ]);
}
`
      ),
    ]);

    const operandsBrs = getBrsFile(suite.files, 'source/operands.brs');
    expect(operandsBrs).toContain('hs_spread_array(');
  });

  it('matches TypeScript with opt-in async enabled', async () => {
    const tsKeycaps = (input: string) => [...input, 'delete'];
    const expected = {
      abc: tsKeycaps('abc'),
      empty: tsKeycaps(''),
      unicode: tsKeycaps('é'),
      mixed: [...'ab', ...['c'], ...new Set(['d', 'd'])],
    };

    await transpileAndRunBrs(
      [
        new HsTestFile(
          'source/keycaps_async.ts',
          `export function keycaps(input: string) {
  return [...input, 'delete'];
}

export function mixed() {
  return [...'ab', ...['c'], ...new Set(['d', 'd'])];
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { keycaps, mixed } from './keycaps_async';

function _main() {
  ht_return([
    ht_testResult(keycaps('abc'), ${JSON.stringify(expected.abc)}, 'async-on keycaps("abc")'),
    ht_testResult(keycaps(''), ${JSON.stringify(expected.empty)}, 'async-on keycaps("")'),
    ht_testResult(keycaps('é'), ${JSON.stringify(expected.unicode)}, 'async-on keycaps("é")'),
    ht_testResult(mixed(), ${JSON.stringify(expected.mixed)}, 'async-on mixed string/array/Set spread'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      ASYNC_ON
    );
  });
});
