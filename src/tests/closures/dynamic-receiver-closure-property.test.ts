import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };
const DYNAMIC_RECEIVERS: Partial<HsConfig> = {
  diagnosticSeverityOverrides: { [HsDiagnosticCode.UnsafeAnyOperation]: 'warn' },
};

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, './promises-stub.ts');
  return new HsTestFile('source/promises.ts', fs.readFileSync(promisesStubPath, 'utf-8'));
}

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('closure-valued properties invoked through dynamically typed receivers', () => {
  it('invokes a closure property passed through an any receiver and matches TypeScript (ticket repro)', async () => {
    const tsClick = (p: any) => {
      p.set(1);
    };
    const tsHandle = () => {
      const state = { value: 0 };
      tsClick({
        set: (n: number) => {
          state.value = n;
        },
      });
      return state.value;
    };
    const tsCompute = (p: any, a: number, b: number) => p.add(a, b);
    const tsZero = (p: any) => p.read();
    const tsSpread = (p: any, args: number[]) => p.sum(...args);

    const tsExpectedHandle = tsHandle();
    const tsExpectedCompute = tsCompute({ add: (a: number, b: number) => a * 10 + b }, 2, 7);
    const tsExpectedZero = tsZero({ read: () => 42 });
    const tsExpectedSpread = tsSpread({ sum: (a: number, b: number, c: number) => a + b + c }, [3, 4, 5]);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/repro.ts',
        `export function click(p: any) {
  // hs:disable-next-line HS-1163
  p.set(1);
}

export function handle() {
  const state = { value: 0 };
  click({
    set: (n: number) => {
      state.value = n;
    },
  });
  return state.value;
}

export function compute(p: any, a: number, b: number) {
  // hs:disable-next-line HS-1163
  return p.add(a, b);
}

export function readZero(p: any) {
  // hs:disable-next-line HS-1163
  return p.read();
}

export function sumSpread(p: any, args: number[]) {
  // hs:disable-next-line HS-1163
  return p.sum(...args);
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { compute, handle, readZero, sumSpread } from './repro';

function _main() {
  const factor = 10;
  const computed = compute({ add: (a: number, b: number) => a * factor + b }, 2, 7);
  const zero = readZero({ read: () => 42 });
  const spread = sumSpread({ sum: (a: number, b: number, c: number) => a + b + c }, [3, 4, 5]);
  ht_return([
    ht_testResult(handle(), ${tsExpectedHandle}, 'handle() returns 1 through any receiver'),
    ht_testResult(computed, ${tsExpectedCompute}, 'returns closure value with multiple args'),
    ht_testResult(zero, ${tsExpectedZero}, 'dispatches zero-argument closure property'),
    ht_testResult(spread, ${tsExpectedSpread}, 'dispatches spread arguments to closure property'),
  ]);
}
`
      ),
    ]);

    const reproBrs = getBrsFile(suite.files, 'source/repro.brs');
    expect(reproBrs).toContain('hs_dynamic_invoke(');
  });

  it('matches TypeScript across typed receivers, class methods, bound methods, and native receiver methods', async () => {
    interface Setter {
      set: (n: number) => number;
    }
    class TsCounter {
      value = 10;
      set(n: number): number {
        this.value += n;
        return this.value;
      }
    }
    class TsArrowCounter {
      value = 20;
      set = (n: number): number => {
        this.value += n;
        return this.value;
      };
    }

    const tsInvokeAny = (p: any, n: number) => p.set(n);
    const tsInvokeTyped = (p: Setter, n: number) => p.set(n);
    const tsInvokeRecord = (p: Record<string, any>, n: number) => p.set(n);
    const tsInvokeFieldAny = (p: { set: any }, n: number) => p.set(n);

    const tsState = { value: 0 };
    const tsClosureObj = {
      set: (n: number) => {
        tsState.value = n;
        return tsState.value;
      },
    };
    const tsCounterAny = new TsCounter();
    const tsCounterTyped = new TsCounter();
    const tsArrowCounter = new TsArrowCounter();
    const tsBoundCounter = new TsCounter();

    const expected = {
      typedClosure: tsInvokeTyped(tsClosureObj, 1),
      typedClass: tsInvokeTyped(tsCounterTyped, 5),
      anyClass: tsInvokeAny(tsCounterAny, 7),
      anyClassState: tsCounterAny.value,
      anyArrowField: tsInvokeAny(tsArrowCounter, 4),
      anyBoundMethod: tsInvokeAny({ set: tsBoundCounter.set.bind(tsBoundCounter) }, 3),
      anyBoundState: tsBoundCounter.value,
      recordAny: tsInvokeRecord({ set: (n: number) => n + 100 }, 5),
      fieldAny: tsInvokeFieldAny({ set: (n: number) => n + 200 }, 6),
    };

    const rawBrsReceiver = new HsTestFile(
      'source/raw_receiver.brs',
      `function hs_test_makeNativeMethodReceiver()
  o = { value: 30 }
  o.set = function(n)
    m.value = m.value + n
    return m.value
  end function
  return o
end function
`
    );
    rawBrsReceiver.isPreTranspiled = true;

    const suite = await transpileAndRunBrs([
      rawBrsReceiver,
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
declare function hs_test_makeNativeMethodReceiver(): any;

interface Setter {
  set: (n: number) => number;
}

class Counter {
  value = 10;
  set(n: number): number {
    this.value += n;
    return this.value;
  }
}

class ArrowCounter {
  value = 20;
  set = (n: number): number => {
    this.value += n;
    return this.value;
  };
}

function invokeAny(p: any, n: number) {
  return p.set(n);
}

function invokeTyped(p: Setter, n: number) {
  return p.set(n);
}

function invokeRecord(p: Record<string, any>, n: number) {
  return p.set(n);
}

function invokeFieldAny(p: { set: any }, n: number) {
  return p.set(n);
}

function clearAndCheck(aa: any) {
  const before = aa.doesExist('keep');
  aa.clear();
  const after = aa.doesExist('keep');
  return before && !after;
}

function arrayCount(arr: any) {
  return arr.count();
}

function _main() {
  const state = { value: 0 };
  const closureObj = {
    set: (n: number) => {
      state.value = n;
      return state.value;
    },
  };
  const counterAny = new Counter();
  const counterTyped = new Counter();
  const arrowCounter = new ArrowCounter();
  const boundCounter = new Counter();
  const rawObj = hs_test_makeNativeMethodReceiver();
  const aa: any = { keep: 1 };
  const arr: any = [10, 20, 30];

  ht_return([
    ht_testResult(invokeTyped(closureObj, 1), ${expected.typedClosure}, 'typed receiver dispatches closure'),
    ht_testResult(invokeTyped(counterTyped, 5), ${expected.typedClass}, 'typed receiver dispatches class method with original this'),
    ht_testResult(invokeAny(counterAny, 7), ${expected.anyClass}, 'any receiver dispatches class method with original this'),
    ht_testResult(counterAny.value, ${expected.anyClassState}, 'class method mutation lands on original receiver'),
    ht_testResult(invokeAny(arrowCounter, 4), ${expected.anyArrowField}, 'any receiver dispatches arrow class field'),
    ht_testResult(invokeAny({ set: boundCounter.set.bind(boundCounter) }, 3), ${expected.anyBoundMethod}, 'any receiver preserves .bind(target) receiver'),
    ht_testResult(boundCounter.value, ${expected.anyBoundState}, 'bound method mutation lands on bound target'),
    ht_testResult(invokeRecord({ set: (n: number) => n + 100 }, 5), ${expected.recordAny}, 'Record<string, any> dispatches closure'),
    ht_testResult(invokeFieldAny({ set: (n: number) => n + 200 }, 6), ${expected.fieldAny}, 'typed object with any property dispatches closure'),
    ht_testResult(invokeAny(rawObj, 8), 38, 'raw BrightScript method preserves m receiver'),
    ht_testResult(rawObj.value, 38, 'raw BrightScript method updates receiver field'),
    ht_testResult(clearAndCheck(aa), true, 'native roAssociativeArray doesExist and void clear() preserve receiver'),
    ht_testResult(arrayCount(arr), 3, 'native roArray count() preserves receiver'),
  ]);
}
`
      ),
    ], undefined, true, undefined, false, DYNAMIC_RECEIVERS);
    expect(getBrsFile(suite.files, 'source/main.brs')).toContain('hs_dynamic_invoke(p, "set"');
  });

  it('evaluates receiver, keys, and arguments once in order for direct, chained, indexed, and optional calls', async () => {
    const tsProbe = {
      trace: '',
      recv(target: any) {
        this.trace += 'r';
        return target;
      },
      key(k: string) {
        this.trace += 'k';
        return k;
      },
      arg(tag: string, val: number) {
        this.trace += tag;
        return val;
      },
    };
    const tsClosureRes = tsProbe.recv({ set: (a: number, b: number) => a + b }).set(tsProbe.arg('a', 3), tsProbe.arg('b', 4));
    const tsTrace1 = tsProbe.trace;
    tsProbe.trace = '';

    const tsMissingRecv = tsProbe.recv(undefined)?.set(tsProbe.arg('a', 9));
    const tsTrace2 = tsProbe.trace;
    tsProbe.trace = '';

    const tsMissingProp = tsProbe.recv({}).set?.(tsProbe.arg('a', 9));
    const tsTrace3 = tsProbe.trace;
    tsProbe.trace = '';

    const tsPresentOpt = tsProbe.recv({ set: (a: number) => a * 2 })?.set?.(tsProbe.arg('a', 6));
    const tsTrace4 = tsProbe.trace;
    tsProbe.trace = '';

    const tsIndexedMissing = tsProbe.recv({})?.[tsProbe.key('set')]?.(tsProbe.arg('a', 9));
    const tsTrace5 = tsProbe.trace;
    tsProbe.trace = '';

    const tsIndexedPresent = tsProbe.recv({ set: (a: number) => a + 5 })?.[tsProbe.key('set')]?.(tsProbe.arg('a', 6));
    const tsTrace6 = tsProbe.trace;

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
class Counter {
  base = 10;
  set(a: number, b: number) {
    return this.base + a + b;
  }
}

class Probe {
  trace = '';
  recv(target: any): any {
    this.trace += 'r';
    return target;
  }
  key(k: string): string {
    this.trace += 'k';
    return k;
  }
  arg(tag: string, val: number): number {
    this.trace += tag;
    return val;
  }
}

function chainCalls(p: any) {
  return p.make(10).set(5);
}

function voidStatement(p: any) {
  void p.bump();
}

function _main() {
  const probe = new Probe();
  const r1 = probe.recv({ set: (a: number, b: number) => a + b }).set(probe.arg('a', 3), probe.arg('b', 4));
  const t1 = probe.trace;

  probe.trace = '';
  const rClass = probe.recv(new Counter()).set(probe.arg('a', 3), probe.arg('b', 4));
  const tClass = probe.trace;

  probe.trace = '';
  const r2 = probe.recv(undefined)?.set(probe.arg('a', 9));
  const t2 = probe.trace;

  probe.trace = '';
  const r3 = probe.recv({}).set?.(probe.arg('a', 9));
  const t3 = probe.trace;

  probe.trace = '';
  const r4 = probe.recv({ set: (a: number) => a * 2 })?.set?.(probe.arg('a', 6));
  const t4 = probe.trace;

  probe.trace = '';
  const r5 = probe.recv({})?.[probe.key('set')]?.(probe.arg('a', 9));
  const t5 = probe.trace;

  probe.trace = '';
  const r6 = probe.recv({ set: (a: number) => a + 5 })?.[probe.key('set')]?.(probe.arg('a', 6));
  const t6 = probe.trace;

  const arr: any = [(n: number) => n * 3];
  const rArr = arr[0](4);

  const chained = chainCalls({
    make: (base: number) => ({
      set: (delta: number) => base + delta,
    }),
  });

  const voidState = { hits: 0 };
  voidStatement({
    bump: () => {
      voidState.hits += 1;
    },
  });

  ht_return([
    ht_testResult(r1, ${tsClosureRes}, 'direct closure call result'),
    ht_testResult(t1, '${tsTrace1}', 'direct closure call evaluates receiver and args once in order'),
    ht_testResult(rClass, 17, 'direct class method call result'),
    ht_testResult(tClass, 'rab', 'direct class method call evaluates receiver and args once in order'),
    ht_testResult(r2, ${tsMissingRecv}, 'optional receiver short-circuits when undefined'),
    ht_testResult(t2, '${tsTrace2}', 'optional receiver skips argument evaluation'),
    ht_testResult(r3, ${tsMissingProp}, 'optional call short-circuits when member missing'),
    ht_testResult(t3, '${tsTrace3}', 'optional call skips argument evaluation'),
    ht_testResult(r4, ${tsPresentOpt}, 'optional receiver + call dispatches closure'),
    ht_testResult(t4, '${tsTrace4}', 'optional receiver + call evaluates receiver and arg once'),
    ht_testResult(r5, ${tsIndexedMissing}, 'optional indexed call short-circuits when member missing'),
    ht_testResult(t5, '${tsTrace5}', 'optional indexed call evaluates receiver and key once and skips arg'),
    ht_testResult(r6, ${tsIndexedPresent}, 'optional indexed call dispatches closure'),
    ht_testResult(t6, '${tsTrace6}', 'optional indexed call evaluates receiver, key, and arg once in order'),
    ht_testResult(rArr, 12, 'dynamic indexed closure call on array'),
    ht_testResult(chained, 15, 'chained dynamic closure calls'),
    ht_testResult(voidState.hits, 1, 'void-prefixed dynamic closure call statement executes'),
  ]);
}
`
      ),
    ], undefined, true, undefined, false, DYNAMIC_RECEIVERS);
    expect(getBrsFile(suite.files, 'source/main.brs')).toContain('hs_dynamic_invoke(p, "make"');
  });

  it('keeps dynamic SceneGraph and native component method calls working and evaluates operands once', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/sg_dynamic.ts',
        `export function setupDynamicSgNode(node: any, key: string, value: string) {
  // hs:disable-next-line HS-1163
  node.addField(key, 'string', false);
  // hs:disable-next-line HS-1163
  node.setField(key, value);
  // hs:disable-next-line HS-1163
  const child = node.createChild('Label');
  // hs:disable-next-line HS-1163
  return node.callFunc('configure', key, value, child);
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
declare function CreateObject(name: string, arg1?: any, arg2?: any): any;

function testNativeRegex(re: any, input: string) {
  // hs:disable-next-line HS-1163
  return re.isMatch(input);
}

function testNativeByteArray(ba: any, text: string) {
  // hs:disable-next-line HS-1163
  ba.fromAsciiString(text);
  // hs:disable-next-line HS-1163
  return ba.toAsciiString();
}

function _main() {
  let trace = '';
  const regex: any = CreateObject('roRegex', '^[a-z]+$', '');
  const bytes: any = CreateObject('roByteArray');
  const getRegex = (): any => {
    trace += 'r';
    return regex;
  };
  const getInput = (): string => {
    trace += 'a';
    return 'solid';
  };
  const getBytes = (): any => {
    trace += 'b';
    return bytes;
  };
  const getText = (): string => {
    trace += 't';
    return 'roku';
  };

  const matched = testNativeRegex(regex, 'hello');
  const mismatched = testNativeRegex(regex, '123');
  // hs:disable-next-line HS-1163
  const tracedMatch = getRegex().isMatch(getInput());
  // hs:disable-next-line HS-1163
  const optMatch = getRegex()?.isMatch(getInput());
  // hs:disable-next-line HS-1163
  getBytes().fromAsciiString(getText());
  // hs:disable-next-line HS-1163
  const ascii = bytes.toAsciiString();
  const roundTrip = testNativeByteArray(CreateObject('roByteArray'), 'hosanna');

  ht_return([
    ht_testResult(matched, true, 'dynamic roRegex isMatch returns true'),
    ht_testResult(mismatched, false, 'dynamic roRegex isMatch returns false'),
    ht_testResult(tracedMatch, true, 'traced dynamic roRegex call succeeds'),
    ht_testResult(optMatch, true, 'optional dynamic roRegex call succeeds'),
    ht_testResult(ascii, 'roku', 'dynamic roByteArray statement method mutates receiver'),
    ht_testResult(roundTrip, 'hosanna', 'dynamic roByteArray preserves receiver across calls'),
    ht_testResult(trace, 'rarabt', 'dynamic native components evaluate receiver and arg once in order'),
  ]);
}
`
      ),
    ]);

    const sgBrs = getBrsFile(suite.files, 'source/sg_dynamic.brs');
    expect(sgBrs).toContain('hs_dynamic_invoke(node, "addField"');
    expect(sgBrs).toContain('__hs_r.addField(__hs_a[0], __hs_a[1], __hs_a[2])');
    expect(sgBrs).toContain('__hs_r.setField(__hs_a[0], __hs_a[1])');
    expect(sgBrs).toContain('return __hs_r.createChild(__hs_a[0])');
    expect(sgBrs).toContain('return __hs_r.callFunc(__hs_a[0], __hs_a[1], __hs_a[2], __hs_a[3])');
  });

  it('works with opt-in async/await enabled', async () => {
    const suite = await transpileAndRunBrs(
      [
        getPromisesCode(),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function click(p: any) {
  // hs:disable-next-line HS-1163
  p.set(1);
}

async function runAsync() {
  const state = { value: 0 };
  const target: any = {
    set: (n: number) => {
      state.value = n;
      return state.value;
    },
  };
  click(target);
  // hs:disable-next-line HS-1163
  const awaitedValue = target.set(await Promise.resolve(5));
  // hs:disable-next-line HS-1163
  return state.value * 10 + awaitedValue;
}

function _main() {
  let resolved = -1;
  runAsync().then((value: number) => {
    resolved = value;
  });
  hs_async_drain();
  ht_return([
    ht_testResult(resolved, 55, 'dynamic closure property call works under opt-in async'),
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
    const items = suite.result.returnValue as any[];
    expect(items).toHaveLength(1);
    expect(items[0].v).toEqual(items[0].e);
  });
});
