import { HsTestFile } from '../HsFile';
import type { BenchmarkWorkload, WorkloadRunParams } from './types';

interface MeasureSpec {
  feature: string;
  expected: number;
  callExpr: string;
  /** Run once before the first warmup, only when this case is selected. */
  setup?: string;
}

function renderMainEntries(params: WorkloadRunParams, primary: MeasureSpec, subCases: MeasureSpec[]): string {
  return renderEntries(params, params.mode === 'in-depth' ? [primary, ...subCases] : [primary]);
}

function renderEntries(params: WorkloadRunParams, specs: MeasureSpec[]): string {
  const lines = specs.map(
    (spec, idx) => `
        ${spec.setup ? spec.setup + '\n        ' : ''}const entry_${idx} = ht_benchMeasure(
          '${spec.feature}',
          iterations,
          ${params.warmupRuns},
          ${params.sampleRuns},
          ${spec.expected},
          () => ${spec.callExpr}
        );`,
  );
  const entryNames = specs.map((_, idx) => `entry_${idx}`).join(', ');
  return `
      function _main() {
        const iterations = ${params.iterations};${lines.join('')}
        ht_return([${entryNames}]);
      }`;
}

// ---------------------------------------------------------------------------
// 1. Closures and live/captured local reads and writes
// ---------------------------------------------------------------------------

function expectedClosuresPrimary(n: number): number {
  const factor = 3;
  const bias = 5;
  let state = 7;
  let count = 0;
  let cur = 11;
  let checksum = 0;
  for (let i = 0; i < n; i++) {
    state = (state + (i % 97) * factor + bias) % 10007;
    count = count + 1;
    cur = (cur + 2) % 10007;
    checksum = (checksum + state + cur) % 1000003;
  }
  return (checksum + count + state) % 1000003;
}

function expectedClosuresRead(n: number): number {
  const a = 3;
  const b = 5;
  const c = 7;
  const d = 11;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = ((i % 31) * a + b + c * 2 + d) % 10007;
    total = (total + v) % 1000003;
  }
  return total;
}

function expectedClosuresWrite(n: number): number {
  let acc = 13;
  let parity = 0;
  for (let i = 0; i < n; i++) {
    acc = (acc + (i % 19) + 1) % 10007;
    parity = (parity + (acc % 3)) % 10007;
  }
  return (acc * 7 + parity) % 1000003;
}

function expectedClosuresFactory(n: number): number {
  let curA = 5;
  let curB = 19;
  let total = 0;
  for (let i = 0; i < n; i++) {
    curA = (curA + 3) % 10007;
    curB = (curB + 7) % 10007;
    total = (total + curA + curB) % 1000003;
  }
  return total;
}

