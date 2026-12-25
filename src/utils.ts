import fastGlob from 'fast-glob';

import * as path from 'path';
import type { Diagnostic, Position, Range, Location, DiagnosticRelatedInformation } from 'vscode-languageserver';
import { HsDiagnostic } from './interfaces.js';
import { FinalizedHsConfig, HsConfig } from './HsConfig.js';
import * as fsExtra from 'fs-extra';
import type { SourceLocation } from './ir/index.js';
import { HsFile, ISourceLocation } from './HsFile.js';


export const MAX_RELATED_INFOS_COUNT = 3;
export const MAX_ROKU_SAFE_INT = 2147483647;

/**
 * Get the base temporary folder for test outputs.
 * Uses BRS_TEST_TMP_FOLDER env var if set, otherwise defaults to /tmp.
 * When running on CI, uses /tmp/ci-runner instead of /tmp.
 */
export function getTestTmpFolder(): string {
  const envFolder = process.env.BRS_TEST_TMP_FOLDER;
  if (envFolder) {
    return envFolder;
  }
  const isCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
  return isCi ? '/tmp/ci-runner' : '/tmp';
}

/**
     * Helper for creating `Location` objects. Prefer using this function because vscode-languageserver's `Location.create()` is significantly slower at scale
     */
export function createLocation(uri: string, range: Range): Location {
  return {
    uri: uri,
    range: range
  };
}

/**
 * Helper for creating `Range` objects. Prefer using this function because vscode-languageserver's `Range.create()` is significantly slower
 */
export function createRange(startLine: number, startCharacter: number, endLine: number, endCharacter: number): Range {
  return {
    start: {
      line: startLine,
      character: startCharacter
    },
    end: {
      line: endLine,
      character: endCharacter
    }
  };
}

/**
 * Create a `Range` from two `Position`s
 */
export function createRangeFromPositions(startPosition: Position, endPosition: Position): Range {
  return {
    start: {
      line: startPosition.line,
      character: startPosition.character
    },
    end: {
      line: endPosition.line,
      character: endPosition.character
    }
  };
}

/**
 * Given a list of ranges, create a range that starts with the first non-null lefthand range, and ends with the first non-null
 * righthand range. Returns undefined if none of the items have a range.
 */
export function createBoundingRange(...locatables: Array<{ range?: Range } | null | undefined>): Range | undefined {
  let leftmostRange: Range | undefined;
  let rightmostRange: Range | undefined;

  for (let i = 0; i < locatables.length; i++) {
    //set the leftmost non-null-range item
    const left = locatables[i];
    //the range might be a getter, so access it exactly once
    const leftRange = left?.range;
    if (!leftmostRange && leftRange) {
      leftmostRange = leftRange;
    }

    //set the rightmost non-null-range item
    const right = locatables[locatables.length - 1 - i];
    //the range might be a getter, so access it exactly once
    const rightRange = right?.range;
    if (!rightmostRange && rightRange) {
      rightmostRange = rightRange;
    }

    //if we have both sides, quit
    if (leftmostRange && rightmostRange) {
      break;
    }
  }
  if (leftmostRange) {
    //if we don't have a rightmost range, use the leftmost range for both the start and end
    return createRangeFromPositions(
      leftmostRange.start,
      rightmostRange ? rightmostRange.end : leftmostRange.end);
  } else {
    return undefined;
  }
}

/**
 * Create a `Position` object. Prefer this over `Position.create` for performance reasons
 */
export function createPosition(line: number, character: number) {
  return {
    line: line,
    character: character
  };
}


/**
 * Do `a` and `b` overlap by at least one character. This returns false if they are at the edges. Here's some examples:
 * ```
 * | true | true | true | true | true | false | false | false | false |
 * |------|------|------|------|------|-------|-------|-------|-------|
 * | aa   |  aaa |  aaa | aaa  |  a   |  aa   |    aa | a     |     a |
 * |  bbb | bb   |  bbb |  b   | bbb  |    bb |  bb   |     b | a     |
 * ```
 */
export function rangesIntersect(a: Range | undefined, b: Range | undefined) {
  //stop if the either range is misisng
  if (!a || !b) {
    return false;
  }

  // Check if `a` is before `b`
  if (a.end.line < b.start.line || (a.end.line === b.start.line && a.end.character <= b.start.character)) {
    return false;
  }

  // Check if `b` is before `a`
  if (b.end.line < a.start.line || (b.end.line === a.start.line && b.end.character <= a.start.character)) {
    return false;
  }

  // These ranges must intersect
  return true;
}

/**
 * Do `a` and `b` overlap by at least one character or touch at the edges
 * ```
 * | true | true | true | true | true | true  | true  | false | false |
 * |------|------|------|------|------|-------|-------|-------|-------|
 * | aa   |  aaa |  aaa | aaa  |  a   |  aa   |    aa | a     |     a |
 * |  bbb | bb   |  bbb |  b   | bbb  |    bb |  bb   |     b | a     |
 * ```
 */
