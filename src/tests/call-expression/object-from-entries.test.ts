import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import type { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getBrsFile(files: HsTestFile[], filePath: string): string {
  return files.find((file) => file.path === filePath)?.contents ?? '';
}

async function transpileForInspection(source: string) {
  const builder = new ProgramBuilder();
  const files: HsTestFile[] = [
    new HsTestFile('source/main.ts', source),
    ...getBridgeFiles(),
  ];
  await builder.runTestFiles(files, false, {});
  const mainFile = Object.values(builder.program.files).find((f) => f.srcPath?.endsWith('main.ts'));
  return {
    diagnostics: builder.program.getDiagnostics(),
    brs: mainFile?.transpiledCode ?? '',
  };
}

describe('Object.fromEntries', () => {
  it('matches TypeScript for ordinary entry pairs, empty inputs, duplicate keys, and insertion order', async () => {
    const tsRunSample = () => Object.fromEntries([['one', 1], ['two', 2]]);
    const tsEmpty = () => Object.fromEntries([]);
    const tsInsertionOrder = () => Object.fromEntries([['zeta', 1], ['alpha', 2], ['middle', 3]]);
    const tsDuplicates = () => Object.fromEntries([['second', 1], ['first', 2], ['second', 3]]);
    const tsMethodNameDuplicates = () => Object.fromEntries([['doesExist', 1], ['keys', 2], ['doesExist', 3]]);
    const tsNumericKeys = () => Object.fromEntries([[1, 'one'], [2, 'two']]);
    const tsSpecialValues = () => Object.fromEntries([
      ['missing', undefined],
      ['zero', 0],
      ['flag', false],
      ['empty', ''],
    ]);
    const tsRoundTrip = (source: Record<string, number>) =>
      Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v * 10]));
    const tsSpreadPairs = (base: [string, number][]) =>
      Object.fromEntries([...base, ['extra', 4]]);

    const expectedSample = tsRunSample();
    const expectedEmpty = tsEmpty();
    const expectedInsertion = tsInsertionOrder();
    const expectedDuplicates = tsDuplicates();
    const expectedMethodNameDuplicates = tsMethodNameDuplicates();
    const expectedNumeric = tsNumericKeys();
    const expectedSpecial = tsSpecialValues();
    const expectedRoundTrip = tsRoundTrip({ first: 2, second: 5 });
    const expectedSpread = tsSpreadPairs([['base', 1]]);

    expect(expectedSample).toEqual({ one: 1, two: 2 });
    expect(Object.keys(expectedInsertion)).toEqual(['zeta', 'alpha', 'middle']);
    expect(expectedDuplicates).toEqual({ second: 3, first: 2 });
    expect(Object.keys(expectedDuplicates)).toEqual(['second', 'first']);
    expect(Object.keys(expectedEmpty)).toEqual([]);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/sample.ts',
        `export function runSample() {
  return Object.fromEntries([['one', 1], ['two', 2]]);
}

export function runEmpty() {
  return Object.fromEntries([]);
}

export function runInsertionOrder() {
  return Object.fromEntries([['zeta', 1], ['alpha', 2], ['middle', 3]]);
}

export function runDuplicates() {
  return Object.fromEntries([['second', 1], ['first', 2], ['second', 3]]);
}

export function runMethodNameDuplicates() {
  return Object.fromEntries([['doesExist', 1], ['keys', 2], ['doesExist', 3]]);
}

export function runNumericKeys() {
  return Object.fromEntries([
    [1, 'one'],
    [2, 'two'],
  ]);
}

export function runSpecialValues() {
  return Object.fromEntries<string | number | boolean | undefined>([
    ['missing', undefined],
    ['zero', 0],
    ['flag', false],
    ['empty', ''],
  ]);
}

export function runRoundTrip(source: Record<string, number>) {
  return Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v * 10]));
}

export function runSpreadPairs(base: ReadonlyArray<readonly [string, number]>) {
  return Object.fromEntries([...base, ['extra', 4]]);
}

export function runConstTuple() {
  const entries = [
    ['first', 'a'],
    ['second', 'b'],
  ] as const;
  return Object.fromEntries(entries);
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  runSample,
  runEmpty,
  runInsertionOrder,
  runDuplicates,
  runMethodNameDuplicates,
  runNumericKeys,
  runSpecialValues,
  runRoundTrip,
  runSpreadPairs,
  runConstTuple,
} from './sample';

function _main() {
  const sample = runSample();
  const empty = runEmpty();
  const ordered = runInsertionOrder();
  const duplicates = runDuplicates();
  const methodNameDuplicates = runMethodNameDuplicates();
  const numeric = runNumericKeys();
  const special = runSpecialValues();
  const roundTrip = runRoundTrip({ first: 2, second: 5 });
  const spread = runSpreadPairs([['base', 1]]);
  const constTuple = runConstTuple();

  ht_return([
    ht_testResult(sample, ${JSON.stringify(expectedSample)}, 'ordinary entry pairs'),
    ht_testResult(Object.keys(sample), ${JSON.stringify(Object.keys(expectedSample))}, 'ordinary entry key order'),
    ht_testResult(JSON.stringify(empty), ${JSON.stringify(JSON.stringify(expectedEmpty))}, 'empty array'),
    ht_testResult(Object.keys(empty), [], 'empty array keys'),
    ht_testResult(ordered, ${JSON.stringify(expectedInsertion)}, 'insertion order values'),
    ht_testResult(Object.keys(ordered), ${JSON.stringify(Object.keys(expectedInsertion))}, 'insertion order keys'),
    ht_testResult(duplicates, ${JSON.stringify(expectedDuplicates)}, 'duplicate keys last-write-wins'),
    ht_testResult(Object.keys(duplicates), ${JSON.stringify(Object.keys(expectedDuplicates))}, 'duplicate keys order'),
    ht_testResult(methodNameDuplicates, ${JSON.stringify(expectedMethodNameDuplicates)}, 'AA method-name duplicate keys'),
    ht_testResult(Object.keys(methodNameDuplicates), ${JSON.stringify(Object.keys(expectedMethodNameDuplicates))}, 'AA method-name duplicate key order'),
    ht_testResult(numeric, ${JSON.stringify(expectedNumeric)}, 'coerced numeric keys'),
    ht_testResult(special['missing'], undefined, 'undefined value preserved'),
    ht_testResult(Object.keys(special), ${JSON.stringify(Object.keys(expectedSpecial))}, 'undefined value key exists'),
    ht_testResult(special['zero'], ${JSON.stringify(expectedSpecial['zero'])}, 'zero value preserved'),
    ht_testResult(special['flag'], ${JSON.stringify(expectedSpecial['flag'])}, 'false value preserved'),
    ht_testResult(special['empty'], ${JSON.stringify(expectedSpecial['empty'])}, 'empty string value preserved'),
    ht_testResult(roundTrip, ${JSON.stringify(expectedRoundTrip)}, 'Object.entries round-trip'),
    ht_testResult(spread, ${JSON.stringify(expectedSpread)}, 'spread pair array'),
    ht_testResult(constTuple, { first: 'a', second: 'b' }, 'readonly const tuple'),
  ]);
}
`
      ),
    ]);

    const sampleBrs = getBrsFile(suite.files, 'source/sample.brs');
    expect(sampleBrs).toContain('hs_object_from_entries(');
    expect(sampleBrs).not.toMatch(/\bObject\b/);
  });

  it('matches TypeScript for Map, Map.entries(), Set of pairs, and Set.entries()', async () => {
    const expectedMap = Object.fromEntries(new Map<string, number>([['beta', 2], ['alpha', 1]]));
    const expectedEmptyMap = Object.fromEntries(new Map<string, number>());
    const expectedMapEntries = Object.fromEntries(new Map<string, number>([['k2', 20], ['k1', 10]]).entries());
    const expectedSetPairs = Object.fromEntries(new Set<[string, number]>([['x', 7]]));
    const expectedSetEntries = Object.fromEntries(new Set<string>(['west', 'east']).entries());

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/iterables.ts',
        `export function runFromMap() {
  return Object.fromEntries(new Map<string, number>([['beta', 2], ['alpha', 1]]));
}

export function runFromEmptyMap() {
  return Object.fromEntries(new Map<string, number>());
}

export function runFromMapEntries() {
  const map = new Map<string, number>([['k2', 20], ['k1', 10]]);
  return Object.fromEntries(map.entries());
}

export function runFromSetPairs() {
  const pairs = new Set<[string, number]>([['x', 7]]);
  return Object.fromEntries(pairs);
}

export function runFromSetEntries() {
  const items = new Set<string>(['west', 'east']);
  return Object.fromEntries(items.entries());
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  runFromMap,
  runFromEmptyMap,
  runFromMapEntries,
  runFromSetPairs,
  runFromSetEntries,
} from './iterables';

function _main() {
  const fromMap = runFromMap();
  const fromEmptyMap = runFromEmptyMap();
  const fromMapEntries = runFromMapEntries();
  const fromSetPairs = runFromSetPairs();
  const fromSetEntries = runFromSetEntries();

  ht_return([
    ht_testResult(fromMap, ${JSON.stringify(expectedMap)}, 'Map input'),
    ht_testResult(Object.keys(fromMap), ${JSON.stringify(Object.keys(expectedMap))}, 'Map insertion order'),
    ht_testResult(JSON.stringify(fromEmptyMap), ${JSON.stringify(JSON.stringify(expectedEmptyMap))}, 'empty Map input'),
    ht_testResult(Object.keys(fromEmptyMap), [], 'empty Map keys'),
    ht_testResult(fromMapEntries, ${JSON.stringify(expectedMapEntries)}, 'Map.entries() iterator'),
    ht_testResult(fromSetPairs, ${JSON.stringify(expectedSetPairs)}, 'Set of pairs'),
    ht_testResult(fromSetEntries, ${JSON.stringify(expectedSetEntries)}, 'Set.entries() iterator'),
  ]);
}
`
      ),
    ]);

    const iterBrs = getBrsFile(suite.files, 'source/iterables.brs');
    expect(iterBrs).toContain('hs_object_from_entries(');
    expect(iterBrs).not.toMatch(/\bObject\b/);
  });

  it('works with opt-in async/await when entries are awaited', async () => {
    const tsAsync = async () => {
      const fetchEntries = async (): Promise<[string, number][]> => [['one', 1], ['two', 2]];
      const direct = Object.fromEntries(await fetchEntries());
      const pairs = await fetchEntries();
      const indirect = Object.fromEntries(pairs);
      return { direct, indirect };
    };
    const expected = await tsAsync();
    const promisesStub = fs.readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');

    const suite = await transpileAndRunBrs(
      [
        new HsTestFile('source/promises.ts', promisesStub),
        new HsTestFile(
          'source/asyncSample.ts',
          `import { HsPromise } from './promises';

async function fetchEntries(): Promise<[string, number][]> {
  return [['one', 1], ['two', 2]];
}

export async function runAsyncSample() {
  const direct = Object.fromEntries(await fetchEntries());
  const pairs = await fetchEntries();
  const indirect = Object.fromEntries(pairs);
  void HsPromise;
  return { direct, indirect };
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { runAsyncSample } from './asyncSample';

function _main() {
  const out: Partial<Awaited<ReturnType<typeof runAsyncSample>>> = {};
  runAsyncSample().then((value) => {
    out.direct = value.direct;
    out.indirect = value.indirect;
  });
  ht_asyncDrain();
  ht_return([
    ht_testResult(out.direct, ${JSON.stringify(expected.direct)}, 'awaited inline Object.fromEntries'),
    ht_testResult(out.indirect, ${JSON.stringify(expected.indirect)}, 'awaited variable Object.fromEntries'),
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

    const asyncBrs = getBrsFile(suite.files, 'source/asyncSample.brs');
    expect(asyncBrs).toContain('hs_object_from_entries(');
    expect(asyncBrs).not.toMatch(/\bObject\b/);
  });

  it('compiles cleanly with compilerOptions.lib ["es2020", "dom"] and emits no unresolved Object reference', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsc-object-from-entries-'));
    try {
      const srcDir = path.join(tempDir, 'src');
      const outDir = path.join(tempDir, 'out');
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(
        path.join(tempDir, 'tsconfig.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'es2020',
              module: 'CommonJS',
              lib: ['es2020', 'dom'],
              strict: true,
              rootDir: 'src',
              outDir: 'dist',
            },
            include: ['src/**/*.ts'],
          },
          null,
          2
        )
      );
      fs.writeFileSync(
        path.join(srcDir, 'sample.ts'),
        `export function runSample() { return Object.fromEntries([['one', 1], ['two', 2]]); }\n`
      );

      const builder = new ProgramBuilder();
      await builder.run({
        cwd: tempDir,
        rootDir: 'src',
        outDir,
        tsConfig: 'tsconfig.json',
      });

      const diagnostics = builder.program.getDiagnostics();
      expect(diagnostics).toEqual([]);

      const emittedPath = path.join(outDir, 'sample.brs');
      expect(fs.existsSync(emittedPath)).toBe(true);
      const emittedBrs = fs.readFileSync(emittedPath, 'utf8');
      expect(emittedBrs).toContain('hs_object_from_entries(');
      expect(emittedBrs).not.toMatch(/\bObject\b/);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('throws TypeError at runtime when dynamic any inputs violate the pair contract', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function callDynamic(input: any): string {
  try {
    Object.fromEntries(input);
    return 'ok';
  } catch (e: any) {
    return 'threw';
  }
}

function _main() {
  ht_return([
    ht_testResult(callDynamic(undefined), 'threw', 'undefined throws'),
    ht_testResult(callDynamic(123), 'threw', 'number throws'),
    ht_testResult(callDynamic('ab'), 'threw', 'string throws'),
    ht_testResult(callDynamic({ a: 1 }), 'threw', 'plain object throws'),
    ht_testResult(callDynamic([1]), 'threw', 'primitive element throws'),
    ht_testResult(callDynamic([['onlyKey']]), 'threw', 'short pair throws'),
    ht_testResult(callDynamic([{ '0': 'a', '1': 1 }]), 'threw', 'object entry throws'),
    ht_testResult(callDynamic([['good', 1]]), 'ok', 'valid dynamic pair succeeds'),
  ]);
}
`
      ),
    ]);
  });

  describe('diagnoses unsupported shapes explicitly without emitting Object.fromEntries', () => {
    it('diagnoses wrong arity and spread call arguments', async () => {
      const source = `// hs:no-module
function _main() {
  const args: any = [[['a', 1]]];
  const zero = (Object as any).fromEntries();
  const spread = (Object as any).fromEntries(...args);
  const extra = (Object as any).fromEntries([['a', 1]], [['b', 2]]);
  ht_return([ht_testResult([zero, spread, extra].length, 3)]);
}
`;
      const { diagnostics, brs } = await transpileForInspection(source);
      const hs1161 = diagnostics.filter((d) => d.code === HsDiagnosticCode.ObjectFromEntriesUnsupportedShape);
      expect(hs1161.map((d) => d.message)).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/expects exactly 1 entries argument, got 0/),
          expect.stringMatching(/does not support spread or placeholder arguments/),
          expect.stringMatching(/expects exactly 1 entries argument, got 2/),
        ])
      );
      expect(brs).not.toContain('Object.fromEntries');
    });

    it('diagnoses non-iterable literals and primitive inputs', async () => {
      const source = `// hs:no-module
function _main() {
  const s: string = 'ab';
  const n: number = 42;
  const plain = { a: 1 };
  const a = Object.fromEntries('ab' as any);
  const b = Object.fromEntries(123 as any);
  const c = Object.fromEntries(undefined as any);
  const d = Object.fromEntries({ a: 1 } as any);
  const e = Object.fromEntries(s as any);
  const f = Object.fromEntries(n as any);
  const g = Object.fromEntries(plain as any);
  ht_return([ht_testResult([a, b, c, d, e, f, g].length, 7)]);
}
`;
      const { diagnostics, brs } = await transpileForInspection(source);
      const hs1161 = diagnostics.filter((d) => d.code === HsDiagnosticCode.ObjectFromEntriesUnsupportedShape);
      expect(hs1161.length).toBe(7);
      expect(hs1161.map((d) => d.message)).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/does not support string inputs/),
          expect.stringMatching(/primitive or nullish literal/),
          expect.stringMatching(/plain object literals/),
          expect.stringMatching(/primitive type "string"/),
          expect.stringMatching(/primitive type "number"/),
          expect.stringMatching(/does not support input type/),
        ])
      );
      expect(brs).not.toContain('Object.fromEntries');
    });

    it('diagnoses object entries, incomplete pair literals, sparse holes, and non-pair element types', async () => {
      const source = `// hs:no-module
function _main() {
  const objEntries: Array<{ 0: string; 1: number }> = [{ 0: 'a', 1: 1 }];
  const flatStrings: string[] = ['a', 'b'];
  const shortTuples: [string][] = [['only']];
  const a = Object.fromEntries([{ 0: 'a', 1: 1 }] as any);
  const b = Object.fromEntries([['onlyKey']] as any);
  const c = Object.fromEntries([, ['a', 1]] as any);
  const d = Object.fromEntries(objEntries as any);
  const e = Object.fromEntries(flatStrings as any);
  const f = Object.fromEntries(shortTuples as any);
  ht_return([ht_testResult([a, b, c, d, e, f].length, 6)]);
}
`;
      const { diagnostics, brs } = await transpileForInspection(source);
      const hs1161 = diagnostics.filter((d) => d.code === HsDiagnosticCode.ObjectFromEntriesUnsupportedShape);
      expect(hs1161.length).toBe(6);
      expect(hs1161.map((d) => d.message)).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/requires \[key, value\] array pairs, not object or primitive/),
          expect.stringMatching(/requires each entry literal to be a \[key, value\] pair/),
          expect.stringMatching(/does not support sparse array holes/),
          expect.stringMatching(/requires \[key, value\] array pairs, not entry type/),
          expect.stringMatching(/requires \[key, value\] pairs, not "\[string\]"/),
        ])
      );
      expect(brs).not.toContain('Object.fromEntries');
    });

    it('diagnoses symbol keys, custom iterables, and Array.prototype.entries()', async () => {
      const source = `// hs:no-module
function checkUnsupported(
  symPairs: [symbol, number][],
  symMap: Map<symbol, number>,
  customIter: Iterable<[string, number]>,
  arr: string[]
) {
  const a = Object.fromEntries([[Symbol('k'), 1]]);
  const b = Object.fromEntries(symPairs);
  const c = Object.fromEntries(symMap);
  const d = Object.fromEntries(customIter);
  const e = Object.fromEntries(arr.entries());
  const f = Object.fromEntries({
    [Symbol.iterator]() {
      return {
        next() {
          return { done: true, value: undefined };
        },
      };
    },
  } as Iterable<[string, number]>);
  return [a, b, c, d, e, f];
}

function _main() {
  ht_return([ht_testResult(typeof checkUnsupported, 'function')]);
}
`;
      const { diagnostics, brs } = await transpileForInspection(source);
      const hs1161 = diagnostics.filter((d) => d.code === HsDiagnosticCode.ObjectFromEntriesUnsupportedShape);
      expect(hs1161.length).toBe(6);
      expect(hs1161.map((d) => d.message)).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/symbol keys/),
          expect.stringMatching(/does not support input type "Iterable<\[string, number\]>"/),
          expect.stringMatching(/Array\.prototype\.entries\(\)/),
          expect.stringMatching(/custom \[Symbol\.iterator\]/),
        ])
      );
      expect(brs).not.toContain('Object.fromEntries');
    });

    it('diagnoses Object.fromEntries referenced as a function value', async () => {
      await transpileAndExpectBrsErrors(
        [
          new HsTestFile(
            'source/main.ts',
            `// hs:no-module
function _main() {
  const fromEntriesFn = Object.fromEntries;
  fromEntriesFn([['a', 1]]);
}
`
          ),
        ],
        /NativeStaticFunctionReferenceNotSupported.*Object\.fromEntries/
      );
    });
  });
});
