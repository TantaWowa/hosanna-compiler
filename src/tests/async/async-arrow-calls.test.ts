import { readFileSync } from 'fs';
import path from 'path';
import { runInNewContext } from 'vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const promises = readFileSync(path.resolve(__dirname, '../closures/promises-stub.ts'), 'utf8');

// Run the same fixture with native promises and the Roku scheduler. A turn of
// the Node event loop drains the microtasks queued by these timer-free fixtures.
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
  ], events, true, undefined, false, { transpileOptions: { enableAsyncAwait: true } });
  expect(suite.result.returnValue).toEqual(events);
}

describe('async arrow callbacks and awaited arguments', () => {
  it('schedules promise callbacks and rejects synchronous throws even without await', async () => {
    await compareTrace(`
      async function getLabel() { return 'ok'; }
      class Labels { async read() { return 'method'; } }
      async function fail() { throw new Error('failed'); }
      function driveCase(events: string[]) {
        const arrow = async () => 'arrow';
        getLabel().then(value => { events.push(value); });
        new Labels().read().then(value => { events.push(value); });
        arrow().then(value => { events.push(value); });
        fail().catch((error: Error) => { events.push(error.message); });
        events.push('caller');
      }
    `, ['caller', 'ok', 'method', 'arrow', 'failed']);
  });

  it('runs the Master Sample with a captured setter and two scheduled awaits', async () => {
    await compareTrace(`
      class Reply {
        text() { return Promise.resolve('{"title":"loaded"}'); }
      }
      function fetch(url: string) { return Promise.resolve(new Reply()); }
      function onMount(callback: () => void) { callback(); }
      function driveCase(events: string[]) {
        const url = '/items';
        // hs:disable-next-line HS-1163
        const setContent = (data: any) => { events.push(data.title); };
        onMount(async () => {
          const res = await fetch(url);
          setContent(JSON.parse(await res.text()));
        });
        events.push('mounted');
      }
    `, ['mounted', 'loaded']);
  });

  it('evaluates the receiver, key and arguments once in order, including nested calls', async () => {
    await compareTrace(`
      class Sink {
        prefix = 'sink:';
        combineText(a: string, b: string, c: string, d: string) { return this.prefix + a + b + c + d; }
      }
      function driveCase(events: string[]) {
        const mark = (value: string) => { events.push(value); return value; };
        const receiver = () => { events.push('receiver'); return new Sink(); };
        const key = () => { events.push('key'); return 'combineText' as const; };
        const load = async (value: string) =>
          receiver()[key()](mark('a'), mark(await mark(value)), await mark('c'), mark('d'));
        load('b').then(result => { events.push(result); });
        events.push('caller');
      }
    `, ['receiver', 'key', 'a', 'b', 'caller', 'b', 'c', 'd', 'sink:abcd']);
  });

  it('keeps concurrent calls to the same arrow independent and reads live object properties', async () => {
    await compareTrace(`
      class Loader {
        prefix = 'old';
        make(events: string[]) {
          return async (label: string, gate: Promise<string>, suffix = '!') => {
            events.push('start:' + label);
            const value = await gate;
            const combine = () => this.prefix + label + value + suffix;
            return combine();
          };
        }
      }
      function driveCase(events: string[]) {
        const loader = new Loader();
        const load = loader.make(events);
        const pending: { first?: (v: string) => void, second?: (v: string) => void } = {};
        const a = new Promise<string>(resolve => { pending.first = resolve; });
        const b = new Promise<string>(resolve => { pending.second = resolve; });
        load('a', a).then(value => { events.push(value); });
        load('b', b, '?').then(value => { events.push(value); });
        loader.prefix = 'new:';
        pending.second('2');
        pending.first('1');
        events.push('resolved');
      }
    `, ['start:a', 'start:b', 'resolved', 'new:b2?', 'new:a1!']);
  });

  it('routes rejections through catch and skips later arguments and the call', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const mark = (value: string) => { events.push(value); return value; };
        const save = (a: string, b: string, c: string) => mark(a + b + c);
        const task = async () => {
          try {
            return save(mark('before'), await Promise.reject('failed'), mark('after'));
          } catch (error) {
            mark('caught:' + error);
            return mark(await Promise.reject('again'));
          }
        };
        // hs:disable-next-line HS-1163
        task().catch(error => { events.push('outside:' + error); });
        events.push('caller');
      }
    `, ['before', 'caller', 'caught:failed', 'outside:again']);
  });

  it('preserves nested arrow captures, no-await promise returns and synchronous throws', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const make = (prefix: string) => async (label: string) => {
          const combineText = async (value: string) => prefix + label + value;
          const fail = async () => { throw new Error('boom'); };
          try {
            await fail();
          } catch (error: any) {
            // hs:disable-next-line HS-1163
            return await combineText(await Promise.resolve(error.message));
          }
          return 'unreachable';
        };
        const task = make('prefix:');
        task('label:').then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['caller', 'prefix:label:boom']);
  });

  it('keeps named functions and assignment references correct across multiple suspensions', async () => {
    await compareTrace(`
      function combineText(a: string, b: string) { return a + b; }
      async function write(holder: { target: string[] }, events: string[]) {
        holder.target[0] = combineText(await 'a', await 'b');
        const value = combineText(await 'c', await 'd');
        events.push(value);
        return await Promise.resolve(combineText(await 'e', await 'f'));
      }
      function driveCase(events: string[]) {
        const holder = { target: events };
        events.push('old');
        write(holder, events).then(result => { events.push(result); });
        holder.target = [];
        events.push('caller');
      }
    `, ['ab', 'caller', 'cd', 'ef']);
  });

  it('pins the called function before suspension even when the property is replaced', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const holder: { applyValue: (v: string) => string } = { applyValue: v => 'first:' + v };
        const send = async () => holder.applyValue(await 'x');
        send().then(result => { events.push(result); });
        holder.applyValue = v => 'second:' + v;
        send().then(result => { events.push(result); });
      }
    `, ['first:x', 'second:x']);
  });

  it('keeps each pooled array callback capture after the synchronous caller returns', async () => {
    await compareTrace(`
      function schedule(events: string[], prefix: string) {
        [1, 2].forEach(async value => {
          const suffix = await value;
          events.push(prefix + suffix);
        });
      }
      function driveCase(events: string[]) {
        schedule(events, 'a');
        schedule(events, 'b');
        events.push('caller');
      }
    `, ['caller', 'a1', 'a2', 'b1', 'b2']);
  });

  it('keeps outer async locals separate from the arrow that captures them', async () => {
    await compareTrace(`
      async function makeTask(prefix: string) {
        const token = await prefix;
        return async (input: string) => {
          const value = await input;
          return token + value;
        };
      }
      function driveCase(events: string[]) {
        makeTask('a').then(task => { task('1').then(value => { events.push(value); }); });
        makeTask('b').then(task => { task('2').then(value => { events.push(value); }); });
      }
    `, ['a1', 'b2']);
  });

  it('does not reuse a receiver or earlier operand after its property changes', async () => {
    await compareTrace(`
      class Service {
        name = '';
        format(a: string, b: string) { return this.name + a + b; }
      }
      function driveCase(events: string[]) {
        const state = { service: new Service(), value: 'before' };
        state.service.name = 'old:';
        const task = async () => state.service.format(state.value, await '!');
        task().then(result => { events.push(result); });
        state.service = new Service();
        state.value = 'after';
      }
    `, ['old:before!']);
  });

  it('catches a throwing argument and never starts the later await', async () => {
    await compareTrace(`
      function fail(): string { throw new Error('bad'); }
      function driveCase(events: string[]) {
        const consume = (a: string, b: number) => a + b;
        const late = () => { events.push('late'); return 1; };
        const task = async () => {
          try {
            return consume(fail(), await late());
          } catch (error: any) {
            // hs:disable-next-line HS-1163
            return error.message;
          }
        };
        // hs:disable-next-line HS-1163
        task().then(value => { events.push('caught:' + value); });
        events.push('caller');
      }
    `, ['caller', 'caught:bad']);
  });

  it('evaluates a returned callback and adopts an async result once', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const select = () => {
          events.push('select');
          return async (value: string) => { events.push('apply'); return await value; };
        };
        const load = async (value = 'default') => select()(await value);
        load().then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['select', 'caller', 'apply', 'default']);
  });

  it('uses the lexical receiver for a nested call and a method inherited from a base class', async () => {
    await compareTrace(`
      class Base {
        prefix = 'base:';
        format(value: string) { return this.prefix + value; }
      }
      class Derived extends Base {
        async load(value: string) {
          const callback = async () => this.format(await value);
          return super.format(await callback());
        }
      }
      function driveCase(events: string[]) {
        const target = new Derived();
        target.load('value').then(result => { events.push(result); });
        target.prefix = 'new:';
        events.push('caller');
      }
    `, ['caller', 'new:new:value']);
  });

  it('preserves type wrappers on an awaited argument and discards a bare wrapped await', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const task = async (source: Promise<string>) => {
          (await source) as string;
          events.push((await source) as string);
        };
        task(Promise.resolve('first')).then(() => { events.push('done'); });
        events.push('caller');
      }
    `, ['caller', 'first', 'done']);
  });

  it('handles delayed rejection during argument evaluation and skips later work', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const gate: { fail?: (reason: string) => void } = {};
        const pending = new Promise<string>((resolve, reject) => { gate.fail = reject; });
        const mark = (value: string) => { events.push(value); return value; };
        const combine = (a: string, b: string, c: string) => a + b + c;
        const load = async () => combine(mark('first'), await pending, mark('last'));
        load().catch(reason => { events.push(reason); });
        gate.fail('failed');
        events.push('returned');
      }
    `, ['first', 'returned', 'failed']);
  });

  it('keeps no-await calls, captured default values and repeated parameter names independent', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const make = (label: string) => async (value = label) => {
          const decorate = async (label: string) => label + value;
          return decorate('!');
        };
        const use = make('first');
        use().then(value => { events.push(value); });
        use('second').then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['caller', '!first', '!second']);
  });

  it('resolves async arrow defaults before entering a shadowing body', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const tag = 'outer';
        const read = async (value = tag, label = value + '!') => {
          const tag = 'body';
          return label + tag;
        };
        read().then(value => { events.push(value); });
        read('supplied').then(value => { events.push(value); });
      }
    `, ['outer!body', 'supplied!body']);
  });

  it('preserves call arguments and the receiver for a method with more than eight parameters', async () => {
    await compareTrace(`
      class Sink {
        prefix = 'sink:';
        combineText(a: string, b: string, c: string, d: string, e: string, f: string, g: string, h: string, i: string) {
          return this.prefix + a + i;
        }
      }
      function driveCase(events: string[]) {
        const sink = new Sink();
        const task = async () => sink.combineText('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', await 'i');
        task().then(value => { events.push(value); });
      }
    `, ['sink:ai']);
  });

  it('uses class and variadic calls, including a receiver that throws after resuming', async () => {
    await compareTrace(`
      class Service {
        prefix = 'svc:';
        appendText(label: string, ...values: string[]) { return this.prefix + label + values.join(''); }
        fail(value: string): string { throw new Error(this.prefix + value); }
      }
      function driveCase(events: string[]) {
        const target = new Service();
        const decorate = (value: string) => '[' + value + ']';
        const task = async () => {
          const value = decorate(await 'x');
          events.push(target.appendText(value, await 'a', 'b'));
          try {
            return target.fail(await 'bad');
          } catch (error: any) {
            // hs:disable-next-line HS-1163
            return error.message;
          }
        };
        task().then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['caller', 'svc:[x]ab', 'svc:bad']);
  });

  it('rejects parameter failures and adopts results returned from an expression arrow', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const fail = (): string => { throw new Error('default'); };
        const task = async (value = fail()) => Promise.resolve(await value);
        // hs:disable-next-line HS-1163
        task().catch(error => { events.push(error.message); });
        task('ok').then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['caller', 'default', 'ok']);
  });

  it('preserves a live shared object and locals across a resumed callback and a nested closure', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const state = { value: 'old' };
        const task = async (value: string) => {
          value = await value;
          const snapshot = value;
          const read = () => state.value + ':' + snapshot;
          return read();
        };
        task('right').then(value => { events.push(value); });
        state.value = 'new';
      }
    `, ['new:right']);
  });

  it('returns short-circuit values from a non-suspending expression arrow', async () => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const choose = async (input: string) => input || 'fallback';
        choose('').then(value => { events.push(value); });
        choose('chosen').then(value => { events.push(value); });
        events.push('caller');
      }
    `, ['caller', 'fallback', 'chosen']);
  });

  it('calls an exported module-level arrow that closes over an awaited local', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/promises.ts', promises),
      new HsTestFile('source/service.ts', `
        import { HsPromise } from './promises';
        class Service {
          static decorate(value: string) { return '[' + value + ']'; }
        }
        export const makeTask = async (label: string) => {
          const token = Service.decorate(await label);
          const combine = (value: string) => token + ':' + value;
          return combine(await 'ok');
        };
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { makeTask as runTask } from './service';
        function _main() {
          const events: string[] = [];
          runTask('outer').then(value => { events.push(value); });
          ht_asyncDrain();
          ht_return(events);
        }
      `),
    ], ['[outer]:ok'], true, undefined, false, { transpileOptions: { enableAsyncAwait: true } });
    expect(suite.result.returnValue).toEqual(['[outer]:ok']);
  });
});