export const closuresWorkload: BenchmarkWorkload = {
  id: 'closures',
  group: 'core',
  description: 'Closures and live/captured local reads, writes, and factory escapes',
  features: [
    'closures',
    'closures:capture-read',
    'closures:capture-write',
    'closures:factory-escape',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function makeCounter(seed: number, stride: number): () => number {
        const holder = { cur: seed };
        return () => {
          holder.cur = (holder.cur + stride) % 10007;
          return holder.cur;
        };
      }

      function runClosuresPrimary(n: number): number {
        const factor = 3;
        const bias = 5;
        const cell = { state: 7, count: 0 };
        const advance = (idx: number): number => {
          cell.state = (cell.state + (idx % 97) * factor + bias) % 10007;
          cell.count = cell.count + 1;
          return cell.state;
        };
        const counter = makeCounter(11, 2);
        let checksum = 0;
        for (let i = 0; i < n; i++) {
          checksum = (checksum + advance(i) + counter()) % 1000003;
        }
        return (checksum + cell.count + cell.state) % 1000003;
      }

      function runClosuresRead(n: number): number {
        const a = 3;
        const b = 5;
        const c = 7;
        const d = 11;
        const readFn = (idx: number): number => {
          return ((idx % 31) * a + b + c * 2 + d) % 10007;
        };
        let total = 0;
        for (let i = 0; i < n; i++) {
          total = (total + readFn(i)) % 1000003;
        }
        return total;
      }

      function runClosuresWrite(n: number): number {
        const state = { acc: 13, parity: 0 };
        const mutate = (delta: number): void => {
          state.acc = (state.acc + delta + 1) % 10007;
          state.parity = (state.parity + (state.acc % 3)) % 10007;
        };
        for (let i = 0; i < n; i++) {
          mutate(i % 19);
        }
        return (state.acc * 7 + state.parity) % 1000003;
      }

      function runClosuresFactory(n: number): number {
        const a = makeCounter(5, 3);
        const b = makeCounter(19, 7);
        let total = 0;
        for (let i = 0; i < n; i++) {
          total = (total + a() + b()) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'closures', expected: expectedClosuresPrimary(n), callExpr: 'runClosuresPrimary(iterations)' },
        [
          { feature: 'closures:capture-read', expected: expectedClosuresRead(n), callExpr: 'runClosuresRead(iterations)' },
          { feature: 'closures:capture-write', expected: expectedClosuresWrite(n), callExpr: 'runClosuresWrite(iterations)' },
          { feature: 'closures:factory-escape', expected: expectedClosuresFactory(n), callExpr: 'runClosuresFactory(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 2. Strict and union equality (=== / !==)
// ---------------------------------------------------------------------------

function expectedEqualityPrimary(n: number): number {
  const words = ['alpha', 'beta', 'gamma', 'alpha'];
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const k = i % 4;
    const numA = k;
    const numB = (i + 2) % 4;
    if (numA === numB) hits += 1;
    if (numA !== numB) hits += 2;
    const sA = words[k];
    const sB = words[(k + 1) % 4];
    if (sA === 'alpha') hits += 3;
    if (sA !== sB) hits += 1;
    const maybeNum: number | undefined = k === 0 ? undefined : k;
    if (maybeNum === undefined) hits += 5;
    if (maybeNum !== undefined && maybeNum === 2) hits += 7;
    const unionA: string | number | undefined = k === 0 ? undefined : k === 1 ? 'beta' : k;
    const unionB: string | number | undefined = k === 1 ? 'beta' : k === 2 ? 2 : undefined;
    if (unionA === unionB) hits += 11;
    if (unionA !== unionB) hits += 1;
  }
  return hits % 1000003;
}

function expectedEqualityPrimitive(n: number): number {
  const tags = ['red', 'green', 'blue', 'red'];
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 4;
    const flag = m === 0 || m === 2;
    if (m === 1) hits += 2;
    if (m !== 3) hits += 1;
    if (tags[m] === 'red') hits += 3;
    if (tags[m] !== 'green') hits += 1;
    if (flag === true) hits += 2;
    if (flag !== false) hits += 1;
  }
  return hits % 1000003;
}

function expectedEqualityNullable(n: number): number {
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 5;
    const maybeN: number | undefined = m === 0 ? undefined : m * 2;
    const maybeS: string | undefined = m === 1 ? undefined : m === 2 ? 'ok' : 'other';
    if (maybeN === undefined) hits += 3;
    if (maybeN !== undefined) hits += 1;
    if (maybeN === 4) hits += 5;
    if (maybeS === undefined) hits += 2;
    if (maybeS !== undefined && maybeS === 'ok') hits += 7;
  }
  return hits % 1000003;
}

function expectedEqualityUnion(n: number): number {
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 4;
    const left: string | number | boolean | undefined =
      m === 0 ? 'k' : m === 1 ? 10 : m === 2 ? true : undefined;
    const right: string | number | boolean | undefined =
      m === 0 ? 'k' : m === 1 ? 12 : m === 2 ? true : undefined;
    if (left === right) hits += 4;
    if (left !== right) hits += 3;
    if (left === undefined) hits += 2;
    if (right !== undefined) hits += 1;
  }
  return hits % 1000003;
}

export const equalityWorkload: BenchmarkWorkload = {
  id: 'equality',
  group: 'core',
  description: 'Strict primitive and union equality (=== / !==)',
  features: [
    'equality',
    'equality:strict-primitive',
    'equality:union-nullable',
    'equality:union-mixed',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function compareUnionPair(
        a: string | number | undefined,
        b: string | number | undefined
      ): number {
        let s = 0;
        if (a === b) {
          s = s + 11;
        }
        if (a !== b) {
          s = s + 1;
        }
        return s;
      }

      function compareWideUnion(
        a: string | number | boolean | undefined,
        b: string | number | boolean | undefined
      ): number {
        let s = 0;
        if (a === b) {
          s = s + 4;
        }
        if (a !== b) {
          s = s + 3;
        }
        if (a === undefined) {
          s = s + 2;
        }
        if (b !== undefined) {
          s = s + 1;
        }
        return s;
      }

      function runEqualityPrimary(n: number): number {
        const words = ['alpha', 'beta', 'gamma', 'alpha'];
        let hits = 0;
        for (let i = 0; i < n; i++) {
          const k = i % 4;
          const numA = k;
          const numB = (i + 2) % 4;
          if (numA === numB) hits = hits + 1;
          if (numA !== numB) hits = hits + 2;
          const sA = words[k];
          const sB = words[(k + 1) % 4];
          if (sA === 'alpha') hits = hits + 3;
          if (sA !== sB) hits = hits + 1;
          const maybeNum: number | undefined = k === 0 ? undefined : k;
          if (maybeNum === undefined) hits = hits + 5;
          if (maybeNum !== undefined && maybeNum === 2) hits = hits + 7;
          const unionA: string | number | undefined = k === 0 ? undefined : k === 1 ? 'beta' : k;
          const unionB: string | number | undefined = k === 1 ? 'beta' : k === 2 ? 2 : undefined;
          hits = hits + compareUnionPair(unionA, unionB);
        }
        return hits % 1000003;
      }

      function runEqualityPrimitive(n: number): number {
        const tags = ['red', 'green', 'blue', 'red'];
        let hits = 0;
        for (let i = 0; i < n; i++) {
          const bucket = i % 4;
          const flag = bucket === 0 || bucket === 2;
          if (bucket === 1) hits = hits + 2;
          if (bucket !== 3) hits = hits + 1;
          if (tags[bucket] === 'red') hits = hits + 3;
          if (tags[bucket] !== 'green') hits = hits + 1;
          if (flag === true) hits = hits + 2;
          if (flag !== false) hits = hits + 1;
        }
        return hits % 1000003;
      }

      function runEqualityNullable(n: number): number {
        let hits = 0;
        for (let i = 0; i < n; i++) {
          const bucket = i % 5;
          const maybeN: number | undefined = bucket === 0 ? undefined : bucket * 2;
          const maybeS: string | undefined = bucket === 1 ? undefined : bucket === 2 ? 'ok' : 'other';
          if (maybeN === undefined) hits = hits + 3;
          if (maybeN !== undefined) hits = hits + 1;
          if (maybeN === 4) hits = hits + 5;
          if (maybeS === undefined) hits = hits + 2;
          if (maybeS !== undefined && maybeS === 'ok') hits = hits + 7;
        }
        return hits % 1000003;
      }

      function runEqualityUnion(n: number): number {
        let hits = 0;
        for (let i = 0; i < n; i++) {
          const bucket = i % 4;
          const left: string | number | boolean | undefined =
            bucket === 0 ? 'k' : bucket === 1 ? 10 : bucket === 2 ? true : undefined;
          const right: string | number | boolean | undefined =
            bucket === 0 ? 'k' : bucket === 1 ? 12 : bucket === 2 ? true : undefined;
          hits = hits + compareWideUnion(left, right);
        }
        return hits % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'equality', expected: expectedEqualityPrimary(n), callExpr: 'runEqualityPrimary(iterations)' },
        [
          { feature: 'equality:strict-primitive', expected: expectedEqualityPrimitive(n), callExpr: 'runEqualityPrimitive(iterations)' },
          { feature: 'equality:union-nullable', expected: expectedEqualityNullable(n), callExpr: 'runEqualityNullable(iterations)' },
          { feature: 'equality:union-mixed', expected: expectedEqualityUnion(n), callExpr: 'runEqualityUnion(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// Batch the direct comparisons so their timing clears roTimespan's 1 ms resolution.
const NARROWED_BATCH_SIZE = 16;

// Measure this separately so faster mixed equality cannot mask a slower typeof guard.
export const stringGuardsWorkload: BenchmarkWorkload = {
  id: 'string-guards',
  group: 'core',
  description: 'Type checks on nullable inputs and strict comparisons inside a string guard',
  features: ['string-guards', 'string-guards:narrowed'],
  includeSubcasesInCanary: true,
  // The narrowed case takes only 3-4 timer ticks at 150 iterations.
  canaryIterations: 600,
  inDepthIterations: 2400,
  createFiles: params => [
    new HsTestFile('source/main.ts', `
      // hs:no-module
      type Style = string | number | undefined;

      function scoreStyle(value: Style, resolved: string): number {
        let score = 0;
        if (typeof value === 'string') {
          if (value === resolved) score = score + 1;
          if (resolved !== value) score = score + 2;
        }
        if ('string' !== typeof value) score = score + 4;
        return score;
      }

      function runStringGuards(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          total = total + scoreStyle('start', 'start');
          total = total + scoreStyle('Start', 'start');
          total = total + scoreStyle(0, 'start');
          total = total + scoreStyle(undefined, 'start');
        }
        return total;
      }

      function runNarrowed(n: number, value: Style, resolved: string): number {
        let total = 0;
        const count = n * ${NARROWED_BATCH_SIZE};
        if (typeof value === 'string') {
          for (let i = 0; i < count; i++) {
            if (value === resolved) total = total + 1;
            if (resolved !== value) total = total + 2;
          }
        }
        return total;
      }
      ${renderEntries(params, [
        { feature: 'string-guards', expected: 11 * params.iterations, callExpr: 'runStringGuards(iterations)' },
        {
          feature: 'string-guards:narrowed',
          expected: 3 * params.iterations * NARROWED_BATCH_SIZE,
          callExpr: "runNarrowed(iterations, 'start', 'start') + runNarrowed(iterations, 'Start', 'start')",
        },
      ])}
    `),
  ],
};

// Measure comparison-only conditions with a while loop. Time each kind of
// counted loop separately so a faster condition cannot hide a slower loop.
export const controlFlowWorkload: BenchmarkWorkload = {
  id: 'control-flow',
  group: 'core',
  description: 'Short-circuit style key comparisons, fixed and batched counted loops, complementary string guards',
  features: ['control-flow', 'control-flow:fixed', 'control-flow:batched', 'control-flow:guard-pairs'],
  includeSubcasesInCanary: true,
  canaryIterations: 800,
  inDepthIterations: 3200,
  createFiles: params => [
    new HsTestFile('source/main.ts', `
      // hs:no-module
      function filterKey(key: string): number {
        if (key !== '$extends' && key !== '_dataMap') {
          if (key === 'horizontalAlignment' || key === 'horizAlign') return 2;
          return 1;
        }
        return 0;
      }

      function runConditions(n: number): number {
        let total = 0;
        let i = 0;
        while (i < n) {
          total += filterKey('title');
          total += filterKey('horizAlign');
          total += filterKey('horizontalAlignment');
          total += filterKey('_dataMap');
          total += filterKey('$extends');
          i++;
        }
        return total;
      }

      function runFixed(n: number): number {
        let total = 0;
        while (n > 0) {
          for (let i = 0; i < 64; i++) total += i;
          n--;
        }
        return total;
      }

      function runBatched(n: number): number {
        let total = 0;
        const count = n * 16;
        for (let i = 0; i < count; i++) total += i;
        return total;
      }

      // Isolate the repeated type tests from the calls and comparisons in string-guards.
      function runGuardPairs(n: number, a: string | number, b: string | undefined): number {
        let total = 0;
        while (n > 0) {
          if (typeof a === 'string') total += 1;
          if (typeof a !== 'string') total += 2;
          if ('string' !== typeof b) total += 4;
          if ('string' === typeof b) total += 8;
          n--;
        }
        return total;
      }

      ${renderEntries(params, [
        { feature: 'control-flow', expected: 5 * params.iterations, callExpr: 'runConditions(iterations)' },
        { feature: 'control-flow:fixed', expected: 2016 * params.iterations, callExpr: 'runFixed(iterations)' },
        { feature: 'control-flow:batched', expected: (16 * params.iterations - 1) * 8 * params.iterations, callExpr: 'runBatched(iterations)' },
        {
          feature: 'control-flow:guard-pairs',
          expected: (5 + 2 * 10) * params.iterations,
          callExpr: "runGuardPairs(iterations, '', undefined) + 2 * runGuardPairs(iterations, 0, 'ok')",
        },
      ])}
    `),
  ],
};

// ---------------------------------------------------------------------------
// 3. Function, method, and dynamic receiver calls
// ---------------------------------------------------------------------------

function expectedCallsPrimary(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = i % 29;
    const b = (i % 13) + 1;
    const direct = a * 3 + b * 2;
    const method = a * 5 + b + 4;
    const callback = a + b * 7;
    const dyn = a * 5 + b + 4;
    total = (total + direct + method + callback + dyn) % 1000003;
  }
  return total;
}

function expectedCallsDirect(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = i % 29;
    const b = (i % 13) + 1;
    const c = (i % 7) + 2;
    const r = a * 3 + b * 2 + c;
    total = (total + r) % 1000003;
  }
  return total;
}

function expectedCallsMethod(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = i % 29;
    const b = (i % 13) + 1;
    const r1 = a * 5 + b + 4;
    const r2 = a * 2 + b * 3 + 4;
    total = (total + r1 + r2) % 1000003;
  }
  return total;
}

function expectedCallsDynamic(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = i % 29;
    const b = (i % 13) + 1;
    const r1 = a * 5 + b + 4;
    const r2 = a + b * 7;
    total = (total + r1 + r2) % 1000003;
  }
  return total;
}

export const callsWorkload: BenchmarkWorkload = {
  id: 'calls',
  group: 'core',
  description: 'Direct function, typed method, callback, and dynamic receiver calls',
  features: [
    'calls',
    'calls:direct-function',
    'calls:method-dispatch',
    'calls:dynamic-receiver',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function mixPair(a: number, b: number): number {
        return a * 3 + b * 2;
      }

      function mixTriple(a: number, b: number, c: number): number {
        return a * 3 + b * 2 + c;
      }

      function applyBinary(fn: (x: number, y: number) => number, a: number, b: number): number {
        return fn(a, b);
      }

      class CallTarget {
        bias: number;
        constructor(bias: number) {
          this.bias = bias;
        }
        compute(a: number, b: number): number {
          return a * 5 + b + this.bias;
        }
        blend(a: number, b: number): number {
          return a * 2 + b * 3 + this.bias;
        }
      }

      function callDynamicReceiver(receiver: any, a: number, b: number): number {
        // hs:disable-next-line HS-1163
        return receiver.compute(a, b);
      }

      function runCallsPrimary(n: number): number {
        const target = new CallTarget(4);
        const dynTarget: any = target;
        const cb = (x: number, y: number): number => x + y * 7;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const a = i % 29;
          const b = (i % 13) + 1;
          const r1 = mixPair(a, b);
          const r2 = target.compute(a, b);
          const r3 = applyBinary(cb, a, b);
          const r4 = callDynamicReceiver(dynTarget, a, b);
          total = (total + r1 + r2 + r3 + r4) % 1000003;
        }
        return total;
      }

      function runCallsDirect(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          const a = i % 29;
          const b = (i % 13) + 1;
          const c = (i % 7) + 2;
          total = (total + mixTriple(a, b, c)) % 1000003;
        }
        return total;
      }

      function runCallsMethod(n: number): number {
        const target = new CallTarget(4);
        let total = 0;
        for (let i = 0; i < n; i++) {
          const a = i % 29;
          const b = (i % 13) + 1;
          total = (total + target.compute(a, b) + target.blend(a, b)) % 1000003;
        }
        return total;
      }

      function runCallsDynamic(n: number): number {
        const dynTarget: any = new CallTarget(4);
        const cb = (x: number, y: number): number => x + y * 7;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const a = i % 29;
          const b = (i % 13) + 1;
          total = (total + callDynamicReceiver(dynTarget, a, b) + applyBinary(cb, a, b)) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'calls', expected: expectedCallsPrimary(n), callExpr: 'runCallsPrimary(iterations)' },
        [
          { feature: 'calls:direct-function', expected: expectedCallsDirect(n), callExpr: 'runCallsDirect(iterations)' },
          { feature: 'calls:method-dispatch', expected: expectedCallsMethod(n), callExpr: 'runCallsMethod(iterations)' },
          { feature: 'calls:dynamic-receiver', expected: expectedCallsDynamic(n), callExpr: 'runCallsDynamic(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 4. Arrays, loops, spreads, and .length reads (typed and dynamic)
// ---------------------------------------------------------------------------

function expectedArraysPrimary(n: number): number {
  const head = [3, 7, 11];
  const tail = [13, 17, 19];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const mid = i % 11;
    const merged = [...head, mid, ...tail];
    let loopSum = 0;
    for (let j = 0; j < merged.length; j++) {
      loopSum += merged[j];
    }
    for (const v of head) {
      loopSum += v;
    }
    const dynLen = merged.length + head.length;
    total = (total + loopSum + dynLen) % 1000003;
  }
  return total;
}

function expectedArraysLoops(n: number): number {
  const nums = [2, 5, 8, 11, 14, 17, 20, 23];
  let total = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < nums.length; j++) {
      s += nums[j];
    }
    for (const item of nums) {
      s += item;
    }
    total = (total + s + nums.length) % 1000003;
  }
  return total;
}

