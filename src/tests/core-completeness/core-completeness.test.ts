import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { DEFAULT_HOSANNA_CORE_FILES, normalizeConfig } from '../../config-utils';

const generationOptions: HsConfig = {
  sourceGenerationOptions: {
    platform: 'roku',
    sourceMode: 'individual',
    maxLines: 20000,
    maxKb: 400,
    bundlePath: '',
    bundleFileTemplate: 'source_${index}.brs',
    xmlScriptTemplates: [],
  },
};

describe('core runtime completeness check', () => {
  it('reports HS-1135 when lowering-injected classes are missing from the build', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/UsesDate.ts', `
        export class UsesDate {
          stamp() {
            return Date.now();
          }
        }
      `),
    ], generationOptions);

    const diagnostics = builder.program.getDiagnostics();
    const missing = diagnostics.filter(d => d.code === HsDiagnosticCode.MissingCoreRuntimeClass);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing[0].message).toContain('"HsDate"');
    expect(missing[0].message).toContain('includeHosannaCore');
  });

  it('does not report HS-1135 when the runtime class is part of the build', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/HsDate.ts', `
        export class HsDate {
          static now(): number {
            return 0;
          }
        }
      `),
      new HsTestFile('source/UsesDate.ts', `
        export class UsesDate {
          stamp() {
            return Date.now();
          }
        }
      `),
    ], generationOptions);

    const missing = builder.program.getDiagnostics().filter(d => d.code === HsDiagnosticCode.MissingCoreRuntimeClass);
    expect(missing).toHaveLength(0);
  });
});

describe('hosanna-core profile', () => {
  it('prepends the core globs when includeHosannaCore is set', () => {
    const config = normalizeConfig({
      includeHosannaCore: true,
      files: ['src/my-lib/**/*.ts'],
    } as HsConfig);

    for (const glob of DEFAULT_HOSANNA_CORE_FILES) {
      expect(config.files).toContain(glob);
    }
    expect(config.files[config.files.length - 1]).toBe('src/my-lib/**/*.ts');
  });

  it('honours hosannaCoreFiles overrides and does not duplicate globs', () => {
    const config = normalizeConfig({
      includeHosannaCore: true,
      hosannaCoreFiles: ['core/a.ts', 'core/b.ts'],
      files: ['core/a.ts', 'src/app/**/*.ts'],
    } as HsConfig);

    expect(config.files.filter(f => f === 'core/a.ts')).toHaveLength(1);
    expect(config.files).toContain('core/b.ts');
  });

  it('leaves files untouched when includeHosannaCore is not set', () => {
    const config = normalizeConfig({ files: ['src/app/**/*.ts'] } as HsConfig);
    expect(config.files).toEqual(['src/app/**/*.ts']);
  });
});
