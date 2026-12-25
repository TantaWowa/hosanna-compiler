import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DiagnosticSeverity } from '../../DiagnosticSeverity.js';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

async function diagnostics(source: string) {
  const builder = new ProgramBuilder();
  await builder.runTestFiles([new HsTestFile('source/main.ts', source)], false, {});
  return builder.program.getDiagnostics().filter(d => d.severity === DiagnosticSeverity.Error);
}

describe('operations on any', () => {
  it('sanity: distinguishes dynamic this from dynamic members of a typed instance', async () => {
    const errors = await diagnostics([
      'export class Receiver {',
      '  value = 1;',
      '  callback: any;',
      '  typed() {',
      '    this.value = 2;',
      '    this.callback?.();',
      '    this.callback.name;',
      '  }',
      '  dynamic(this: any) {',
      '    this.value = 3;',
      '    this.callback?.();',
      '    this.callback.name;',
      '  }',
      '}',
    ].join('\n'));
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual(
      [6, 7, 10, 11, 12].map(line => ['HS-1163', line])
    );
  });

  it('sanity: tracks block overrides across CRLF lines and multiline comments', async () => {
    const errors = await diagnostics([
      'export function inspect(value: any) {',
      '  value.before();',
      '  /* hs:disable HS-1163 */',
      '  value.disabled();',
      '  /*',
      '   * hs:enable HS-1163',
      '   */',
      '  value.after();',
      '  // hs:disable-next-line HS-1163',
      '  value.allowed();',
      '  value.last();',
      '}'
    ].join('\r\n'));
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual([2, 8, 11].map(line => ['HS-1163', line]));
  });

  it('sanity: reports the first unsafe operation on each chain, including inferred and propagated any', async () => {
    const errors = await diagnostics(`
      function identity<T>(value: T): T { return value; }
      export function exercise(user: any, inferred, record: { callback: any }, list: any[]) {
        user.update();
        inferred?.items[0].name;
        const copy = identity(user);
        copy['name'] = 'Ada';
        identity<any>(user)();
        record.callback();
        list[0].update();
        list[user];
        user?.();
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line, d.range.start.character])).toEqual(
      [4, 5, 7, 8, 9, 10, 11, 12].map(line => ['HS-1163', line, 8])
    );
    expect(errors[0].message).toContain('any');
  });

  it('sanity: a typed result cannot hide an unsafe operation used to produce it', async () => {
    const errors = await diagnostics(`
      interface User { update(): void }
      function use(user: User) { user.update(); }
      export function exercise(raw: any) {
        const user: User = raw.user;
        use(raw.user);
        (raw.user as User).update();
        const callback = raw['callback'] as () => void;
        user.update();
        callback();
        raw()
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual(
      [5, 6, 7, 8, 11].map(line => ['HS-1163', line])
    );
  });

  it('sanity: distinguishes a typed call returning any from a dynamic callee', async () => {
    const errors = await diagnostics(`
      interface Client { read(): any; callback: any; update(value: number): void }
      export function exercise(client: Client, raw: any) {
        client.read();
        client.read().name;
        client.callback();
        client.update(raw.value);
        (raw as Client).update(1);
        raw.update(1);
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual(
      [5, 6, 7, 9].map(line => ['HS-1163', line])
    );
  });

  it('sanity: checks computed keys and destructured parameters and avoids duplicate errors through satisfies', async () => {
    const errors = await diagnostics(`
      function pick({ name }: any) { return name; }
      function typed({ name }: { name: string }) { return name; }
      export function exercise(raw: any) {
        const record = { [raw]: 1 };
        (raw.user satisfies any).update();
        typed(raw);
        return pick(raw);
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual(
      [2, 5, 6].map(line => ['HS-1163', line])
    );
  });

  it('sanity: keeps type-only expressions, guards and excluded code legal', async () => {
    const errors = await diagnostics(`
      declare const __ROKU__: boolean;
      function callable(value: any): value is () => void { return typeof value === 'function'; }
      // Ordinary module comment
      // hs:exclude-from-platform roku
      export function browserOnly(raw: any) {
        return raw.read();
      }
      export function exercise(input: any) {
        type Copy = typeof input;
        let saved: Copy = input;
        if (!__ROKU__) { input.browse(); }
        if (input === undefined || !input) return;
        if (Array.isArray(input)) { input.push(1); }
        if (typeof input === 'number') { return input + 2; }
        if (callable(input)) { input(); }
        return saved;
      }
    `);
    expect(errors.map(d => [d.code, d.message])).toEqual([]);
  });

  it('sanity: rejects arithmetic, ordering, numeric updates, spread, construction and iteration on any', async () => {
    const errors = await diagnostics(`
      export function exercise(value: any) {
        const plus = value + 1;
        const order = 1 < value;
        const bits = value & 255;
        value *= 2;
        value++;
        const sign = -value;
        const array = [...value];
        const record = { ...value };
        const instance = new value();
        for (const item of value) { }
        const { name } = value;
        const { size }: { size: number } = value;
      }
    `);
    expect(errors.filter(d => d.code === 'HS-1163').map(d => d.range.start.line)).toEqual(
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
    );
  });

  it('sanity: permits storage, typed boundaries, casts and guards only while they refine the actual operand', async () => {
    const errors = await diagnostics(`
      interface User { update(): void }
      function pass(value: any): any { return value; }
      function typed(user: User) { user.update(); }
      function isUser(value: unknown): value is User { return value !== undefined; }
      export function exercise(response: any, other: any) {
        let user: any = pass(response);
        const saved = { user };
        const known: User = response;
        known.update();
        typed(response);
        (response as User).update();
        if (typeof user === 'string') { user.toUpperCase(); }
        if (isUser(user)) {
          user.update();
          user = other;
          user.update();
        }
        user.update();
        return saved;
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual([['HS-1163', 17], ['HS-1163', 19]]);
  });

  it('sanity: respects scoped overrides and keeps dynamic behavior on Roku', async () => {
    const result = await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function invoke(user: any) {
        // hs:disable-next-line HS-1163
        return user.update();
      }
      function _main() {
        const payload: any = { count: 7 };
        // hs:disable-next-line HS-1163
        const first = payload.count;
        // eslint-disable-next-line @hosanna-eslint/no-unsafe-any-operation
        const second = payload['count'];
        const changed = invoke({ update: () => 9 });
        ht_return([ht_testResult(first, 7), ht_testResult(second, 7), ht_testResult(changed, 9)]);
      }
    `)]);
    expect(result.files.find(file => file.path === 'source/main.brs')?.contents)
      .toContain('hs_dynamic_invoke(user, "update"');
    const errors = await diagnostics(`
      export function exercise(value: any) {
        // hs:disable-next-line HS-1163
        value.allowed();
        // hs:disable no-unsafe-any-operation
        value.more();
        // hs:enable no-unsafe-any-operation
        value.rejected();
        // hs:disable-next-line no-unsafe-any-operation
        value.allowed();
        value.rejectedAgain();
      }
    `);
    expect(errors.map(d => [d.code, d.range.start.line])).toEqual([['HS-1163', 8], ['HS-1163', 11]]);
  });

  it('sanity: CLI blocks output by default and honors a code-specific severity override', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'hs-unsafe-any-'));
    const compile = () => spawnSync(process.execPath, [resolve('dist/cli.js'), '--project', 'hsconfig.json'], {
      cwd, encoding: 'utf8', env: { ...process.env, HSC_CONFIG: join(cwd, 'diagnostics.json'), FORCE_COLOR: '0' },
    });
    try {
      writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2020', skipLibCheck: true } }));
      writeFileSync(join(cwd, 'hsconfig.json'), JSON.stringify({
        cwd: '.', rootDir: '.', outDir: 'out', files: ['main.ts'], tsConfig: './tsconfig.json',
        sourceGenerationOptions: { sourceMode: 'individual' },
      }));
      const output = join(cwd, 'out/main.brs');
      writeFileSync(join(cwd, 'diagnostics.json'), '{}');
      writeFileSync(join(cwd, 'main.ts'), 'export function size(value: any) { return value.length; }');
      const rejected = compile();
      expect(rejected.status, rejected.stdout + rejected.stderr).toBe(1);
      expect(rejected.stdout + rejected.stderr).toContain('HS-1163');
      expect(existsSync(output)).toBe(false);
      writeFileSync(join(cwd, 'diagnostics.json'), JSON.stringify({ diagnosticSeverityOverrides: { 'HS-1163': 'warn' } }));
      const overridden = compile();
      expect(overridden.status, overridden.stdout + overridden.stderr).toBe(0);
      expect(overridden.stdout + overridden.stderr).toContain('HS-1163');
      expect(readFileSync(output, 'utf8')).toContain('hs_length(value)');
      writeFileSync(join(cwd, 'diagnostics.json'), '{}');
      const restored = compile();
      expect(restored.status, restored.stdout + restored.stderr).toBe(1);
      writeFileSync(join(cwd, 'main.ts'), 'export function size(value: any) { const text: string = value; return text.length; }');
      const accepted = compile();
      expect(accepted.status, accepted.stdout + accepted.stderr).toBe(0);
      expect(accepted.stdout + accepted.stderr).not.toContain('HS-1163');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 30000);
});
