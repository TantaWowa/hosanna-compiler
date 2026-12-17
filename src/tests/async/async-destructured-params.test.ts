import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');
const ASYNC_ON = { transpileOptions: { enableAsyncAwait: true } };

async function transpileToBrs(files: HsTestFile[]): Promise<Record<string, string>> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles(files, false, ASYNC_ON);
    const out: Record<string, string> = {};
    for (const f of Object.values((builder.program as any).files) as any[]) {
      out[String(f.srcPath).split('/').pop() as string] = f.transpiledCode || '';
    }
    return out;
  } finally {
    builder.program?.cleanup?.();
  }
}

async function compareTrace(source: string, expected: string[]) {
  const events: string[] = [];
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  runInNewContext(js + '\ndriveCase(events);', { events });
  await new Promise(resolve => setImmediate(resolve));
  expect(events).toEqual(expected);

  const suite = await transpileAndRunBrs([
    new HsTestFile('source/promises.ts', promises),
    new HsTestFile('source/main.ts', `
      // hs:no-module
      import { HsPromise } from './promises';
      ${source}
      function _main() {
        const events: string[] = [];
        driveCase(events);
        ht_asyncDrain();
        ht_return(events);
      }
    `),
  ], events, true, undefined, false, ASYNC_ON);
  expect(suite.result.returnValue).toEqual(events);
  return suite;
}

describe('async destructured object parameters', () => {
  it('runs refresh(2, { value: 3 }) -> 5 for an async arrow and a named async function, reading value once before suspension', async () => {
    const source = `
      async function refreshNamed(source: number, { value }: { value: number }) {
        return await (source + value);
      }

      function driveCase(events: string[]) {
        const refreshArrow = async (source: number, { value }: { value: number }) => {
          return await (source + value);
        };

        const arrowInput = { value: 3 };
        refreshArrow(2, arrowInput).then(result => { events.push('arrow:' + result); });
        arrowInput.value = 99;

        const namedInput = { value: 3 };
        refreshNamed(2, namedInput).then(result => { events.push('named:' + result); });
        namedInput.value = 88;

        events.push('caller');
      }
    `;
    await compareTrace(source, ['caller', 'arrow:5', 'named:5']);

    const brs = (await transpileToBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { HsPromise } from './promises';
        ${source}
      `),
    ]))['main.ts'] ?? '';
    expect(brs.match(/__hsAsyncState\.value = __hsAsyncParam1\.value/g)).toHaveLength(2);
    expect(brs).not.toContain('arguments[1].value');
  });

  it('keeps concurrent calls independent across pending promises and input mutation for arrow and named async functions', async () => {
    await compareTrace(`
      async function namedFetch(
        source: number,
        { value, label }: { value: number; label: string },
        gate: Promise<number>,
        shared: { value: number; label: string },
        events: string[]
      ) {
        events.push('named-start:' + label + ':' + value);
        shared.value = 999;
        const delta = await gate;
        events.push('named-resume:' + label + ':' + value);
        return source + value + delta;
      }

      function driveCase(events: string[]) {
        const arrowFetch = async (
          source: number,
          { value, label }: { value: number; label: string },
          gate: Promise<number>,
          shared: { value: number; label: string }
        ) => {
          events.push('arrow-start:' + label + ':' + value);
          shared.value = 777;
          const delta = await gate;
          events.push('arrow-resume:' + label + ':' + value);
          return source + value + delta;
        };

        const resolvers: {
          a1?: (n: number) => void;
          a2?: (n: number) => void;
          n1?: (n: number) => void;
          n2?: (n: number) => void;
        } = {};
        const a1 = new Promise<number>(resolve => { resolvers.a1 = resolve; });
        const a2 = new Promise<number>(resolve => { resolvers.a2 = resolve; });
        const n1 = new Promise<number>(resolve => { resolvers.n1 = resolve; });
        const n2 = new Promise<number>(resolve => { resolvers.n2 = resolve; });

        const input = { value: 3, label: 'first' };
        arrowFetch(2, input, a1, input).then(res => { events.push('a1:' + res); });
        input.value = 10;
        input.label = 'second';
        arrowFetch(20, input, a2, input).then(res => { events.push('a2:' + res); });

        input.value = 4;
        input.label = 'third';
        namedFetch(1, input, n1, input, events).then(res => { events.push('n1:' + res); });
        input.value = 30;
        input.label = 'fourth';
        namedFetch(40, input, n2, input, events).then(res => { events.push('n2:' + res); });
        input.value = -1;

        resolvers.a2(100);
        resolvers.a1(1);
        resolvers.n2(200);
        resolvers.n1(2);
        events.push('caller');
      }
    `, [
      'arrow-start:first:3',
      'arrow-start:second:10',
      'named-start:third:4',
      'named-start:fourth:30',
      'caller',
      'arrow-resume:second:10',
      'arrow-resume:first:3',
      'named-resume:fourth:30',
      'named-resume:third:4',
      'a2:130',
      'a1:6',
      'n2:270',
      'n1:7',
    ]);
  });

  it('supports aliases, lazy property and parameter defaults, falsy values, reserved keys and nested closures', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const make = (offset: number) => async (
          source: number,
          { value: current = source * 10, next: nextLabel = 'none', count = 5 }: { value?: number; next?: string; count?: number } = {}
        ) => {
          const read = () => offset + ':' + source + ':' + current + ':' + nextLabel + ':' + count;
          const result = await read();
          const wrapped = { current };
          return result + ':' + wrapped.current;
        };

        const run = make(7);
        run(2, { value: 0, next: 'go', count: 0 }).then(v => { events.push(v); });
        run(2, {}).then(v => { events.push(v); });
        run(2).then(v => { events.push(v); });
        events.push('caller');
      }
    `, [
      'caller',
      '7:2:0:go:0:0',
      '7:2:20:none:5:20',
      '7:2:20:none:5:20',
    ]);
  });

  it('handles exported module-level callbacks, non-suspending arrows, class methods and rejects undefined inputs', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/resource.ts', `
        import { HsPromise } from './promises';

        export const refresh = async (source: number, { value }: { value: number }) => {
          return await (source + value);
        };

        export const syncArrow = async (source: number, { value }: { value: number }) => source + value;

        export class ResourceLoader {
          prefix = 'cls:';
          async load(source: number, { value }: { value: number }) {
            const total = await (source + value);
            return this.prefix + total;
          }
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { refresh, syncArrow, ResourceLoader } from './resource';

        function _main() {
          const events: string[] = [];
          const input = { value: 3 };
          refresh(2, input).then(res => { events.push('mod:' + res); });
          input.value = 50;
          syncArrow(2, { value: 3 }).then(res => { events.push('sync:' + res); });
          const loader = new ResourceLoader();
          loader.load(2, { value: 3 }).then(res => { events.push(res); });
          refresh(2, undefined as any).catch(() => { events.push('rejected'); });
          events.push('caller');
          ht_asyncDrain();
          ht_return(events);
        }
      `),
    ], ['caller', 'sync:5', 'rejected', 'mod:5', 'cls:5'], true, undefined, false, ASYNC_ON);
    expect(suite.result.returnValue).toEqual(['caller', 'sync:5', 'rejected', 'mod:5', 'cls:5']);
  });
});
