import crypto from 'crypto';
import { readFileSync, existsSync, statSync } from 'fs';
import { FinalizedHsConfig } from './HsConfig.js';
import path from 'path';
import fastGlob from 'fast-glob';
import ts from 'typescript';
import * as fsExtra from 'fs-extra';
import { getStaticSourceFilePaths } from './static-file-utils.js';
import { VERSION, BUILD_DATE } from './build-flags.js';

interface BuildCache {
  hash: string;
  timestamp: number;
  version: string;
  buildDate: string;
}

export interface TranspilerBuildIdentity {
  version: string;
  buildDate: string;
}

/**
 * Identity of the installed transpiler: package version plus the build date
 * stamped into build-flags.js at build time. Both participate in the build hash
 * so that installing a new transpiler invalidates every cached build - the
 * version alone is not enough because local/pre-release builds reuse the same
 * version string (e.g. "1.31.0-next").
 */
export function getTranspilerBuildIdentity(): TranspilerBuildIdentity {
  return { version: VERSION, buildDate: BUILD_DATE };
}

/**
 * Compute a build hash based on config options and input file fingerprints.
 * Most files use mtime + size for speed. Generated build-config JSON uses
 * content hashing so rewriting identical bytes does not invalidate the cache.
 * `transpilerIdentity` is overridable for tests; it defaults to the identity of
 * the running transpiler.
 */
export function computeBuildHash(config: FinalizedHsConfig, transpilerIdentity?: TranspilerBuildIdentity): string {
  const hasher = crypto.createHash('sha256');
  hasher.update('build-hash-v2');

  // Hash config options that affect output
  const configHash = JSON.stringify({
    // A successful build under an override must not bypass a restored error.
    diagnosticSeverityOverrides: config.diagnosticSeverityOverrides,
    diagnosticFilters: config.diagnosticFilters,
    diagnosticExcludePaths: config.diagnosticExcludePaths,
    transpileOptions: config.transpileOptions,
    sourceGenerationOptions: config.sourceGenerationOptions,
    buildFlags: config.buildFlags,
    generateBuildData: config.generateBuildData,
    rootDir: config.rootDir,
    outDir: config.outDir,
    excludedFiles: config.excludedFiles,
    staticFiles: config.staticFiles,
    textFileExtensions: config.textFileExtensions,
    tsConfig: config.tsConfig,
    tsConfigInputs: getTsConfigInputs(config),
    tsCompilerOptions: config.tsCompilerOptions,
  });
  hasher.update(configHash);

  // Hash all source files
  const filePaths = getFilePathsFromConfig(config);
  for (const filePath of filePaths.sort()) {
    updateHashForFile(hasher, filePath, config);
  }

  // Hash static files - excluded static glob matches are intentionally ignored
  for (const filePath of getStaticSourceFilePaths(config)) {
    updateHashForFile(hasher, filePath, config);
  }

  // Hash runtime files (embedded brs files) - use their embedded content hash
  const runtimeFiles = ['hs_bridge_core.brs', 'hs_bridge_reflection.brs', 'hs_bridge_data.brs'];
  for (const runtimeFile of runtimeFiles) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getEmbeddedBrsFile } = require('./embedded-brs-files-map.js');
      const embedded = getEmbeddedBrsFile(runtimeFile);
      if (embedded) {
        hasher.update(runtimeFile);
        // Hash the content of runtime files since they're embedded
        const runtimeHasher = crypto.createHash('sha256');
        runtimeHasher.update(embedded);
        hasher.update(runtimeHasher.digest('hex'));
      }
    } catch {
      // Skip if runtime file not available
    }
  }

  // Hash the transpiler itself (version + build date) so a new transpiler
  // build invalidates all cached entries
  const identity = transpilerIdentity ?? getTranspilerBuildIdentity();
  hasher.update('transpiler-version');
  hasher.update(identity.version);
  hasher.update('transpiler-build-date');
  hasher.update(identity.buildDate);

  return hasher.digest('hex');
}

function getTsConfigInputs(config: FinalizedHsConfig) {
  if (!config.tsConfig) return;

  const root = path.resolve(config.cwd, config.tsConfig);
  const inputs: [string, string | undefined][] = [];
  function readFile(fileName: string) {
    const text = fileName === root ? readFileSync(fileName, 'utf8') : ts.sys.readFile(fileName);
    inputs.push([fileName, text]);
    return text;
  }

  const { config: tsConfig } = ts.readConfigFile(root, readFile);
  if (tsConfig?.extends) {
    ts.parseJsonConfigFileContent(tsConfig, { ...ts.sys, readFile, readDirectory: () => [] }, config.cwd);
  }
  return inputs;
}

function updateHashForFile(hasher: crypto.Hash, filePath: string, config: FinalizedHsConfig): void {
  if (!existsSync(filePath)) {
    return;
  }
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) {
      return;
    }

    hasher.update(filePath);
    if (shouldHashFileContents(filePath, config)) {
      hasher.update('content');
      const fileHasher = crypto.createHash('sha256');
      fileHasher.update(readFileSync(filePath));
      hasher.update(fileHasher.digest('hex'));
      return;
    }

    hasher.update('stat');
    hasher.update(stats.mtimeMs.toString());
    hasher.update(stats.size.toString());
  } catch {
    // Skip files we can't stat or read
  }
}

function shouldHashFileContents(filePath: string, config: FinalizedHsConfig): boolean {
  const rootRelativePath = normalizePath(path.relative(config.rootDir, filePath));
  return rootRelativePath === 'assets/meta/build-config.json'
    || rootRelativePath.endsWith('/assets/meta/build-config.json');
}

function normalizePath(value: string): string {
  return value.split(/[\\/]+/).join('/');
}

function getFilePathsFromConfig(config: FinalizedHsConfig): string[] {
  const globconfig: fastGlob.Options = {
    cwd: config.rootDir,
    absolute: true,
    ignore: ['**/node_modules/**'],
    onlyFiles: true,
  };

  const files = config.files || [];
  return fastGlob.globSync(
    files
      .map((fp) => {
        if (typeof fp === 'string') return fp;
        if (fp && 'src' in fp) {
          return Array.isArray(fp.src) ? fp.src : [fp.src];
        }
        return [];
      })
      .flat(),
    globconfig
  );
}

export function getCachedBuildHash(outDir: string): string | null {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  if (!existsSync(cachePath)) {
    return null;
  }

  try {
    const cache: BuildCache = JSON.parse(readFileSync(cachePath, 'utf8'));
    return cache.hash;
  } catch {
    return null;
  }
}

export function saveBuildHash(outDir: string, hash: string): void {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  const identity = getTranspilerBuildIdentity();
  const cache: BuildCache = {
    hash,
    timestamp: Date.now(),
    version: identity.version,
    buildDate: identity.buildDate,
  };

  fsExtra.ensureDirSync(outDir);
  fsExtra.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
}

export function clearBuildCache(outDir: string): void {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  if (existsSync(cachePath)) {
    fsExtra.removeSync(cachePath);
  }
}