export function rangesIntersectOrTouch(a: Range | undefined, b: Range | undefined) {
  //stop if the either range is misisng
  if (!a || !b) {
    return false;
  }
  // Check if `a` is before `b`
  if (a.end.line < b.start.line || (a.end.line === b.start.line && a.end.character < b.start.character)) {
    return false;
  }

  // Check if `b` is before `a`
  if (b.end.line < a.start.line || (b.end.line === a.start.line && b.end.character < a.start.character)) {
    return false;
  }

  // These ranges must intersect
  return true;
}

/**
 * Test if `position` is in `range`. If the position is at the edges, will return true.
 * Adapted from core vscode
 */
export function rangeContains(range: Range | undefined, position: Position | undefined) {
  return comparePositionToRange(position, range) === 0;
}

export function comparePositionToRange(position: Position | undefined, range: Range | undefined) {
  //stop if the either range is misisng
  if (!position || !range) {
    return 0;
  }

  if (position.line < range.start.line || (position.line === range.start.line && position.character < range.start.character)) {
    return -1;
  }
  if (position.line > range.end.line || (position.line === range.end.line && position.character > range.end.character)) {
    return 1;
  }
  return 0;
}

export function getDiagnosticMessageOutput(parsingDiagnostics: HsDiagnostic[]): string {
  let message = '';
  for (const diagnostic of parsingDiagnostics) {
    message += `${diagnostic.message}\n`;
  }
  return message;
}

export function getConfigFilePath(cwd?: string) {
  cwd = cwd ?? process.cwd();
  let configPath = path.join(cwd, 'hsconfig.json');
  //find the nearest config file path
  for (let i = 0; i < 100; i++) {
    if (pathExistsSync(configPath)) {
      return configPath;
    } else {
      const parentDirPath = path.dirname(path.dirname(configPath));
      configPath = path.join(parentDirPath, 'hsconfig.json');
    }
  }
}
export function pathExistsSync(filePath: string | undefined) {
  if (!filePath) {
    return false;
  } else {
    return fsExtra.pathExistsSync(filePath);
  }
}

/**
* Determine if this path is a directory
*/
export function isDirectorySync(dirPath: string | undefined) {
  return dirPath !== undefined && fsExtra.existsSync(dirPath) && fsExtra.lstatSync(dirPath).isDirectory();
}
export function getRangeFromOffsetLength(text: string, offset: number, length: number) {
  let lineIndex = 0;
  let colIndex = 0;
  for (let i = 0; i < text.length; i++) {
    if (offset === i) {
      break;
    }
    const char = text[i];
    if (char === '\n' || (char === '\r' && text[i + 1] === '\n')) {
      lineIndex++;
      colIndex = 0;
      i++;
      continue;
    } else {
      colIndex++;
    }
  }
  return createRange(lineIndex, colIndex, lineIndex, colIndex + length);
}

export function getRootDir(options: HsConfig) {
  if (!options) {
    throw new Error('Options is required');
  }
  let cwd = options.cwd;
  cwd = cwd ? cwd : process.cwd();
  let rootDir = options.rootDir ? options.rootDir : cwd;

  rootDir = path.resolve(cwd, rootDir);

  return rootDir;
}

function loadRokuDeploy(): typeof import('roku-deploy') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('roku-deploy');
}

export async function getFilePaths(options: FinalizedHsConfig) {
  return loadRokuDeploy().rokuDeploy.getFilePaths(options.files as any, getRootDir(options));
}


export function cwdWork<T>(targetCwd: string | null | undefined, callback: () => T): T {
  const originalCwd = process.cwd();
  if (targetCwd) {
    process.chdir(targetCwd);
  }

  let result: T;
  let err;

  try {
    result = callback();
  } catch (e) {
    err = e;
  }

  if (targetCwd) {
    process.chdir(originalCwd);
  }

  if (err) {
    throw err;
  } else {
    //justification: `result` is set as long as `err` is not set and vice versa
    return result!;
  }
}



export function sleep(milliseconds: number) {
  return new Promise((resolve) => {
    //if milliseconds is 0, don't actually timeout (improves unit test throughput)
    if (milliseconds === 0) {
      process.nextTick(resolve);
    } else {
      setTimeout(resolve, milliseconds);
    }
  });
}

export function driveLetterToLower(fullPath: string) {
  if (fullPath) {
    const firstCharCode = fullPath.charCodeAt(0);
    if (
      //is upper case A-Z
      firstCharCode >= 65 && firstCharCode <= 90 &&
      //next char is colon
      fullPath[1] === ':'
    ) {
      fullPath = fullPath[0].toLowerCase() + fullPath.substring(1);
    }
  }
  return fullPath;
}


export function standardizePath(stringParts: TemplateStringsArray, ...expressions: any[]): string {
  const result: string[] = [];
  for (let i = 0; i < stringParts.length; i++) {
    result.push(stringParts[i], expressions[i]);
  }
  return driveLetterToLower(loadRokuDeploy().standardizePath(result.join('')));
}


