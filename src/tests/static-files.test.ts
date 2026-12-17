import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { Program } from '../Program.js';
import { normalizeConfig } from '../config-utils.js';
import { getTestTmpFolder } from '../utils.js';

describe('static files', () => {
  let testDir: string | undefined;

  afterEach(() => {
    if (testDir && fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  it('does not copy files matched by negative staticFiles globs', () => {
    testDir = path.join(getTestTmpFolder(), `static-files-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
    const rootDir = path.join(testDir, 'src');
    const assetsDir = path.join(rootDir, 'assets');
    fs.mkdirSync(path.join(assetsDir, 'images', 'kept'), { recursive: true });
    fs.mkdirSync(path.join(assetsDir, 'images', 'gauntlet-dungeon'), { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'images', 'kept', 'hero.png'), 'hero');
    fs.writeFileSync(path.join(assetsDir, 'images', 'gauntlet-dungeon', 'tile.png'), 'tile');

    const config = normalizeConfig({
      cwd: testDir,
      rootDir: 'src',
      outDir: 'out',
      staticFiles: [
        { src: ['assets/**'], dest: '../assets' },
        '!assets/images/gauntlet-dungeon/**',
      ],
    });

    const program = new Program(config);
    program.writeStaticFiles();

    expect(fs.existsSync(path.join(testDir, 'assets', 'images', 'kept', 'hero.png'))).toBe(true);
    expect(fs.existsSync(path.join(testDir, 'assets', 'images', 'gauntlet-dungeon', 'tile.png'))).toBe(false);
  });

  it('copies positive string entries to the package root by default', () => {
    testDir = path.join(getTestTmpFolder(), `static-files-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
    const rootDir = path.join(testDir, 'src');
    fs.mkdirSync(path.join(rootDir, 'assets', 'images'), { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'manifest'), 'title=String Static');
    fs.writeFileSync(path.join(rootDir, 'assets', 'images', 'hero.png'), 'hero');

    const config = normalizeConfig({
      cwd: testDir,
      rootDir: 'src',
      outDir: 'out',
      staticFiles: [
        'manifest',
        'assets/images/hero.png',
      ],
    });

    const program = new Program(config);
    program.writeStaticFiles();

    expect(fs.existsSync(path.join(testDir, 'out', 'manifest'))).toBe(true);
    expect(fs.existsSync(path.join(testDir, 'out', 'assets', 'images', 'hero.png'))).toBe(true);
  });
});
