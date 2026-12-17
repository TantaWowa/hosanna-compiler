import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';
import { DiagnosticSeverity } from '../../DiagnosticSeverity.js';
import { HsTestFile } from '../../HsFile.js';
import { Program } from '../../Program.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { normalizeAndResolveConfig } from '../../config-utils.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

const tempRoots: string[] = [];

function makeTempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'hsc-cast-operand-lookup-'));
  tempRoots.push(root);
  return root;
}

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('cast operand comparison lookup diagnostics', () => {
  afterEach(() => {
    for (const root of tempRoots.splice(0)) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('compiles type-asserted comparison without internal symbol lookup messages while keeping HS-1019 and emitted hs_equal', async () => {
    const infoMessages: string[] = [];
    const warnMessages: string[] = [];
    const errorMessages: string[] = [];
    const originalInfo = console.info;
    const originalWarn = console.warn;
    const originalError = console.error;

    console.info = (...args: unknown[]) => {
      infoMessages.push(args.map(String).join(' '));
    };
    console.warn = (...args: unknown[]) => {
      warnMessages.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      errorMessages.push(args.map(String).join(' '));
    };

    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles(
        [
          new HsTestFile(
            'source/same.ts',
            `interface IIdentifiable { _hid: string }
export function same(x: unknown, y: unknown) {
  return (x as IIdentifiable) === (y as IIdentifiable);
}
`
          ),
        ],
        false,
        {
          logLevel: 'info',
          diagnosticLevel: 'warn',
          diagnosticFilters: [],
          diagnosticExcludePaths: [],
        }
      );
    } finally {
      console.info = originalInfo;
      console.warn = originalWarn;
      console.error = originalError;
    }

    const normalOutput = [...infoMessages, ...warnMessages, ...errorMessages].join('\n');
    expect(normalOutput).not.toContain('No symbol found for identifier');
    expect(normalOutput).not.toContain('Fallback type resolution failed for identifier');

    const diagnostics = builder.program.getDiagnostics();
    const hs1019 = diagnostics.filter(
      (d) => d.code === HsDiagnosticCode.OnlyBasicTypesSupportedForBinaryComparison
    );
    expect(hs1019).toHaveLength(1);
    expect(hs1019[0].severity).toBe(DiagnosticSeverity.Warning);
    expect(hs1019[0].file?.srcPath).toBe('source/same.ts');
    expect(hs1019[0].range).toEqual(
      expect.objectContaining({
        start: expect.objectContaining({ line: 3, character: 9 }),
        end: expect.objectContaining({ line: 3, character: 54 }),
      })
    );

    const transpiled = builder.program.getFiles().find((f) => f.srcPath === 'source/same.ts')?.transpiledCode ?? '';
    expect(transpiled).toContain('return hs_equal((x), (y))');
  });

  it('keeps internal expression lookup tracing behind explicit debug logging', async () => {
    const infoMessages: string[] = [];
    const debugMessages: string[] = [];
    const originalInfo = console.info;
    const originalDebug = console.debug;

    console.info = (...args: unknown[]) => {
      infoMessages.push(args.map(String).join(' '));
    };
    console.debug = (...args: unknown[]) => {
      debugMessages.push(args.map(String).join(' '));
    };

    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles(
        [
          new HsTestFile(
            'source/same.ts',
            `interface IIdentifiable { _hid: string }
export function same(x: unknown, y: unknown) {
  return (x as IIdentifiable) === (y as IIdentifiable);
}
`
          ),
        ],
        false,
        {
          logLevel: 'debug',
          diagnosticLevel: 'warn',
          diagnosticFilters: [],
          diagnosticExcludePaths: [],
        }
      );
    } finally {
      console.info = originalInfo;
      console.debug = originalDebug;
    }

    const combinedInfo = infoMessages.join('\n');
    const combinedDebug = debugMessages.join('\n');
    expect(combinedInfo).not.toContain('No symbol found for identifier');
    expect(combinedInfo).not.toContain('Fallback type resolution failed for identifier');
    expect(combinedDebug).not.toContain('No symbol found for identifier');
    expect(combinedDebug).not.toContain('Fallback type resolution failed for identifier');
    expect(combinedDebug).toContain('No ClassDeclaration found for expression: x as IIdentifiable');
    expect(combinedDebug).toContain('No ClassDeclaration found for expression: y as IIdentifiable');
  });

  it('matches TypeScript runtime results with emitted BrightScript for cast and class comparisons', async () => {
    interface IIdentifiable {
      _hid: string;
    }
    class KnownItem {
      _hid: string;
      constructor(id: string) {
        this._hid = id;
      }
    }

    const tsSame = (x: unknown, y: unknown) => (x as IIdentifiable) === (y as IIdentifiable);
    const tsSameLiteral = (y: unknown) => ({ _hid: 'a' } as IIdentifiable) === (y as IIdentifiable);
    const tsSameClass = (x: unknown, y: unknown) => (x as KnownItem) === (y as KnownItem);

    const a: IIdentifiable = { _hid: 'a' };
    const aAlias = a;
    const b: IIdentifiable = { _hid: 'a' };
    const c: IIdentifiable = { _hid: 'c' };
    const item1 = new KnownItem('k1');
    const item2 = new KnownItem('k2');

    const expectedStrict = [
      tsSame(a, aAlias),
      tsSame(a, b),
      tsSame(a, c),
      tsSameLiteral(a),
      tsSameClass(item1, item1),
      tsSameClass(item1, item2),
    ];

    const infoMessages: string[] = [];
    const originalInfo = console.info;
    console.info = (...args: unknown[]) => {
      infoMessages.push(args.map(String).join(' '));
    };

    try {
      const strictSuite = await transpileAndRunBrs(
        [
          new HsTestFile(
            'source/compare.ts',
            `export interface IIdentifiable { _hid: string }
export class KnownItem {
  _hid: string;
  constructor(id: string) {
    this._hid = id;
  }
}
export function same(x: unknown, y: unknown) {
  return (x as IIdentifiable) === (y as IIdentifiable);
}
export function sameLiteral(y: unknown) {
  return ({ _hid: 'a' } as IIdentifiable) === (y as IIdentifiable);
}
export function sameClass(x: unknown, y: unknown) {
  return (x as KnownItem) === (y as KnownItem);
}
`
          ),
          new HsTestFile(
            'source/main.ts',
            `// hs:no-module
import { IIdentifiable, KnownItem, same, sameLiteral, sameClass } from './compare';

function _main() {
  const a: IIdentifiable = { _hid: 'a' };
  const aAlias = a;
  const b: IIdentifiable = { _hid: 'a' };
  const c: IIdentifiable = { _hid: 'c' };
  const item1 = new KnownItem('k1');
  const item2 = new KnownItem('k2');

  const actual = [
    same(a, aAlias),
    same(a, b),
    same(a, c),
    sameLiteral(a),
    sameClass(item1, item1),
    sameClass(item1, item2),
  ];

  ht_return([
    ht_testResult(actual, ${JSON.stringify(expectedStrict)}, 'cast comparison results match TypeScript'),
  ]);
}
`
          ),
        ],
        undefined,
        true,
        undefined,
        false,
        {
          logLevel: 'info',
          transpileOptions: { strictObjectEquality: true },
        }
      );

      const compareBrs = getBrsFile(strictSuite.files, 'source/compare.brs');
      expect(compareBrs).toContain('hs_strict_equal((x), (y))');
      expect(compareBrs).toContain('(x)?._hid =(y)?._hid');
    } finally {
      console.info = originalInfo;
    }

    const combinedInfo = infoMessages.join('\n');
    expect(combinedInfo).not.toContain('No symbol found for identifier');
    expect(combinedInfo).not.toContain('Fallback type resolution failed for identifier');
  });

  it('preserves real missing-symbol TypeScript errors in cast comparisons', async () => {
    const root = makeTempRoot();
    const srcDir = join(root, 'src');
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(
      join(root, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2020',
          module: 'ESNext',
          strict: true,
        },
        include: ['src/**/*'],
      })
    );
    writeFileSync(
      join(root, 'hsconfig.json'),
      JSON.stringify({
        rootDir: 'src',
        outDir: 'out',
        files: ['**/*.ts'],
        target: 'roku',
        logLevel: 'warn',
        diagnosticLevel: 'error',
      })
    );
    writeFileSync(
      join(srcDir, 'broken.ts'),
      `interface IIdentifiable { _hid: string }
export function broken(x: unknown) {
  return (x as IIdentifiable) === (missingSymbol as IIdentifiable);
}
`
    );

    const config = normalizeAndResolveConfig({
      project: join(root, 'hsconfig.json'),
      cwd: root,
      logLevel: 'warn',
      diagnosticLevel: 'error',
    } as any);
    const program = new Program(config);
    program.throwErroWhenErrorDetected = true;
    try {
      await expect(program.run()).rejects.toThrow();

      const diagnostics = program.getDiagnostics();
      expect(diagnostics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'TS2304',
            message: expect.stringContaining("Cannot find name 'missingSymbol'"),
          }),
        ])
      );
    } finally {
      program.cleanup();
    }
  });
});
