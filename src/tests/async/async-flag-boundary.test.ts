import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { stripAsyncRuntimeFromBridgeCore } from '../../Program';

async function transpile(files: HsTestFile[], config: Partial<HsConfig> = {}) {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, config);
    const output: Record<string, string> = {};
    for (const file of Object.values(builder.program.files)) {
      output[path.basename(file.srcPath)] = file.transpiledCode || '';
    }
    const errors = builder.program.getDiagnostics().filter(d => d.severity === 1);
    return { output, errors };
  } finally {
    builder.program?.cleanup?.();
  }
}

describe('async/await: feature-flag boundary', () => {
  it('reports async and await once each when only the nested callback awaits', async () => {
    const { errors } = await transpile([new HsTestFile('source/main.ts', `export async function makeTask() {
  return async () => await 1;
}`)]);
    expect(errors.map(error => [error.code, error.range.start.line, error.range.start.character])).toEqual([
      ['HS-1032', 1, 7],
      ['HS-1032', 2, 21],
    ]);
  });

  it('strips the async runtime section without changing the legacy pointer resolver', () => {
    const core = readFileSync(path.resolve(__dirname, '../../hs_bridge_core.brs'), 'utf8');
    const stripped = stripAsyncRuntimeFromBridgeCore(core);
    expect(core).toContain("' __HS_ASYNC_RUNTIME_START__");
    expect(core).toContain('function hs_async_createState');
    expect(stripped).not.toContain("' __HS_ASYNC_RUNTIME_START__");
    expect(stripped).not.toContain('function hs_async_createState');
    expect(stripped).not.toContain('function hs_async_getScheduler');
    expect(stripped).not.toContain('function hs_async_drain');
    expect(stripped).not.toContain('timerService.setTimer(scheduler.timerCallback, 0, false)');
    expect(stripped).not.toContain('function hs_async_promiseThen');
    expect(stripped).not.toContain('p.__hsObservers = []');
    expect(stripped).not.toContain('kind: "reaction"');
    expect(stripped).not.toContain('kind: "awaiter"');
    expect(stripped).not.toContain('kind: "unhandled-check"');
    expect(stripped).not.toContain('function hs_async_resolveFunctionPointer');
    expect(stripped).toContain('function hs_resolveAsyncFunctionPointer');
    expect(stripped).toContain('return actualFn(args[0])');
    expect(stripped).not.toContain('__hsAsyncPtrCallFn');
  });

  it('keeps the production bridge payload flag-scoped', async () => {
    const source = () => [new HsTestFile('source/main.ts', `
      // hs:no-module
      function _main() {}
    `)];
    const off = await transpile(source(), { transpileOptions: { enableAsyncAwait: false } });
    const on = await transpile(source(), { transpileOptions: { enableAsyncAwait: true } });
    expect(off.errors).toHaveLength(0);
    expect(on.errors).toHaveLength(0);
    const offBridge = off.output['hs_bridge_core.brs'];
    const onBridge = on.output['hs_bridge_core.brs'];

    // The flagged payload includes the complete scheduler-aware async bridge:
    // an interpreter-local scheduler, a zero-delay TimerService pump, one
    // observer FIFO for reactions/awaiters/adoption, and debug rejection work.
    expect(onBridge).toContain('function hs_async_createState');
    expect(onBridge).toContain('function hs_async_invokeMember');
    expect(onBridge).toContain('function hs_async_getScheduler');
    expect(onBridge).toContain('function hs_async_drain');
    expect(onBridge).toContain('timerService.setTimer(scheduler.timerCallback, 0, false)');
    expect(onBridge).toContain('function hs_async_promiseThen');
    expect(onBridge).toContain('p.__hsObservers = []');
    expect(onBridge).toContain('kind: "reaction"');
    expect(onBridge).toContain('kind: "awaiter"');
    expect(onBridge).toContain('kind: "unhandled-check"');

    // A flag-off production bridge has none of the scheduler/runtime surface.
    for (const marker of [
      'function hs_async_createState',
      'function hs_async_invokeMember',
      'function hs_async_getScheduler',
      'function hs_async_drain',
      'timerService.setTimer(scheduler.timerCallback, 0, false)',
      'function hs_async_promiseThen',
      'p.__hsObservers = []',
      'kind: "reaction"',
      'kind: "awaiter"',
      'kind: "unhandled-check"',
    ]) {
      expect(offBridge).not.toContain(marker);
    }
  });

  it('keeps fixed-arity spread flag-dependent and pads short methods in both modes', async () => {
    const source = () => [new HsTestFile('source/main.ts', `
      // hs:no-module
      function sum(a: number, b: number) { return a + b; }
      interface Runner { run(value: number): void; }
      class Narrow implements Runner { run() {} }
      function _main() {
        const args: [number, number] = [1, 2];
        sum(...args);
      }
    `)];
    const off = await transpile(source(), { transpileOptions: { enableAsyncAwait: false } });
    const on = await transpile(source(), { transpileOptions: { enableAsyncAwait: true } });
    expect(off.errors).toHaveLength(0);
    expect(on.errors).toHaveLength(0);
    expect(off.output['main.ts']).toContain('sum(hs_spread_array([]))');
    expect(off.output['main.ts']).toContain('__hsArityPad1 = invalid');
    expect(on.output['main.ts']).toContain('sum(args[0], args[1])');
    expect(on.output['main.ts']).toContain('__hsArityPad1 = invalid');
  });

  it('includes deferred promise dispatch without enabling await lowering', async () => {
    const output = await transpile([new HsTestFile('source/main.ts', `
      // hs:no-module
      function _main() {}
    `)], { transpileOptions: { deferPromiseCallbacks: true, enableAsyncAwait: false } });
    expect(output.errors).toHaveLength(0);
    expect(output.output['hs_bridge_core.brs']).toContain('function hs_async_promiseThen');

    const invalid = await transpile([new HsTestFile('source/main.ts', `
      // hs:no-module
      async function _main() { await 0; }
    `)], { transpileOptions: { deferPromiseCallbacks: true, enableAsyncAwait: false } });
    expect(invalid.errors.some(error => String(error.code).includes('1032'))).toBe(true);
  });

  it('rewrites pointer resolution only for enabled builds', async () => {
    const source = () => [new HsTestFile('source/main.ts', `
      // hs:no-module
      declare function hs_resolveAsyncFunctionPointer(value: string): any;
      function _main() {
        hs_resolveAsyncFunctionPointer('service.load');
      }
    `)];
    const off = await transpile(source(), { transpileOptions: { enableAsyncAwait: false } });
    const on = await transpile(source(), { transpileOptions: { enableAsyncAwait: true } });
    expect(off.errors).toHaveLength(0);
    expect(on.errors).toHaveLength(0);
    expect(off.output['main.ts']).toContain('hs_resolveAsyncFunctionPointer("service.load")');
    expect(off.output['main.ts']).not.toContain('hs_async_resolveFunctionPointer');
    expect(on.output['main.ts']).toContain('hs_async_resolveFunctionPointer("service.load")');
  });
});
