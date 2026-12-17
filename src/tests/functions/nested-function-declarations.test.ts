import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

// Shared TypeScript reference implementations executed natively in Node/TS
// and compared directly against transpiled BrightScript output.

function exampleTs(n: number): number {
  function add(x: number) {
    return x + n;
  }
  return add(2);
}

function callBeforeDeclarationTs(n: number): number {
  const before = add(2);
  const bias = 10;
  let extra = 1;
  const middle = addWithLocals(3);
  extra = 4;
  const after = addWithLocals(3);
  return before + middle + after;

  function add(x: number) {
    return x + n;
  }

  function addWithLocals(x: number) {
    return x + n + bias + extra;
  }
}

function mutatedParamBeforeDeclarationTs(n: number): number {
  n = n + 10;
  return readN();

  function readN() {
    return n;
  }
}

function escapedCallbacksTs(base: number): number[] {
  let hits = 0;

  function handle(delta: number) {
    hits += delta;
    return base + hits;
  }

  const bindings = {
    primary: handle,
    secondary: handle,
  };
  const list = [1, 2, 3].map(handle);
  const directAlias = handle;
  return [
    bindings.primary(1),
    bindings.secondary(2),
    directAlias(3),
    list[0],
    list[1],
    list[2],
  ];
}

function siblingHelpersTs(n: number): number {
  const early = first(3);

  function first(x: number): number {
    return second(x) + n;
  }

  function second(y: number): number {
    return y * 2;
  }

  return early + second(4);
}

function mutualAndSelfRecursionTs(n: number): { even: boolean; odd: boolean; fact: number } {
  function isEven(x: number): boolean {
    if (x === 0) return true;
    return isOdd(x - 1);
  }

  function isOdd(x: number): boolean {
    if (x === 0) return false;
    return isEven(x - 1);
  }

  function fact(x: number): number {
    if (x <= 1) return 1;
    return x * fact(x - 1);
  }

  return { even: isEven(n), odd: isOdd(n), fact: fact(n) };
}

function makeCounterTs(initial: number) {
  let count = initial;

  function read() {
    return count;
  }

  function bump(delta: number) {
    count += delta;
    return read();
  }

  return { read, bump };
}

function runInvocationSeparationTs(): number[] {
  const a = makeCounterTs(1);
  const b = makeCounterTs(100);
  const a1 = a.bump(2);
  const b1 = b.bump(5);
  const a2 = a.bump(3);
  return [a1, b1, a2, a.read(), b.read()];
}

function nestedAndBlockScopesTs(n: number): number[] {
  const runArrow = (factor: number) => {
    const r = scale(2);
    function scale(x: number) {
      return x * factor + n;
    }
    return r;
  };
  const fromArrow = runArrow(4);

  function mid(a: number) {
    function inner(b: number) {
      return a + b + n;
    }
    return inner(5);
  }

  const fns: Array<() => number> = [];
  for (let i = 0; i < 3; i++) {
    const doubled = i * 2;
    function getVal() {
      return i + doubled + n;
    }
    fns.push(getVal);
  }

  let blockVal = 0;
  if (n > 0) {
    const localBias = 7;
    const r = compute(2);
    function compute(x: number) {
      return x > 1 ? x + localBias + n : 0;
    }
    blockVal = r;
  }

  return [fromArrow, mid(10), fns[0](), fns[1](), fns[2](), blockVal];
}

function topLevelHelperTs(x: number): number {
  return x * 100;
}

function shadowAndReservedTs(n: number): number[] {
  function topLevelHelper(x: number) {
    return x + n;
  }

  function stop(x: number) {
    return x * n;
  }

  const step = 1;
  function Step(x: number) {
    return x + step;
  }

  return [topLevelHelper(2), stop(4), Step(5)];
}

