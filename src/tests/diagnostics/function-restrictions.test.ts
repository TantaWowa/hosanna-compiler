import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Function Restrictions diagnostics', async () => {

  it('points only to known null arguments at defaulted arrow parameters', async () => {
    const file = new HsTestFile('source/main.ts', `export function probe(input: number | null) {
  const read = (a: number | null, b: number | null = 7) => b;
  const absent = null;
  if (input !== null) read(null, input);
  read(null, undefined);
  read(null, null);
  // hs:disable-next-line HS-1164
  read(0, null);
  read(1, absent);
  const pass = (value: number | null) => read(0, value);
  pass(null);
  const guard = (value: number | null) => value === null ? 0 : read(0, value);
  guard(null);
  const explicit: (x?: number | null) => number | null = (x = 7) => x;
  explicit(null);
  const direct = ((x: number | null = 7) => x)(null);
  explicit.call(undefined, null);
  explicit.apply(undefined, [null]);
  const tuple: [number | null] = [null];
  explicit(...tuple);
  if (absent !== null) explicit(absent);
  const changed: [number | null] = [null];
  changed[0] = 1;
  explicit(...changed);
  const same = (x: number | null = null) => x;
  same(null);
  return read(1, 0);
}`);
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([file]);
      const diagnostics = builder.program.getDiagnostics().map(({ code, severity, range: { start, end } }) =>
        [code, severity, start.line, start.character, end.line, end.character]);
      expect(diagnostics).toEqual([
        ['HS-1164', 1, 6, 13, 6, 17],
        ['HS-1164', 1, 9, 10, 9, 16],
        ['HS-1164', 1, 11, 7, 11, 11],
        ['HS-1164', 1, 15, 11, 15, 15],
        ['HS-1164', 1, 16, 47, 16, 51],
        ['HS-1164', 1, 17, 27, 17, 31],
        ['HS-1164', 1, 18, 29, 18, 33],
        ['HS-1164', 1, 20, 11, 20, 19],
        ['HS-1112', 2, 12, 42, 12, 77],
        ['HS-1030', 2, 16, 17, 16, 52],
      ]);
    } finally {
      builder.program?.cleanup();
    }
  });

  it('emits error for function expression on anonymous object', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const obj = {
    func: function() { return "test"; } // should emit error
  };
  const result = obj.func();
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], /FunctionExpressionOnAnonymousObject/);
  });

  it('emits warning for immediately invoked function expression', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const result = (function() { return "test"; })(); // should emit warning
  ht_return([ht_testResult(result, "test")]);
}
      `)
    ], /IifeNotSupported/);
  });

  it('emits error for this usage in non-arrow function closure', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
class TestClass {
  private virtualPosition: number = 100;

  setupCallback() {
    const callback = function(event: any) {
      // This should emit an error - this.virtualPosition in non-arrow closure
      // @ts-expect-error - this is intentionally used incorrectly to test diagnostic
      return this.virtualPosition;
    };
    return callback;
  }
}

function _main(){
  const instance = new TestClass();
  const cb = instance.setupCallback();
  // @ts-expect-error - testing diagnostic, not runtime behavior
  ht_return([ht_testResult(cb({}), 100)]);
}
      `)
    ], /ThisInNonArrowClosure/);
  });

  it('emits error for this usage in non-arrow function closure passed as callback', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
class TestClass {
  private virtualPosition: number = 100;

  setupRowCallback() {
    const rowLayout: any = {};
    rowLayout.onRowRenderFinish = function(event: any) {
      // This should emit an error - this.virtualPosition in non-arrow closure
      // @ts-expect-error - this is intentionally used incorrectly to test diagnostic
      const opacity = Math.min(((event.virtualX ?? this.virtualPosition) - 10) / 10 * 0.8, 0.8);
      return opacity;
    };
  }
}

function _main(){
  const instance = new TestClass();
  instance.setupRowCallback();
  ht_return([]);
}
      `)
    ], /ThisInNonArrowClosure/);
  });

  it('does NOT emit error for this usage in arrow function closure', async () => {
    // Arrow functions must not trigger ThisInNonArrowClosure. transpileAndRunBrs asserts
    // there are zero error diagnostics (including HS-1098) before running BrightScript.
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
class TestClass {
  private virtualPosition: number = 100;

  setupCallback() {
    const callback = () => {
      // This should NOT emit an error - arrow functions preserve this correctly
      return this.virtualPosition;
    };
    return callback;
  }
}

function _main(){
  const instance = new TestClass();
  const cb = instance.setupCallback();
  ht_return([ht_testResult(cb(), 100)]);
}
      `)
    ], undefined, true);
  });

  it('does NOT emit error for this usage in regular method calls', async () => {
    // `this` in regular method calls (e.g. this.onUserData.bind(this)) must not trigger
    // ThisInNonArrowClosure. transpileAndRunBrs asserts zero error diagnostics first.
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
class TestClass {
  private value: number = 100;

  onUserData() {
    return this.value;
  }

  setupObserver() {
    // This should NOT emit an error - this is a regular method call, not inside a closure
    const store: any = {};
    // hs:disable-next-line HS-1163
    store.method = this.onUserData.bind(this);
    return store;
  }
}

function _main(){
  const instance = new TestClass();
  instance.setupObserver();
  ht_return([]);
}
      `)
    ], undefined, true);
  });
});
