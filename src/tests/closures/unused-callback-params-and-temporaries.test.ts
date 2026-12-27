import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { detectClosureParamUsage, isValidStandaloneBrsCallStatement } from '../../emitter/brs-utils';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

interface UnusedBrsVar {
  varName: string;
  kind: 'param' | 'local';
}

/**
 * Scans generated BrightScript functions and subs for declared parameters or
 * assigned local variables that are never read within their own function scope.
 * Mirrors Roku's compile-time unused-variable warnings so tests can assert that
 * compiler-generated parameters/temporaries emit zero warnings while unused
 * application variables remain visible.
 */
function findUnusedBrsVariables(brs: string): UnusedBrsVar[] {
  const tokens: Array<{ type: 'nl' | 'str' | 'id' | 'num' | 'sym'; text: string; lower?: string }> = [];
  let i = 0;
  while (i < brs.length) {
    const ch = brs[i];
    if (ch === '\n') {
      tokens.push({ type: 'nl', text: '\n' });
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === "'") {
      while (i < brs.length && brs[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < brs.length) {
        if (brs[i] === '"') {
          i++;
          if (brs[i] === '"') {
            i++;
            continue;
          }
          break;
        }
        i++;
      }
      tokens.push({ type: 'str', text: '""' });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < brs.length && /[A-Za-z0-9_]/.test(brs[j])) j++;
      const word = brs.slice(i, j);
      if (/[&$%!#]/.test(brs[j] || '')) j++;
      tokens.push({ type: 'id', text: word, lower: word.toLowerCase() });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < brs.length && /[0-9.]/.test(brs[j])) j++;
      tokens.push({ type: 'num', text: brs.slice(i, j) });
      i = j;
      continue;
    }
    tokens.push({ type: 'sym', text: ch });
    i++;
  }

  const stack: Array<{
    params: Set<string>;
    declared: Map<string, string>;
    reads: Set<string>;
  }> = [];
  const findings: UnusedBrsVar[] = [];
  const keywords = new Set([
    'function', 'sub', 'end', 'if', 'then', 'else', 'elseif', 'for', 'each', 'in', 'to', 'step',
    'while', 'return', 'true', 'false', 'invalid', 'and', 'or', 'not', 'mod', 'as', 'dim', 'print',
    'try', 'catch', 'throw', 'exit', 'continue', 'goto', 'stop', 'let', 'rem', 'new', 'm', 'global',
  ]);

  let idx = 0;
  while (idx < tokens.length) {
    const t = tokens[idx];
    const prev = idx > 0 ? tokens[idx - 1] : null;
    const next = idx + 1 < tokens.length ? tokens[idx + 1] : null;

    if (t.type === 'id' && (t.lower === 'function' || t.lower === 'sub')) {
      if (prev && prev.type === 'id' && prev.lower === 'end') {
        const fn = stack.pop();
        if (fn) {
          for (const [k, orig] of fn.declared) {
            if (!fn.reads.has(k)) {
              findings.push({ varName: orig, kind: fn.params.has(k) ? 'param' : 'local' });
            }
          }
        }
        idx++;
        continue;
      }
      if ((!prev || (prev.text !== '.' && !(prev.type === 'id' && prev.lower === 'as'))) && (!next || next.text !== ':')) {
        let p = idx + 1;
        if (p < tokens.length && tokens[p].type === 'id') {
          p++;
        }
        const params = new Set<string>();
        const declared = new Map<string, string>();
        if (p < tokens.length && tokens[p].text === '(') {
          p++;
          let depth = 1;
          let expectParam = true;
          while (p < tokens.length && depth > 0) {
            const pt = tokens[p];
            if (pt.text === '(') depth++;
            else if (pt.text === ')') {
              depth--;
              if (depth === 0) {
                p++;
                break;
              }
            } else if (depth === 1 && pt.text === ',') {
              expectParam = true;
            } else if (depth === 1 && expectParam && pt.type === 'id' && pt.lower) {
              params.add(pt.lower);
              declared.set(pt.lower, pt.text);
              expectParam = false;
            }
            p++;
          }
        }
        stack.push({ params, declared, reads: new Set() });
        idx = p;
        continue;
      }
    }

    const cur = stack[stack.length - 1];
    if (cur && t.type === 'id' && t.lower && (!keywords.has(t.lower) || (t.lower === 'm' && cur.params.has('m')))) {
      const afterDot = prev && prev.text === '.';
      const atStmtStart = !prev || prev.type === 'nl' || prev.text === ':' || (prev.type === 'id' && prev.lower === 'then');
      const isSimpleAssign = atStmtStart && next && next.text === '=';
      const isCatchVar = prev && prev.type === 'id' && prev.lower === 'catch';
      const isForVar = prev && prev.type === 'id' && (prev.lower === 'for' || prev.lower === 'each');
      const isObjKey = next && next.text === ':' && prev && (prev.text === '{' || prev.text === ',' || prev.type === 'nl');
      if (isForVar) {
        // Loop counters are implicitly read by the loop condition/increment in BrightScript.
        cur.reads.add(t.lower);
      } else if (isSimpleAssign || isCatchVar) {
        if (!cur.declared.has(t.lower)) cur.declared.set(t.lower, t.text);
      } else if (!afterDot && !isObjKey) {
        cur.reads.add(t.lower);
      }
    }
    idx++;
  }

  return findings;
}

async function transpileOnly(files: HsTestFile[]): Promise<Record<string, string>> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false);
    const out: Record<string, string> = {};
    for (const file of files) {
      out[file.path] = file.hsFile?.transpiledCode ?? '';
    }
    return out;
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

