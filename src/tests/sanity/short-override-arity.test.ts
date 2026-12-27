import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: shorter instance method overrides', () => {
  it('accepts a defaulted base argument through every level of a shorter override', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class RowLayout {
          configureHeader(refresh = true): string {
            if (refresh) return 'default';
            return 'reuse';
          }
        }
        class CustomLayout extends RowLayout {
          override configureHeader(): string { return 'custom'; }
        }
        class NestedLayout extends CustomLayout {
          override configureHeader(): string { return 'nested'; }
        }
        function configure(row: RowLayout): string[] {
          return [row.configureHeader(), row.configureHeader(false)];
        }
        function _main() {
          const nested = new NestedLayout();
          ht_return([
            ht_testResult(configure(new RowLayout()), ['default', 'reuse']),
            ht_testResult(configure(new CustomLayout()), ['custom', 'custom']),
            ht_testResult(configure(nested), ['nested', 'nested']),
            ht_testResult(nested.configureHeader(), 'nested'),
          ]);
        }
      `),
    ]);
    const generated = suite.files.find(file => file.path === 'source/main.brs').contents;
    const padded = [...generated.matchAll(/function (__hso\w+)\(__hsArityPad1 = invalid\)/g)].map(match => match[1]);
    const assigned = [...generated.matchAll(/instance\.configureHeader = (__hso\w+)/g)].map(match => match[1]);
    expect(padded).toHaveLength(2);
    expect(new Set(padded).size).toBe(2);
    expect(assigned.filter(name => padded.includes(name))).toEqual(padded);
  });

  it('accepts the packed rest argument even when a shorter override ignores it', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        class Collector {
          collect(label: string, ...values: number[]): string { return label + ':' + values.join(','); }
        }
        class LabelOnly extends Collector {
          override collect(label: string): string { return label; }
        }
        class SameRest extends Collector {
          override collect(label: string, ...values: number[]): string { return label + ':' + values.join(','); }
        }
        function exercise(collector: Collector): string[] {
          return [collector.collect('a'), collector.collect('b', 1, 2)];
        }
        function _main() {
          ht_return([
            ht_testResult(exercise(new LabelOnly()), ['a', 'b']),
            ht_testResult(exercise(new SameRest()), ['a:', 'b:1,2']),
          ]);
        }
      `),
    ]);
  });

  it('reports incompatible rest positions before writing the runnable output', async () => {
    const builder = new ProgramBuilder();
    const source = new HsTestFile('source/main.ts', `
      // hs:no-module
      class Dispatcher {
        handle(first: number, second: number): number { return first + second; }
      }
      class Variadic extends Dispatcher {
        override handle(...values: number[]): number { return values.length; }
      }

      class RestBase {
        handle(...values: number[]): number { return values.length; }
      }
      class Positional extends RestBase {
        override handle(first = 0): number { return first; }
      }
    `);
    const outDir = mkdtempSync(path.join(tmpdir(), 'hsc-override-'));
    try {
      await builder.runTestFilesAndWriteToDisk([source], { outDir });
      const messages = source.hsFile.diagnostics.filter(d => d.code === 'HS-1160').map(d => d.message);
      expect(messages).toEqual(expect.arrayContaining([
        expect.stringContaining('Variadic.handle (0 positional + packed rest) cannot receive calls to Dispatcher.handle (2 positional)'),
        expect.stringContaining('Positional.handle (1 positional) cannot receive calls to RestBase.handle (0 positional + packed rest)'),
      ]));
      expect(existsSync(source.hsFile.outPath)).toBe(false);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
