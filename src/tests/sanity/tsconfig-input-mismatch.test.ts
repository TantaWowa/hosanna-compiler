import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';
import { installCanvasFallback } from '../../test-utils/canvas-fallback.js';

installCanvasFallback();

const cli = path.resolve('dist/cli.js');
const nodeRequire = createRequire(__filename);
const brsEngineNodeEntry = path.join(
  path.dirname(nodeRequire.resolve('brs-engine/package.json')),
  'bin',
  'brs.node.js'
);

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

function createTempProject(files: Record<string, string>) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'hsc-tsconfig-input-'));
  tempDirs.push(cwd);
  for (const [relativePath, contents] of Object.entries(files)) {
    const absolutePath = path.join(cwd, relativePath);
    mkdirSync(path.dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, contents, 'utf8');
  }
  return cwd;
}

function runHsc(cwd: string, project = 'hsconfig.json') {
  const result = spawnSync(process.execPath, [cli, '--project', project, '--forceRebuild'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output: `${result.stdout}\n${result.stderr}`,
  };
}

async function runEmittedBrs(outDir: string, emittedBrsFiles: string[], mainBrs: string) {
  const mainPath = path.join(outDir, 'main.brs');
  writeFileSync(mainPath, mainBrs, 'utf8');

  const brsFiles = [
    mainPath,
    ...emittedBrsFiles,
    path.join(outDir, 'hs_bridge_core.brs'),
    path.join(outDir, 'hs_bridge_reflection.brs'),
    path.join(outDir, 'hs_bridge_data.brs'),
  ];

  delete nodeRequire.cache[nodeRequire.resolve(brsEngineNodeEntry)];
  const brs = nodeRequire(brsEngineNodeEntry);

  const brsErrors: string[] = [];
  let brsResult: unknown;
  let exitReason = '';

  brs.registerCallback((msg: string) => {
    if (typeof msg !== 'string') return;
    if (msg.startsWith('print,')) {
      const text = msg.slice('print,'.length).trim();
      if (text.startsWith('RESULT_JSON:')) {
        brsResult = JSON.parse(text.slice('RESULT_JSON:'.length));
      }
    } else if (msg.startsWith('error,')) {
      brsErrors.push(msg.slice('error,'.length));
    } else if (msg.startsWith('end,')) {
      exitReason = msg.slice('end,'.length).trim();
    }
  });

  const payload = brs.createPayloadFromFiles(brsFiles, {});
  await brs.executeFile(payload);

  return { brsResult, brsErrors, exitReason };
}

function evalTsModuleExports(source: string): Record<string, (...args: unknown[]) => unknown> {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exportsObj: Record<string, (...args: unknown[]) => unknown> = {};
  const fn = new Function('exports', outputText);
  fn(exportsObj);
  return exportsObj;
}

function extractModuleAccessor(brsCode: string, exportName: string): string {
  const match = brsCode.match(/function (__hs_m_[A-Za-z0-9_]+)\(\)/);
  expect(match, `expected module accessor for ${exportName} in:\n${brsCode}`).not.toBeNull();
  expect(brsCode).toContain(`module.${exportName} =`);
  return match![1];
}

describe('explicit HSC inputs vs tsconfig exclusions', () => {
  it('sanity: reports an explicit hsconfig input omitted by tsconfig before claiming success', () => {
    const cwd = createTempProject({
      'src/index.ts': 'export function chosen() { return 47; }\n',
      'src/keep.ts': 'export function other() { return 2; }\n',
      'tsconfig.json': JSON.stringify({
        compilerOptions: { skipLibCheck: true, target: 'ES2020' },
        include: ['src/**/*.ts'],
        exclude: ['**/index.ts'],
      }, null, 2),
      'hsconfig.json': JSON.stringify({
        cwd: '.',
        rootDir: '.',
        outDir: 'out',
        files: ['src/index.ts', 'src/keep.ts'],
        tsConfig: './tsconfig.json',
        sourceGenerationOptions: { sourceMode: 'individual' },
      }, null, 2),
    });

    const result = runHsc(cwd);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(HsDiagnosticCode.ExplicitInputOmittedByTsConfig);
    expect(result.output).toContain('ExplicitInputOmittedByTsConfig');
    expect(result.output).toContain('src/index.ts');
    expect(result.output).toContain('hsconfig.json');
    expect(result.output).toContain('tsconfig.json');
    expect(result.output).not.toMatch(/Build succeeded|Finished transpiling/);
    expect(result.output).not.toContain('Could not find TS source file');
    expect(result.output).not.toContain('does not have an attached TSSourceFile');
    expect(result.output).not.toContain('does not have a tsSourceFile - not parsing');
    expect(existsSync(path.join(cwd, 'out/src/index.brs'))).toBe(false);
    expect(existsSync(path.join(cwd, 'out/src/keep.brs'))).toBe(false);
  });

  it('sanity: reports an explicit input omitted by tsconfig even when combined with a wildcard glob', () => {
    const cwd = createTempProject({
      'src/index.ts': 'export function chosen() { return 47; }\n',
      'src/keep.ts': 'export function other() { return 2; }\n',
      'tsconfig.json': JSON.stringify({
        compilerOptions: { skipLibCheck: true, target: 'ES2020' },
        include: ['src/**/*.ts'],
        exclude: ['**/index.ts'],
      }, null, 2),
      'hsconfig.json': JSON.stringify({
        cwd: '.',
        rootDir: '.',
        outDir: 'out',
        files: [{ src: 'src/index.ts', dest: 'components' }, 'src/**/*.ts'],
        tsConfig: './tsconfig.json',
        sourceGenerationOptions: { sourceMode: 'individual' },
      }, null, 2),
    });

    const result = runHsc(cwd);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain(HsDiagnosticCode.ExplicitInputOmittedByTsConfig);
    expect(result.output).toContain('src/index.ts');
    expect(result.output).not.toMatch(/Build succeeded|Finished transpiling/);
  });

  it('sanity: emits matching explicit inputs so BrightScript matches TypeScript for chosen() and other()', async () => {
    const indexSource = 'export function chosen() { return 47; }\n';
    const keepSource = 'export function other() { return 2; }\n';
    const tsIndex = evalTsModuleExports(indexSource);
    const tsKeep = evalTsModuleExports(keepSource);
    const expected = { chosen: tsIndex.chosen(), other: tsKeep.other() };
    expect(expected).toEqual({ chosen: 47, other: 2 });

    const cwd = createTempProject({
      'src/index.ts': indexSource,
      'src/keep.ts': keepSource,
      'tsconfig.json': JSON.stringify({
        compilerOptions: { skipLibCheck: true, target: 'ES2020' },
        include: ['src/**/*.ts'],
      }, null, 2),
      'hsconfig.json': JSON.stringify({
        cwd: '.',
        rootDir: '.',
        outDir: 'out',
        files: ['src/index.ts', 'src/keep.ts'],
        tsConfig: './tsconfig.json',
        sourceGenerationOptions: { sourceMode: 'individual' },
      }, null, 2),
    });

    const result = runHsc(cwd);
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain('Build succeeded');

    const indexBrsPath = path.join(cwd, 'out/src/index.brs');
    const keepBrsPath = path.join(cwd, 'out/src/keep.brs');
    expect(existsSync(indexBrsPath)).toBe(true);
    expect(existsSync(keepBrsPath)).toBe(true);

    const indexAccessor = extractModuleAccessor(readFileSync(indexBrsPath, 'utf8'), 'chosen');
    const keepAccessor = extractModuleAccessor(readFileSync(keepBrsPath, 'utf8'), 'other');

    const runtime = await runEmittedBrs(
      path.join(cwd, 'out'),
      [indexBrsPath, keepBrsPath],
      `sub main()
        hs_core_init()
        out = {
          chosen: ${indexAccessor}().chosen()
          other: ${keepAccessor}().other()
        }
        print "RESULT_JSON:" + FormatJson(out)
      end sub`
    );

    expect(runtime.brsErrors).toEqual([]);
    expect(runtime.exitReason).toBe('EXIT_USER_NAV');
    expect(runtime.brsResult).toEqual(expected);
  });

  it.each(['individual', 'bundle'] as const)(
    'sanity: keeps intentional tsconfig exclusions under wildcard discovery out of Roku %s output',
    async (sourceMode) => {
      const keepSource = 'export function other() { return 2; }\n';
      const tsKeep = evalTsModuleExports(keepSource);
      const expected = { other: tsKeep.other() };
      expect(expected).toEqual({ other: 2 });

      const cwd = createTempProject({
        'src/index.ts': 'export function chosen() { return 47; }\n',
        'src/keep.ts': keepSource,
        'src-generated/browser/web-only.ts': 'export function webOnly() { return 99; }\n',
        'tsconfig.json': JSON.stringify({
          compilerOptions: { skipLibCheck: true, target: 'ES2020' },
          include: ['src/**/*.ts', 'src-generated/**/*.ts'],
          exclude: ['**/index.ts', 'src-generated/browser/**'],
        }, null, 2),
        'hsconfig.json': JSON.stringify({
          cwd: '.',
          rootDir: '.',
          outDir: 'out',
          files: ['src/**/*.ts', 'src-generated/**/*.ts'],
          tsConfig: './tsconfig.json',
          sourceGenerationOptions: sourceMode === 'bundle'
            ? { sourceMode: 'bundle', bundlePath: '', bundleFileTemplate: 'source.brs' }
            : { sourceMode: 'individual' },
        }, null, 2),
      });

      const result = runHsc(cwd);
      expect(result.status, result.output).toBe(0);
      expect(result.output).toContain('Build succeeded');
      expect(result.output).not.toContain(HsDiagnosticCode.ExplicitInputOmittedByTsConfig);
      expect(result.output).not.toContain('Could not find TS source file');
      expect(result.output).not.toContain('does not have an attached TSSourceFile');
      expect(result.output).not.toContain('does not have a tsSourceFile - not parsing');

      const outDir = path.join(cwd, 'out');
      const reflectionBrs = readFileSync(path.join(outDir, 'hs_bridge_reflection.brs'), 'utf8');
      expect(reflectionBrs).not.toContain('web_only');
      expect(reflectionBrs).not.toContain('index');

      const emittedPath = sourceMode === 'bundle'
        ? path.join(outDir, 'source.brs')
        : path.join(outDir, 'src/keep.brs');

      if (sourceMode === 'individual') {
        expect(existsSync(path.join(outDir, 'src/index.brs'))).toBe(false);
        expect(existsSync(path.join(outDir, 'src/index.brs.map'))).toBe(false);
        expect(existsSync(path.join(outDir, 'src-generated/browser/web-only.brs'))).toBe(false);
        expect(existsSync(path.join(outDir, 'src-generated/browser/web-only.brs.map'))).toBe(false);
      }

      const emittedBrs = readFileSync(emittedPath, 'utf8');
      expect(emittedBrs).not.toContain('chosen');
      expect(emittedBrs).not.toContain('webOnly');
      const keepAccessor = extractModuleAccessor(emittedBrs, 'other');

      const runtime = await runEmittedBrs(
        outDir,
        [emittedPath],
        `sub main()
          hs_core_init()
          out = { other: ${keepAccessor}().other() }
          print "RESULT_JSON:" + FormatJson(out)
        end sub`
      );

      expect(runtime.brsErrors).toEqual([]);
      expect(runtime.exitReason).toBe('EXIT_USER_NAV');
      expect(runtime.brsResult).toEqual(expected);
    }
  );
});
