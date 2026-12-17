import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: closure rest parameters', () => {
  it('keeps callback factory arguments separate from the returned callback signature', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        type Callback = (...values: number[]) => string;
        function create(label: string): Callback {
          const size = label.length;
          return (...values: number[]) => size + ':' + values.join(',');
        }
        function _main() {
          const collect = create('client1');
          ht_return([
            ht_testResult(collect(2, 3), '7:2,3', 'factory receives its scalar parameter'),
          ]);
        }
      `),
    ]);
  });

  it('preserves asserted closure, direct function, and method calling conventions', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        type Callback = (label: string, ...values: number[]) => string;
        interface Collector { collect: Callback; }
        class Client {
          prefix = 'client1';
          collect(label: string, ...values: number[]): string {
            return this.prefix + ':' + label + ':' + values.join(',');
          }
        }
        function collect(label: string, ...values: number[]): string {
          return label + ':' + values.join(',');
        }
        function throughInterface(client: Collector): string {
          return (client.collect as Callback)('client2', ...[4, 5]);
        }
        function _main() {
          const callback: unknown = (label: string, ...values: number[]) => label + ':' + values.join(',');
          const client = new Client();
          ht_return([
            ht_testResult((callback as Callback)('client2', ...[1, 2]), 'client2:1,2', 'assertion supplies unknown callable type'),
            ht_testResult((collect as Callback)('client2', ...[1, 2]), 'client2:1,2', 'direct function remains native'),
            ht_testResult((client.collect as Callback)('client2', ...[1, 2]), 'client1:client2:1,2', 'direct method keeps its receiver'),
            ht_testResult(throughInterface(client), 'client1:client2:4,5', 'asserted interface member dispatches to native method'),
            ht_testResult(throughInterface({ collect: (label: string, ...values: number[]) => label + ':' + values.join(',') }), 'client2:4,5', 'asserted interface member dispatches to closure'),
          ]);
        }
      `),
    ]);
  });

  it.each(['concrete method', 'interface method', 'interface closure'])('preserves asserted computed calls to a %s', async (source) => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        type Callback = (label: string, ...values: number[]) => string;
        interface Collector { collect: Callback; }
        class Client {
          prefix = 'client1';
          collect(label: string, ...values: number[]): string {
            return this.prefix + ':' + label + ':' + values.join(',');
          }
        }
        function through(client: ${source === 'concrete method' ? 'Client' : 'Collector'}): string[] {
          return [
            (client['collect'] as Callback)('client2', ...[1, 2]),
            (client['collect'] as Callback)('client3'),
          ];
        }
        function _main() {
          const client = ${source === 'interface closure' ? "{ collect: (label: string, ...values: number[]) => 'client1:' + label + ':' + values.join(',') }" : 'new Client()'};
          ht_return([
            ht_testResult(through(client), ['client1:client2:1,2', 'client1:client3:'], 'computed member retains receiver and rest arguments'),
          ]);
        }
      `),
    ]);
  });

  it.each(['property', 'map'])('invokes a narrowed asserted callback from a %s lookup', async (source) => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        type Callback = (...values: unknown[]) => unknown;
        function _main() {
          const service: Record<string, unknown> = {};
          const callbacks = new Map<string, Callback>();
          const received: unknown[][] = [];
          const receive = (...values: unknown[]) => { received.push(values); };
          ${source === 'property' ? "service['client1'] = receive;" : "callbacks.set('client1', receive);"}
          const methods: string[] = [];
          const dispatch = (event: string, args: unknown[]) => {
            const handler = (methods.includes(event) ? undefined : service[event]) ?? callbacks.get(event);
            if (typeof handler === 'function') (handler as Callback)(...args);
          };
          dispatch('client1', ['client2', [1, 2], true]);
          dispatch('client1', []);
          ht_return([
            ht_testResult(received, [['client2', [1, 2], true], []], 'asserted callback preserves flat and empty arguments'),
          ]);
        }
      `),
    ]);
  });

  it.each([false, true])('keeps a captured rest array independent across calls with async=%s', async (enableAsyncAwait) => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const capture = (label: string, ...values: number[]) => {
            values.push(9);
            return () => label + ':' + values.join(',');
          };
          const first = capture('client1', 1, 2);
          const empty = capture('client2');
          const spread = capture('client3', ...[3, 4], 5);
          ht_return([
            ht_testResult(first(), 'client1:1,2,9', 'rest retains its mutation and nested capture'),
            ht_testResult(empty(), 'client2:9', 'empty rest is a fresh array'),
            ht_testResult(spread(), 'client3:3,4,5,9', 'spread keeps every tail argument'),
            ht_testResult(first(), 'client1:1,2,9', 'later calls do not overwrite the first capture'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
  });

  it('handles rest function expressions and nested array arguments', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const collect = function(...values: unknown[]) { return () => values; };
          const first = collect(1, [2, 3], 4);
          const empty = collect();
          ht_return([
            ht_testResult(first(), [1, [2, 3], 4], 'array-valued arguments are not flattened'),
            ht_testResult(empty(), [], 'function expression receives an empty rest array'),
          ]);
        }
      `),
    ]);
  });

  it.each([false, true])('receives fixed interface callback arguments as rest values with async=%s', async (enableAsyncAwait) => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        interface Client {
          select: (id: string, enabled: boolean) => unknown[];
          clear: () => unknown[];
        }
        function createClient(): Client {
          const forward = (...args: unknown[]) => args.map((value) => value);
          return { select: forward, clear: forward };
        }
        function _main() {
          const client = createClient();
          ht_return([
            ht_testResult(client.select('client1', true), ['client1', true], 'fixed interface forwards all arguments'),
            ht_testResult(client.clear(), [], 'zero-argument interface forwards an empty array'),
          ]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait } });
  });

  it('keeps named variadic functions and methods compatible when used as callbacks', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Client.ts', `
        export function collect(label: string, ...values: number[]): string {
          return label + ':' + values.join(',');
        }
        export class Client {
          collect(label: string, ...values: number[]): string {
            return label + ':' + values.join(',');
          }
        }
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Client, collect } from './Client';
        function invoke(callback: (label: string, first: number, second: number) => string): string {
          return callback('client1', 1, 2);
        }
        function _main() {
          const client = new Client();
          const named = collect;
          const method = client.collect;
          ht_return([
            ht_testResult(named('client2', 3, 4), 'client2:3,4', 'named pointer retains its rest tail'),
            ht_testResult(named('client2'), 'client2:', 'named pointer receives an empty rest tail'),
            ht_testResult(invoke(collect), 'client1:1,2', 'fixed callback type calls a variadic function'),
            ht_testResult(invoke(method), 'client1:1,2', 'fixed callback type calls a variadic method'),
          ]);
        }
      `),
    ]);
  });

  it('dispatches a variadic interface property to both a closure and a class method', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        interface Collector { collect: (label: string, ...values: number[]) => string; }
        class Client {
          collect(label: string, ...values: number[]): string {
            return label + ':' + values.join(',');
          }
        }
        function exercise(client: Collector): string[] {
          return [client.collect('client1', 1, ...[2, 3]), client.collect?.('client2')];
        }
        function _main() {
          const closure: Collector = { collect: (label: string, ...values: number[]) => label + ':' + values.join(',') };
          ht_return([
            ht_testResult(exercise(closure), ['client1:1,2,3', 'client2:'], 'closure gets flat arguments'),
            ht_testResult(exercise(new Client()), ['client1:1,2,3', 'client2:'], 'native method gets its packed rest tail'),
          ]);
        }
      `),
    ]);
  });
});