function expectedArraysSpread(n: number): number {
  const left = [1, 4, 9];
  const right = [16, 25];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const built = [...left, i % 7, ...right];
    built.push((i % 5) + 1);
    total = (total + built[0] + built[3] + built[built.length - 1] + built.length) % 1000003;
  }
  return total;
}

function expectedArraysDynamicLength(n: number): number {
  const a = [1, 2, 3, 4];
  const b = [10, 20, 30, 40, 50, 60];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const pick = i % 2 === 0 ? a : b;
    total = (total + pick.length + a.length + b.length) % 1000003;
  }
  return total;
}

export const arraysWorkload: BenchmarkWorkload = {
  id: 'arrays',
  group: 'core',
  description: 'Arrays, indexed/for-of loops, spreads, and typed/dynamic .length reads',
  features: [
    'arrays',
    'arrays:loops-and-typed-length',
    'arrays:spread-and-build',
    'arrays:dynamic-length',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function readDynamicLen(value: any): number {
        // hs:disable-next-line HS-1163
        return value.length;
      }

      function readTypedLen(value: number[]): number {
        return value.length;
      }

      function runArraysPrimary(n: number): number {
        const head = [3, 7, 11];
        const tail = [13, 17, 19];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const mid = i % 11;
          const merged = [...head, mid, ...tail];
          let loopSum = 0;
          for (let j = 0; j < merged.length; j++) {
            loopSum = loopSum + merged[j];
          }
          for (const v of head) {
            loopSum = loopSum + v;
          }
          const dynLen = readDynamicLen(merged) + readTypedLen(head);
          total = (total + loopSum + dynLen) % 1000003;
        }
        return total;
      }

      function runArraysLoops(n: number): number {
        const nums = [2, 5, 8, 11, 14, 17, 20, 23];
        let total = 0;
        for (let i = 0; i < n; i++) {
          let s = 0;
          for (let j = 0; j < nums.length; j++) {
            s = s + nums[j];
          }
          for (const item of nums) {
            s = s + item;
          }
          total = (total + s + nums.length) % 1000003;
        }
        return total;
      }

      function runArraysSpread(n: number): number {
        const left = [1, 4, 9];
        const right = [16, 25];
        let total = 0;
        let middle = 0;
        let last = 1;
        for (let i = 0; i < n; i++) {
          const built = [...left, middle, ...right];
          built.push(last);
          total += built[0] + built[3] + built[built.length - 1] + built.length;
          middle++;
          if (middle === 7) middle = 0;
          last++;
          if (last === 6) last = 1;
        }
        return total % 1000003;
      }

      function runArraysDynamicLength(n: number): number {
        const a = [1, 2, 3, 4];
        const b = [10, 20, 30, 40, 50, 60];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const pick: any = i % 2 === 0 ? a : b;
          total = (total + readDynamicLen(pick) + readDynamicLen(a) + readDynamicLen(b)) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'arrays', expected: expectedArraysPrimary(n), callExpr: 'runArraysPrimary(iterations)' },
        [
          { feature: 'arrays:loops-and-typed-length', expected: expectedArraysLoops(n), callExpr: 'runArraysLoops(iterations)' },
          { feature: 'arrays:spread-and-build', expected: expectedArraysSpread(n), callExpr: 'runArraysSpread(iterations)' },
          { feature: 'arrays:dynamic-length', expected: expectedArraysDynamicLength(n), callExpr: 'runArraysDynamicLength(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 5. Strings and lastIndexOf / spread operations
// ---------------------------------------------------------------------------

function expectedStringsPrimary(n: number): number {
  const corpus = 'alpha-beta-gamma-beta-delta-beta-end';
  const tags = ['one', 'two', 'three'];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const last1 = corpus.lastIndexOf('beta');
    const last2 = corpus.lastIndexOf('beta', 20);
    const first = corpus.indexOf('gamma');
    const part = corpus.slice(6, 16) + '-' + tags[i % 3];
    const parts = part.split('-');
    const expanded = [...parts, 'z'];
    total = (total + last1 + last2 + first + part.length + expanded.length) % 1000003;
  }
  return total;
}

function expectedStringsConcatSlice(n: number): number {
  const base = 'hosanna-benchmark-string-segment';
  let total = 0;
  for (let i = 0; i < n; i++) {
    const start = i % 8;
    const sub = base.slice(start, start + 10);
    const joined = sub + ':' + base.substring(0, 7);
    total = (total + joined.length + sub.length) % 1000003;
  }
  return total;
}

function expectedStringsLastIndexOf(n: number): number {
  const s1 = 'ab-cd-ab-ef-ab-gh-ab';
  const s2 = 'zero-one-two-one-three';
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p1 = s1.lastIndexOf('ab');
    const p2 = s1.lastIndexOf('ab', 10);
    const p3 = s2.lastIndexOf('one');
    const miss = s2.lastIndexOf('missing');
    total = (total + p1 + p2 + p3 + (miss + 2)) % 1000003;
  }
  return total;
}

function expectedStringsSpreadSplit(n: number): number {
  const csv = 'aa,bb,cc,dd';
  const extra = ['ee', 'ff'];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const tokens = csv.split(',');
    const all = [...tokens, ...extra];
    const joined = all.join('-');
    total = (total + all.length + joined.length) % 1000003;
  }
  return total;
}

