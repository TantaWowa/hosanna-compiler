import * as path from 'path';
import type { EmissionCache } from './emission-cache.js';
import { writeBundle } from './emitter/BundleWriter.js';
import { HsFile } from './HsFile.js';
import { FinalizedHsConfig, SourceGenerationOptions, TranspileOptions } from './HsConfig.js';
import { HsPlatform } from './interfaces.js';
import { executeRokuPlatformFinish } from './RokuSourceGenerator.js';
import { addProcessedFile, addRawFile, addSourceMap, clearSourceMaps } from './SourceMapUtil.js';
import { replaceExtension } from './utils.js';

export class SourceGenerator {
  transpileOptions: TranspileOptions;
  generationOptions: SourceGenerationOptions;
  emissionCache?: EmissionCache;

  outputFilesByPath = {} as Record<string, HsFile>;
  nonTranspiledFilesByPath = {} as Record<string, HsFile>;
  private currentBundleSize = 0;
  private currentBundleLines = 0;
  private currentBundleIndex = 0;
  currentBundleName: string;
  currentBundlePath: string;
  currentBundleFile: HsFile;

  constructor(public config: FinalizedHsConfig) {
    this.transpileOptions = config.transpileOptions;
    this.generationOptions = config.sourceGenerationOptions;
  }

  // Heuristic function to predict file size after transpiling
  getPredictedFileSizeAfterTranspilingFile(file: HsFile): { size: number, lines: number } {
    const originalSize = file.fileContents.length; // Original size in bytes
    const predictedSize = (originalSize * 1.5) / 1024; // Convert to KB (1 KB = 1024 bytes)
    const predictedLines = file.fileContents.split('\n').length * 1.5; // Predicted line count

    return { size: predictedSize, lines: predictedLines };
  }

  start() {
    console.info('Starting Source Generation');
    this.emissionCache = undefined;
    this.outputFilesByPath = {};
    this.nonTranspiledFilesByPath = {};
    clearSourceMaps();

    if (this.generationOptions.sourceMode === 'bundle') {
      this.currentBundleIndex = -1;
      this.createNewBundle();
    }
  }

