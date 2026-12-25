import crypto from 'crypto';
import { readFileSync, existsSync, lstatSync, statSync, unlinkSync } from 'fs';
import { FinalizedHsConfig } from './HsConfig.js';
import path from 'path';
import fastGlob from 'fast-glob';
import ts from 'typescript';
import * as fsExtra from 'fs-extra';
import { getStaticSourceFilePaths } from './static-file-utils.js';
import { BuildOutputs, isLinkedOutput, OutputManifest, sourceGlobIgnores, sourceReadDirectory } from './build-outputs.js';
import { VERSION, BUILD_DATE } from './build-flags.js';

interface BuildCache {
  hash: string;
  timestamp: number;
  version: string;
  buildDate: string;
  dependencies?: Record<string, string>;
  typeScript?: TypeScriptBuildInfo;
  modules?: ModuleCacheInfo;
  outputs?: OutputManifest;
}

export interface ModuleCacheInfo {
  inputs: string;
  checksum: string;
}

export interface TypeScriptBuildInfo {
  data: string;
  checksum: string;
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

export function getBuildOptions(config: FinalizedHsConfig) {
  return {
    // A successful build under an override must not bypass a restored error.
    diagnosticSeverityOverrides: config.diagnosticSeverityOverrides,
    diagnosticFilters: config.diagnosticFilters,
    diagnosticLevel: config.diagnosticLevel,
    diagnosticExcludePaths: config.diagnosticExcludePaths,
    ignoreErrorCodes: config.ignoreErrorCodes,
    transpileOptions: config.transpileOptions,
    disableConstInline: process.env.HS_DISABLE_CONST_INLINE,
    sourceGenerationOptions: config.sourceGenerationOptions,
    buildFlags: config.buildFlags,
    generateBuildData: config.generateBuildData,
    cwd: config.cwd,
    rootDir: config.rootDir,
    emitFullPaths: config.emitFullPaths,
    isWritingFiles: config.isWritingFiles,
    isWritingSourceFiles: config.isWritingSourceFiles,
    sourceOutputFolder: config.sourceOutputFolder,
    libraryMode: config.libraryMode,
    libraryName: config.libraryName,
    libraryVersion: config.libraryVersion,
    includeHosannaCore: config.includeHosannaCore,
    hosannaCoreFiles: config.hosannaCoreFiles,
    pruneEmptyCodeFiles: config.pruneEmptyCodeFiles,
    outDir: config.outDir,
    files: config.files,
    transpileFiles: config.transpileFiles,
    sourceMap: config.sourceMap,
    excludedFiles: config.excludedFiles,
    staticFiles: config.staticFiles,
    textFileExtensions: config.textFileExtensions,
    tsConfig: config.tsConfig,
    tsCompilerOptions: config.tsCompilerOptions,
  };
}

export function moduleCachePath(cwd: string, outDir: string) {
  return path.join(cwd, 'node_modules/.cache/hosanna-compiler', sourceHash(outDir));
}

/**
 * Compute a build hash based on config options and input file fingerprints.
 * Most files use timestamps and size for speed. Generated build-config JSON uses
 * content hashing so rewriting identical bytes does not invalidate the cache.
 * `transpilerIdentity` is overridable for tests; it defaults to the identity of
 * the running transpiler.
 */
export function computeBuildHash(config: FinalizedHsConfig, transpilerIdentity?: TranspilerBuildIdentity): string {
  const hasher = crypto.createHash('sha256');
  hasher.update('build-hash-v4');

  // Hash config options that affect output
  const tsConfig = getTsConfigInputs(config);
  const configHash = JSON.stringify({
    ...getBuildOptions(config),
    tsConfigInputs: tsConfig?.inputs,
  });
  hasher.update(configHash);

  // Hash all source files
  const filePaths = new Set([...getFilePathsFromConfig(config), ...(tsConfig?.fileNames ?? [])]);
  for (const filePath of [...filePaths].sort()) {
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
  const { fileNames } = ts.parseJsonConfigFileContent({
    ...tsConfig,
    compilerOptions: { ...tsConfig?.compilerOptions, ...config.tsCompilerOptions },
  }, { ...ts.sys, readFile, readDirectory: sourceReadDirectory(config) }, config.cwd);
  return { inputs, fileNames };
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
    hasher.update(`${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}`);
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
    ignore: sourceGlobIgnores(config),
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

function sourceHash(text: string) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function getCachedBuildHash(outDir: string, cache = readBuildCache(outDir)): string | null {
  if (!cache) return null;
  for (const [name, hash] of Object.entries(cache.dependencies ?? {})) {
    const fileName = path.resolve(outDir, name);
    if (!ts.sys.fileExists(fileName)) return null;
    const text = ts.sys.readFile(fileName);
    if (text === undefined || sourceHash(text) !== hash) return null;
  }
  return cache.hash;
}

function readBuildRecord(outDir: string, cwd?: string): BuildCache | null {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  if ((cwd && isLinkedOutput(cwd, cachePath)) || !lstatSync(cachePath, { throwIfNoEntry: false })?.isFile()) {
    return null;
  }

  try {
    const cache: BuildCache = JSON.parse(readFileSync(cachePath, 'utf8'));
    return typeof cache?.hash === 'string' ? cache : null;
  } catch {
    return null;
  }
}

export function readBuildCache(outDir: string, cwd?: string): BuildCache | null {
  const cache = readBuildRecord(outDir, cwd);
  const { version, buildDate } = getTranspilerBuildIdentity();
  return cache && cache.version === version && cache.buildDate === buildDate ? cache : null;
}

export function saveBuildHash(
  outDir: string,
  hash: string,
  typeScript?: TypeScriptBuildInfo,
  dependencies: readonly ts.SourceFile[] = [],
  modules?: ModuleCacheInfo,
  outputs?: OutputManifest,
): void {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  const identity = getTranspilerBuildIdentity();
  const cache: BuildCache = {
    hash,
    timestamp: Date.now(),
    version: identity.version,
    buildDate: identity.buildDate,
    typeScript,
    modules,
    outputs,
    dependencies: Object.fromEntries(dependencies.map(file => [path.relative(outDir, file.fileName), sourceHash(file.text)])),
  };

  fsExtra.ensureDirSync(outDir);
  fsExtra.writeFileSync(cachePath, JSON.stringify(cache, null, 2));
}

export function invalidateBuild(outDir: string, cwd?: string, sourceOutputFolder?: string, cache?: BuildCache | null) {
  const cachePath = path.join(outDir, '.hosanna-build-cache');
  const outputs = cwd ? new BuildOutputs(cwd, outDir, sourceOutputFolder) : undefined;
  if (!cwd || !isLinkedOutput(cwd, cachePath)) {
    outputs?.removeUnchanged((cache ?? readBuildRecord(outDir, cwd))?.outputs);
    if (lstatSync(cachePath, { throwIfNoEntry: false })?.isFile()) unlinkSync(cachePath);
  }
  return outputs;
}

export function clearBuildCache(outDir: string, cwd?: string, sourceOutputFolder?: string): void {
  invalidateBuild(outDir, cwd, sourceOutputFolder);
  if (cwd) {
    const modules = moduleCachePath(cwd, outDir);
    if (!isLinkedOutput(cwd, modules) && lstatSync(modules, { throwIfNoEntry: false })?.isFile()) unlinkSync(modules);
  }
}
