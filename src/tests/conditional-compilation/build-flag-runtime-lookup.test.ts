import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

async function getDiagnostics(source: string) {
  const builder = new ProgramBuilder();
  await builder.runTestFiles(
    [
      new HsTestFile(
        'src/globals.d.ts',
        `
          declare const __APPLE__: boolean;
          declare const __ANDROID__: boolean;
        `
      ),
      new HsTestFile('source/main.ts', source),
    ],
    false,
    { buildFlags: { APPLE: false, ANDROID: false } }
  );
  return builder.program.getDiagnostics();
}

describe('build flag runtime lookup diagnostics', () => {
  it('allows direct build directive references', async () => {
    const diagnostics = await getDiagnostics(`
      function isApple(): boolean {
        if (__APPLE__) {
          return true;
        }
        return __ANDROID__ ? false : true;
      }
    `);

    expect(diagnostics.filter(diagnostic => diagnostic.code === 'HS-1142')).toHaveLength(0);
  });

  it('rejects typeof and global-object lookups with HS-1142', async () => {
    const diagnostics = await getDiagnostics(`
      function shouldRegister(): boolean {
        const globals = globalThis as {
          __APPLE__?: boolean;
          __ANDROID__?: boolean;
        };
        if (typeof __APPLE__ !== 'undefined' && globals.__APPLE__) {
          return false;
        }
        return (globalThis as any)['__ANDROID__'] !== true;
      }
    `);

    const runtimeLookupDiagnostics = diagnostics.filter(diagnostic => diagnostic.code === 'HS-1142');
    expect(runtimeLookupDiagnostics).toHaveLength(3);
    expect(runtimeLookupDiagnostics.every(diagnostic =>
      diagnostic.message.includes('BuildFlagRuntimeLookupNotSupported')
    )).toBe(true);
  });

  it('does not mistake ordinary object properties or shadowed globals for runtime flags', async () => {
    const diagnostics = await getDiagnostics(`
      function readValues(globalThis: { __APPLE__: boolean }, obj: { __APPLE__: boolean }): boolean {
        return globalThis.__APPLE__ || obj.__APPLE__;
      }
    `);

    expect(diagnostics.filter(diagnostic => diagnostic.code === 'HS-1142')).toHaveLength(0);
  });

  it('supports standard ESLint suppression mapping for HS-1142', async () => {
    const diagnostics = await getDiagnostics(`
      function readFlag(): boolean {
        // eslint-disable-next-line @hosanna-eslint/no-build-flag-runtime-lookup
        return (globalThis as any).__APPLE__ === true;
      }
    `);

    expect(diagnostics.filter(diagnostic => diagnostic.code === 'HS-1142')).toHaveLength(0);
  });
});