  finish() {
    console.info('Finishing Source Generation');
    if (this.generationOptions.sourceMode === 'bundle') {
      this.finishCurrentBundle();
    }
    this.executePlatformSpecificFinish();

    // Inspect final output, including cached bundles. Keep the bridge byte-identical
    // for projects that never emit these helpers.
    const core = Object.values(this.nonTranspiledFilesByPath).find(file =>
      file.isVirtual && file.destinationPkgPath === 'hs_bridge_core.brs');
    if (core) {
      const output = Object.values(this.outputFilesByPath);
      core._fileContents = core.fileContents.replace(
        /^function (hs_or_zero|hs_equalBooleanLiteral|hs_equalOptionalString|hs_jsString|hs_toStringNumeric|hs_toStringText)\([\s\S]*?^end function\r?\n\r?\n/gm,
        (body, name) => output.some(file => file.transpiledCode.includes(name + '(')) ? body : ''
      );
      core.transpiledCode = core._fileContents;
    }
  }

  transpile(file: HsFile) {
    if (file.isEmptyModule) {
      console.debug(`⏭️  Skipping empty module: ${file.srcPath}`);
      return;
    }
    if (file.isExcludedFromPlatform) {
      console.debug(`⏭️  Skipping excluded file: ${file.srcPath}`);
      return;
    }
    if (file.isNotWriting) {
      console.debug(`⏭️  Skipping non-writing file: ${file.srcPath}`);
      return;
    }
    console.debug(`⚙️  Transpiling ${file.srcPath}`);
    addProcessedFile(file);
    // Check if bundling is enabled
    if (this.generationOptions.sourceMode === 'bundle' && !this.hasCustomDestination(file)) {
      this.transpileBundleFile(file);
    } else {
      this.transpileFile(file);
    }
  }

  private hasCustomDestination(file: HsFile): boolean {
    const defaultDestination = replaceExtension(file.srcPath, '.ts', file.destinationExtension);
    return path.normalize(file.destinationPkgPath) !== path.normalize(defaultDestination);
  }

  private shouldWriteOriginalSource(file: HsFile): boolean {
    // Hosanna's embedded bridge/reflection/data files are virtual and retain
    // absolute paths into the compiler checkout. HsFile.writeSource resolves
    // absolute paths outside sourceOutputFolder, so these generated runtime
    // inputs must never participate in application source preservation.
    return !(file.isVirtual && path.isAbsolute(file.srcPath));
  }
  addNonTranspiledFile(file: HsFile) {
    this.nonTranspiledFilesByPath[file.srcPath] = file;
    addRawFile(file);
  }

  transpileBundleFile(file: HsFile) {
    file.transpile(this.transpileOptions, this.transpileOptions.generateIndividualSourceWhenBundling, 'bundle');
    this.addFileToBundle(file);
  }

  transpileFile(file: HsFile) {
    file.transpile(this.transpileOptions, true);
    this.outputFilesByPath[file.srcPath] = file;
    addSourceMap(file.destinationPkgPath, file.rawSourceMap);
  }

  // Add file to a bundle, checking size/line limits
  private addFileToBundle(file: HsFile) {
    const { size, lines } = this.getPredictedFileSizeAfterTranspilingFile(file);

    // If adding this file exceeds max limits, start a new bundle
    if (this.currentBundleSize + size > this.generationOptions.maxKb ||
      this.currentBundleLines + lines > this.generationOptions.maxLines) {
      console.info(`Bundle ${this.currentBundleName} is full. Starting new bundle`);
      this.finishCurrentBundle();
      this.createNewBundle();
    }

    // Track the file in the current bundle
    this.currentBundleFile.addSubFile(file);

    // Update current bundle size and line count
    this.currentBundleSize += size;
    this.currentBundleLines += lines;
  }

  // Create a new bundle
  private createNewBundle() {
    this.currentBundleIndex += 1;
    this.resetBundleFile();
    this.currentBundleName = this.generationOptions.bundleFileTemplate.replace('${index}', String(this.currentBundleIndex));
    this.currentBundlePath = path.join(this.generationOptions.bundlePath, this.currentBundleName);
    //create a new HsFile for the bundle
    this.currentBundleFile = new HsFile(this.currentBundlePath, '');
    this.currentBundleFile.setOutPath(path.resolve(this.config.outDir, this.currentBundlePath));
    this.outputFilesByPath[this.currentBundlePath] = this.currentBundleFile;

  }

  private finishCurrentBundle() {
    if (this.currentBundleFile) {
      if (this.currentBundleFile.subFiles.length === 0) {
        delete this.outputFilesByPath[this.currentBundlePath];
        this.resetBundleFile();
        return;
      }
      const bundle = this.currentBundleFile;
      if (!this.emissionCache?.restoreBundle(bundle) && !writeBundle(bundle)) {
        const result = bundle.sourceNode.toStringWithSourceMap();
        bundle.transpiledCode = result.code;
        bundle.sourceMap = result.map;
        bundle.bundleMap = result.map.toJSON();
      }
      addSourceMap(this.currentBundlePath, bundle.bundleMap);

      this.resetBundleFile();
    }
  }

  private resetBundleFile() {
    //reset the current bundle
    this.currentBundleSize = 0;
    this.currentBundleLines = 0;
    this.currentBundleName = '';
    this.currentBundlePath = '';
    this.currentBundleFile = undefined;
  }

  async writeFiles(beforeWrite?: (file: string) => void) {
    console.info('--------------------');
    console.info('Writing files to disk');
    console.info('--------------------');

    if (!this.config.isWritingFiles) {
      console.warn('File Writing is disabled for this build');
      return;
    }

    console.info('Output path is', this.config.outDir);
    console.info('Generated Source path is', this.config.sourceOutputFolder);
    for (const filePath of Object.keys(this.outputFilesByPath)) {
      const file = this.outputFilesByPath[filePath];
      if (file.isExcludedFromPlatform) {
        console.info(`Not writing excluded file: ${filePath}`);
        continue;
      }
      if (file.isNotWriting) {
        console.info(`Not writing parse-only file: ${filePath}`);
        continue;
      }
      beforeWrite?.(file.outPath);
      if (this.config.sourceMap && file.isTextFile) beforeWrite?.(file.sourceMapPath);
      await file.writeTranspiledCode(
        this.config.outDir,
        this.config.sourceMap,
        this.config.rootDir,
        this.config.cwd,
        this.config.emitFullPaths
      );

      if (this.config.isWritingSourceFiles && this.shouldWriteOriginalSource(file)) {
        await file.writeSource(this.config.sourceOutputFolder, beforeWrite);
      }
    }
    await this.writeNonTranspiledFiles(beforeWrite);
  }

  async writeNonTranspiledFiles(beforeWrite?: (file: string) => void) {
    console.info('Writing non-transpiled files to disk');
    for (const filePath of Object.keys(this.nonTranspiledFilesByPath)) {
      const file = this.nonTranspiledFilesByPath[filePath];
      file.transpiledCode = file.fileContents;
      beforeWrite?.(file.outPath);
      await file.writeTranspiledCode(
        this.config.outDir,
        null,
        this.config.rootDir,
        this.config.cwd,
        this.config.emitFullPaths
      );

      if (this.config.isWritingSourceFiles && this.shouldWriteOriginalSource(file)) {
        await file.writeSource(this.config.sourceOutputFolder, beforeWrite);
      }
    }
  }

  executePlatformSpecificFinish() {
    if (this.generationOptions.platform === HsPlatform.Roku) {
      executeRokuPlatformFinish(this);
    }
  }
}