describe('Nested synchronous function declarations', () => {
  it('matches TypeScript for example(3) and calls before declaration', async () => {
    const expectedExample = exampleTs(3);
    const expectedBefore = callBeforeDeclarationTs(3);
    const expectedMutatedParam = mutatedParamBeforeDeclarationTs(5);
    expect(expectedExample).toBe(5);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/helpers.ts',
        `export function example(n: number) {
  function add(x: number) {
    return x + n;
  }
  return add(2);
}

export function callBeforeDeclaration(n: number): number {
  const before = add(2);
  const bias = 10;
  let extra = 1;
  const middle = addWithLocals(3);
  extra = 4;
  const after = addWithLocals(3);
  return before + middle + after;

  function add(x: number) {
    return x + n;
  }

  function addWithLocals(x: number) {
    return x + n + bias + extra;
  }
}

export function mutatedParamBeforeDeclaration(n: number): number {
  n = n + 10;
  return readN();

  function readN() {
    return n;
  }
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { example, callBeforeDeclaration, mutatedParamBeforeDeclaration } from './helpers';

function _main() {
  ht_return([
    ht_testResult(example(3), ${expectedExample}, 'example(3) returns 5'),
    ht_testResult(callBeforeDeclaration(3), ${expectedBefore}, 'calls before declaration match TS'),
    ht_testResult(mutatedParamBeforeDeclaration(5), ${expectedMutatedParam}, 'mutated param before declaration matches TS'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for escaped callbacks, sibling helpers, recursion, and outer invocation separation', async () => {
    const expectedEscaped = escapedCallbacksTs(10);
    const expectedSiblings = siblingHelpersTs(5);
    const expectedRec = mutualAndSelfRecursionTs(4);
    const expectedSep = runInvocationSeparationTs();

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function escapedCallbacks(base: number): number[] {
  let hits = 0;

  function handle(delta: number) {
    hits += delta;
    return base + hits;
  }

  const bindings = {
    primary: handle,
    secondary: handle,
  };
  const list = [1, 2, 3].map(handle);
  const directAlias = handle;
  return [
    bindings.primary(1),
    bindings.secondary(2),
    directAlias(3),
    list[0],
    list[1],
    list[2],
  ];
}

function siblingHelpers(n: number): number {
  const early = first(3);

  function first(x: number): number {
    return second(x) + n;
  }

  function second(y: number): number {
    return y * 2;
  }

  return early + second(4);
}

function mutualAndSelfRecursion(n: number): { even: boolean; odd: boolean; fact: number } {
  function isEven(x: number): boolean {
    if (x === 0) return true;
    return isOdd(x - 1);
  }

  function isOdd(x: number): boolean {
    if (x === 0) return false;
    return isEven(x - 1);
  }

  function fact(x: number): number {
    if (x <= 1) return 1;
    return x * fact(x - 1);
  }

  return { even: isEven(n), odd: isOdd(n), fact: fact(n) };
}

function makeCounter(initial: number) {
  let count = initial;

  function read() {
    return count;
  }

  function bump(delta: number) {
    count += delta;
    return read();
  }

  return { read, bump };
}

function runInvocationSeparation(): number[] {
  const a = makeCounter(1);
  const b = makeCounter(100);
  const a1 = a.bump(2);
  const b1 = b.bump(5);
  const a2 = a.bump(3);
  return [a1, b1, a2, a.read(), b.read()];
}

function _main() {
  ht_return([
    ht_testResult(escapedCallbacks(10), ${JSON.stringify(expectedEscaped)}, 'escaped callbacks match TS'),
    ht_testResult(siblingHelpers(5), ${expectedSiblings}, 'sibling helpers match TS'),
    ht_testResult(mutualAndSelfRecursion(4), ${JSON.stringify(expectedRec)}, 'mutual and self recursion match TS'),
    ht_testResult(runInvocationSeparation(), ${JSON.stringify(expectedSep)}, 'outer invocation separation matches TS'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript inside arrows, class methods, nested blocks, shadowing, and reserved names', async () => {
    const expectedNested = nestedAndBlockScopesTs(3);
    const expectedShadow = shadowAndReservedTs(3);
    const expectedTopLevel = topLevelHelperTs(2);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function topLevelHelper(x: number): number {
  return x * 100;
}

class AdderService {
  private base: number;
  constructor(base: number) {
    this.base = base;
  }
  compute(n: number): number {
    const base = this.base;
    const total = add(2);
    function add(x: number) {
      return x + n + base;
    }
    return total;
  }
}

function nestedAndBlockScopes(n: number): number[] {
  const runArrow = (factor: number) => {
    const r = scale(2);
    function scale(x: number) {
      return x * factor + n;
    }
    return r;
  };
  const fromArrow = runArrow(4);

  function mid(a: number) {
    function inner(b: number) {
      return a + b + n;
    }
    return inner(5);
  }

  const fns: Array<() => number> = [];
  for (let i = 0; i < 3; i++) {
    const doubled = i * 2;
    function getVal() {
      return i + doubled + n;
    }
    fns.push(getVal);
  }

  let blockVal = 0;
  if (n > 0) {
    const localBias = 7;
    const r = compute(2);
    function compute(x: number) {
      return x > 1 ? x + localBias + n : 0;
    }
    blockVal = r;
  }

  return [fromArrow, mid(10), fns[0](), fns[1](), fns[2](), blockVal];
}

function shadowAndReserved(n: number): number[] {
  function topLevelHelper(x: number) {
    return x + n;
  }

  function stop(x: number) {
    return x * n;
  }

  const step = 1;
  function Step(x: number) {
    return x + step;
  }

  return [topLevelHelper(2), stop(4), Step(5)];
}

function _main() {
  const svc = new AdderService(10);
  const arrowClosure = (x: number) => x + 1;
  ht_return([
    ht_testResult(nestedAndBlockScopes(3), ${JSON.stringify(expectedNested)}, 'nested arrows/blocks/loops match TS'),
    ht_testResult(shadowAndReserved(3), ${JSON.stringify(expectedShadow)}, 'shadowed and reserved names match TS'),
    ht_testResult(topLevelHelper(2), ${expectedTopLevel}, 'top-level declaration preserved'),
    ht_testResult(svc.compute(3), 15, 'class method nested helper matches TS'),
    ht_testResult(arrowClosure(4), 5, 'existing closure expression preserved'),
  ]);
}
`
      ),
    ]);
  });

  it('matches TypeScript for default, rest, and destructured params, module arrows, and derived constructors', async () => {
    const moduleArrowTs = (n: number) => {
      const before = add(2);
      function add(x: number, y: number = 10, ...rest: number[]) {
        let sum = x + y + n;
        for (let i = 0; i < rest.length; i++) {
          sum += rest[i];
        }
        return sum;
      }
      function sumPair([a, b]: [number, number]) {
        return a + b + n;
      }
      function sumObj({ x, y }: { x: number; y: number }) {
        return x + y + n;
      }
      return [before, add(2, 5, 1, 2), sumPair([4, 6]), sumObj({ x: 7, y: 8 })];
    };

    const expected = moduleArrowTs(3);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/arrow-module.ts',
        `export const moduleArrow = (n: number) => {
  const before = add(2);
  function add(x: number, y: number = 10, ...rest: number[]) {
    let sum = x + y + n;
    for (let i = 0; i < rest.length; i++) {
      sum += rest[i];
    }
    return sum;
  }
  function sumPair([a, b]: [number, number]) {
    return a + b + n;
  }
  function sumObj({ x, y }: { x: number; y: number }) {
    return x + y + n;
  }
  return [before, add(2, 5, 1, 2), sumPair([4, 6]), sumObj({ x: 7, y: 8 })];
};

class Base {
  public seed: number;
  constructor(seed: number) {
    this.seed = seed;
  }
}

export class Derived extends Base {
  public bonus = 5;
  public total: number;
  constructor(n: number) {
    super(compute(1));
    this.total = this.seed + this.bonus + compute(2);
    function compute(x: number) {
      return x + n;
    }
  }
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { moduleArrow, Derived } from './arrow-module';

function _main() {
  const d = new Derived(10);
  ht_return([
    ht_testResult(moduleArrow(3), ${JSON.stringify(expected)}, 'module arrow default/rest/destructured params match TS'),
    ht_testResult(d.seed, 11, 'derived constructor super() call to hoisted helper matches TS'),
    ht_testResult(d.total, 28, 'derived constructor field + hoisted helper matches TS'),
  ]);
}
`
      ),
    ]);
  });

  it('still rejects nested async function declarations with HS-1035', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  async function nestedAsync() {
    return 1;
  }
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      /NestedLevelFunctionsNotSupported.*/
    );
  });

  it('still rejects nested function declarations inside opt-in async functions with HS-1035', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
async function outer(n: number) {
  const offset = 10;
  function add(x: number) {
    return x + n + offset;
  }
  return add(2);
}
function _main() {
  outer(3);
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      /NestedLevelFunctionsNotSupported.*/,
      false,
      { transpileOptions: { enableAsyncAwait: true } }
    );
  });
});
