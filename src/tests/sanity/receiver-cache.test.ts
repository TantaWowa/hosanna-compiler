import { expect, it } from 'vitest';
import { createModuleCacheProject } from './module-cache-project.js';

it('sanity: caches only written receiver methods and preserves their lookup across edits', () => {
  const { write, snapshot, run } = createModuleCacheProject();
  write('other.ts', 'export class Reader { value = 7; read(n = 1) { return this.value + n; } }');
  write('parse.ts', '// hs:exclude-from-platform {name:roku,  transpile:parseOnly}\nexport class Hidden { ignored(n = 5) { return n; } }');
  write('excluded.ts', '// hs:exclude-from-platform roku\nexport class Platform { skipped(n = 4) { return n; } }');
  const main = (value: number) => `import { Reader } from './other'; export function count() { return new Reader().read() + ${value}; }`;
  const check = () => {
    const code = Object.entries(snapshot()).filter(([name]) => name.endsWith('.brs')).map(([, text]) => text).join('\n');
    const assigned = /instance\.read = (__hso\w+)/.exec(code)?.[1];
    expect(assigned).toBeTruthy();
    expect(code).not.toMatch(/instance\.(ignored|skipped) = /);
    expect(code.match(/\b__hso\w+/g)).toEqual([assigned, assigned, assigned]);
  };
  write('main.ts', main(1));
  const initial = run();
  expect(initial.status, initial.output).toBe(0);
  check();
  write('main.ts', main(2));
  const edited = run('scripts/verify-incremental.mjs');
  expect(edited.status, edited.output).toBe(0);
  expect(edited.output).toContain('Reused 1 of 2 BrightScript modules');
  check();
}, 30000);
