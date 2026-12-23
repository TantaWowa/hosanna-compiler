import { describe, it } from 'vitest';
import { compareTrace } from './compare-async-trace';

describe('async/await: ordinary while and counted for loops', () => {
  it('skips empty loops and preserves iteration values across immediate and resolved awaits', async () => {
    await compareTrace(`
      async function collect(limit: number, events: string[]) {
        let i = 0;
        while (i < limit) {
          const value = await i;
          i++;
          if (i === 2) continue;
          events.push('while:' + value + ':' + i);
          if (i === 3) break;
        }
        for (let i = 0; i < limit; i++) {
          const doubled = await Promise.resolve(i * 2);
          events.push('for:' + i + ':' + doubled);
        }
        for (let i = limit; i > 0; --i) events.push(await Promise.resolve('down:' + i));
        return i;
      }
      function driveCase(events: string[]) {
        collect(0, events).then(value => { events.push('empty:' + value); });
        collect(4, events).then(value => { events.push('done:' + value); });
        events.push('caller');
      }
    `, [
      'caller', 'empty:0', 'while:0:1', 'while:2:3',
      'for:0:0', 'for:1:2', 'for:2:4', 'for:3:6',
      'down:4', 'down:3', 'down:2', 'down:1', 'done:3',
    ]);
  });

  it.each([
    ['while', 'let index = 0; while (index < 3)', 'index++;'],
    ['for', 'for (let index = 0; index < 3; index++)', ''],
  ])('starts each %s iteration after the previous operation settles and stops on delayed rejection', async (_, loop, advance) => {
    await compareTrace(`
      function driveCase(events: string[]) {
        const resolveList: Array<(value: number) => void> = [];
        const rejectList: Array<(reason: string) => void> = [];
        const load = (index: number) => new Promise<number>((resolve, reject) => {
          events.push('start:' + index);
          resolveList.push(resolve);
          rejectList.push(reject);
        });
        const executeLoop = async () => {
          ${loop} {
            const reply = await load(index);
            events.push('reply:' + index + ':' + reply);
            ${advance}
          }
          events.push('unexpected completion');
        };
        executeLoop().catch((error: string) => { events.push('rejected:' + error); });
        const settle = async () => {
          events.push('pending:' + resolveList.length);
          resolveList[0](10);
          events.push('released');
          await 0;
          await 0;
          events.push('pending:' + resolveList.length);
          rejectList[1]('failed');
          events.push('rejected input');
        };
        settle();
      }
    `, [
      'start:0', 'pending:1', 'released', 'reply:0:10', 'start:1',
      'pending:2', 'rejected input', 'rejected:failed',
    ]);
  });

  it('runs the update once after nested cleanup on continue and skips it on break and return', async () => {
    await compareTrace(`
      function advance(index: number, events: string[]) {
        events.push('update:' + index);
        return index + 1;
      }
      async function executeLoop(events: string[]) {
        for (let index = 0; index < 5; index = advance(index, events)) {
          try {
            try {
              await index;
              if (index === 0) continue;
              break;
            } finally {
              await 0;
              events.push('inner:' + index);
            }
          } finally {
            await 0;
            events.push('outer:' + index);
            try {
              if (index === 1) continue;
            } finally {
              events.push('last:' + index);
            }
          }
        }
        for (let index = 3; index < 5; index = advance(index, events)) {
          try {
            return await Promise.resolve(index);
          } finally {
            await 0;
            events.push('return:' + index);
          }
        }
        return -1;
      }
      function driveCase(events: string[]) {
        executeLoop(events).then(value => { events.push('done:' + value); });
      }
    `, [
      'inner:0', 'outer:0', 'last:0', 'update:0',
      'inner:1', 'outer:1', 'last:1', 'update:1',
      'inner:2', 'outer:2', 'last:2', 'return:3', 'done:3',
    ]);
  });

  it('retests live bounds and keeps the inner loop jumps local after suspension', async () => {
    await compareTrace(`
      async function executeLoop(events: string[]) {
        let limit = 4;
        for (let row = 0; row < limit; row += 1) {
          let column = 0;
          while (column < 4) {
            column++;
            const cell = await Promise.resolve(row * 10 + column);
            if (column === 1) continue;
            if (column === 3) break;
            events.push('cell:' + cell);
          }
          limit--;
        }
        events.push('limit:' + limit);
      }
      function driveCase(events: string[]) {
        executeLoop(events);
      }
    `, ['cell:2', 'cell:12', 'limit:2']);
  });

  it('evaluates conditional headers in their own step and captures each iteration value', async () => {
    await compareTrace(`
      function advance(n: number) { return n + 1; }
      async function collect(events: string[]) {
        let i = 0;
        while (i < (i > 0 ? advance(1) : advance(0))) {
          events.push(await Promise.resolve('while:' + i));
          i++;
        }
        const readers: Array<() => number> = [];
        for (let n = i > 0 ? advance(0) : 0, j = 4; n < 3; n = n === 1 ? advance(n) : 3, j--) {
          await n;
          readers.push(() => n + j * 10);
          if (readers.length > 2) break;
        }
        for (const read of readers) events.push('read:' + read());
      }
      function driveCase(events: string[]) {
        collect(events);
      }
    `, ['while:0', 'while:1', 'read:41', 'read:32']);
  });

  it('keeps counters distinct from case-only matches and nested bindings', async () => {
    await compareTrace(`
      async function collect(Count: number, events: string[]) {
        for (let count = 0; count < Count; count++) {
          for (let count = 1; count > 0; count--) {
            events.push(await Promise.resolve('inner:' + count));
          }
          events.push('outer:' + count);
        }
        events.push('limit:' + Count);
      }
      function driveCase(events: string[]) {
        collect(2, events);
      }
    `, ['inner:1', 'outer:0', 'inner:1', 'outer:1', 'limit:2']);
  });

  it('handles omitted clauses in synchronous and suspending retry loops', async () => {
    await compareTrace(`
      async function collect(events: string[]) {
        let count = 0;
        for (;;) {
          if (count === 2) break;
          count++;
        }
        for (; count > 0;) {
          await count;
          count--;
          if (count === 1) continue;
          events.push('left:' + count);
        }
        for (let attempt = 0; ; attempt++) {
          if (attempt === 2) break;
          events.push(await Promise.resolve('retry:' + attempt));
        }
      }
      function driveCase(events: string[]) {
        collect(events);
      }
    `, ['left:0', 'retry:0', 'retry:1']);
  });

  it('keeps awaited guards and cleanup inside the current for-await iteration', async () => {
    await compareTrace(`
      async function* pages(events: string[]) {
        try {
          yield 1;
          yield 2;
        } finally {
          events.push('closed');
        }
      }
      async function collect(events: string[]) {
        for await (const page of pages(events)) {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              if (attempt === 0 && await Promise.resolve(true)) continue;
              break;
            } finally {
              await 0;
              events.push('page:' + page + ':' + attempt);
            }
          }
        }
      }
      function driveCase(events: string[]) {
        collect(events);
      }
    `, ['page:1:0', 'page:1:1', 'page:2:0', 'page:2:1', 'closed']);
  });

  it('routes an update failure to the enclosing catch after a handled rejection', async () => {
    await compareTrace(`
      function stepIndex(i: number) {
        if (i === 1) throw new Error('update');
        return i + 1;
      }
      async function collect(events: string[]) {
        let index = 5;
        try {
          for (index = 0; index < 3; index = stepIndex(index)) {
            try {
              if (index === 0) await Promise.reject('retry');
              events.push('ok:' + index);
            } catch (error) {
              events.push('caught:' + index);
              continue;
            }
          }
        } catch (error) {
          events.push('update:' + index);
        }
        while (index < 3) return await Promise.resolve(index);
        return -1;
      }
      function driveCase(events: string[]) {
        collect(events).then(value => { events.push('done:' + value); });
      }
    `, ['caught:0', 'ok:1', 'update:1', 'done:1']);
  });
});
