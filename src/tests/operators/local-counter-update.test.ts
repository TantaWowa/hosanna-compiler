import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

function takeTs(): number[] {
  let count = 0;
  const first = count++;
  const last = ++count;
  return [first, last, count];
}

function takeDecrementTs(): number[] {
  let count = 2;
  const first = count--;
  const last = --count;
  return [first, last, count];
}

function runExpressionContextsTs() {
  let count = 10;
  const arr = [count, count++, ++count, count--, --count, count];

  let condCount = 0;
  const no: boolean = false;
  const yes: boolean = true;
  const definedVal: number | undefined = 7;
  const missingVal: number | undefined = undefined;
  const skippedAnd = no && condCount++ > 0;
  const takenAnd = yes && condCount++ === 0;
  const skippedOr = yes || condCount++ > 0;
  const skippedTernary = no ? condCount++ : 99;
  const takenTernary = yes ? condCount++ : 99;
  const skippedNullish = definedVal ?? condCount++;
  const takenNullish = missingVal ?? condCount++;

  let down = 3;
  const whileSteps: number[] = [];
  while (down-- > 0) {
    whileSteps.push(down);
  }

  let nonLiftedCount = 0;
  const definedNonLifted: number | undefined = 5;
  const missingNonLifted: number | undefined = undefined;
  const nonLifted = [
    no ? nonLiftedCount++ : 99,
    yes ? ++nonLiftedCount : 99,
    definedNonLifted ?? nonLiftedCount++,
    missingNonLifted ?? ++nonLiftedCount,
    nonLiftedCount,
  ];

  const flag = true;
  let liftedInitCount = flag ? 10 : 20;
  liftedInitCount += flag ? 2 : 5;
  const liftedInitFirst = liftedInitCount++;

  let argCount = 5;
  const combine = (a: number, b: number, c: number) => `${a},${b},${c}`;
  const callRes = combine(argCount++, ++argCount, argCount--);

  return {
    arr: arr.join(','),
    condSummary: `${skippedAnd},${takenAnd},${skippedOr},${skippedTernary},${takenTernary},${skippedNullish},${takenNullish},${condCount}`,
    nonLifted: nonLifted.join(','),
    liftedInit: `${liftedInitFirst},${liftedInitCount}`,
    whileSteps: `${whileSteps.join(',')}|${down}`,
    callRes: `${callRes}|${argCount}`,
  };
}

function runCallbacksAndArrowsTs() {
  const invokeTwice = <T>(cb: () => T): [T, T] => [cb(), cb()];
  const invokeThree = <T>(cb: () => T): [T, T, T] => [cb(), cb(), cb()];

  const localInCallback = invokeTwice(() => {
    let local = 0;
    const a = local++;
    const b = ++local;
    const c = local--;
    const d = --local;
    return `${a},${b},${c},${d},${local}`;
  });

  let capturedInc = 0;
  const capturedIncResults = invokeThree(() => capturedInc++);

  let capturedDec = 3;
  const capturedDecResults = invokeThree(() => --capturedDec);

  const paramPost = (x: number) => x++;
  const paramPre = (x: number) => ++x;
  const paramPostDec = (x: number) => x--;
  const paramPreDec = (x: number) => --x;

  const obj = { id: 0 };
  const objArrowPost = () => obj.id++;
  const objArrowPre = () => ++obj.id;

  const mapParamPost = [10, 20, 30].map((x) => x++);
  const mapLocal = [1, 2].map((x) => {
    let c = x;
    return `${c++}:${++c}:${c}`;
  });
  let mapOuter = 0;
  const mapCaptured = [10, 20, 30].map((x) => x + mapOuter++);

  return {
    localInCallback: localInCallback.join('|'),
    capturedInc: `${capturedIncResults.join(',')}|${capturedInc}`,
    capturedDec: `${capturedDecResults.join(',')}|${capturedDec}`,
    paramArrow: `${paramPost(5)},${paramPre(5)},${paramPostDec(5)},${paramPreDec(5)}`,
    objArrow: `${objArrowPost()},${objArrowPost()},${objArrowPre()},${obj.id}`,
    mapSummary: `${mapParamPost.join(',')}|${mapLocal.join(',')}|${mapCaptured.join(',')}|${mapOuter}`,
  };
}