export function getExtension(filePath: string) {
  filePath = filePath.toLowerCase();
  const idx = filePath.lastIndexOf('.');
  if (idx > -1) {
    return filePath.substring(idx);
  }
  return '';
}

export function toDiagnostic(diagnostic: Diagnostic | HsDiagnostic, relatedInformationFallbackLocation?: string): Diagnostic {
  let relatedInformation = diagnostic.relatedInformation ?? [];
  if (relatedInformation.length > MAX_RELATED_INFOS_COUNT) {
    const relatedInfoLength = relatedInformation.length;
    relatedInformation = relatedInformation.slice(0, MAX_RELATED_INFOS_COUNT);
    relatedInformation.push({
      message: `...and ${relatedInfoLength - MAX_RELATED_INFOS_COUNT} more`,
      location: createLocation('   ', createRange(0, 0, 0, 0))
    });
  }
  const result = {
    severity: diagnostic.severity,
    range: diagnostic.range,
    message: diagnostic.message,
    relatedInformation: relatedInformation.map(x => {

      //clone related information just in case a plugin added circular ref info here
      const clone = { ...x };
      if (!clone.location) {
        // use the fallback location if available
        if (relatedInformationFallbackLocation) {
          clone.location = createLocation(relatedInformationFallbackLocation, diagnostic.range);
        } else {
          //remove this related information so it doesn't bring crash the language server
          return undefined;
        }
      }
      return clone;
      //filter out null relatedInformation items
    }).filter((x): x is DiagnosticRelatedInformation => Boolean(x)),
    code: diagnostic.code,
    source: 'brs'
  } as Diagnostic;
  if (diagnostic?.tags?.length ?? 0 > 0) {
    result.tags = diagnostic.tags;
  }
  return result;
}

export function getRangeFromLoc(loc: SourceLocation) {
  // return loc ? createRange(loc.start.line - 1, loc.start.column, loc.end.line - 1, loc.end.column) : createRange(0, 0, 0, 0);
  return loc ? createRange(loc.start.line, loc.start.column, loc.end.line, loc.end.column) : createRange(0, 0, 0, 0);
}

export function getRangeFromSourceLocation(loc: ISourceLocation) {
  return loc ? createRange(loc.line - 1, loc.column, loc.line - 1, loc.column) : createRange(0, 0, 0, 0);
}


export function replaceExtension(filePath, oldExt, newExt) {
  return path.join(path.dirname(filePath), path.basename(filePath, oldExt) + newExt);
}

export function getImportPathRelativeToSource(file: HsFile, importPath: string, config: FinalizedHsConfig) {
  if (importPath.startsWith('@')) {
    //this is an aliased import, so we need to resolve it
    return importPath;
  }
  // Resolve the absolute path for the source file and the module being imported
  const absoluteSourcePath = path.resolve(config.rootDir, file.srcPath);
  const absoluteModuleFilePath = path.isAbsolute(importPath)
    ? importPath // Use the absolute path directly if it is already absolute
    : path.resolve(path.dirname(absoluteSourcePath), importPath); // Resolve relative import paths

  // Get the relative path from the source file to the module
  const relativeModulePath = path.relative(config.rootDir, absoluteModuleFilePath);

  // Return the path in POSIX format (to ensure compatibility across environments)
  return relativeModulePath.split(path.sep).join(path.posix.sep);
}

// Expanding the exclude globs walks the whole project tree, so cache the result
// per config instance (a fresh config is created for each build run).
const excludedFilePathsCache = new WeakMap<FinalizedHsConfig, Set<string>>();

export function getExcludedFilePaths(config: FinalizedHsConfig) {
  const cached = excludedFilePathsCache.get(config);
  if (cached) {
    return cached;
  }
  let excludedPathSet: Set<string>;
  try {
    const globconfig: fastGlob.Options = {
      cwd: config.rootDir,
      absolute: true,
      ignore: ['**/node_modules/**'],
      onlyFiles: true
    };
    const excludedGlobs = config.excludedFiles || [];
    const excludedPaths = fastGlob.sync(excludedGlobs, globconfig);
    excludedPathSet = new Set<string>(excludedPaths);
  } catch (e) {
    console.error('Error getting excluded file paths', e);
    return new Set<string>();
  }
  excludedFilePathsCache.set(config, excludedPathSet);
  return excludedPathSet;
}

export function filterPathsWithConfiguredExcludes(filePaths: string[], config: HsConfig, limitExtensions?: string[]): string[] {
  const returnPaths = [];
  try {
    const excludedSet = getExcludedFilePaths(config as FinalizedHsConfig);
    for (const filePath of filePaths) {
      //check if filePath also matches node_modules folder
      // Exclude .d.ts files (TypeScript declaration files)
      if (!excludedSet.has(filePath) && !filePath.includes('node_modules') && !filePath.endsWith('.d.ts') && (!limitExtensions || limitExtensions.includes(path.extname(filePath)))) {
        returnPaths.push(filePath);
      }
    }
  } catch (e) {
    console.error('Error filtering paths with configured excludes', e);
  };
  return returnPaths;
}
