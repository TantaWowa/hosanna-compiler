import { existsSync, statSync } from 'fs';
import * as path from 'path';
import fastGlob from 'fast-glob';
import minimatch from 'minimatch';
import { sourceGlobIgnores } from './build-outputs.js';
import * as fsExtra from 'fs-extra';
import type { FinalizedHsConfig, StaticFileEntry } from './HsConfig.js';

interface StaticFileRule {
  sources: string[];
  dest: string;
  excludes: string[];
  preserveRootRelativePaths: boolean;
  useExactCopy: boolean;
}

interface StaticCopyOperation {
  src: string;
  dest: string;
}

type BeforeWrite = (dest: string) => void;
type CopyLogger = (src: string, dest: string) => void;

export function copyConfiguredStaticFiles(config: FinalizedHsConfig, logger?: CopyLogger, beforeWrite?: BeforeWrite): void {
  for (const rule of getStaticFileRules(config.staticFiles)) {
    if (rule.useExactCopy) {
      copyExactStaticRule(config, rule, logger, beforeWrite);
      continue;
    }
    for (const operation of getStaticCopyOperations(config, rule)) {
      logger?.(operation.src, operation.dest);
      beforeWrite?.(operation.dest);
      fsExtra.copySync(operation.src, operation.dest);
    }
  }
}

export function getStaticSourceFilePaths(config: FinalizedHsConfig): string[] {
  const filePaths = new Set<string>();
  for (const rule of getStaticFileRules(config.staticFiles)) {
    for (const filePath of getSourceFilePathsForRule(config, rule)) {
      filePaths.add(filePath);
    }
  }
  return [...filePaths];
}

function getStaticFileRules(staticFiles: StaticFileEntry[] | undefined): StaticFileRule[] {
  const entries = staticFiles ?? [];
  const globalExcludes = entries
    .filter((entry): entry is string => typeof entry === 'string' && isNegativeGlob(entry))
    .map(stripNegativeGlob);

  const rules: StaticFileRule[] = [];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      if (isNegativeGlob(entry)) {
        continue;
      }
      rules.push({
        sources: [entry],
        dest: '.',
        excludes: globalExcludes,
        preserveRootRelativePaths: true,
        useExactCopy: false,
      });
      continue;
    }

    const srcEntries = Array.isArray(entry.src) ? entry.src : [entry.src];
    const sources = srcEntries.filter(src => !isNegativeGlob(src));
    if (sources.length === 0) {
      continue;
    }

    rules.push({
      sources,
      dest: entry.dest ?? '.',
      excludes: [
        ...globalExcludes,
        ...srcEntries.filter(isNegativeGlob).map(stripNegativeGlob),
      ],
      preserveRootRelativePaths: false,
      useExactCopy: typeof entry.src === 'string' && !hasGlobMagic(entry.src),
    });
  }
  return rules;
}

function copyExactStaticRule(config: FinalizedHsConfig, rule: StaticFileRule, logger?: CopyLogger, beforeWrite?: BeforeWrite): void {
  const src = path.resolve(config.rootDir, rule.sources[0]);
  if (isStaticPathExcluded(config, src, rule.excludes)) {
    return;
  }
  const dest = path.resolve(config.outDir, rule.dest || rule.sources[0]);
  logger?.(src, dest);
  fsExtra.copySync(src, dest, {
    filter: (srcPath, destPath) => {
      if (isStaticPathExcluded(config, srcPath, rule.excludes)) return false;
      beforeWrite?.(destPath);
      return true;
    },
  });
}

function getStaticCopyOperations(config: FinalizedHsConfig, rule: StaticFileRule): StaticCopyOperation[] {
  const baseDir = rule.preserveRootRelativePaths
    ? ''
    : getCommonBaseDirectory(rule.sources);

  return getSourceFilePathsForRule(config, rule).map(src => {
    const relativePath = rule.preserveRootRelativePaths
      ? getRootRelativePath(config, src)
      : path.posix.relative(baseDir, getRootRelativePath(config, src));
    return {
      src,
      dest: path.resolve(config.outDir, rule.dest, relativePath),
    };
  });
}