export const stringsWorkload: BenchmarkWorkload = {
  id: 'strings',
  group: 'core',
  description: 'String slicing, concatenation, lastIndexOf, and split/spread operations',
  features: [
    'strings',
    'strings:concat-and-slice',
    'strings:last-index-of',
    'strings:spread-and-split',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function runStringsPrimary(n: number): number {
        const corpus = 'alpha-beta-gamma-beta-delta-beta-end';
        const tags = ['one', 'two', 'three'];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const last1 = corpus.lastIndexOf('beta');
          const last2 = corpus.lastIndexOf('beta', 20);
          const first = corpus.indexOf('gamma');
          const part = corpus.slice(6, 16) + '-' + tags[i % 3];
          const parts = part.split('-');
          const expanded = [...parts, 'z'];
          total = (total + last1 + last2 + first + part.length + expanded.length) % 1000003;
        }
        return total;
      }

      function runStringsConcatSlice(n: number): number {
        const base = 'hosanna-benchmark-string-segment';
        let total = 0;
        for (let i = 0; i < n; i++) {
          const start = i % 8;
          const chunk = base.slice(start, start + 10);
          const joined = chunk + ':' + base.substring(0, 7);
          total = (total + joined.length + chunk.length) % 1000003;
        }
        return total;
      }

      function runStringsLastIndexOf(n: number): number {
        const s1 = 'ab-cd-ab-ef-ab-gh-ab';
        const s2 = 'zero-one-two-one-three';
        let total = 0;
        for (let i = 0; i < n; i++) {
          const p1 = s1.lastIndexOf('ab');
          const p2 = s1.lastIndexOf('ab', 10);
          const p3 = s2.lastIndexOf('one');
          const miss = s2.lastIndexOf('missing');
          total += p1 + p2 + p3 + (miss + 2);
        }
        return total % 1000003;
      }

      function runStringsSpreadSplit(n: number): number {
        const csv = 'aa,bb,cc,dd';
        const extra = ['ee', 'ff'];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const tokens = csv.split(',');
          const all = [...tokens, ...extra];
          const joined = all.join('-');
          total += all.length + joined.length;
        }
        return total % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'strings', expected: expectedStringsPrimary(n), callExpr: 'runStringsPrimary(iterations)' },
        [
          { feature: 'strings:concat-and-slice', expected: expectedStringsConcatSlice(n), callExpr: 'runStringsConcatSlice(iterations)' },
          { feature: 'strings:last-index-of', expected: expectedStringsLastIndexOf(n), callExpr: 'runStringsLastIndexOf(iterations)' },
          { feature: 'strings:spread-and-split', expected: expectedStringsSpreadSplit(n), callExpr: 'runStringsSpreadSplit(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 6. Objects, Record literals, and object spreads
// ---------------------------------------------------------------------------

function expectedObjectsPrimary(n: number): number {
  const keys = ['alpha', 'beta', 'gamma'];
  const base = { alpha: 2, beta: 4, extra: 6 };
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = i % 17;
    const rec: Record<string, number> = {
      alpha: v + 1,
      beta: v + 3,
      gamma: v + 5,
    };
    const merged = { ...base, ...rec, delta: v + 7 };
    const k = keys[i % 3];
    total = (total + rec[k] + merged.alpha + merged.extra + merged.delta) % 1000003;
  }
  return total;
}

function expectedObjectsRecord(n: number): number {
  const keys = ['k0', 'k1', 'k2', 'k3'];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = i % 23;
    const rec: Record<string, number> = {
      k0: v + 1,
      k1: v + 2,
      k2: v + 4,
      k3: v + 8,
    };
    const picked = rec[keys[i % 4]];
    rec['k1'] = picked + 1;
    total = (total + picked + rec['k1']) % 1000003;
  }
  return total;
}

