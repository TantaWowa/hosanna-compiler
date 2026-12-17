import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const CASE_PRESERVING_CONFIG = {
  transpileOptions: { preserveObjectKeyCase: true }
} as Partial<HsConfig>;

async function emit(source: string, configOverrides: Partial<HsConfig> = {}): Promise<string> {
  const builder = new ProgramBuilder();
  try {
    const file = new HsTestFile('source/main.ts', `// hs:no-module\n${source}`);
    await builder.runTestFiles([file], false, {
      ...configOverrides,
      transpileOptions: {
        preserveObjectKeyCase: true,
        ...configOverrides.transpileOptions
      }
    });
    return file.hsFile.transpiledCode;
  } finally {
    builder.program?.cleanup();
  }
}

async function run(source: string) {
  await transpileAndRunBrs(
    [new HsTestFile('source/main.ts', `// hs:no-module\n${source}`)],
    undefined,
    true,
    undefined,
    false,
    CASE_PRESERVING_CONFIG
  );
}

describe('case-preserving update expressions', () => {
  it('keeps simple statement updates inline and reads through dot access', async () => {
    const brs = await emit(`
      interface Counter { hitCount: number }
      function _main() {
        const counter: Counter = { hitCount: 1 };
        counter.hitCount++;
        --counter.hitCount;
      }
    `);
    expect(brs).toContain('counter["hitCount"] = counter.hitCount + 1');
    expect(brs).toContain('counter["hitCount"] = counter.hitCount - 1');
    expect(brs).not.toContain('hs_value_object_');
  });

  it('evaluates call and indexed receivers exactly once for statement updates', async () => {
    await run(`
      interface Counter { hitCount: number }
      interface State { calls: number; counter: Counter }
      function getCounter(state: State): Counter { state.calls += 1; return state.counter; }
      function nextIndex(state: State): number { state.calls += 1; return 0; }
      function _main() {
        const counter: Counter = { hitCount: 4 };
        const state: State = { calls: 0, counter };
        const rows: Counter[] = [counter];
        getCounter(state).hitCount++;
        ++rows[nextIndex(state)].hitCount;
        getCounter(state).hitCount--;
        --rows[nextIndex(state)].hitCount;
        ht_return([
          ht_testResult(state.calls, 4, 'receiver and index evaluated once'),
          ht_testResult(counter.hitCount, 4, 'all mutations applied'),
          ht_testResult(Object.keys(counter).includes('hitCount'), true, 'exact-case write')
        ]);
      }
    `);
  });

  it('returns the correct prefix and postfix values for nested receivers', async () => {
    await run(`
      interface Counter { hitCount: number }
      interface State { calls: number; counter: Counter }
      function getCounter(state: State): Counter { state.calls += 1; return state.counter; }
      function nextIndex(state: State): number { state.calls += 1; return 0; }
      function _main() {
        const counter: Counter = { hitCount: 4 };
        const state: State = { calls: 0, counter };
        const rows: Counter[] = [counter];
        const postInc = getCounter(state).hitCount++;
        const preInc = ++rows[nextIndex(state)].hitCount;
        const postDec = state.counter.hitCount--;
        const preDec = --getCounter(state).hitCount;
        ht_return([
          ht_testResult(postInc, 4, 'postfix increment returns old value'),
          ht_testResult(preInc, 6, 'prefix increment returns new value'),
          ht_testResult(postDec, 6, 'postfix decrement returns old value'),
          ht_testResult(preDec, 4, 'prefix decrement returns new value'),
          ht_testResult(counter.hitCount, 4, 'final mutation'),
          ht_testResult(state.calls, 3, 'receiver and index evaluated once')
        ]);
      }
    `);
  });

  it('finds legacy lowercased keys in both value update forms', async () => {
    await run(`
      interface Counter { hitCount: number }
      function _main() {
        const post: Counter = JSON.parse('{"hitcount": 4}');
        const pre: Counter = JSON.parse('{"hitcount": 4}');
        const oldValue = post.hitCount++;
        const newValue = ++pre.hitCount;
        ht_return([
          ht_testResult(oldValue, 4, 'postfix legacy read'),
          ht_testResult(newValue, 5, 'prefix legacy read'),
          ht_testResult(post['hitCount'], 5, 'postfix exact-case write'),
          ht_testResult(pre['hitCount'], 5, 'prefix exact-case write')
        ]);
      }
    `);
  });

  it('preserves writes through erased type wrappers around update operands and statements', async () => {
    const brs = await emit(`
      interface Counter { hitCount: number }
      function getCounter(counter: Counter): Counter { return counter; }
      function _main() {
        const counter: Counter = { hitCount: 1 };
        (counter.hitCount as number)++;
        --(counter.hitCount!);
        (counter.hitCount satisfies number)++;
        (getCounter(counter).hitCount++ as number);
      }
    `);
    expect(brs).toContain('counter["hitCount"] = counter.hitCount + 1');
    expect(brs).toContain('counter["hitCount"] = counter.hitCount - 1');
    expect(brs).toMatch(/hs_tmp_\d+ = getCounter\(counter\)/);
    expect(brs).not.toMatch(/hs_tmp_\d+ = hs_tmp_\d+ =/);
    expect(brs).not.toMatch(/counter\.hitCount =/);
  });

  it('keeps wrapped update values and evaluates their call or index receivers once', async () => {
    await run(`
      interface Counter { hitCount: number }
      interface State { calls: number; counter: Counter }
      function getCounter(state: State): Counter { state.calls += 1; return state.counter; }
      function nextIndex(state: State): number { state.calls += 1; return 0; }
      function _main() {
        const counter: Counter = { hitCount: 4 };
        const state: State = { calls: 0, counter };
        const rows: Counter[] = [counter];
        const postInc = (getCounter(state).hitCount as number)++;
        const preInc = ++(rows[nextIndex(state)].hitCount!);
        const postDec = ((state.counter.hitCount satisfies number)--) as number;
        const preDec = --(getCounter(state).hitCount as number);
        (getCounter(state).hitCount++ as number);
        --(rows[nextIndex(state)].hitCount as number);
        ht_return([
          ht_testResult(postInc, 4, 'wrapped postfix increment'),
          ht_testResult(preInc, 6, 'wrapped prefix increment'),
          ht_testResult(postDec, 6, 'wrapped postfix decrement'),
          ht_testResult(preDec, 4, 'wrapped prefix decrement'),
          ht_testResult(counter.hitCount, 4, 'wrapped statement mutations'),
          ht_testResult(state.calls, 5, 'wrapped receivers evaluated once')
        ]);
      }
    `);
  });

  it('uses callable expressions in return, argument, condition and concise arrow positions', async () => {
    await run(`
      interface Counter { hitCount: number }
      function increment(counter: Counter): number { return counter.hitCount++; }
      function identity(value: number): number { return value; }
      function _main() {
        const counter: Counter = { hitCount: 1 };
        const arrow = (value: Counter) => ++value.hitCount;
        const returned = increment(counter);
        const argument = identity(counter.hitCount++);
        const arrowValue = arrow(counter);
        let iterations = 0;
        for (let n = 0; counter.hitCount-- > 0; n++) { iterations += 1; }
        ht_return([
          ht_testResult(returned, 1, 'return old value'),
          ht_testResult(argument, 2, 'argument old value'),
          ht_testResult(arrowValue, 4, 'arrow returns new value'),
          ht_testResult(iterations, 4, 'for condition consumes update value'),
          ht_testResult(counter.hitCount, -1, 'last condition mutation')
        ]);
      }
    `);
  });

  it('keeps for increment updates as statements including continue paths', async () => {
    await run(`
      interface Counter { hitCount: number }
      interface State { calls: number; counter: Counter }
      function getCounter(state: State): Counter { state.calls += 1; return state.counter; }
      function _main() {
        const counter: Counter = { hitCount: 0 };
        const state: State = { calls: 0, counter };
        let visits = 0;
        for (; counter.hitCount < 3; getCounter(state).hitCount++) {
          visits += 1;
          if (counter.hitCount < 2) continue;
        }
        ht_return([
          ht_testResult(counter.hitCount, 3, 'for updates applied'),
          ht_testResult(state.calls, 3, 'for receiver evaluated once'),
          ht_testResult(visits, 3, 'continue runs update')
        ]);
      }
    `);
  });

  it('leaves explicit computed, Record and class value updates on their existing helpers', async () => {
    const brs = await emit(`
      interface Counter { hitCount: number }
      class ClassCounter { hitCount = 1; }
      function _main() {
        const counter: Counter = { hitCount: 1 };
        const record: Record<string, number> = { hitCount: 1 };
        const instance = new ClassCounter();
        const computedValue = counter['hitCount']++;
        const recordValue = record.hitCount++;
        const classValue = instance.hitCount++;
      }
    `);
    expect(brs).not.toMatch(/hs_value_object_\w+\([^\n]+, true\)/);
  });

  it('uses legacy update emission when case preservation is disabled', async () => {
    const brs = await emit(`
      interface Counter { hitCount: number }
      function _main() {
        const counter: Counter = { hitCount: 1 };
        counter.hitCount++;
        const oldValue = counter.hitCount++;
      }
    `, { transpileOptions: { preserveObjectKeyCase: false } } as Partial<HsConfig>);
    expect(brs).toContain('counter.hitCount = counter.hitCount + 1');
    expect(brs).not.toContain(', false, true)');
  });
});
