import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs as transpileAndRunBrsBase } from '../../test-utils/test-utils';

const CASE_PRESERVING_CONFIG = {
  transpileOptions: { preserveObjectKeyCase: true }
} as Partial<HsConfig>;

async function transpileAndRunBrs(files: HsTestFile[]) {
  return transpileAndRunBrsBase(files, undefined, true, undefined, false, CASE_PRESERVING_CONFIG);
}

async function transpile(source: string): Promise<string> {
  const builder = new ProgramBuilder();
  try {
    const file = new HsTestFile('source/main.ts', source);
    await builder.runTestFiles([file], false, CASE_PRESERVING_CONFIG);
    return file.hsFile.transpiledCode;
  } finally {
    builder.program?.cleanup();
  }
}

describe('case-preserving compound assignment semantics', () => {
  it('captures a call receiver once, reads through dot, and groups the RHS', async () => {
    const brs = await transpile(`// hs:no-module
interface Counter { hitCount: number; }
function getCounter(counter: Counter): Counter { return counter; }
function _main() {
  const counter: Counter = { hitCount: 2 };
  const a = 2;
  const b = 3;
  getCounter(counter).hitCount *= a + b;
}
`);
    const receiver = brs.match(/(hs_tmp_\d+) = getCounter\(counter\)/)?.[1];
    expect(receiver, brs).toBeTruthy();
    expect(brs.match(/= getCounter\(counter\)/g), brs).toHaveLength(1);
    const oldValue = brs.match(new RegExp(`(hs_tmp_\\d+) = ${receiver}\\.hitCount`))?.[1];
    expect(oldValue, brs).toBeTruthy();
    expect(brs).toContain(`${receiver}["hitCount"] = ${oldValue} * (a + b)`);
    expect(brs).not.toContain(`${receiver}["hitCount"] = ${receiver}["hitCount"]`);
  });

  it('preserves arithmetic, shift, and bitwise operand grouping at runtime', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Values {
  addValue: number; subtractValue: number; multiplyValue: number; divideValue: number;
  remainderValue: number; powerValue: number; leftValue: number; rightValue: number;
  unsignedValue: number; andValue: number; orValue: number; xorValue: number;
}
function _main() {
  const values: Values = {
    addValue: 10, subtractValue: 10, multiplyValue: 2, divideValue: 20,
    remainderValue: 20, powerValue: 2, leftValue: 1, rightValue: 64,
    unsignedValue: -1, andValue: 7, orValue: 4, xorValue: 7
  };
  const a = 2;
  const b = 3;
  values.addValue += a + b;
  values.subtractValue -= a + b;
  values.multiplyValue *= a + b;
  values.divideValue /= a + b;
  values.remainderValue %= a + b;
  values.powerValue **= a + b;
  values.leftValue <<= a + 1;
  values.rightValue >>= a + 1;
  values.unsignedValue >>>= a - 2;
  values.andValue &= a + 1;
  values.orValue |= a - 1;
  values.xorValue ^= a + 1;
  ht_return([
    ht_testResult(values.addValue, 15, 'add'),
    ht_testResult(values.subtractValue, 5, 'subtract'),
    ht_testResult(values.multiplyValue, 10, 'multiply'),
    ht_testResult(values.divideValue, 4, 'divide'),
    ht_testResult(values.remainderValue, 0, 'remainder'),
    ht_testResult(values.powerValue, 32, 'power'),
    ht_testResult(values.leftValue, 8, 'left shift'),
    ht_testResult(values.rightValue, 8, 'right shift'),
    ht_testResult(values.unsignedValue > 2147483647, true, 'unsigned shift'),
    ht_testResult(values.andValue, 3, 'bit and'),
    ht_testResult(values.orValue, 5, 'bit or'),
    ht_testResult(values.xorValue, 4, 'bit xor')
  ]);
}
`)]);
  });

  it('evaluates a call receiver once and reads the old value before RHS mutations', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Counter { hitCount: number; }
interface Context { calls: number; current: Counter; original: Counter; replacement: Counter; }
function getCounter(context: Context): Counter {
  context.calls += 1;
  return context.current;
}
function replaceCounter(context: Context): number {
  context.original.hitCount = 100;
  context.current = context.replacement;
  return 2;
}
function _main() {
  const original: Counter = { hitCount: 10 };
  const replacement: Counter = { hitCount: 99 };
  const context: Context = { calls: 0, current: original, original, replacement };
  getCounter(context).hitCount += replaceCounter(context);
  ht_return([
    ht_testResult(context.calls, 1, 'receiver evaluated once'),
    ht_testResult(original.hitCount, 12, 'write uses original reference and pre-RHS value'),
    ht_testResult(context.current.hitCount, 99, 'replacement is not written')
  ]);
}
`)]);
  });

  it('evaluates nested indexed receivers in order exactly once', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Counter { hitCount: number; }
interface Context { trace: string; rows: Counter[]; }
function getRows(context: Context): Counter[] {
  context.trace += 'receiver;';
  return context.rows;
}
function nextIndex(context: Context): number {
  context.trace += 'index;';
  return 0;
}
function rightValue(context: Context): number {
  context.trace += 'rhs;';
  context.rows[0].hitCount = 100;
  return 2;
}
function _main() {
  const context: Context = { trace: '', rows: [{ hitCount: 10 }] };
  getRows(context)[nextIndex(context)].hitCount += rightValue(context);
  ht_return([
    ht_testResult(context.trace, 'receiver;index;rhs;', 'evaluation order and count'),
    ht_testResult(context.rows[0].hitCount, 12, 'reads before RHS mutation')
  ]);
}
`)]);
  });

  it('preserves logical short-circuiting and evaluates each receiver only once', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Counter { hitCount?: number; }
interface Context { receivers: number; calls: number; rows: Counter[]; }
function getCounter(context: Context, index: number): Counter {
  context.receivers += 1;
  return context.rows[index];
}
function nextValue(context: Context): number {
  context.calls += 1;
  return 9;
}
function _main() {
  const context: Context = {
    receivers: 0, calls: 0,
    rows: [{ hitCount: 0 }, { hitCount: 3 }, { hitCount: 4 }, { hitCount: 0 }, {}, { hitCount: 0 }]
  };
  getCounter(context, 0).hitCount ||= nextValue(context);
  getCounter(context, 1).hitCount ||= nextValue(context);
  getCounter(context, 2).hitCount &&= nextValue(context);
  getCounter(context, 3).hitCount &&= nextValue(context);
  getCounter(context, 4).hitCount ??= nextValue(context);
  getCounter(context, 5).hitCount ??= nextValue(context);
  ht_return([
    ht_testResult(context.receivers, 6, 'every receiver evaluated once'),
    ht_testResult(context.calls, 3, 'only taken RHS evaluated'),
    ht_testResult(context.rows[0].hitCount, 9, 'or empty'),
    ht_testResult(context.rows[1].hitCount, 3, 'or populated'),
    ht_testResult(context.rows[2].hitCount, 9, 'and populated'),
    ht_testResult(context.rows[3].hitCount, 0, 'and empty'),
    ht_testResult(context.rows[4].hitCount, 9, 'nullish empty'),
    ht_testResult(context.rows[5].hitCount, 0, 'nullish falsy')
  ]);
}
`)]);
  });

  it('preserves roLongInteger storage while lowering compound writes', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/sg-api.ts', `export type roLongInteger = number & { __brand: 'roLongInteger' };`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { roLongInteger } from './sg-api';
interface Counter { hitCount: roLongInteger; }
function _main() {
  const counter: Counter = { hitCount: 2147483647 as roLongInteger };
  // @ts-expect-error TypeScript arithmetic drops the brand; the compiler restores long storage.
  counter.hitCount += 2;
  // @ts-expect-error TypeScript arithmetic drops the brand; the compiler restores long storage.
  counter.hitCount *= 1 + 1;
  ht_return([
    ht_testResult(counter.hitCount, 4294967298 as roLongInteger, 'long arithmetic'),
    ht_testResult(Object.keys(counter).includes('hitCount'), true, 'key has no numeric suffix')
  ]);
}
`)
    ]);
    const brs = result.files.find(file => file.path.endsWith('main.brs')).contents;
    expect(brs).toMatch(/hs_tmp_\d+\["hitCount"\] = hs_makeLong\(hs_tmp_\d+ \+ \(2\)\)/);
    expect(brs).toMatch(/hs_tmp_\d+\["hitCount"\] = hs_makeLong\(hs_tmp_\d+ \* \(1 \+ 1\)\)/);
  });

  it('runs compound writes in a for update at the correct frequency', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Counter { hitCount: number; }
function _main() {
  const counter: Counter = { hitCount: 0 };
  let visits = 0;
  for (counter.hitCount = 0; counter.hitCount < 6; counter.hitCount += 2) {
    visits += 1;
  }
  ht_return([
    ht_testResult(counter.hitCount, 6, 'all update statements execute each iteration'),
    ht_testResult(visits, 3, 'loop visits')
  ]);
}
`)]);
  });

  it('preserves wrapped assignment targets and does not prefix statement expansions with assignments', async () => {
    const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
interface Counter { hitCount: number; }
interface Context { calls: number; counter: Counter; }
function getCounter(context: Context): Counter {
  context.calls += 1;
  return context.counter;
}
function _main() {
  const counter: Counter = { hitCount: 2 };
  const context: Context = { calls: 0, counter };
  (counter.hitCount as number) += 1;
  counter.hitCount! += 1;
  (getCounter(context).hitCount += 1) as number;
  (getCounter(context).hitCount = 10) as number;
  (getCounter(context).hitCount as number) *= 1 + 1;
  ht_return([
    ht_testResult(counter.hitCount, 20, 'wrapped writes work'),
    ht_testResult(context.calls, 3, 'wrapped receivers evaluated once'),
    ht_testResult(Object.keys(counter).includes('hitCount'), true, 'wrapped writes preserve spelling')
  ]);
}
`)]);
    const brs = result.files.find(file => file.path.endsWith('main.brs')).contents;
    expect(brs).not.toMatch(/hs_tmp_\d+ = hs_tmp_\d+ =/);
    expect(brs).not.toMatch(/\.hitCount\s*(?:[+*]?=)/);
  });
});
