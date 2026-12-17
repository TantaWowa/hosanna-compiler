import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils.js';

const REUSE_CLOSURES_DECL = `
function reuseClosures(): ClassDecorator & MethodDecorator;
function reuseClosures<T extends abstract new (...args: never[]) => unknown>(target: T): T | void;
function reuseClosures(target: object, key: string, descriptor?: PropertyDescriptor): void;
function reuseClosures(target?: unknown): unknown {
  if (target === undefined) {
    return () => {};
  }
}
`;

// Shared TypeScript logic executed natively in Node/TS and transpiled to BrightScript
// so tests prove TypeScript and generated BrightScript agree on every scenario.
function readNewTs(): number {
  let n = 0;
  const read = () => n;
  n = 2;
  return read();
}

function deferredTs(): number {
  const fire = () => later();
  const later = () => 3;
  return fire();
}

function makeStateTs(initial: number) {
  let n = initial;
  const readA = () => n;
  const readB = () => n;
  const update = (nextVal: number) => {
    n = nextVal;
  };
  const bump = (delta: number) => {
    n += delta;
    return n;
  };
  const inc = () => ++n;
  return { readA, readB, update, bump, inc };
}

function makeParamCounterTs(count: number) {
  const read = () => count;
  const add = (delta: number) => {
    count += delta;
    return count;
  };
  return { read, add };
}

function runAllTsScenarios(): Record<string, number | string> {
  const a = makeStateTs(1);
  const b = makeStateTs(10);
  const aInitial = `${a.readA()},${a.readB()}`;
  const bInitial = `${b.readA()},${b.readB()}`;
  a.update(5);
  const aAfterUpdate = `${a.readA()},${a.readB()}`;
  const aAfterBump = a.bump(3);
  const aAfterInc = a.inc();
  const bUnchanged = `${b.readA()},${b.readB()}`;
  b.update(25);
  const bAfterUpdate = `${b.readA()},${b.readB()}`;

  const p1 = makeParamCounterTs(4);
  const p2 = makeParamCounterTs(40);
  const p1Res = p1.add(2) + p1.read();
  const p2Res = p2.read();

  return {
    readNew: readNewTs(),
    deferred: deferredTs(),
    aInitial,
    bInitial,
    aAfterUpdate,
    aAfterBump,
    aAfterInc,
    bUnchanged,
    bAfterUpdate,
    p1Res,
    p2Res,
  };
}