describe('Local increment and decrement results in expressions', () => {
  it('matches TypeScript for take() increment and corresponding decrement forms', async () => {
    const tsInc = takeTs();
    const tsDec = takeDecrementTs();
    expect(tsInc).toEqual([0, 2, 2]);
    expect(tsDec).toEqual([2, 0, 0]);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/counters.ts',
        `export function take() {
  let count = 0;
  const first = count++;
  const last = ++count;
  return [first, last, count];
}

export function takeDecrement() {
  let count = 2;
  const first = count--;
  const last = --count;
  return [first, last, count];
}

export function standaloneOnly() {
  let n = 0;
  n++;
  ++n;
  n--;
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    sum = sum + i;
  }
  return [n, sum];
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { take, takeDecrement, standaloneOnly } from './counters';

function _main() {
  const inc = take();
  const dec = takeDecrement();
  const standalone = standaloneOnly();
  ht_return([
    ht_testResult(inc.join(','), '${tsInc.join(',')}', 'take() returns [0, 2, 2]'),
    ht_testResult(dec.join(','), '${tsDec.join(',')}', 'takeDecrement() returns [2, 0, 0]'),
    ht_testResult(standalone.join(','), '1,3', 'standalone increment and decrement remain intact'),
  ]);
}
`
      ),
    ]);

    const brs = getBrsFile(suite.files, 'source/counters.brs');
    // Standalone-only counters stay unboxed with direct assignment
    expect(brs).toContain('n = n + 1');
    expect(brs).toContain('n = n - 1');
    expect(brs).not.toContain('n = { v:');
    expect(brs).not.toContain('i = { v:');
  });

  it('matches TypeScript across array, call, short-circuit, and loop expression contexts', async () => {
    const tsExpected = runExpressionContextsTs();
    expect(tsExpected).toEqual({
      arr: '10,10,12,12,10,10',
      condSummary: 'false,true,true,99,1,7,2,3',
      nonLifted: '99,1,5,2,2',
      liftedInit: '12,13',
      whileSteps: '2,1,0|-1',
      callRes: '5,7,7|6',
    });

    await transpileAndRunBrs([
      new HsTestFile(
        'source/exprContexts.ts',
        `function combine(a: number, b: number, c: number) {
  return a + ',' + b + ',' + c;
}

export function runExpressionContexts() {
  let count = 10;
  const arr = [count, count++, ++count, count--, --count, count];

  let condCount = 0;
  const skippedAnd = false && condCount++ > 0;
  const takenAnd = true && condCount++ === 0;
  const skippedOr = true || condCount++ > 0;
  const skippedTernary = false ? condCount++ : 99;
  const takenTernary = true ? condCount++ : 99;
  const definedVal: number | undefined = 7;
  const missingVal: number | undefined = undefined;
  const skippedNullish = definedVal ?? condCount++;
  const takenNullish = missingVal ?? condCount++;

  let down = 3;
  const whileSteps: number[] = [];
  while (down-- > 0) {
    whileSteps.push(down);
  }

  let nonLiftedCount = 0;
  const definedNonLifted: number | undefined = 5;
  const missingNonLifted: number | undefined = undefined;
  const nonLifted = [
    false ? nonLiftedCount++ : 99,
    true ? ++nonLiftedCount : 99,
    definedNonLifted ?? nonLiftedCount++,
    missingNonLifted ?? ++nonLiftedCount,
    nonLiftedCount,
  ];

  const flag = true;
  let liftedInitCount = flag ? 10 : 20;
  liftedInitCount += flag ? 2 : 5;
  const liftedInitFirst = liftedInitCount++;

  let argCount = 5;
  const callRes = combine(argCount++, ++argCount, argCount--);

  return {
    arr: arr.join(','),
    condSummary: skippedAnd + ',' + takenAnd + ',' + skippedOr + ',' + skippedTernary + ',' + takenTernary + ',' + skippedNullish + ',' + takenNullish + ',' + condCount,
    nonLifted: nonLifted.join(','),
    liftedInit: liftedInitFirst + ',' + liftedInitCount,
    whileSteps: whileSteps.join(',') + '|' + down,
    callRes: callRes + '|' + argCount,
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runExpressionContexts } from './exprContexts';

function _main() {
  const res = runExpressionContexts();
  ht_return([
    ht_testResult(res.arr, '${tsExpected.arr}', 'left-to-right array evaluation order'),
    ht_testResult(res.condSummary, '${tsExpected.condSummary}', 'short-circuiting only updates taken branches'),
    ht_testResult(res.nonLifted, '${tsExpected.nonLifted}', 'non-lifted ternary and nullish IIFE short-circuiting updates taken branches once'),
    ht_testResult(res.liftedInit, '${tsExpected.liftedInit}', 'boxed local initialized and compound-assigned from ternary'),
    ht_testResult(res.whileSteps, '${tsExpected.whileSteps}', 'while condition decrements once per check'),
    ht_testResult(res.callRes, '${tsExpected.callRes}', 'call argument updates preserve order and final value'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for counters inside callbacks called more than once and concise arrows', async () => {
    const tsExpected = runCallbacksAndArrowsTs();
    expect(tsExpected).toEqual({
      localInCallback: '0,2,2,0,0|0,2,2,0,0',
      capturedInc: '0,1,2|3',
      capturedDec: '2,1,0|0',
      paramArrow: '5,6,5,4',
      objArrow: '0,1,3,3',
      mapSummary: '10,20,30|1:3:3,2:4:4|10,21,32|3',
    });

    await transpileAndRunBrs([
      new HsTestFile(
        'source/callbacks.ts',
        `function invokeTwice(cb: () => string): string[] {
  return [cb(), cb()];
}

function invokeThree(cb: () => number): number[] {
  return [cb(), cb(), cb()];
}

class CounterBox {
  n = 0;

  run(start: number) {
    const a = start++;
    let local = start;
    const b = ++local;
    const nextField = () => this.n++;
    return a + ',' + b + ',' + local + ',' + nextField() + ',' + nextField() + ',' + this.n;
  }
}

export function runCallbacksAndArrows() {
  const localInCallback = invokeTwice(() => {
    let local = 0;
    const a = local++;
    const b = ++local;
    const c = local--;
    const d = --local;
    return a + ',' + b + ',' + c + ',' + d + ',' + local;
  });

  let capturedInc = 0;
  const capturedIncResults = invokeThree(() => capturedInc++);

  let capturedDec = 3;
  const capturedDecResults = invokeThree(() => --capturedDec);

  const paramPost = (x: number) => x++;
  const paramPre = (x: number) => ++x;
  const paramPostDec = (x: number) => x--;
  const paramPreDec = (x: number) => --x;

  const obj = { id: 0 };
  const objArrowPost = () => obj.id++;
  const objArrowPre = () => ++obj.id;

  const mapParamPost = [10, 20, 30].map((x) => x++);
  const mapLocal = [1, 2].map((x) => {
    let c = x;
    return c++ + ':' + ++c + ':' + c;
  });
  let mapOuter = 0;
  const mapCaptured = [10, 20, 30].map((x) => x + mapOuter++);

  const counter = new CounterBox();

  return {
    localInCallback: localInCallback.join('|'),
    capturedInc: capturedIncResults.join(',') + '|' + capturedInc,
    capturedDec: capturedDecResults.join(',') + '|' + capturedDec,
    paramArrow: paramPost(5) + ',' + paramPre(5) + ',' + paramPostDec(5) + ',' + paramPreDec(5),
    objArrow: objArrowPost() + ',' + objArrowPost() + ',' + objArrowPre() + ',' + obj.id,
    mapSummary: mapParamPost.join(',') + '|' + mapLocal.join(',') + '|' + mapCaptured.join(',') + '|' + mapOuter,
    classRun: counter.run(4),
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runCallbacksAndArrows } from './callbacks';

function _main() {
  const res = runCallbacksAndArrows();
  ht_return([
    ht_testResult(res.localInCallback, '${tsExpected.localInCallback}', 'local counter inside callback resets cleanly on each call'),
    ht_testResult(res.capturedInc, '${tsExpected.capturedInc}', 'captured counter in arrow increments once per call'),
    ht_testResult(res.capturedDec, '${tsExpected.capturedDec}', 'captured counter in arrow decrements once per call'),
    ht_testResult(res.paramArrow, '${tsExpected.paramArrow}', 'concise arrow returning parameter postfix/prefix update'),
    ht_testResult(res.objArrow, '${tsExpected.objArrow}', 'concise arrow returning member postfix/prefix update'),
    ht_testResult(res.mapSummary, '${tsExpected.mapSummary}', 'array map callbacks with param, local, and captured counter updates'),
    ht_testResult(res.classRun, '4,6,6,0,1,2', 'class method param, local, and this-field arrow counter updates'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for module-level let counter in expressions and arrows', async () => {
    let tsNextItemId = 0;
    const tsNext = () => tsNextItemId++;
    const tsPre = () => ++tsNextItemId;
    const tsDec = () => tsNextItemId--;
    const tsPreDec = () => --tsNextItemId;
    const tsSeq = [tsNext(), tsNext(), tsPre(), tsDec(), tsPreDec()];
    tsNextItemId++;
    const tsFinal = tsNextItemId;
    expect(tsSeq).toEqual([0, 1, 3, 3, 1]);
    expect(tsFinal).toBe(2);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/focusBoundary.ts',
        `let nextItemId = 0;

export function allocateId() {
  return nextItemId++;
}

export const allocateArrow = () => nextItemId++;

export function allocatePre() {
  return ++nextItemId;
}

export function releasePost() {
  return nextItemId--;
}

export function releasePre() {
  return --nextItemId;
}

export function bumpStandalone() {
  nextItemId++;
  return nextItemId;
}

export function shadowModuleCounter() {
  let nextItemId = 100;
  const a = nextItemId++;
  const b = ++nextItemId;
  return a + ',' + b + ',' + nextItemId;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import {
  allocateId,
  allocateArrow,
  allocatePre,
  releasePost,
  releasePre,
  bumpStandalone,
  shadowModuleCounter,
} from './focusBoundary';

function _main() {
  const seq = [
    allocateId(),
    allocateArrow(),
    allocatePre(),
    releasePost(),
    releasePre(),
  ];
  const shadowed = shadowModuleCounter();
  const finalVal = bumpStandalone();
  ht_return([
    ht_testResult(seq.join(','), '${tsSeq.join(',')}', 'module-level let counter preserves postfix/prefix values'),
    ht_testResult(shadowed, '100,102,102', 'shadowed local counter does not mutate module counter'),
    ht_testResult(finalVal, ${tsFinal}, 'module-level let counter standalone increment updates module state'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript inside opt-in async functions', async () => {
    const suite = await transpileAndRunBrs(
      [
        getPromisesCode(),
        new HsTestFile(
          'source/asyncCounters.ts',
          `import { HsPromise } from './promises';

function delayVal(v: number): HsPromise<number> {
  return HsPromise.resolve(v);
}

export async function takeAsync() {
  let count = 0;
  const first = count++;
  const awaited = await delayVal(10);
  const last = ++count;
  const afterDec = count--;
  const finalDec = --count;
  return first + ',' + awaited + ',' + last + ',' + afterDec + ',' + finalDec + ',' + count;
}

export async function takeAsyncFast(start: number) {
  let local = start;
  const a = start++;
  const b = ++start;
  const c = local--;
  const d = --local;
  return a + ',' + b + ',' + start + ',' + c + ',' + d + ',' + local;
}
`
        ),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { takeAsync, takeAsyncFast } from './asyncCounters';

function _main() {
  let result = '';
  let fastResult = '';
  takeAsync().then((value) => {
    result = value;
  });
  takeAsyncFast(5).then((value) => {
    fastResult = value;
  });
  ht_asyncDrain();
  ht_return([
    ht_testResult(result, '0,10,2,2,0,0', 'async function local counter preserves postfix/prefix values across await'),
    ht_testResult(fastResult, '5,7,7,5,3,3', 'no-await async fast-path preserves param and local counter updates'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      { transpileOptions: { enableAsyncAwait: true } }
    );
    expect(suite).toBeDefined();
  });
});