function getSourceFilePathsForRule(config: FinalizedHsConfig, rule: StaticFileRule): string[] {
  const files = rule.sources.some(hasGlobMagic)
    ? getGlobbedSourceFiles(config, rule.sources)
    : getLiteralSourceFiles(config, rule.sources);

  return files
    .filter(filePath => !isStaticPathExcluded(config, filePath, rule.excludes))
    .sort();
}

function getGlobbedSourceFiles(config: FinalizedHsConfig, sources: string[]): string[] {
  return uniqueSorted(fastGlob.globSync(sources, {
    cwd: config.rootDir,
    absolute: true,
    onlyFiles: true,
    ignore: sourceGlobIgnores(config),
  }));
}

function getLiteralSourceFiles(config: FinalizedHsConfig, sources: string[]): string[] {
  const files: string[] = [];
  for (const source of sources) {
    const srcPath = path.resolve(config.rootDir, source);
    if (!existsSync(srcPath)) {
      continue;
    }
    const stats = statSync(srcPath);
    if (stats.isFile()) {
      files.push(srcPath);
      continue;
    }
    if (stats.isDirectory()) {
      files.push(...fastGlob.globSync('**/*', {
        cwd: srcPath,
        absolute: true,
        onlyFiles: true,
        ignore: sourceGlobIgnores(config),
      }));
    }
  }
  return uniqueSorted(files);
}

function isStaticPathExcluded(config: FinalizedHsConfig, srcPath: string, excludes: string[]): boolean {
  if (excludes.length === 0) {
    return false;
  }
  const rootRelativePath = getRootRelativePath(config, srcPath);
  return excludes.some(pattern => matchesExcludePattern(rootRelativePath, pattern));
}

function matchesExcludePattern(rootRelativePath: string, pattern: string): boolean {
  const normalizedPattern = normalizePath(stripNegativeGlob(pattern));
  if (minimatch(rootRelativePath, normalizedPattern, { dot: true })) {
    return true;
  }
  if (normalizedPattern.endsWith('/**')) {
    const basePath = normalizedPattern.slice(0, -3);
    return rootRelativePath === basePath || rootRelativePath.startsWith(`${basePath}/`);
  }
  return false;
}

function getRootRelativePath(config: FinalizedHsConfig, srcPath: string): string {
  const relativePath = path.isAbsolute(srcPath)
    ? path.relative(config.rootDir, srcPath)
    : srcPath;
  return normalizePath(relativePath);
}

function getCommonBaseDirectory(sources: string[]): string {
  const sourceBases = sources.map(getSourceBaseDirectory);
  if (sourceBases.length === 0) {
    return '';
  }
  const commonSegments = sourceBases[0].split('/').filter(Boolean);
  for (const sourceBase of sourceBases.slice(1)) {
    const segments = sourceBase.split('/').filter(Boolean);
    let i = 0;
    while (i < commonSegments.length && commonSegments[i] === segments[i]) {
      i++;
    }
    commonSegments.length = i;
  }
  return commonSegments.join('/');
}

function getSourceBaseDirectory(source: string): string {
  const normalizedSource = normalizePath(source);
  if (!hasGlobMagic(normalizedSource)) {
    return normalizePath(path.posix.dirname(normalizedSource));
  }

  const segments: string[] = [];
  for (const segment of normalizedSource.split('/')) {
    if (hasGlobMagic(segment)) {
      break;
    }
    segments.push(segment);
  }
  return segments.join('/');
}

function hasGlobMagic(value: string): boolean {
  return /[*?[\]{}]/.test(value);
}

function isNegativeGlob(value: string): boolean {
  return value.startsWith('!');
}

function stripNegativeGlob(value: string): string {
  return value.startsWith('!') ? value.slice(1) : value;
}

function normalizePath(value: string): string {
  return value.split(/[\\/]+/).join('/').replace(/^\.\//, '');
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort();
}