describe('Live local bindings across escaping and forward-referencing closures', () => {
  it('matches TypeScript for readNew() and deferred()', async () => {
    expect(readNewTs()).toBe(2);
    expect(deferredTs()).toBe(3);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
export function readNew() { let n = 0; const read = () => n; n = 2; return read(); }

export function deferred() { const fire = () => later(); const later = () => 3; return fire(); }

function _main() {
  ht_return([
    ht_testResult(readNew(), ${readNewTs()}, 'readNew returns 2'),
    ht_testResult(deferred(), ${deferredTs()}, 'deferred returns 3'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for two readers, updating callback, and separate outer invocations', async () => {
    const tsExpected = runAllTsScenarios();
    expect(tsExpected).toEqual({
      readNew: 2,
      deferred: 3,
      aInitial: '1,1',
      bInitial: '10,10',
      aAfterUpdate: '5,5',
      aAfterBump: 8,
      aAfterInc: 9,
      bUnchanged: '10,10',
      bAfterUpdate: '25,25',
      p1Res: 12,
      p2Res: 40,
    });

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
export function readNew() { let n = 0; const read = () => n; n = 2; return read(); }

export function deferred() { const fire = () => later(); const later = () => 3; return fire(); }

function makeState(initial: number) {
  let n = initial;
  const readA = () => n;
  const readB = () => n;
  const update = (nextVal: number) => {
    n = nextVal;
  };
  const bump = (delta: number) => {
    n += delta;
    return n;
  };
  const inc = () => ++n;
  return { readA, readB, update, bump, inc };
}

function makeParamCounter(count: number) {
  const read = () => count;
  const add = (delta: number) => {
    count += delta;
    return count;
  };
  return { read, add };
}

function nestedEscaping(seed: number) {
  let v = seed;
  const makeReader = () => {
    return () => v;
  };
  const r = makeReader();
  const set = (nextVal: number) => {
    v = nextVal;
  };
  return { r, set };
}

function mutualForward() {
  const even = (x: number): number => (x === 0 ? 1 : odd(x - 1));
  const odd = (x: number): number => (x === 0 ? 0 : even(x - 1));
  return even(4) * 10 + odd(4);
}

function deferredLet() {
  let later: (() => number) | undefined;
  const fire = () => (later ? later() : -1);
  later = () => 7;
  return fire();
}

function destructuredAndShorthand() {
  let { count } = { count: 1 };
  const snapshot = () => ({ count });
  count = 5;
  return snapshot().count;
}

function loopForwardAndPerIteration() {
  const fns: Array<() => number> = [];
  for (let i = 0; i < 3; i++) {
    const fire = () => later();
    const later = () => i * 2;
    fns.push(fire);
  }
  return fns.map((fn) => fn()).join(',');
}

function arrowParamLive() {
  const make = (x: number) => {
    const read = () => x;
    const setVal = (v: number) => {
      x = v;
    };
    return { read, setVal };
  };
  const h1 = make(3);
  const h2 = make(30);
  h1.setVal(9);
  return h1.read() + ',' + h2.read();
}

function _main() {
  const a = makeState(1);
  const b = makeState(10);
  const aInitial = a.readA() + ',' + a.readB();
  const bInitial = b.readA() + ',' + b.readB();
  a.update(5);
  const aAfterUpdate = a.readA() + ',' + a.readB();
  const aAfterBump = a.bump(3);
  const aAfterInc = a.inc();
  const bUnchanged = b.readA() + ',' + b.readB();
  b.update(25);
  const bAfterUpdate = b.readA() + ',' + b.readB();

  const p1 = makeParamCounter(4);
  const p2 = makeParamCounter(40);
  const p1Res = p1.add(2) + p1.read();
  const p2Res = p2.read();

  const ne = nestedEscaping(100);
  ne.set(250);
  const neVal = ne.r();

  ht_return([
    ht_testResult(readNew(), ${tsExpected.readNew}, 'readNew returns 2'),
    ht_testResult(deferred(), ${tsExpected.deferred}, 'deferred returns 3'),
    ht_testResult(aInitial, '${tsExpected.aInitial}', 'first outer invocation starts with initial value'),
    ht_testResult(bInitial, '${tsExpected.bInitial}', 'second outer invocation starts independently'),
    ht_testResult(aAfterUpdate, '${tsExpected.aAfterUpdate}', 'both readers observe updating callback after return'),
    ht_testResult(aAfterBump, ${tsExpected.aAfterBump}, 'compound assignment inside updating callback updates live cell'),
    ht_testResult(aAfterInc, ${tsExpected.aAfterInc}, 'prefix increment inside concise updating callback updates live cell'),
    ht_testResult(bUnchanged, '${tsExpected.bUnchanged}', 'separate outer invocation is unaffected by first instance updates'),
    ht_testResult(bAfterUpdate, '${tsExpected.bAfterUpdate}', 'second outer invocation updates its own live cell'),
    ht_testResult(p1Res, ${tsExpected.p1Res}, 'mutated parameter binding stays live across escaping closures'),
    ht_testResult(p2Res, ${tsExpected.p2Res}, 'separate outer invocation parameter cell is isolated'),
    ht_testResult(neVal, 250, 'nested closure shares live cell past caller return'),
    ht_testResult(mutualForward(), 10, 'forward-referenced sibling closures resolve after initialization'),
    ht_testResult(deferredLet(), 7, 'deferred let initialized after closure creation resolves live value'),
    ht_testResult(destructuredAndShorthand(), 5, 'destructured live local and shorthand object property read updated value'),
    ht_testResult(loopForwardAndPerIteration(), '0,2,4', 'loop-body forward-referenced closure keeps per-iteration binding isolated'),
    ht_testResult(arrowParamLive(), '9,30', 'mutated arrow parameter keeps live cell isolated across outer calls'),
  ]);
}
`
      ),
    ]);
  });

  it('prevents value leaks across global closure pooling, bounded sync callbacks, and @reuseClosures render arenas', async () => {
    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
${REUSE_CLOSURES_DECL}

interface RenderHandle {
  read1: () => number;
  read2: () => number;
  update: (nextVal: number) => void;
  captureEscaping: () => void;
}

class LiveArenaView {
  savedEscaping?: () => number;

  @reuseClosures
  render(seed: number): RenderHandle {
    let value = seed;
    const read1 = () => value;
    const read2 = () => value;
    const update = (nextVal: number) => {
      value = nextVal;
    };
    const captureEscaping = () => {
      this.savedEscaping = () => value;
    };
    return { read1, read2, update, captureEscaping };
  }

  release(): void {}
}

function makeOwner(initial: number) {
  let state = initial;
  const read1 = () => state;
  const read2 = () => state;
  const write = (v: number) => {
    state = v;
  };
  return { read1, read2, write };
}

function _main() {
  // 1. Global closure pool reuse: recycling one callback from ownerA must not corrupt ownerA's
  // remaining callbacks, and ownerB reusing the pooled shells must never see ownerA's value.
  hs_native_roku(\`hs_closure_pool_drain()\`);
  const ownerA = makeOwner(11);
  ownerA.write(42);
  let poolHitsBefore = 0;
  let poolHitsAfter = 0;
  hs_native_roku(\`
    hs_closure_recycle(ownerA.read1)
    poolHitsBefore = hs_closure_pool_stats().closureHits
  \`);
  const ownerB = makeOwner(7);
  hs_native_roku(\`
    poolHitsAfter = hs_closure_pool_stats().closureHits
  \`);
  const ownerAStillLiveAfterRecycle = ownerA.read2();
  const ownerBInitialAfterPoolHit = ownerB.read1();
  ownerB.write(99);
  const ownerAAfterOwnerBWrite = ownerA.read2();
  const ownerBAfterWrite = ownerB.read1() + ',' + ownerB.read2();

  // 2. Bounded sync array callbacks updating a captured live local recycle cleanly
  let foundCount = 0;
  const matched = [10, 20, 30].find((item) => {
    foundCount += 1;
    return item === 20;
  });

  // 3. @reuseClosures render arena across multiple renders
  const view = new LiveArenaView();
  const r1 = view.render(100);
  r1.update(150);
  r1.captureEscaping();
  const escapingFromR1 = view.savedEscaping!;
  const r1Read = r1.read1() + ',' + r1.read2();

  const r2 = view.render(200);
  const r2BeforeUpdate = r2.read1() + ',' + r2.read2();
  r2.update(250);
  const r2AfterUpdate = r2.read1() + ',' + r2.read2();

  // Pass 3 reuses buffer 1 shells from Pass 1; must never leak Pass 1's 150
  const r3 = view.render(300);
  const r3BeforeUpdate = r3.read1() + ',' + r3.read2();
  const escapingStillHasR1Value = escapingFromR1();
  r3.update(350);
  const r3AfterUpdate = r3.read1() + ',' + r3.read2();

  view.release();

  ht_return([
    ht_testResult(poolHitsAfter > poolHitsBefore, true, 'ownerB reused recycled closure shell from global pool'),
    ht_testResult(ownerAStillLiveAfterRecycle, 42, 'recycling sibling closure does not clear shared live cell'),
    ht_testResult(ownerBInitialAfterPoolHit, 7, 'pooled closure shell does not leak previous owner value'),
    ht_testResult(ownerAAfterOwnerBWrite, 42, 'ownerB write does not mutate ownerA live cell'),
    ht_testResult(ownerBAfterWrite, '99,99', 'ownerB callbacks share ownerB live cell'),
    ht_testResult(matched, 20, 'sync array callback returns match'),
    ht_testResult(foundCount, 2, 'sync array callback updates live local cleanly'),
    ht_testResult(r1Read, '150,150', 'arena render 1 callbacks share live cell'),
    ht_testResult(r2BeforeUpdate, '200,200', 'arena render 2 does not leak render 1 value'),
    ht_testResult(r2AfterUpdate, '250,250', 'arena render 2 callbacks share updated value'),
    ht_testResult(r3BeforeUpdate, '300,300', 'arena render 3 reusing pass 1 shells does not leak pass 1 value'),
    ht_testResult(escapingStillHasR1Value, 150, 'escaping nested closure from pass 1 retains pass 1 live cell across arena swaps'),
    ht_testResult(r3AfterUpdate, '350,350', 'arena render 3 callbacks update their own live cell'),
  ]);
}
`
      ),
    ]);
  });

  it('emits per-invocation cell records for mutated and forward-referenced locals while keeping immutable locals unboxed', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles(
        [
          ...getBridgeFiles(),
          new HsTestFile(
            'source/main.ts',
            `// hs:no-module
export function readNew() { let n = 0; const read = () => n; n = 2; return read(); }
export function deferred() { const fire = () => later(); const later = () => 3; return fire(); }
export function immutable() { const k = 5; const read = () => k; return read(); }
`
          ),
        ],
        false
      );
      const errors = builder.program.getDiagnostics().filter((d) => d.severity === 1);
      expect(errors.map((e) => e.message)).toEqual([]);
      const mainFile = Object.values(builder.program.files).find((f) => f.srcPath?.endsWith('main.ts'));
      const brs = mainFile?.transpiledCode ?? '';
      expect(brs).toContain('n = { v: 0 }');
      expect(brs).toContain('n.v = 2');
      expect(brs).toContain('__hsScope.vars["n"].v');
      expect(brs).toContain('later = { v: invalid }');
      expect(brs).toContain('later.v = hs_function_create(');
      expect(brs).toContain('__hsScope.vars["later"].v');
      // Immutable local stays unboxed
      expect(brs).toContain('k = 5');
      expect(brs).not.toContain('k = { v:');
    } finally {
      builder.program?.cleanup?.();
    }
  });
});
