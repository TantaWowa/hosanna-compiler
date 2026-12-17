import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';

let tempRoots: string[] = [];

function makeTempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'hsc-preprocess-diagnostics-'));
  tempRoots.push(root);
  return root;
}

describe('preprocess diagnostics', () => {
  afterEach(() => {
    for (const root of tempRoots) {
      rmSync(root, { recursive: true, force: true });
    }
    tempRoots = [];
  });

  it('surfaces the fatal preprocess diagnostic instead of blaming the first transpiled file', async () => {
    const root = makeTempRoot();
    const sourceDir = join(root, 'source');
    mkdirSync(sourceDir, { recursive: true });
    writeFileSync(join(sourceDir, 'excluded.ts'), 'export function excludedThing() { return 1; }');

    const builder = new ProgramBuilder();
    const errorMessages: string[] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      errorMessages.push(args.map(String).join(' '));
      originalError(...args);
    };

    try {
      await builder.runTestFiles([
        new HsTestFile('source/first.ts', 'export const first = 1;'),
        new HsTestFile('source/main.ts', `
          import { excludedThing } from './excluded';
          export function mainThing() {
            return excludedThing();
          }
        `),
        new HsTestFile('source/excluded.ts', 'export function excludedThing() { return 1; }'),
      ], false, {
        rootDir: root,
        cwd: root,
        excludedFiles: ['source/excluded.ts'],
        diagnosticFilters: [],
        diagnosticExcludePaths: [],
      });
    } finally {
      console.error = originalError;
    }

    const errorOutput = errorMessages.join('\n');
    expect(errorOutput).toContain('ImportRefersToExcludedFile: Import "source/excluded" refers to a file excluded by hsconfig');
    expect(errorOutput).toContain('Encountered errors during preprocessing');
    expect(errorOutput).not.toContain('Encountered errors parsing file source/first.ts');
  });
});
