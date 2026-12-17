import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { SourceMapGenerator } from 'source-map';
import { HsFile, HsTestFile } from '../HsFile.js';
import { ProgramBuilder } from '../ProgramBuilder.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const tempDir of tempDirs) {
    rmSync(tempDir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe('source map paths', () => {
  it('writes a portable sourceRoot for a nested custom destination', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'hsc-source-map-'));
    tempDirs.push(cwd);
    const rootDir = join(cwd, 'src');
    const outDir = join(cwd, 'platforms', 'roku', 'src', 'components');
    const sourcePath = join(rootDir, 'Client2ActionManager.ts');
    const sourceContents = 'export const value = 1;';
    const outPath = join(cwd, 'platforms', 'roku', 'src', 'source', 'Client2ActionManager.brs');
    const mapPath = outPath.replace(/\.brs$/, '.brs.map');
    mkdirSync(dirname(sourcePath), { recursive: true });
    writeFileSync(sourcePath, sourceContents);

    const file = new HsFile('Client2ActionManager.ts', sourceContents);
    file.resolvedSourcePath = sourcePath;
    file.setOutPath(outPath);
    file.transpiledCode = 'value = 1';
    file.sourceMap = new SourceMapGenerator({ file: outPath });
    file.sourceMap.addMapping({
      generated: { line: 1, column: 0 },
      original: { line: 1, column: 0 },
      source: sourcePath,
    });
    file.sourceMap.setSourceContent(sourcePath, sourceContents);

    await file.writeTranspiledCode(outDir, true, rootDir, cwd, true);

    const map = JSON.parse(readFileSync(mapPath, 'utf8'));
    expect(map.sourceRoot).toBe('../../../..');
    expect(map.sources).toEqual(['src/Client2ActionManager.ts']);
    expect(map.sourcesContent).toEqual([sourceContents]);
    expect(existsSync(resolve(dirname(mapPath), map.sourceRoot, map.sources[0]))).toBe(true);
    expect(JSON.stringify(map)).not.toContain(cwd);
  });

  it('uses dot when the source map is emitted in cwd', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'hsc-source-map-root-'));
    tempDirs.push(cwd);
    const sourcePath = join(cwd, 'main.ts');
    const outPath = join(cwd, 'main.brs');
    writeFileSync(sourcePath, 'const value = 1;');

    const file = new HsFile('main.ts', 'const value = 1;');
    file.resolvedSourcePath = sourcePath;
    file.setOutPath(outPath);
    file.transpiledCode = 'value = 1';
    file.sourceMap = new SourceMapGenerator({ file: outPath });
    file.sourceMap.addMapping({
      generated: { line: 1, column: 0 },
      original: { line: 1, column: 0 },
      source: sourcePath,
    });

    await file.writeTranspiledCode(cwd, true, cwd, cwd, false);

    const map = JSON.parse(readFileSync(join(cwd, 'main.brs.map'), 'utf8'));
    expect(map.sourceRoot).toBe('.');
  });

  it('resolves every source in a generated Roku bundle and keeps source content aligned', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'hsc-bundle-source-map-'));
    tempDirs.push(cwd);
    const sourceFiles = [
      new HsTestFile('src/Client2ActionManager.ts', 'export function getAction(): string { return "play"; }'),
      new HsTestFile('src/nested/PlaybackState.ts', 'export const playbackState = "ready";'),
    ];
    for (const sourceFile of sourceFiles) {
      const sourcePath = join(cwd, sourceFile.path);
      mkdirSync(dirname(sourcePath), { recursive: true });
      writeFileSync(sourcePath, sourceFile.contents);
    }

    const builder = new ProgramBuilder();
    await builder.runTestFilesAndWriteToDisk(sourceFiles, {
      cwd,
      rootDir: '.',
      outDir: 'platforms/roku/src/components',
      emitFullPaths: true,
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 20000,
        maxKb: 400,
        bundlePath: '../source',
        bundleFileTemplate: 'source_${index}.brs',
        xmlScriptTemplates: [],
      },
    });

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const mapPath = join(cwd, 'platforms/roku/src/source/source_0.brs.map');
    const map = JSON.parse(readFileSync(mapPath, 'utf8'));
    expect(map.sourceRoot).toBe('../../../..');
    expect(map.sourcesContent).toHaveLength(map.sources.length);
    map.sources.forEach((source: string, index: number) => {
      const resolvedSource = resolve(dirname(mapPath), map.sourceRoot, source);
      expect(existsSync(resolvedSource), source).toBe(true);
      expect(map.sourcesContent[index], source).toBe(readFileSync(resolvedSource, 'utf8'));
    });
    expect(JSON.stringify(map)).not.toContain(cwd);
  });
});
