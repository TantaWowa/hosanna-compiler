import { HsFile, ISourceLocation } from './HsFile.js';
import { SourceMapConsumer, SourceMapGenerator, RawSourceMap } from 'source-map';

let sourceMapsByPath: Record<string, RawSourceMap> = {};
let processedFilesByPath = {} as Record<string, HsFile>;
const rawFilesByPath = {} as Record<string, HsFile>;

export function clearSourceMaps() {
  sourceMapsByPath = {};
  processedFilesByPath = {};
}

export function addSourceMap(brsPath: string, sourceMap: SourceMapGenerator | RawSourceMap) {
  const rawSourceMap = 'toJSON' in sourceMap ? sourceMap.toJSON() : sourceMap;
  sourceMapsByPath[brsPath] = rawSourceMap;
}

export function addProcessedFile(file: HsFile) {

  processedFilesByPath[file.srcPath] = file;
  if (file.destinationPkgPath && !file.needsTranpsile) {
    processedFilesByPath[file.destinationPkgPath] = file;
  }
}

export function addRawFile(file: HsFile) {

  rawFilesByPath[file.srcPath] = file;
  if (file.destinationPkgPath) {
    rawFilesByPath[file.destinationPkgPath] = file;
  }
}

export function getSourceMapForPath(brsPath: string): RawSourceMap | undefined {
  return sourceMapsByPath[brsPath];
}

export async function getSourceLocationForTranspiledLocation(location: ISourceLocation): Promise<ISourceLocation | undefined> {
  // Assuming `sourceMap` is a valid source map for the file
  //FIXME - brs puts everything in source folder
  // let localSourcePath = location.path.replace('.brs', '.ts');
  const localSourcePath = location.path;
  let map;
  // for (const pathName of [localSourcePath, localSourcePath.replace('source/components/generated/', ''), localSourcePath.replace('source/', '')]) {
  for (const pathName of [localSourcePath, localSourcePath.replace('source/components/', ''), localSourcePath.replace('source/', '')]) {
    map = sourceMapsByPath[pathName];
    if (map) {
      break;
    }
  }
  if (map) {
    const consumer = await new SourceMapConsumer(map);
    const originalPosition = consumer.originalPositionFor({
      //FIXME - why is this neccesary?
      //IMORTANT - IF THIS CHANGES IT WILL NOT FIND THE SOURCE CODE!!!!
      line: location.line,
      column: location.column,
    });

    if (originalPosition.source) {
      return {
        path: originalPosition.source,
        //FIXME - this is a bit off
        line: Math.max((originalPosition.line) , 1) || 1,
        column: originalPosition.column || 1,
      };
    }
  } else {
    console.warn(`Cannot get source location for file: ${location.path}, there is no sourceMap`);
    return {
      path: localSourcePath,
      line: location.line,
      column: location.column,
    }
  }

  return undefined;
}

export async function getSourceLocationForBrightscriptErrorMessage(errorMessage: string): Promise<ISourceLocation | undefined> {
  const location = getBrsLocationForBrightscriptErrorMessage(errorMessage);
  return location ? await getSourceLocationForTranspiledLocation(location) : undefined;
}

export function getBrsLocationForBrightscriptErrorMessage(errorMessage: string): ISourceLocation | undefined {
  // Example: "source/promise.brs(23,11-16)"
  const match = errorMessage.match(/error,(.+)\((\d+),(\d+)-(\d+)\)/);

  if (!match) return undefined;

  const brsLocation: ISourceLocation = {
    path: match[1],
    line: parseInt(match[2], 10),
    column: parseInt(match[3], 10),
  }

  return brsLocation
}

export function getSourceCodeForBrsLocation(location: ISourceLocation): string {
  const file = getSourceFileForLocation(location);

  if (file) {
    return file.getSourceCodeForLocation(location);
  } else {
    console.error(`Cannot get source code for file: ${location.path} - this file has not been processed yet`);
    return '';
  }
}

export function getSourceFileForLocation(location: ISourceLocation): HsFile | undefined {
  const pathName = location.path.replace('.brs', '.ts');
  if (location) {
    let file = processedFilesByPath[pathName];
    if (!file) {
      file = processedFilesByPath[pathName.replace(/source\//, '')];
    }
    if (!file) {
      file = rawFilesByPath[pathName];
    }
    if (!file) {
      file = rawFilesByPath[pathName.replace(/source\//, '')];
    }
    return file;
  } else {
    console.error(`Cannot get source code for file: ${location.path} (${pathName})`);
    return undefined;
  }
}

export function getTranspiledCodeForBrsLocation(location: ISourceLocation): string {
  if (location) {
    //FIXME - hardcoded to get around brs issue
    //FIXME - adding workarounds for running in brs, which puts everything in source sub folders.
    const tsName = location.path.replace('.brs', '.ts');
    // for (const pathName of [tsName, tsName.replace('source/components/generated/', '')]) {
    for (const pathName of [tsName, tsName.replace('source/components/', '')]) {
      //this location might have already been transpiled
      let file = processedFilesByPath[pathName];
      if (!file) {
        file = processedFilesByPath[pathName.replace(/source\//, '')];
      }
      if (!file) {
        file = rawFilesByPath[pathName];
      }
      if (!file) {
        file = rawFilesByPath[pathName.replace(/source\//, '')];
      }
      if (file) {
        if (pathName.endsWith('.ts')) {
          return file.getTranspiledCodeForLocation(location);
        } else {
          //this file was Already transpiled
          return file.getSourceCodeForLocation(location);
        }
      }
    }
  }
  console.error(`Cannot get source code for file: ${location.path} `);
  return '';
}

