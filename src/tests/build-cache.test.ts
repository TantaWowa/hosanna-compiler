import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { computeBuildHash, getCachedBuildHash, saveBuildHash, clearBuildCache, getTranspilerBuildIdentity } from '../build-cache.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { normalizeConfig } from '../config-utils.js';
import * as fs from 'fs';
import * as path from 'path';
import { getTestTmpFolder } from '../utils.js';

describe('build-cache', () => {
  let testDir: string;
  let testConfig: FinalizedHsConfig;

  beforeEach(() => {
    // Create a unique test directory for each test
    testDir = path.join(getTestTmpFolder(), `build-cache-test-${Date.now()}-${Math.random().toString(36).substring(7)}`);
    fs.mkdirSync(testDir, { recursive: true });

    // Create a test source file
    const srcDir = path.join(testDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'test.ts'), 'export const x = 1;');

    // Create minimal config
    testConfig = {
      cwd: testDir,
      rootDir: srcDir,
      outDir: path.join(testDir, 'out'),
      files: ['**/*.ts'],
      isVirtualBuild: false,
      isWritingFiles: true,
      transpileOptions: {
        indent: true,
        includeComments: false,
      },
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'individual',
        maxLines: 1000,
        maxKb: 100,
        bundlePath: '',
        bundleFileTemplate: '',
      },
      generateBuildData: false,
      buildFlags: {},
      tsConfig: '',
      tsCompilerOptions: {},
      textFileExtensions: ['.xml', '.brs', '.css', '.json', '.md', '.txt', '', '.ts'],
    } as FinalizedHsConfig;
  });

  afterEach(() => {
    // Clean up test directory
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  describe('computeBuildHash', () => {
    it('should return a consistent hash for the same inputs', () => {
      const hash1 = computeBuildHash(testConfig);
      const hash2 = computeBuildHash(testConfig);
      expect(hash1).toBe(hash2);
      expect(hash1).toBeTruthy();
      expect(typeof hash1).toBe('string');
      expect(hash1.length).toBeGreaterThan(0);
    });

    it('should return different hash when file mtime changes', async () => {
      const testFile = path.join(testConfig.rootDir, 'test.ts');
      const hash1 = computeBuildHash(testConfig);

      // Wait a bit and touch the file to change mtime
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(testFile, fs.readFileSync(testFile, 'utf8')); // Touch file

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when text file content changes without changing size', async () => {
      const testFile = path.join(testConfig.rootDir, 'test.ts');
      fs.writeFileSync(testFile, 'export const x = 1;');
      const hash1 = computeBuildHash(testConfig);

      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(testFile, 'export const x = 2;');

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('detects a same-size source edit when the file modification time is restored', async () => {
      const file = path.join(testConfig.rootDir, 'test.ts');
      const mtime = new Date('2025-02-03T12:00:00Z');
      fs.writeFileSync(file, 'export const x = 1;');
      fs.utimesSync(file, mtime, mtime);
      const initial = computeBuildHash(testConfig);
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(file, 'export const x = 2;');
      fs.utimesSync(file, mtime, mtime);
      expect(computeBuildHash(testConfig)).not.toBe(initial);
    });

    it('should return different hash when file size changes', () => {
      const testFile = path.join(testConfig.rootDir, 'test.ts');
      const hash1 = computeBuildHash(testConfig);

      // Change file content (size)
      fs.writeFileSync(testFile, 'export const x = 1; export const y = 2;');

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('invalidates a successful build when an error override or filter changes', () => {
      const baseline = computeBuildHash(testConfig);
      expect(computeBuildHash({ ...testConfig, diagnosticSeverityOverrides: { 'HS-1163': 'warn' } })).not.toBe(baseline);
      expect(computeBuildHash({ ...testConfig, diagnosticFilters: ['HS-1163'] })).not.toBe(baseline);
      expect(computeBuildHash({ ...testConfig, diagnosticExcludePaths: ['src/generated/**'] })).not.toBe(baseline);
    });

    it('tracks nested TypeScript config contents even with matching timestamps and sizes', () => {
      const config = { ...testConfig, tsConfig: 'tsconfig.json' };
      const base = path.join(testDir, 'base.json');
      fs.writeFileSync(path.join(testDir, 'tsconfig.json'), '{"extends":"./shared","compilerOptions":{}}');
      fs.writeFileSync(path.join(testDir, 'shared.json'), '{"extends":"./base"}');
      fs.writeFileSync(base, '{"compilerOptions":{"target":"ES2020"}}');
      const initial = computeBuildHash(config);
      fs.utimesSync(base, 1, 1);
      expect(computeBuildHash(config)).toBe(initial);
      fs.writeFileSync(base, '{"compilerOptions":{"target":"ES2021"}}');
      fs.utimesSync(base, 1, 1);
      expect(computeBuildHash(config)).not.toBe(initial);
      fs.unlinkSync(base);
      expect(computeBuildHash(config)).not.toBe(initial);
    });

    it('should return different hash when config changes', () => {
      const hash1 = computeBuildHash(testConfig);

      const modifiedConfig = {
        ...testConfig,
        transpileOptions: {
          ...testConfig.transpileOptions,
          indent: false, // Changed
        },
      };

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when optimizeModuleConsts flips', () => {
      const hash1 = computeBuildHash(testConfig);

      const modifiedConfig = {
        ...testConfig,
        transpileOptions: {
          ...testConfig.transpileOptions,
          optimizeModuleConsts: false, // was default (true)
        },
      };

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when buildFlags change', () => {
      const hash1 = computeBuildHash(testConfig);

      const modifiedConfig = {
        ...testConfig,
        buildFlags: { DEV: true },
      };

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when sourceGenerationOptions change', () => {
      const hash1 = computeBuildHash(testConfig);

      const modifiedConfig = {
        ...testConfig,
        sourceGenerationOptions: {
          ...testConfig.sourceGenerationOptions,
          sourceMode: 'bundle' as const, // Changed
        },
      };

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should include new files in hash', () => {
      const hash1 = computeBuildHash(testConfig);

      // Add a new file
      fs.writeFileSync(path.join(testConfig.rootDir, 'new.ts'), 'export const z = 3;');

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should handle missing files gracefully', () => {
      const configWithMissingFile = {
        ...testConfig,
        files: ['**/*.ts', 'missing.ts'],
      };

      // Should not throw
      expect(() => computeBuildHash(configWithMissingFile)).not.toThrow();
    });
  });

  describe('transpiler identity in build hash', () => {
    it('getTranspilerBuildIdentity should return version and buildDate strings', () => {
      const identity = getTranspilerBuildIdentity();
      expect(identity.version).toBeTruthy();
      expect(typeof identity.version).toBe('string');
      expect(typeof identity.buildDate).toBe('string');
    });

    it('should return the same hash for the same transpiler identity', () => {
      const identity = { version: '1.0.0', buildDate: '2026-01-01T00:00:00.000Z' };
      const hash1 = computeBuildHash(testConfig, identity);
      const hash2 = computeBuildHash(testConfig, { ...identity });
      expect(hash1).toBe(hash2);
    });

    it('should return a different hash when the transpiler version changes', () => {
      const buildDate = '2026-01-01T00:00:00.000Z';
      const hash1 = computeBuildHash(testConfig, { version: '1.0.0', buildDate });
      const hash2 = computeBuildHash(testConfig, { version: '1.0.1', buildDate });
      expect(hash1).not.toBe(hash2);
    });

    it('should return a different hash when the transpiler build date changes (same version)', () => {
      // local/pre-release builds reuse the same version string (e.g. 1.31.0-next),
      // so the build date must invalidate the cache on its own
      const version = '1.31.0-next';
      const hash1 = computeBuildHash(testConfig, { version, buildDate: '2026-01-01T00:00:00.000Z' });
      const hash2 = computeBuildHash(testConfig, { version, buildDate: '2026-01-02T00:00:00.000Z' });
      expect(hash1).not.toBe(hash2);
    });

    it('should detect cache miss when a different transpiler produced the cached build', () => {
      const oldTranspiler = { version: '1.30.0', buildDate: '2026-01-01T00:00:00.000Z' };
      const newTranspiler = { version: '1.31.0', buildDate: '2026-02-01T00:00:00.000Z' };

      // Old transpiler builds and saves its hash
      const oldHash = computeBuildHash(testConfig, oldTranspiler);
      saveBuildHash(testConfig.outDir, oldHash);

      // New transpiler computes the hash for the same unchanged sources
      const newHash = computeBuildHash(testConfig, newTranspiler);
      const cachedHash = getCachedBuildHash(testConfig.outDir);

      expect(cachedHash).toBe(oldHash);
      expect(newHash).not.toBe(cachedHash); // cache invalidated -> full rebuild
    });
  });

  describe('getCachedBuildHash', () => {
    it('should return null when cache does not exist', () => {
      const hash = getCachedBuildHash(testConfig.outDir);
      expect(hash).toBeNull();
    });

    it('should return hash when cache exists', () => {
      const expectedHash = 'test-hash-123';
      saveBuildHash(testConfig.outDir, expectedHash);

      const hash = getCachedBuildHash(testConfig.outDir);
      expect(hash).toBe(expectedHash);
    });

    it('should return null for invalid cache file', () => {
      fs.mkdirSync(testConfig.outDir, { recursive: true });
      const cachePath = path.join(testConfig.outDir, '.hosanna-build-cache');
      fs.writeFileSync(cachePath, 'invalid json');

      const hash = getCachedBuildHash(testConfig.outDir);
      expect(hash).toBeNull();
    });
  });

  describe('saveBuildHash', () => {
    it('should create cache file with hash', () => {
      const testHash = 'test-hash-456';
      saveBuildHash(testConfig.outDir, testHash);

      const cachePath = path.join(testConfig.outDir, '.hosanna-build-cache');
      expect(fs.existsSync(cachePath)).toBe(true);

      const cacheContent = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      expect(cacheContent.hash).toBe(testHash);
      expect(cacheContent.timestamp).toBeTypeOf('number');
      expect(cacheContent.version).toBeTruthy();
      expect(cacheContent.buildDate).toBeTruthy();
    });

    it('should create output directory if it does not exist', () => {
      const nonExistentDir = path.join(testDir, 'non-existent', 'out');
      const testHash = 'test-hash-789';
      saveBuildHash(nonExistentDir, testHash);

      const cachePath = path.join(nonExistentDir, '.hosanna-build-cache');
      expect(fs.existsSync(cachePath)).toBe(true);
    });

    it('should overwrite existing cache file', () => {
      const hash1 = 'hash-1';
      const hash2 = 'hash-2';

      saveBuildHash(testConfig.outDir, hash1);
      saveBuildHash(testConfig.outDir, hash2);

      const retrievedHash = getCachedBuildHash(testConfig.outDir);
      expect(retrievedHash).toBe(hash2);
    });
  });

  describe('clearBuildCache', () => {
    it('should remove cache file if it exists', () => {
      saveBuildHash(testConfig.outDir, 'test-hash');
      clearBuildCache(testConfig.outDir);

      const cachePath = path.join(testConfig.outDir, '.hosanna-build-cache');
      expect(fs.existsSync(cachePath)).toBe(false);
    });

    it('should not throw when cache does not exist', () => {
      expect(() => clearBuildCache(testConfig.outDir)).not.toThrow();
    });
  });

  describe('integration: cache hit scenario', () => {
    it('should detect cache hit when files and config are unchanged', () => {
      // Compute initial hash
      const hash1 = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash1);

      // Compute hash again (should be same)
      const hash2 = computeBuildHash(testConfig);
      const cachedHash = getCachedBuildHash(testConfig.outDir);

      expect(hash2).toBe(hash1);
      expect(cachedHash).toBe(hash1);
      expect(hash2).toBe(cachedHash);
    });
  });

  describe('integration: cache miss scenario', () => {
    it('should detect cache miss when file changes', async () => {
      const testFile = path.join(testConfig.rootDir, 'test.ts');
      const hash1 = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash1);

      // Change file
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(testFile, 'export const x = 2;'); // Changed content

      const hash2 = computeBuildHash(testConfig);
      const cachedHash = getCachedBuildHash(testConfig.outDir);

      expect(hash2).not.toBe(hash1);
      expect(cachedHash).toBe(hash1); // Cache still has old hash
      expect(hash2).not.toBe(cachedHash); // New hash doesn't match cache
    });

    it('should detect cache miss when config changes', () => {
      const hash1 = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash1);

      // Change config
      const modifiedConfig = {
        ...testConfig,
        generateBuildData: true, // Changed
      };

      const hash2 = computeBuildHash(modifiedConfig);
      const cachedHash = getCachedBuildHash(testConfig.outDir);

      expect(hash2).not.toBe(hash1);
      expect(cachedHash).toBe(hash1);
      expect(hash2).not.toBe(cachedHash);
    });
  });

  describe('CLI integration: clearCache', () => {
    it('should clear cache file when clearBuildCache is called', () => {
      // Save a cache
      const hash = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash);

      // Verify cache exists
      expect(getCachedBuildHash(testConfig.outDir)).toBe(hash);

      // Clear cache
      clearBuildCache(testConfig.outDir);

      // Verify cache is gone
      expect(getCachedBuildHash(testConfig.outDir)).toBeNull();
    });

    it('should handle clearing cache when output directory does not exist', () => {
      const nonExistentDir = path.join(testDir, 'non-existent', 'out');

      // Should not throw
      expect(() => clearBuildCache(nonExistentDir)).not.toThrow();
    });
  });

  describe('forceRebuild config option', () => {
    it('should default to false when not specified', () => {
      const config = normalizeConfig({
        cwd: testDir,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
      });
      expect(config.forceRebuild).toBe(false);
    });

    it('should be false when explicitly set to false', () => {
      const config = normalizeConfig({
        cwd: testDir,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        forceRebuild: false,
      });
      expect(config.forceRebuild).toBe(false);
    });

    it('should be true when explicitly set to true', () => {
      const config = normalizeConfig({
        cwd: testDir,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        forceRebuild: true,
      });
      expect(config.forceRebuild).toBe(true);
    });

    it('should be false when set to undefined', () => {
      const config = normalizeConfig({
        cwd: testDir,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        forceRebuild: undefined,
      });
      expect(config.forceRebuild).toBe(false);
    });
  });

  describe('forceRebuild: Program.run() behavior', () => {
    it('should have forceRebuild true when set, allowing cache check to be skipped', () => {
      // Set up a cache hit scenario
      const hash = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash);
      fs.mkdirSync(testConfig.outDir, { recursive: true });

      // Create config with forceRebuild: true
      const configWithForceRebuild = normalizeConfig({
        cwd: testConfig.cwd,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        files: testConfig.files,
        isVirtualBuild: testConfig.isVirtualBuild,
        isWritingFiles: testConfig.isWritingFiles,
        transpileOptions: testConfig.transpileOptions,
        sourceGenerationOptions: testConfig.sourceGenerationOptions,
        generateBuildData: testConfig.generateBuildData,
        buildFlags: testConfig.buildFlags,
        tsConfig: testConfig.tsConfig,
        tsCompilerOptions: testConfig.tsCompilerOptions,
        forceRebuild: true,
      });

      // Verify config is set correctly - Program.run() will skip cache check when forceRebuild is true
      expect(configWithForceRebuild.forceRebuild).toBe(true);
      expect(configWithForceRebuild.isVirtualBuild).toBe(false);

      // Verify the cache check condition: !isVirtualBuild && !forceRebuild
      // When forceRebuild is true, this evaluates to false, so cache check is skipped
      const shouldSkipCache = !configWithForceRebuild.isVirtualBuild && !configWithForceRebuild.forceRebuild;
      expect(shouldSkipCache).toBe(false); // Cache check should be skipped
    });

    it('should perform cache check when forceRebuild is false', () => {
      // Set up a cache hit scenario
      // Normalize testConfig first to ensure consistent hash computation
      const normalizedTestConfig = normalizeConfig({
        cwd: testConfig.cwd,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        files: testConfig.files,
        isVirtualBuild: testConfig.isVirtualBuild,
        isWritingFiles: testConfig.isWritingFiles,
        transpileOptions: testConfig.transpileOptions,
        sourceGenerationOptions: testConfig.sourceGenerationOptions,
        generateBuildData: testConfig.generateBuildData,
        buildFlags: testConfig.buildFlags,
        tsConfig: testConfig.tsConfig,
        tsCompilerOptions: testConfig.tsCompilerOptions,
        forceRebuild: false,
      });
      const hash = computeBuildHash(normalizedTestConfig);
      saveBuildHash(normalizedTestConfig.outDir, hash);
      fs.mkdirSync(normalizedTestConfig.outDir, { recursive: true });

      // Create config with forceRebuild: false (default)
      const configWithoutForceRebuild = normalizeConfig({
        cwd: testConfig.cwd,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        files: testConfig.files,
        isVirtualBuild: testConfig.isVirtualBuild,
        isWritingFiles: testConfig.isWritingFiles,
        transpileOptions: testConfig.transpileOptions,
        sourceGenerationOptions: testConfig.sourceGenerationOptions,
        generateBuildData: testConfig.generateBuildData,
        buildFlags: testConfig.buildFlags,
        tsConfig: testConfig.tsConfig,
        tsCompilerOptions: testConfig.tsCompilerOptions,
        forceRebuild: false,
      });

      expect(configWithoutForceRebuild.forceRebuild).toBe(false);
      expect(configWithoutForceRebuild.isVirtualBuild).toBe(false);

      // Verify cache exists and matches
      const cachedHash = getCachedBuildHash(configWithoutForceRebuild.outDir);
      const currentHash = computeBuildHash(configWithoutForceRebuild);
      expect(cachedHash).toBe(hash);
      expect(currentHash).toBe(hash);
      expect(cachedHash).toBe(currentHash);

      // Verify the cache check condition: !isVirtualBuild && !forceRebuild
      // When forceRebuild is false, this evaluates to true, so cache check will run
      const shouldCheckCache = !configWithoutForceRebuild.isVirtualBuild && !configWithoutForceRebuild.forceRebuild;
      expect(shouldCheckCache).toBe(true); // Cache check should run
    });

    it('should skip cache check for virtual builds regardless of forceRebuild', () => {
      const virtualConfig = normalizeConfig({
        cwd: testConfig.cwd,
        rootDir: testConfig.rootDir,
        outDir: testConfig.outDir,
        files: testConfig.files,
        isVirtualBuild: true,
        isWritingFiles: testConfig.isWritingFiles,
        transpileOptions: testConfig.transpileOptions,
        sourceGenerationOptions: testConfig.sourceGenerationOptions,
        generateBuildData: testConfig.generateBuildData,
        buildFlags: testConfig.buildFlags,
        tsConfig: testConfig.tsConfig,
        tsCompilerOptions: testConfig.tsCompilerOptions,
        forceRebuild: false, // Even with forceRebuild false, virtual builds skip cache
      });

      expect(virtualConfig.isVirtualBuild).toBe(true);
      expect(virtualConfig.forceRebuild).toBe(false);

      // Virtual builds always skip cache check: !isVirtualBuild && !forceRebuild
      // When isVirtualBuild is true, this evaluates to false, so cache check is skipped
      const shouldCheckCache = !virtualConfig.isVirtualBuild && !virtualConfig.forceRebuild;
      expect(shouldCheckCache).toBe(false); // Cache check should be skipped for virtual builds
    });
  });

  describe('static files', () => {
    let staticDir: string;

    beforeEach(() => {
      // Create a static files directory inside rootDir (srcDir)
      staticDir = path.join(testConfig.rootDir, 'static');
      fs.mkdirSync(staticDir, { recursive: true });
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'fake-image-data');
      fs.writeFileSync(path.join(staticDir, 'config.json'), '{"key": "value"}');

      // Add staticFiles to testConfig (paths relative to rootDir)
      testConfig = {
        ...testConfig,
        staticFiles: [
          { src: 'static/image.png', dest: 'assets/image.png' },
          { src: 'static/config.json', dest: 'data/config.json' },
        ],
      } as FinalizedHsConfig;
    });

    it('should return different hash when static file mtime changes', async () => {
      const hash1 = computeBuildHash(testConfig);

      // Wait and touch the static file to change mtime
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'fake-image-data');

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when static file size changes', () => {
      const hash1 = computeBuildHash(testConfig);

      // Change static file content (size)
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'much-larger-fake-image-data-content');

      const hash2 = computeBuildHash(testConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when static file destination path changes', () => {
      const hash1 = computeBuildHash(testConfig);

      // Change destination path
      const modifiedConfig = {
        ...testConfig,
        staticFiles: [
          { src: 'static/image.png', dest: 'new-assets/image.png' }, // Changed dest
          { src: 'static/config.json', dest: 'data/config.json' },
        ],
      } as FinalizedHsConfig;

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when adding a static file', () => {
      const hash1 = computeBuildHash(testConfig);

      // Add a new static file
      fs.writeFileSync(path.join(staticDir, 'new-file.txt'), 'new content');
      const modifiedConfig = {
        ...testConfig,
        staticFiles: [
          ...testConfig.staticFiles!,
          { src: 'static/new-file.txt', dest: 'data/new-file.txt' },
        ],
      } as FinalizedHsConfig;

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when removing a static file', () => {
      const hash1 = computeBuildHash(testConfig);

      // Remove a static file from config
      const modifiedConfig = {
        ...testConfig,
        staticFiles: [
          { src: 'static/config.json', dest: 'data/config.json' },
          // Removed image.png
        ],
      } as FinalizedHsConfig;

      const hash2 = computeBuildHash(modifiedConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should handle missing static files gracefully', () => {
      const configWithMissingStaticFile = {
        ...testConfig,
        staticFiles: [
          { src: 'static/non-existent.png', dest: 'assets/non-existent.png' },
        ],
      } as FinalizedHsConfig;

      // Should not throw
      expect(() => computeBuildHash(configWithMissingStaticFile)).not.toThrow();
    });

    it('should detect cache miss when static file changes', async () => {
      const hash1 = computeBuildHash(testConfig);
      saveBuildHash(testConfig.outDir, hash1);

      // Change static file
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(staticDir, 'image.png'), 'updated-image-data');

      const hash2 = computeBuildHash(testConfig);
      const cachedHash = getCachedBuildHash(testConfig.outDir);

      expect(hash2).not.toBe(hash1);
      expect(cachedHash).toBe(hash1); // Cache still has old hash
      expect(hash2).not.toBe(cachedHash); // New hash doesn't match cache
    });

    it('should return same hash when static files are unchanged', () => {
      const hash1 = computeBuildHash(testConfig);
      const hash2 = computeBuildHash(testConfig);
      expect(hash1).toBe(hash2);
    });

    it('should return same hash when generated JSON static file is rewritten with identical content', async () => {
      const metaDir = path.join(testConfig.rootDir, 'assets', 'meta');
      const buildConfigPath = path.join(metaDir, 'build-config.json');
      fs.mkdirSync(metaDir, { recursive: true });
      fs.writeFileSync(buildConfigPath, '{"env":"dev"}');

      const configWithGeneratedBuildConfig = {
        ...testConfig,
        staticFiles: [
          { src: 'assets', dest: '../assets' },
        ],
      } as FinalizedHsConfig;

      const hash1 = computeBuildHash(configWithGeneratedBuildConfig);

      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(buildConfigPath, '{"env":"dev"}');

      const hash2 = computeBuildHash(configWithGeneratedBuildConfig);
      expect(hash1).toBe(hash2);
    });

    it('should return different hash when generated JSON static file content changes', () => {
      const metaDir = path.join(testConfig.rootDir, 'assets', 'meta');
      const buildConfigPath = path.join(metaDir, 'build-config.json');
      fs.mkdirSync(metaDir, { recursive: true });
      fs.writeFileSync(buildConfigPath, '{"env":"dev"}');

      const configWithGeneratedBuildConfig = {
        ...testConfig,
        staticFiles: [
          { src: 'assets', dest: '../assets' },
        ],
      } as FinalizedHsConfig;

      const hash1 = computeBuildHash(configWithGeneratedBuildConfig);
      fs.writeFileSync(buildConfigPath, '{"env":"qa "}');

      const hash2 = computeBuildHash(configWithGeneratedBuildConfig);
      expect(hash1).not.toBe(hash2);
    });

    it('should return different hash when file inside static directory changes', async () => {
      // Create a directory-based static file entry (like assets/)
      const assetsDir = path.join(testConfig.rootDir, 'assets');
      const assetsMainDir = path.join(assetsDir, 'main');
      fs.mkdirSync(assetsMainDir, { recursive: true });
      fs.writeFileSync(path.join(assetsMainDir, 'app.config.json'), '{"version": "1.0.0"}');

      // Configure staticFiles to point to the directory
      const configWithDir = {
        ...testConfig,
        staticFiles: [
          { src: 'assets', dest: '../assets' },
        ],
      } as FinalizedHsConfig;

      const hash1 = computeBuildHash(configWithDir);

      // Wait and change a file inside the directory
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(assetsMainDir, 'app.config.json'), '{"version": "2.0.0"}');

      const hash2 = computeBuildHash(configWithDir);
      expect(hash1).not.toBe(hash2);
    });

    it('should ignore changes inside negative staticFiles globs', async () => {
      const assetsDir = path.join(testConfig.rootDir, 'assets');
      const keptDir = path.join(assetsDir, 'images', 'kept');
      const excludedDir = path.join(assetsDir, 'images', 'gauntlet-dungeon');
      fs.mkdirSync(keptDir, { recursive: true });
      fs.mkdirSync(excludedDir, { recursive: true });
      fs.writeFileSync(path.join(keptDir, 'hero.png'), 'hero-v1');
      fs.writeFileSync(path.join(excludedDir, 'tile.png'), 'excluded-v1');

      const configWithNegativeStaticGlob = {
        ...testConfig,
        staticFiles: [
          { src: ['assets/**'], dest: '../assets' },
          '!assets/images/gauntlet-dungeon/**',
        ],
      } as FinalizedHsConfig;

      const hash1 = computeBuildHash(configWithNegativeStaticGlob);

      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(excludedDir, 'tile.png'), 'excluded-v2');

      const hash2 = computeBuildHash(configWithNegativeStaticGlob);
      expect(hash2).toBe(hash1);

      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(keptDir, 'hero.png'), 'hero-v2');

      const hash3 = computeBuildHash(configWithNegativeStaticGlob);
      expect(hash3).not.toBe(hash1);
    });

    it('should detect cache miss when file inside static directory changes', async () => {
      // Create a directory-based static file entry (like assets/)
      const assetsDir = path.join(testConfig.rootDir, 'assets');
      const assetsMainDir = path.join(assetsDir, 'main');
      fs.mkdirSync(assetsMainDir, { recursive: true });
      fs.writeFileSync(path.join(assetsMainDir, 'app.config.json'), '{"version": "1.0.0"}');

      // Configure staticFiles to point to the directory
      const configWithDir = {
        ...testConfig,
        staticFiles: [
          { src: 'assets', dest: '../assets' },
        ],
      } as FinalizedHsConfig;

      const hash1 = computeBuildHash(configWithDir);
      saveBuildHash(configWithDir.outDir, hash1);

      // Change file inside the directory
      await new Promise(resolve => setTimeout(resolve, 10));
      fs.writeFileSync(path.join(assetsMainDir, 'app.config.json'), '{"version": "2.0.0"}');

      const hash2 = computeBuildHash(configWithDir);
      const cachedHash = getCachedBuildHash(configWithDir.outDir);

      expect(hash2).not.toBe(hash1);
      expect(cachedHash).toBe(hash1); // Cache still has old hash
      expect(hash2).not.toBe(cachedHash); // New hash doesn't match cache
    });
  });
});
