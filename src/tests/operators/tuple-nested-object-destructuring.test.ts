import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('tuple nested object destructuring', () => {
  it('evaluates the ticket example identically in TypeScript and BrightScript', async () => {
    function tsExample() {
      const [count, { reload }] = [2, { reload: 3 }] as const;
      return count + reload;
    }
    const expected = tsExample();
    expect(expected).toBe(5);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/example.ts',
        `export function example() {
  const [count, { reload }] = [2, { reload: 3 }] as const;
  return count + reload;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { example } from './example';

function _main() {
  ht_return([
    ht_testResult(example(), ${expected})
  ]);
}
`
      ),
    ]);

    const exampleBrs = getBrsFile(suite.files, 'source/example.brs');
    expect(exampleBrs).toMatch(/hs_tmp_\d+\s*=\s*hs_ensure_array\(/);
    expect(exampleBrs).toMatch(/hs_tmp_\d+\s*=\s*hs_ensure_aa\(hs_tmp_\d+\[1\]\)/);
  });

  it('supports callable members, aliasing, and omitting tuple positions while evaluating the initializer once', async () => {
    function runTs() {
      let initCalls = 0;

      function createResource(initial: number): [
        () => number,
        { refetch: () => number; add: (delta: number) => number; label: string }
      ] {
        initCalls += 1;
        let current = initial;
        return [
          () => current,
          {
            refetch: () => {
              current += 2;
              return current;
            },
            add: (delta: number) => {
              current += delta;
              return current;
            },
            label: 'ok',
          },
        ];
      }

      const [read, { refetch, add: bump, label: tag }] = createResource(10);
      const before = read();
      const afterRefetch = refetch();
      const afterBump = bump(5);
      const callsAfterFirst = initCalls;

      // Omit leading tuple position and alias callable member
      const [, { refetch: reloadOnly }] = createResource(20);
      const omittedResult = reloadOnly();
      const callsAfterSecond = initCalls;

      // Omit middle tuple position
      const [head, , { refetch: thirdReload }] = ['lead', 99, { refetch: () => 42 }] as const;
      const middleOmitted = `${head}:${thirdReload()}`;

      // Keep simple array bindings and direct object property access working
      const [simpleA, simpleB] = [4, 6] as const;
      const direct = { value: simpleA + simpleB };

      return {
        before,
        afterRefetch,
        afterBump,
        tag,
        callsAfterFirst,
        omittedResult,
        callsAfterSecond,
        middleOmitted,
        directValue: direct.value,
      };
    }

    const expected = runTs();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/resource.ts',
        `export const refetch = 'outer-refetch';

let initCalls = 0;

function createResource(initial: number): [
  () => number,
  { refetch: () => number; add: (delta: number) => number; label: string }
] {
  initCalls = initCalls + 1;
  let current = initial;
  return [
    () => current,
    {
      refetch: () => {
        current = current + 2;
        return current;
      },
      add: (delta: number) => {
        current = current + delta;
        return current;
      },
      label: 'ok'
    }
  ];
}

export function runResourceChecks() {
  const [read, { refetch, add: bump, label: tag }] = createResource(10);
  const before = read();
  const afterRefetch = refetch();
  const afterBump = bump(5);
  const callsAfterFirst = initCalls;

  const [, { refetch: reloadOnly }] = createResource(20);
  const omittedResult = reloadOnly();
  const callsAfterSecond = initCalls;

  const [head, , { refetch: thirdReload }] = ['lead', 99, { refetch: () => 42 }] as const;
  const middleOmitted = head + ':' + thirdReload().toString();

  const [simpleA, simpleB] = [4, 6] as const;
  const direct = { value: simpleA + simpleB };

  return {
    before,
    afterRefetch,
    afterBump,
    tag,
    callsAfterFirst,
    omittedResult,
    callsAfterSecond,
    middleOmitted,
    directValue: direct.value
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runResourceChecks } from './resource';

function _main() {
  const res = runResourceChecks();
  ht_return([
    ht_testResult(res.before, ${expected.before}),
    ht_testResult(res.afterRefetch, ${expected.afterRefetch}),
    ht_testResult(res.afterBump, ${expected.afterBump}),
    ht_testResult(res.tag, '${expected.tag}'),
    ht_testResult(res.callsAfterFirst, ${expected.callsAfterFirst}),
    ht_testResult(res.omittedResult, ${expected.omittedResult}),
    ht_testResult(res.callsAfterSecond, ${expected.callsAfterSecond}),
    ht_testResult(res.middleOmitted, '${expected.middleOmitted}'),
    ht_testResult(res.directValue, ${expected.directValue})
  ]);
}
`
      ),
    ]);

    const resourceBrs = getBrsFile(suite.files, 'source/resource.brs');
    // Ensure aliased destructuring reads the source key name, never a module accessor
    expect(resourceBrs).toMatch(/reloadOnly\s*=\s*hs_tmp_\d+\.refetch/);
    expect(resourceBrs).not.toMatch(/__hs_m_resource\(\)\.refetch/);
  });

  it('handles defaults and closure capture on nested object members in a local tuple', async () => {
    function runTs() {
      const tupleWithMissing: [number, { reload?: number }] = [2, {}];
      const [count, { reload = 8 }] = tupleWithMissing;

      const shortTuple: [number, { step?: number }?] = [5];
      const [base, { step = 4 } = { step: 7 }] = shortTuple;

      let reads = 0;
      const makeGetter = () => {
        const [n, { factor: mult }] = [3, { factor: 6 }] as const;
        return () => {
          reads += 1;
          return n * mult + reads;
        };
      };
      const getter = makeGetter();

      let [, { mutable }] = [0, { mutable: 10 }];
      const bumpMutable = () => {
        mutable += 3;
        return mutable;
      };

      const refetch = 99;
      const nestedAlias = () => {
        const [lhs, { refetch: rhs }] = [4, { refetch: 5 }] as const;
        return lhs + rhs;
      };

      const [, { next, step: reservedStep }] = [0, { next: 2, step: 9 }] as const;

      return {
        defaultMember: count + reload,
        defaultObject: base + step,
        capturedFirst: getter(),
        capturedSecond: getter(),
        bumpedMutable: bumpMutable(),
        nestedAliasResult: nestedAlias(),
        outerRefetch: refetch,
        reservedTotal: next + reservedStep,
      };
    }

    const expected = runTs();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const tupleWithMissing: [number, { reload?: number }] = [2, {}];
  const [count, { reload = 8 }] = tupleWithMissing;

  const shortTuple: [number, { step?: number }?] = [5];
  const [base, { step = 4 } = { step: 7 }] = shortTuple;

  let reads = 0;
  const makeGetter = () => {
    const [n, { factor: mult }] = [3, { factor: 6 }] as const;
    return () => {
      reads = reads + 1;
      return n * mult + reads;
    };
  };
  const getter = makeGetter();

  let [, { mutable }] = [0, { mutable: 10 }];
  const bumpMutable = () => {
    mutable = mutable + 3;
    return mutable;
  };

  const refetch = 99;
  const nestedAlias = () => {
    const [lhs, { refetch: rhs }] = [4, { refetch: 5 }] as const;
    return lhs + rhs;
  };

  const [, { next, step: reservedStep }] = [0, { next: 2, step: 9 }] as const;

  ht_return([
    ht_testResult(count + reload, ${expected.defaultMember}),
    ht_testResult(base + step, ${expected.defaultObject}),
    ht_testResult(getter(), ${expected.capturedFirst}),
    ht_testResult(getter(), ${expected.capturedSecond}),
    ht_testResult(bumpMutable(), ${expected.bumpedMutable}),
    ht_testResult(nestedAlias(), ${expected.nestedAliasResult}),
    ht_testResult(refetch, ${expected.outerRefetch}),
    ht_testResult(next + reservedStep, ${expected.reservedTotal})
  ]);
}
`
      ),
    ]);
  });

  it('keeps HS-1040 for non-local and for-of tuple declarations containing an object pattern', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/moduleTuple.ts',
          `const [count, { reload }] = [2, { reload: 3 }] as const;
export function total() {
  return count + reload;
}
`
        ),
      ],
      /Object destructuring is not supported in this context/
    );

    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/forOfTuple.ts',
          `export function sum(items: Array<[number, { reload: number }]>) {
  let acc = 0;
  for (const [count, { reload }] of items) {
    acc = acc + count + reload;
  }
  return acc;
}
`
        ),
      ],
      /Object destructuring is not supported in this context/
    );
  });
});