function expectedObjectsSpread(n: number): number {
  const defaults = { a: 1, b: 2, c: 3, d: 4 };
  let total = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 19;
    const patch = { b: m + 2, d: m + 5 };
    const combined = { ...defaults, ...patch, e: m + 9 };
    total = (total + combined.a + combined.b + combined.c + combined.d + combined.e) % 1000003;
  }
  return total;
}

function expectedObjectsPropertyAccess(n: number): number {
  const item = { x: 1, y: 2, z: 3, score: 0 };
  let total = 0;
  for (let i = 0; i < n; i++) {
    const step = i % 11;
    item.x = (item.x + step) % 1009;
    item.y = (item.y + item.x) % 1009;
    item.z = (item.z + 1) % 1009;
    item.score = (item.x + item.y + item.z) % 10007;
    total = (total + item.score) % 1000003;
  }
  return total;
}

export const objectsWorkload: BenchmarkWorkload = {
  id: 'objects',
  group: 'core',
  description: 'Plain objects, Record<string, T> literals, dynamic key reads, and object spreads',
  features: [
    'objects',
    'objects:record-literals',
    'objects:spread-merge',
    'objects:property-access',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      interface PointState {
        x: number;
        y: number;
        z: number;
        score: number;
      }

      function runObjectsPrimary(n: number): number {
        const keys = ['alpha', 'beta', 'gamma'];
        const base = { alpha: 2, beta: 4, extra: 6 };
        let total = 0;
        for (let i = 0; i < n; i++) {
          const v = i % 17;
          const rec: Record<string, number> = {
            alpha: v + 1,
            beta: v + 3,
            gamma: v + 5,
          };
          const merged = { ...base, ...rec, delta: v + 7 };
          const k = keys[i % 3];
          total = (total + rec[k] + merged.alpha + merged.extra + merged.delta) % 1000003;
        }
        return total;
      }

      function runObjectsRecord(n: number): number {
        const keys = ['k0', 'k1', 'k2', 'k3'];
        let total = 0;
        let v = 0;
        let keyIndex = 0;
        for (let i = 0; i < n; i++) {
          const rec: Record<string, number> = {
            k0: v + 1,
            k1: v + 2,
            k2: v + 4,
            k3: v + 8,
          };
          const picked = rec[keys[keyIndex]];
          rec['k1'] = picked + 1;
          total += picked + rec['k1'];
          v++;
          if (v === 23) v = 0;
          keyIndex++;
          if (keyIndex === 4) keyIndex = 0;
        }
        return total % 1000003;
      }

      function runObjectsSpread(n: number): number {
        const defaults = { a: 1, b: 2, c: 3, d: 4 };
        let total = 0;
        let bucket = 0;
        for (let i = 0; i < n; i++) {
          const patch = { b: bucket + 2, d: bucket + 5 };
          const combined = { ...defaults, ...patch, e: bucket + 9 };
          total += combined.a + combined.b + combined.c + combined.d + combined.e;
          bucket++;
          if (bucket === 19) bucket = 0;
        }
        return total % 1000003;
      }

      function runObjectsPropertyAccess(n: number): number {
        const item: PointState = { x: 1, y: 2, z: 3, score: 0 };
        let total = 0;
        for (let i = 0; i < n; i++) {
          const delta = i % 11;
          item.x = (item.x + delta) % 1009;
          item.y = (item.y + item.x) % 1009;
          item.z = (item.z + 1) % 1009;
          item.score = (item.x + item.y + item.z) % 10007;
          total = (total + item.score) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'objects', expected: expectedObjectsPrimary(n), callExpr: 'runObjectsPrimary(iterations)' },
        [
          { feature: 'objects:record-literals', expected: expectedObjectsRecord(n), callExpr: 'runObjectsRecord(iterations)' },
          { feature: 'objects:spread-merge', expected: expectedObjectsSpread(n), callExpr: 'runObjectsSpread(iterations)' },
          { feature: 'objects:property-access', expected: expectedObjectsPropertyAccess(n), callExpr: 'runObjectsPropertyAccess(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 7. Classes, inheritance, and method dispatch
// ---------------------------------------------------------------------------

function expectedClassesPrimary(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const x = i % 19;
    // Base(2): 2 + x
    const s0 = 2 + x;
    // Scaled(2, 3): (2 + x) * 3
    const s1 = (2 + x) * 3;
    // Offset(2, 3, 5): (2 + x) * 3 + 5
    const s2 = (2 + x) * 3 + 5;
    // Constructed Offset(x, 2, 7): (x + 1) * 2 + 7
    const c = (x + 1) * 2 + 7;
    total = (total + s0 + s1 + s2 + c) % 1000003;
  }
  return total;
}

function expectedClassesConstruct(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const x = i % 23;
    const base = x + 3;
    const scale = (i % 4) + 1;
    const offset = 5;
    total = (total + base * scale + offset) % 1000003;
  }
  return total;
}

function expectedClassesDispatch(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const x = i % 17;
    const r0 = 2 + x;
    const r1 = (3 + x) * 2;
    const r2 = (4 + x) * 3 + 5;
    total = (total + r0 + r1 + r2) % 1000003;
  }
  return total;
}

function expectedClassesSuperChain(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const x = i % 29;
    const r = (5 + x) * 4 + 9;
    total = (total + r) % 1000003;
  }
  return total;
}

export const classesWorkload: BenchmarkWorkload = {
  id: 'classes',
  group: 'core',
  description: 'Classes, multi-level inheritance, super chains, and polymorphic method dispatch',
  features: [
    'classes',
    'classes:construct-and-fields',
    'classes:inheritance-dispatch',
    'classes:super-chain',
  ],
  canaryIterations: 150,
  inDepthIterations: 600,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      class BaseNode {
        baseVal: number;
        constructor(baseVal: number) {
          this.baseVal = baseVal;
        }
        score(x: number): number {
          return this.baseVal + x;
        }
      }

      class ScaledNode extends BaseNode {
        scale: number;
        constructor(baseVal: number, scale: number) {
          super(baseVal);
          this.scale = scale;
        }
        score(x: number): number {
          return super.score(x) * this.scale;
        }
      }

      class OffsetNode extends ScaledNode {
        offset: number;
        constructor(baseVal: number, scale: number, offset: number) {
          super(baseVal, scale);
          this.offset = offset;
        }
        score(x: number): number {
          return super.score(x) + this.offset;
        }
      }

      function runClassesPrimary(n: number): number {
        const nodes: BaseNode[] = [
          new BaseNode(2),
          new ScaledNode(2, 3),
          new OffsetNode(2, 3, 5),
        ];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const x = i % 19;
          let s = 0;
          for (let j = 0; j < nodes.length; j++) {
            s = s + nodes[j].score(x);
          }
          const created = new OffsetNode(x, 2, 7);
          total = (total + s + created.score(1)) % 1000003;
        }
        return total;
      }

      function runClassesConstruct(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          const x = i % 23;
          const node = new OffsetNode(x + 3, (i % 4) + 1, 5);
          total = (total + node.baseVal * node.scale + node.offset) % 1000003;
        }
        return total;
      }

      function runClassesDispatch(n: number): number {
        const nodes: BaseNode[] = [
          new BaseNode(2),
          new ScaledNode(3, 2),
          new OffsetNode(4, 3, 5),
        ];
        let total = 0;
        for (let i = 0; i < n; i++) {
          const x = i % 17;
          total = (total + nodes[0].score(x) + nodes[1].score(x) + nodes[2].score(x)) % 1000003;
        }
        return total;
      }

      function runClassesSuperChain(n: number): number {
        const leaf = new OffsetNode(5, 4, 9);
        let total = 0;
        for (let i = 0; i < n; i++) {
          total = (total + leaf.score(i % 29)) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'classes', expected: expectedClassesPrimary(n), callExpr: 'runClassesPrimary(iterations)' },
        [
          { feature: 'classes:construct-and-fields', expected: expectedClassesConstruct(n), callExpr: 'runClassesConstruct(iterations)' },
          { feature: 'classes:inheritance-dispatch', expected: expectedClassesDispatch(n), callExpr: 'runClassesDispatch(iterations)' },
          { feature: 'classes:super-chain', expected: expectedClassesSuperChain(n), callExpr: 'runClassesSuperChain(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 8. Nullish coalescing, ternary, and logical operators
// ---------------------------------------------------------------------------

function expectedOperatorsPrimary(n: number): number {
  let total = 0;
  let rhsCalls = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 6;
    const maybeA: number | undefined = m % 2 === 0 ? undefined : m * 3;
    const maybeB: number | undefined = m % 3 === 0 ? undefined : m + 5;
    const coal = maybeA ?? maybeB ?? 11;
    let tern = 0;
    tern = m > 2 ? coal * 2 : coal + 4;
    const pass = m > 1 && (rhsCalls++, m < 5);
    const guard = m === 0 || (rhsCalls++, m === 4);
    total = (total + coal + tern + (pass ? 3 : 1) + (guard ? 5 : 2)) % 1000003;
  }
  return (total + rhsCalls) % 1000003;
}

function expectedOperatorsNullish(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 6;
    const a: number | undefined = m === 0 || m === 3 ? undefined : m + 1;
    const b: number | undefined = m === 0 ? undefined : m * 2;
    const r1 = a ?? 9;
    let r2 = 0;
    r2 = a ?? b ?? 13;
    total = (total + r1 + r2) % 1000003;
  }
  return total;
}

function expectedOperatorsTernary(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 9;
    let lifted = 0;
    lifted = m < 3 ? m + 10 : m < 6 ? m * 2 : m + 1;
    const expr = m % 2 === 0 ? lifted + 3 : lifted - 1;
    total = (total + lifted + expr) % 1000003;
  }
  return total;
}