describe('unused-variable warnings in generated BrightScript callbacks and statements', () => {
  it('tracks an explicit receiver parameter independently of the implicit m', () => {
    expect(findUnusedBrsVariables('function read(m)\nreturn m.value\nend function')).toEqual([]);
    expect(findUnusedBrsVariables('function read(m)\nreturn 1\nend function')).toEqual([{ varName: 'm', kind: 'param' }]);
  });

  it('transpiles the ticket repro without unused callback parameters or temporaries and executes identically to TypeScript', async () => {
    const reproSource = `
      const state = { rows: [] as number[] };
      export function addAndRead(n: number) {
        const read = () => n;
        state.rows.push(n);
        return read();
      }
      export function getRows() {
        return state.rows;
      }
    `;

    const emitted = await transpileOnly([new HsTestFile('source/repro.ts', reproSource)]);
    const brs = emitted['source/repro.ts'];

    // Zero-arg capturing callback omits unused `arguments` parameter and passes paramMode = 1
    expect(brs).toMatch(/hs_function_create\(function\(__hsScope\)\s*\n\s*return __hsScope\.vars\["n"\]/);
    expect(brs).not.toContain('function(__hsScope, arguments)');

    // Discarded state.rows.push(n) hoists receiver into a used temp instead of assigning push() result
    expect(brs).toMatch(/(hs_tmp_\d+) = __hs_m_repro_\d+\(\)\.state\.rows\s*\n\s*\1\.push\(n\)/);
    expect(brs).not.toMatch(/hs_tmp_\d+ = __hs_m_repro_\d+\(\)\.state\.rows\.push\(n\)/);

    // Zero unused BrightScript variables across the emitted module
    expect(findUnusedBrsVariables(brs)).toEqual([]);

    // Runtime verification: calling addAndRead(3) appends 3 exactly once and returns 3
    await transpileAndRunBrs([
      new HsTestFile('source/repro.ts', reproSource),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { addAndRead, getRows } from './repro';
        function _main() {
          const first = addAndRead(3);
          const countAfterFirst = getRows().length;
          const firstRow = getRows()[0];
          const second = addAndRead(7);
          const countAfterSecond = getRows().length;
          const secondRow = getRows()[1];
          ht_return([
            ht_testResult(first, 3, 'addAndRead(3) returns 3'),
            ht_testResult(countAfterFirst, 1, 'addAndRead(3) appends exactly once'),
            ht_testResult(firstRow, 3, 'appended row is 3'),
            ht_testResult(second, 7, 'addAndRead(7) returns 7'),
            ht_testResult(countAfterSecond, 2, 'second call appends once'),
            ht_testResult(secondRow, 7, 'second row is 7'),
          ]);
        }
      `),
    ]);
  });

  it('omits unused synthetic parameters for all four closure param modes while preserving invocation arity, binding, and nested closures', async () => {
    const callbacksSource = `
      class Counter {
        base = 100;
        makeZeroArgThisReader() {
          return () => this.base;
        }
      }

      export function exerciseClosures(n: number) {
        const readConst = () => 42;
        const readScope = () => n;
        const readArg = (x: number) => x * 2;
        const readBoth = (x: number) => x + n;

        const nestedOuterNoArgs = () => {
          const innerWithArg = (v: number) => v + 1;
          return innerWithArg(5);
        };

        const nestedForwardScope = () => {
          return () => n + 10;
        };

        const counter = new Counter();
        const readThis = counter.makeZeroArgThisReader();

        // Extra arguments passed to zero-arg callbacks must still be accepted cleanly
        const asAny0: any = readConst;
        const asAny1: any = readScope;
        const boundScope = readScope.bind({ ignored: true });
        const boundArg = readArg.bind({ ignored: true });

        // Pass a stored zero-arg closure to Array.prototype.map so hs_closure_call receives [item, index, arr]
        const mapped = [1, 2, 3].map(readScope);

        return {
          c0: readConst(),
          // hs:disable-next-line HS-1163
          c0Extra: asAny0(1, 2, 3),
          c1: readScope(),
          // hs:disable-next-line HS-1163
          c1Extra: asAny1(9, 8),
          c1Bound: boundScope(),
          c2: readArg(6),
          c2Bound: boundArg(7),
          c3: readBoth(4),
          nested: nestedOuterNoArgs(),
          forwarded: nestedForwardScope()(),
          fromThis: readThis(),
          mappedSum: mapped[0] + mapped[1] + mapped[2],
        };
      }
    `;

    const emitted = await transpileOnly([new HsTestFile('source/callbacks.ts', callbacksSource)]);
    const brs = emitted['source/callbacks.ts'];

    // Verify all 4 signatures appear as expected
    expect(brs).toContain('hs_function_create(function()');
    expect(brs).toContain('hs_function_create(function(__hsScope)');
    expect(brs).toContain('hs_function_create(function(arguments)');
    expect(brs).toContain('hs_function_create(function(__hsScope, arguments)');

    // No compiler-generated unused parameters or temporaries
    expect(findUnusedBrsVariables(brs)).toEqual([]);

    await transpileAndRunBrs([
      new HsTestFile('source/callbacks.ts', callbacksSource),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { exerciseClosures } from './callbacks';
        function _main() {
          const r = exerciseClosures(3);
          ht_return([
            ht_testResult(r.c0, 42, 'paramMode 0 call'),
            ht_testResult(r.c0Extra, 42, 'paramMode 0 ignores extra args'),
            ht_testResult(r.c1, 3, 'paramMode 1 call'),
            ht_testResult(r.c1Extra, 3, 'paramMode 1 ignores extra args'),
            ht_testResult(r.c1Bound, 3, 'paramMode 1 preserves paramMode across bind'),
            ht_testResult(r.c2, 12, 'paramMode 2 call'),
            ht_testResult(r.c2Bound, 14, 'paramMode 2 preserves paramMode across bind'),
            ht_testResult(r.c3, 7, 'paramMode 3 call'),
            ht_testResult(r.nested, 6, 'nested closure with inner arg and outer 0-arg'),
            ht_testResult(r.forwarded, 13, 'nested closure forwarding outer __hsScope'),
            ht_testResult(r.fromThis, 100, 'zero-arg arrow preserves this binding'),
            ht_testResult(r.mappedSum, 9, 'zero-arg array callback works with extra callback args'),
          ]);
        }
      `),
    ]);
  });

  it('avoids unused temporaries for discarded method calls, optional chains, and dynamic zero-arg calls while keeping app unused-variable warnings visible', async () => {
    const mixedSource = `
      class Bucket {
        items: number[] = [];
        add(v: number): number {
          this.items.push(v);
          return this.items.length;
        }
        clear(): void {
          this.items = [];
        }
      }

      const bucket = new Bucket();
      const state = { rows: [] as number[] };
      function getBucket(): Bucket { return bucket; }
      function getAnyBucket(): any { return bucket; }

      export function runMixed(n: number, maybeBucket: Bucket | undefined, unusedAppParam: number) {
        const unusedAppLocal = 99;
        const readN = () => n;

        // Chained non-optional method calls
        state.rows.push(n);
        bucket.add(n);
        getBucket().items.push(n + 1);

        // Standalone lowered call statements (must not get unused temp)
        state.rows.push(n + 2, n + 3);
        // hs:disable-next-line HS-1163
        getAnyBucket().clear();
        // hs:disable-next-line HS-1163
        getAnyBucket().add(n + 4);

        // Optional-chain statement calls (must use hs_discard, not unused temp)
        maybeBucket?.add(n + 5);
        maybeBucket?.items?.push(n + 6);

        return readN() + state.rows.length + bucket.items.length;
      }
    `;

    const emitted = await transpileOnly([new HsTestFile('source/mixed.ts', mixedSource)]);
    const brs = emitted['source/mixed.ts'];

    // Zero-arg dynamic call omits unused __hs_a in fallback
    expect(brs).toContain('function(__hs_r)\n');
    // Optional-chain statements use hs_discard(...) instead of an unused hs_tmp assignment
    expect(brs).toContain('hs_discard(');
    // Standalone hs_array_push / hs_dynamic_invoke calls are not wrapped in hs_tmp = ...
    expect(brs).not.toMatch(/hs_tmp_\d+\s*=\s*hs_array_push\(/);
    expect(brs).not.toMatch(/hs_tmp_\d+\s*=\s*hs_dynamic_invoke\(/);

    // Only the two intentional application unused variables remain reported
    const unused = findUnusedBrsVariables(brs);
    expect(unused).toEqual([
      { varName: 'unusedAppParam', kind: 'param' },
      { varName: 'unusedAppLocal', kind: 'local' },
    ]);

    await transpileAndRunBrs([
      new HsTestFile('source/mixed.ts', mixedSource),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { runMixed } from './mixed';
        function _main() {
          const resultWhenUndefined = runMixed(10, undefined, 0);
          ht_return([
            // readN()=10 + state.rows.length=3 (10, 12, 13) + bucket.items.length=1 (14 after clear)
            ht_testResult(resultWhenUndefined, 14, 'mixed discarded calls execute once and short-circuit optional chains'),
          ]);
        }
      `),
    ]);
  });

  it('keeps opt-in async zero-arg arrow callbacks working without unused parameters', async () => {
    const asyncSource = `
      async function getBase(): Promise<number> {
        return 5;
      }
      export async function runAsyncCallbacks(n: number): Promise<number> {
        const readConst = async () => {
          const b = await getBase();
          return b + 1;
        };
        const readCaptured = async () => {
          const b = await getBase();
          return b + n;
        };
        const a = await readConst();
        const b = await readCaptured();
        return a + b;
      }
    `;

    const builder = new ProgramBuilder();
    let asyncBrs = '';
    try {
      const f = new HsTestFile('source/asyncCallbacks.ts', asyncSource);
      await builder.runTestFiles([f], false, { transpileOptions: { enableAsyncAwait: true } });
      asyncBrs = f.hsFile?.transpiledCode ?? '';
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }

    expect(asyncBrs).toContain('hs_function_create(function()');
    expect(asyncBrs).toContain('hs_function_create(function(__hsScope)');
    expect(findUnusedBrsVariables(asyncBrs)).toEqual([]);

    const promisesStub = new HsTestFile(
      'source/promises.ts',
      fs.readFileSync(path.resolve(__dirname, './promises-stub.ts'), 'utf-8')
    );

    await transpileAndRunBrs(
      [
        promisesStub,
        new HsTestFile('source/asyncCallbacks.ts', asyncSource),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { HsPromise } from './promises';
          import { runAsyncCallbacks } from './asyncCallbacks';
          function _main() {
            const out = { value: -1 };
            runAsyncCallbacks(4).then((v) => {
              out.value = v;
            });
            ht_asyncDrain();
            ht_return([
              ht_testResult(out.value, 15, 'async zero-arg callbacks resolve (5+1)+(5+4)=15'),
            ]);
          }
        `),
      ],
      undefined,
      true,
      undefined,
      false,
      { transpileOptions: { enableAsyncAwait: true } }
    );
  });

  it('unit-tests BrightScript lexical helpers for closure param detection and standalone call validation', () => {
    expect(detectClosureParamUsage('return 42')).toEqual({
      usesScope: false,
      usesArguments: false,
      paramMode: 0,
      paramsText: '',
    });
    expect(detectClosureParamUsage('return __hsScope.vars["n"]')).toEqual({
      usesScope: true,
      usesArguments: false,
      paramMode: 1,
      paramsText: '__hsScope',
    });
    expect(detectClosureParamUsage('return arguments[0]')).toEqual({
      usesScope: false,
      usesArguments: true,
      paramMode: 2,
      paramsText: 'arguments',
    });
    expect(detectClosureParamUsage('return __hsScope.vars["n"] + arguments[0]')).toEqual({
      usesScope: true,
      usesArguments: true,
      paramMode: 3,
      paramsText: '__hsScope, arguments',
    });
    // Strings, comments, member properties, and nested functions must not trigger false positives
    expect(
      detectClosureParamUsage(`
        ' __hsScope arguments
        s = "__hsScope arguments"
        x = state.__hsScope
        y = obj.arguments
        inner = function(__hsScope, arguments)
          return __hsScope.vars["a"] + arguments[0]
        end function
        return inner
      `)
    ).toEqual({
      usesScope: false,
      usesArguments: false,
      paramMode: 0,
      paramsText: '',
    });
    // Reference outside nested function still counts
    expect(
      detectClosureParamUsage(`
        inner = hs_function_create(function(__hsScope)
          return __hsScope.vars["n"]
        end function, invalid, invalid, false, hs_function_scope_create({ n: __hsScope.vars["n"] }), true, 1)
        return inner
      `)
    ).toEqual({
      usesScope: true,
      usesArguments: false,
      paramMode: 1,
      paramsText: '__hsScope',
    });

    expect(isValidStandaloneBrsCallStatement('hs_array_push(__hs_m_a_1().state.rows, [1, 2])')).toBe(true);
    expect(isValidStandaloneBrsCallStatement('hs_closure_call(fn, invalid, [1])')).toBe(true);
    expect(isValidStandaloneBrsCallStatement('m.items.push(1)')).toBe(true);
    expect(isValidStandaloneBrsCallStatement('m["items"].push(1)')).toBe(true);
    expect(isValidStandaloneBrsCallStatement('__hs_m_a_1().state.rows.push(1)')).toBe(false);
    expect(isValidStandaloneBrsCallStatement('b?.add?(3)')).toBe(false);
    expect(isValidStandaloneBrsCallStatement('(function(x)\nreturn x\nend function)(1)')).toBe(false);
    expect(isValidStandaloneBrsCallStatement('foo() + bar()')).toBe(false);
    expect(isValidStandaloneBrsCallStatement('foo()()')).toBe(false);
  });
});
