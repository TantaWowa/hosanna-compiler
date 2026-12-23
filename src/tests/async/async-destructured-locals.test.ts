import { describe, it } from 'vitest';
import { compareTrace } from './compare-async-trace';

describe('awaited local destructuring', () => {
  const inputs = '(gate: Promise<Reply>, events: string[])';
  const body = `{
    try {
      const { data: value = fallback(events), error, count = value + 2 } = await request(gate, events);
      if (error === undefined) events.push('missing');
      let [first = fallback(events), , third = count + 1, absent] = await values(value, events);
      if (absent === undefined) events.push('short');
      const capture = () => value + ':' + count + ':' + third;
      first += 1;
      await 0;
      return capture() + ':' + first;
    } catch {
      events.push('caught');
      return 'failed';
    }
  }`;

  it.each([
    ['function', `async function read${inputs} ${body}`, '', 'read'],
    ['method', `class Reader { async read${inputs} ${body} }`, '', 'new Reader().read'],
    ['arrow', '', `const read = async ${inputs} => ${body};`, 'read'],
  ])('binds a delayed source once and skips bindings on rejection in an async %s', async (_, declaration, local, call) => {
    await compareTrace(`
      interface Reply { data?: number; error?: string; count?: number }
      function fallback(events: string[]) {
        events.push('fallback');
        return 7;
      }
      function request(gate: Promise<Reply>, events: string[]) {
        events.push('request');
        return gate;
      }
      function values(value: number, events: string[]) {
        events.push('values');
        return [value, 10];
      }
      ${declaration}
      function driveCase(events: string[]) {
        ${local}
        const pending: { resolve?: (reply: Reply) => void; reject?: (reason: string) => void } = {};
        const good = new Promise<Reply>(resolve => { pending.resolve = resolve; });
        const bad = new Promise<Reply>((resolve, reject) => { pending.reject = reject; });
        ${call}(good, events).then(value => { events.push(value); });
        ${call}(bad, events).then(value => { events.push(value); });
        events.push('started');
        pending.resolve({ data: 0 });
        pending.reject('broken');
        events.push('settled');
      }
    `, ['request', 'request', 'started', 'settled', 'missing', 'values', 'caught', 'short', 'failed', '0:2:3:1']);
  });

  it('refreshes bindings and captures each iteration of a counted loop', async () => {
    await compareTrace(`
      async function read(rows: { data: number; count?: number }[], events: string[]) {
        const readers: (() => number)[] = [];
        for (let i = 0; i < rows.length; i++) {
          const { data: value, count = value + 1 } = await rows[i];
          const [item, other = count] = await [value];
          readers.push(() => item + other);
        }
        for (const reader of readers) events.push('read:' + reader());
      }
      function driveCase(events: string[]) {
        read([{ data: 3, count: 9 }, { data: 2 }], events);
        events.push('caller');
      }
    `, ['caller', 'read:12', 'read:5']);
  });

  it('uses defaults lazily in binding order and preserves falsy values and static keys', async () => {
    await compareTrace(`
      function fallback(events: string[], value: string) {
        events.push(value);
        return value;
      }
      async function read(source: Promise<{ 'data-key'?: number; 1: string; next?: string }>, events: string[]) {
        const { 'data-key': value = fallback(events, 'skipped'), 1: label, next: note = fallback(events, label) } = await source;
        const [active = true, title = fallback(events, 'skipped'), missing = fallback(events, note + '!')] = await [false, '', undefined];
        const [enabled = true, absent = true] = await [false, undefined];
        await 0;
        if (active !== false || title !== '' || value !== 0 || enabled !== false || absent !== true) return 'unexpected';
        return missing;
      }
      function driveCase(events: string[]) {
        read(Promise.resolve({ 'data-key': 0, '1': 'first' }), events).then(value => { events.push('done:' + value); });
        events.push('caller');
      }
    `, ['caller', 'first', 'first!', 'done:first!']);
  });

  it('routes failed bindings through catch and lets uncaught rejections reach the caller', async () => {
    await compareTrace(`
      function fail(): number { throw new Error('fallback'); }
      async function read(source: Promise<{ value?: number }>) {
        try {
          const { value = fail() } = await source;
          return value;
        } catch {
          return 'caught';
        }
      }
      async function load(source: Promise<number[]>) {
        const [value = fail()] = await source;
        return value;
      }
      function driveCase(events: string[]) {
        read(Promise.resolve(undefined)).then(value => { events.push('input:' + value); });
        read(Promise.resolve({})).then(value => { events.push('default:' + value); });
        load(Promise.reject('denied')).catch(() => { events.push('rejected'); });
        events.push('caller');
      }
    `, ['caller', 'input:caught', 'default:caught', 'rejected']);
  });
});