function expectedOperatorsLogical(n: number): number {
  let total = 0;
  let evaluated = 0;
  for (let i = 0; i < n; i++) {
    const m = i % 5;
    const okAnd = m > 1 && (evaluated++, m < 4);
    const okOr = m === 0 || (evaluated++, m === 3);
    total = (total + (okAnd ? 7 : 2) + (okOr ? 11 : 3)) % 1000003;
  }
  return (total + evaluated) % 1000003;
}

export const operatorsWorkload: BenchmarkWorkload = {
  id: 'operators',
  group: 'core',
  description: 'Nullish coalescing (??), ternary (?:), and logical (&& / ||) short-circuiting',
  features: [
    'operators',
    'operators:nullish-coalescing',
    'operators:ternary',
    'operators:logical',
  ],
  canaryIterations: 120,
  inDepthIterations: 480,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function runOperatorsPrimary(n: number): number {
        let total = 0;
        const tracker = { rhsCalls: 0 };
        const probeLt5 = (val: number): boolean => {
          tracker.rhsCalls = tracker.rhsCalls + 1;
          return val < 5;
        };
        const probeEq4 = (val: number): boolean => {
          tracker.rhsCalls = tracker.rhsCalls + 1;
          return val === 4;
        };
        for (let i = 0; i < n; i++) {
          const bucket = i % 6;
          const maybeA: number | undefined = bucket % 2 === 0 ? undefined : bucket * 3;
          const maybeB: number | undefined = bucket % 3 === 0 ? undefined : bucket + 5;
          const coal = maybeA ?? maybeB ?? 11;
          let tern = 0;
          tern = bucket > 2 ? coal * 2 : coal + 4;
          const pass = bucket > 1 && probeLt5(bucket);
          const guard = bucket === 0 || probeEq4(bucket);
          total = (total + coal + tern + (pass ? 3 : 1) + (guard ? 5 : 2)) % 1000003;
        }
        return (total + tracker.rhsCalls) % 1000003;
      }

      function runOperatorsNullish(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          const bucket = i % 6;
          const a: number | undefined = bucket === 0 || bucket === 3 ? undefined : bucket + 1;
          const b: number | undefined = bucket === 0 ? undefined : bucket * 2;
          const r1 = a ?? 9;
          let r2 = 0;
          r2 = a ?? b ?? 13;
          total = (total + r1 + r2) % 1000003;
        }
        return total;
      }

      function runOperatorsTernary(n: number): number {
        let total = 0;
        for (let i = 0; i < n; i++) {
          const bucket = i % 9;
          let lifted = 0;
          lifted = bucket < 3 ? bucket + 10 : bucket < 6 ? bucket * 2 : bucket + 1;
          const expr = bucket % 2 === 0 ? lifted + 3 : lifted - 1;
          total = (total + lifted + expr) % 1000003;
        }
        return total;
      }

      function runOperatorsLogical(n: number): number {
        let total = 0;
        const tracker = { evaluated: 0 };
        const checkLt4 = (val: number): boolean => {
          tracker.evaluated = tracker.evaluated + 1;
          return val < 4;
        };
        const checkEq3 = (val: number): boolean => {
          tracker.evaluated = tracker.evaluated + 1;
          return val === 3;
        };
        for (let i = 0; i < n; i++) {
          const bucket = i % 5;
          const okAnd = bucket > 1 && checkLt4(bucket);
          const okOr = bucket === 0 || checkEq3(bucket);
          total = (total + (okAnd ? 7 : 2) + (okOr ? 11 : 3)) % 1000003;
        }
        return (total + tracker.evaluated) % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'operators', expected: expectedOperatorsPrimary(n), callExpr: 'runOperatorsPrimary(iterations)' },
        [
          { feature: 'operators:nullish-coalescing', expected: expectedOperatorsNullish(n), callExpr: 'runOperatorsNullish(iterations)' },
          { feature: 'operators:ternary', expected: expectedOperatorsTernary(n), callExpr: 'runOperatorsTernary(iterations)' },
          { feature: 'operators:logical', expected: expectedOperatorsLogical(n), callExpr: 'runOperatorsLogical(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 9. Numeric and epoch arithmetic
// ---------------------------------------------------------------------------

function expectedNumericPrimary(n: number): number {
  const baseEpochMs = 1700000000000.0;
  let counter = 10;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = (i % 41) + 1;
    const b = (i % 17) + 2;
    counter++;
    const afterInc = counter;
    counter--;
    const afterDec = counter;
    const mathVal = Math.min(Math.max(a * b, 10), 400) + Math.abs(a - b) + Math.floor((a * 3) / 2);
    const offsetSec = (i % 1800) + 1;
    const tsMs = baseEpochMs + offsetSec * 1000;
    const recoveredSec = Math.floor((tsMs - baseEpochMs) / 1000);
    total = (total + mathVal + afterInc + afterDec + recoveredSec) % 1000003;
  }
  return total;
}

function expectedNumericIntMath(n: number): number {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = (i % 53) + 1;
    const b = (i % 19) + 1;
    const q = Math.floor((a * 7 + b) / 3);
    const d = Math.abs(a - b * 2);
    const clamped = Math.min(Math.max(q + d, 5), 250);
    total = (total + clamped + (a * b) % 97) % 1000003;
  }
  return total;
}

function expectedNumericFloatInc(n: number): number {
  let idx = 5;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    idx++;
    const p1 = idx;
    idx++;
    const p2 = idx;
    idx--;
    const p3 = idx;
    idx--;
    const p4 = idx;
    const scaled = Math.floor(((i % 20) + 0.5) * 4.0);
    acc = (acc + p1 + p2 + p3 + p4 + scaled) % 1000003;
  }
  return acc;
}

function expectedNumericEpoch(n: number): number {
  const baseMs = 1700000000000.0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const hours = i % 24;
    const minutes = i % 60;
    const seconds = i % 60;
    const offsetSec = hours * 3600 + minutes * 60 + seconds;
    const epochMs = baseMs + offsetSec * 1000;
    const diffSec = Math.floor((epochMs - baseMs) / 1000);
    const wholeMin = Math.floor(diffSec / 60);
    total = (total + wholeMin + (diffSec % 60)) % 1000003;
  }
  return total;
}

export const numericWorkload: BenchmarkWorkload = {
  id: 'numeric',
  group: 'core',
  description: 'Integer/float math, increment/decrement statements, and epoch arithmetic',
  features: [
    'numeric',
    'numeric:int-and-math',
    'numeric:float-and-inc',
    'numeric:epoch-arithmetic',
  ],
  canaryIterations: 120,
  inDepthIterations: 480,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function runNumericPrimary(n: number): number {
        const baseEpochMs = 1700000000000.0;
        let counter = 10;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const a = (i % 41) + 1;
          const b = (i % 17) + 2;
          counter++;
          const afterInc = counter;
          counter--;
          const afterDec = counter;
          const mathVal = Math.min(Math.max(a * b, 10), 400) + Math.abs(a - b) + Math.floor((a * 3) / 2);
          const offsetSec = (i % 1800) + 1;
          const tsMs = baseEpochMs + offsetSec * 1000;
          const recoveredSec = Math.floor((tsMs - baseEpochMs) / 1000);
          total = (total + mathVal + afterInc + afterDec + recoveredSec) % 1000003;
        }
        return total;
      }

      // The product remainder contributes to the checksum independently of the math under test.
      function numericChecksumSeed(n: number): number {
        let seed = 0;
        for (let i = 0; i < n; i++) {
          const a = (i % 53) + 1;
          const b = (i % 19) + 1;
          seed += (a * b) % 97;
        }
        return seed;
      }

      function runNumericIntMath(n: number, seed: number): number {
        let total = seed;
        let a = 1;
        let b = 1;
        for (let i = 0; i < n; i++) {
          const q = Math.floor((a * 7 + b) / 3);
          const d = Math.abs(a - b * 2);
          const clamped = Math.min(Math.max(q + d, 5), 250);
          total += clamped;
          a++;
          if (a === 54) a = 1;
          b++;
          if (b === 20) b = 1;
        }
        return total % 1000003;
      }

      function runNumericFloatInc(n: number): number {
        let idx = 5;
        let acc = 0;
        for (let i = 0; i < n; i++) {
          idx++;
          const p1 = idx;
          idx++;
          const p2 = idx;
          idx--;
          const p3 = idx;
          idx--;
          const p4 = idx;
          const scaled = Math.floor(((i % 20) + 0.5) * 4.0);
          acc = (acc + p1 + p2 + p3 + p4 + scaled) % 1000003;
        }
        return acc;
      }

      function runNumericEpoch(n: number): number {
        const baseMs = 1700000000000.0;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const hours = i % 24;
          const minutes = i % 60;
          const seconds = i % 60;
          const offsetSec = hours * 3600 + minutes * 60 + seconds;
          const epochMs = baseMs + offsetSec * 1000;
          const diffSec = Math.floor((epochMs - baseMs) / 1000);
          const wholeMin = Math.floor(diffSec / 60);
          total = (total + wholeMin + (diffSec % 60)) % 1000003;
        }
        return total;
      }
      ${renderMainEntries(
        params,
        { feature: 'numeric', expected: expectedNumericPrimary(n), callExpr: 'runNumericPrimary(iterations)' },
        [
          {
            feature: 'numeric:int-and-math',
            expected: expectedNumericIntMath(n),
            setup: 'const seed = numericChecksumSeed(iterations);',
            callExpr: 'runNumericIntMath(iterations, seed)',
          },
          { feature: 'numeric:float-and-inc', expected: expectedNumericFloatInc(n), callExpr: 'runNumericFloatInc(iterations)' },
          { feature: 'numeric:epoch-arithmetic', expected: expectedNumericEpoch(n), callExpr: 'runNumericEpoch(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// ---------------------------------------------------------------------------
// 10. Synchronous try/finally
// ---------------------------------------------------------------------------

function expectedTryFinallyPrimary(n: number): number {
  let total = 0;
  let cleanups = 0;
  let recovered = 0;
  for (let i = 0; i < n; i++) {
    const v = (i % 13) + 1;
    // Normal try/finally
    total = (total + v * 2) % 1000003;
    cleanups += 1;
    // try/catch/finally with periodic throw
    if (i % 8 === 0) {
      recovered += 1;
      total = (total + 5) % 1000003;
    } else {
      total = (total + v) % 1000003;
    }
    cleanups += 1;
  }
  return (total + cleanups * 3 + recovered * 7) % 1000003;
}

function expectedTryFinallyNormal(n: number): number {
  let total = 0;
  let cleanups = 0;
  for (let i = 0; i < n; i++) {
    total = (total + (i % 17) + 1) % 1000003;
    cleanups += 1;
  }
  return (total + cleanups * 5) % 1000003;
}

function expectedTryFinallyCatch(n: number): number {
  let total = 0;
  let cleanups = 0;
  let caught = 0;
  for (let i = 0; i < n; i++) {
    if (i % 4 === 0) {
      caught += 1;
      total = (total + 9) % 1000003;
    } else {
      total = (total + (i % 11) + 2) % 1000003;
    }
    cleanups += 1;
  }
  return (total + cleanups * 3 + caught * 11) % 1000003;
}

function expectedTryFinallyNested(n: number): number {
  let total = 0;
  let outerCleanups = 0;
  let innerCleanups = 0;
  for (let i = 0; i < n; i++) {
    total = (total + (i % 19) + 3) % 1000003;
    innerCleanups += 1;
    outerCleanups += 1;
  }
  return (total + innerCleanups * 2 + outerCleanups * 5) % 1000003;
}

export const tryFinallyWorkload: BenchmarkWorkload = {
  id: 'try-finally',
  group: 'core',
  description: 'Synchronous try/finally normal fallthrough, catch recovery, and nesting',
  features: [
    'try-finally',
    'try-finally:normal-path',
    'try-finally:catch-recovery',
    'try-finally:nested',
  ],
  canaryIterations: 180,
  inDepthIterations: 720,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function runTryFinallyPrimary(n: number): number {
        let total = 0;
        let cleanups = 0;
        let recovered = 0;
        for (let i = 0; i < n; i++) {
          const v = (i % 13) + 1;
          try {
            total = (total + v * 2) % 1000003;
          } finally {
            cleanups = cleanups + 1;
          }
          try {
            if (i % 8 === 0) {
              throw 'boom';
            }
            total = (total + v) % 1000003;
          } catch (_e) {
            recovered = recovered + 1;
            total = (total + 5) % 1000003;
          } finally {
            cleanups = cleanups + 1;
          }
        }
        return (total + cleanups * 3 + recovered * 7) % 1000003;
      }

      function runTryFinallyNormal(n: number): number {
        let total = 0;
        let cleanups = 0;
        for (let i = 0; i < n; i++) {
          try {
            total = (total + (i % 17) + 1) % 1000003;
          } finally {
            cleanups = cleanups + 1;
          }
        }
        return (total + cleanups * 5) % 1000003;
      }

      function runTryFinallyCatch(n: number): number {
        let total = 0;
        let cleanups = 0;
        let caught = 0;
        for (let i = 0; i < n; i++) {
          try {
            if (i % 4 === 0) {
              throw 'err';
            }
            total = (total + (i % 11) + 2) % 1000003;
          } catch (_e) {
            caught = caught + 1;
            total = (total + 9) % 1000003;
          } finally {
            cleanups = cleanups + 1;
          }
        }
        return (total + cleanups * 3 + caught * 11) % 1000003;
      }

      function runTryFinallyNested(n: number): number {
        let total = 0;
        let outerCleanups = 0;
        let innerCleanups = 0;
        for (let i = 0; i < n; i++) {
          try {
            try {
              total = (total + (i % 19) + 3) % 1000003;
            } finally {
              innerCleanups = innerCleanups + 1;
            }
          } finally {
            outerCleanups = outerCleanups + 1;
          }
        }
        return (total + innerCleanups * 2 + outerCleanups * 5) % 1000003;
      }
      ${renderMainEntries(
        params,
        { feature: 'try-finally', expected: expectedTryFinallyPrimary(n), callExpr: 'runTryFinallyPrimary(iterations)' },
        [
          { feature: 'try-finally:normal-path', expected: expectedTryFinallyNormal(n), callExpr: 'runTryFinallyNormal(iterations)' },
          { feature: 'try-finally:catch-recovery', expected: expectedTryFinallyCatch(n), callExpr: 'runTryFinallyCatch(iterations)' },
          { feature: 'try-finally:nested', expected: expectedTryFinallyNested(n), callExpr: 'runTryFinallyNested(iterations)' },
        ],
      )}
      `,
      ),
    ];
  },
};

// Keep this separate from fallthrough so the PR canary times successful returns.
export const finallyReturnWorkload: BenchmarkWorkload = {
  id: 'finally-return',
  group: 'core',
  description: 'Recursive and local returns through synchronous finally blocks',
  features: ['finally-return', 'finally-return:local'],
  // Time both paths in a single compilation. The local case needs enough work for a millisecond timer.
  includeSubcasesInCanary: true,
  canaryIterations: 600,
  inDepthIterations: 2400,
  createFiles: (params: WorkloadRunParams) => {
    const n = params.iterations;
    return [
      new HsTestFile(
        'source/main.ts',
        `
      // hs:no-module
      function resolveValue(depth: number, state: { cleanups: number }): number {
        if (depth > 0) {
          try {
            return resolveValue(depth - 1, state);
          } finally {
            state.cleanups++;
          }
        }
        const value = 7;
        try {
          return value;
        } finally {
          state.cleanups++;
        }
      }

      function runReturns(n: number, depth: number): number {
        const state = { cleanups: 0 };
        let sum = 0;
        for (let i = 0; i < n; i++) {
          sum += resolveValue(depth, state);
        }
        return sum + state.cleanups;
      }
      ${renderEntries(params, [
        { feature: 'finally-return', expected: n * (7 + 4), callExpr: 'runReturns(iterations, 3)' },
        { feature: 'finally-return:local', expected: n * (7 + 1), callExpr: 'runReturns(iterations, 0)' },
      ])}
      `,
      ),
    ];
  },
};

export const CORE_WORKLOADS: BenchmarkWorkload[] = [
  closuresWorkload,
  equalityWorkload,
  stringGuardsWorkload,
  controlFlowWorkload,
  callsWorkload,
  arraysWorkload,
  stringsWorkload,
  objectsWorkload,
  classesWorkload,
  operatorsWorkload,
  numericWorkload,
  tryFinallyWorkload,
  finallyReturnWorkload,
];
