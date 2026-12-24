import fastGlob from 'fast-glob';
import {
  rmSync,
  readdirSync,
  existsSync,
  statSync,
  lstatSync,
  readFileSync,
} from 'fs';
import * as fsExtra from 'fs-extra';
import * as path from 'path';
import { HsFile, HsTestFile } from './HsFile.js';
import { FinalizedHsConfig, HsConfig } from './HsConfig.js';
import { BabelProgram } from './babel/BabelProgram.js';
import { HsDiagnostic, IProgram } from './interfaces.js';
import { DiagnosticSeverity, filterDiagnosticsForDisplay, printDiagnostics } from './diagnosticUtils.js';
import { TSProgram, TypeScriptValidationError } from './typescript/TSProgram.js';
import { ClassManager } from './babel/ClassManager.js';
import { TranspileState } from './babel/TranspileState.js';
import { ModuleManager } from './babel/ModuleManager.js';
import { FunctionManager } from './babel/FunctionManager.js';
import { SourceGenerator } from './SourceGenerator.js';
import { createRange, filterPathsWithConfiguredExcludes, getExcludedFilePaths, replaceExtension } from './utils.js';
import { DiagnosticMessages } from './DiagnosticMessages.js';
import { BuildStep, startBuildStep, endBuildStep, printTimeReport, getOverallBuildDurationMs, wasTimeoutExceeded, cleanupTimerState } from './timer-utils.js';
import { generateEmbeddedBrsFileForTests } from './test-utils.js';
import { clearEnumMap } from './babel/enumMap.js';
import { clearTypeCaches } from './TypeUtils.js';
import { clearVirtualFiles } from './typescript/im-memory-compiler-host.js';
import { ModuleCache } from './module-cache.js';
import { type BuildOutputs, sourceGlobIgnores } from './build-outputs.js';
import { ModuleCacheInfo, invalidateBuild, computeBuildHash, getCachedBuildHash, readBuildCache, getTranspilerBuildIdentity, saveBuildHash } from './build-cache.js';
import { generateNodeLibraryWrappers } from './node-library/NodeLibraryGenerator.js';
import { validateCoreRuntimeClasses } from './CoreCompletenessCheck.js';
import { copyConfiguredStaticFiles } from './static-file-utils.js';
import { normalizeDiagnosticCode } from './diagnostic-code-utils.js';
import { sanitizeDisplayPath } from './diagnostic-path.js';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getEmbeddedBrsFile } = require('./embedded-brs-files-map.js');
//import { __dirname } from './dirname.js';

type ResolvedConfigFileEntry = {
  filePath: string;
  destinationPkgPath?: string;
  isExplicitInput?: boolean;
};

const ASYNC_RUNTIME_START_MARKER = "' __HS_ASYNC_RUNTIME_START__";
const ASYNC_RUNTIME_END_MARKER = "' __HS_ASYNC_RUNTIME_END__";

/** Remove the feature-only runtime from flag-off production builds. */
export function stripAsyncRuntimeFromBridgeCore(contents: string): string {
  const start = contents.indexOf(ASYNC_RUNTIME_START_MARKER);
  const endMarkerStart = contents.indexOf(ASYNC_RUNTIME_END_MARKER);
  if (start < 0 && endMarkerStart < 0) {
    return contents;
  }
  if (start < 0 || endMarkerStart < start) {
    throw new Error('hs_bridge_core async runtime markers are incomplete or out of order');
  }
  let end = endMarkerStart + ASYNC_RUNTIME_END_MARKER.length;
  const trailingBlankLines = contents.slice(end).match(/^(?:\r?\n){1,2}/)?.[0];
  if (trailingBlankLines) {
    end += trailingBlankLines.length;
  }
  return contents.slice(0, start) + contents.slice(end);
}

export function isLocalCompilerTranspilerVersion(version: string) {
  return version.includes('-');
}

export class Program implements IProgram {
  parser!: BabelProgram;
  config!: FinalizedHsConfig;
  classUtil = new ClassManager(this);
  sourceGenerator!: SourceGenerator;
  projectFile = new HsFile('__project');
  throwErroWhenErrorDetected = false;

  public files = {} as Record<string, HsFile>;
  currentLine: number = 0;
  currentColumn: number = 0;
  tsProgram: TSProgram;
  moduleManager!: ModuleManager;
  functionManager = new FunctionManager();
  originalLogFunctions: {
    log: { (...data: any[]): void; (message?: any, ...optionalParams: any[]): void };
    debug: { (...data: any[]): void; (message?: any, ...optionalParams: any[]): void };
    warn: { (...data: any[]): void; (message?: any, ...optionalParams: any[]): void };
    error: { (...data: any[]): void; (message?: any, ...optionalParams: any[]): void };
  };

  reflectionFile: HsFile;
  bridgeDataFile: HsFile;
  excludedFilePaths: Set<string>;
  private pendingBuildHash: string | undefined;
  private outputs?: BuildOutputs;
  private previousModules?: ModuleCacheInfo;
  private moduleCache?: ModuleCache;

  getFiles(): HsFile[] {
    return Object.values(this.files);
  }

  constructor(config: FinalizedHsConfig) {
    this.config = config;
    this.excludedFilePaths = getExcludedFilePaths(config);
    this.moduleManager = new ModuleManager(this);

    //need to ignore HS2307 from typescript validations
    this.parser = new BabelProgram(config, this);
    this.tsProgram = new TSProgram(config, this);
    this.sourceGenerator = new SourceGenerator(config);
  }

  async run({ skipUnchanged = true } = {}) {
    this.configureLogger(this.config);

    try {
      // Hosanna version check: only for non-virtual builds, and only if hosanna.json exists in source root (cwd)
      try {
        if (!this.config.isVirtualBuild) {
          const projectRoot = this.config.cwd || process.cwd();
          const hosannaPath = path.resolve(projectRoot, 'hosanna.json');
          if (existsSync(hosannaPath)) {
            const json = JSON.parse(readFileSync(hosannaPath, 'utf-8')) as any;
            const required = json?.['transpiler-version'];
            const actual = getTranspilerBuildIdentity().version;
            if (required && actual !== 'unknown' && required !== actual) {
              if (!this.config.ignoreVersionMismatch) {
                if (isLocalCompilerTranspilerVersion(actual)) {
                  const diagnostic = {
                    ...DiagnosticMessages.hosannaTranspilerVersionMismatchNextWarning(required, actual),
                    range: createRange(0, 0, 0, 0),
                    file: this.projectFile
                  } as any;
                  printDiagnostics([diagnostic], this.config, this);
                } else {
                  this.projectFile.addDiagnostic({
                    ...DiagnosticMessages.hosannaTranspilerVersionMismatch(required, actual),
                    range: createRange(0, 0, 0, 0)
                  } as any);
                  printDiagnostics(this.getDiagnostics(), this.config, this);
                  throw new Error('Hosanna transpiler version mismatch');
                }
              }
              // Skip version check if ignoreVersionMismatch is set
            }
          }
        }
      } catch (error) {
        // Only ignore JSON parse errors (SyntaxError from JSON.parse)
        // Re-throw version mismatch errors and other non-parse errors
        if (error instanceof SyntaxError || (error instanceof Error && error.message.includes('JSON'))) {
          // Ignore parse errors
        } else {
          throw error;
        }
      }

      if (!this.config.isVirtualBuild) {
        this.pendingBuildHash = computeBuildHash(this.config);
        const cache = readBuildCache(this.config.outDir, this.config.cwd);
        if (!this.config.forceRebuild && skipUnchanged && getCachedBuildHash(this.config.outDir, cache) === this.pendingBuildHash) {
          console.info('✅ Build cache hit - no changes detected, skipping build');
          return; // Early exit - build is still good!
        }
        this.tsProgram.buildInfo = this.config.forceRebuild ? undefined : cache?.typeScript;
        this.previousModules = this.config.forceRebuild ? undefined : cache?.modules;
        this.outputs = invalidateBuild(this.config.outDir, this.config.cwd,
          this.config.isWritingSourceFiles ? this.config.sourceOutputFolder : undefined, cache);
      }

      if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
        console.debug(`Cleaning outdir ${this.config.outDir}`);
      }
      if (this.config.isVirtualBuild) rmSync(this.config.outDir, { recursive: true, force: true });
      fsExtra.ensureDirSync(this.config.outDir);

      // Time parsing separately from code generation.
      startBuildStep(BuildStep.Parsing);
      this.parseFiles();
      endBuildStep(BuildStep.Parsing);
      await this.execute();
    } catch (error) {
      this.outputs?.rollback();
      throw error;
    } finally {
      this.outputs = undefined;
      // Always restore logger, even on early returns or exceptions
      this.restoreLogger();
    }
  }

  restoreLogger() {
    if (!this.originalLogFunctions) {
      return;
    }
    console.info = this.originalLogFunctions.log;
    console.debug = this.originalLogFunctions.debug;
    console.warn = this.originalLogFunctions.warn;
    console.error = this.originalLogFunctions.error;
  }

  configureLogger(options: HsConfig) {
    this.originalLogFunctions = {
      log: console.info,
      debug: console.debug,
      warn: console.warn,
      error: console.error,
    };
    //check if options.logLevel is a number
    let logLevel = 0;
    if (typeof options.logLevel === 'number') {
      //if it is, make sure it's within the bounds of the log levels
      if (options.logLevel < 0 || options.logLevel > 6) {
        throw new Error(`logLevel must be between 0 and 6`);
      }
      logLevel = options.logLevel;
    } else {
      logLevel = this.getLogLevelNumber(options.logLevel || 'log');
    }

    //replace the console.info with a no-op, if the options are lower than the level
    if (logLevel < 4) {
      console.debug = () => { };
    }
    if (logLevel < 3) {
      console.info = () => { };
    }

    if (logLevel < 2) {
      console.warn = () => { };
    }

    if (logLevel < 1) {
      console.error = () => { };
    }
  }

  getLogLevelNumber(level: string) {
    //  logLevel?: LogLevel | 'error' | 'warn' | 'log' | 'info' | 'debug' | 'trace' | 'off';
    return ['error', 'warn', 'log', 'info', 'debug', 'trace', 'off'].indexOf(level);
  }

  protected verifyTranspiledFiles() {
    const diagnostics = this.getDiagnostics();
    if (diagnostics.length === 0) {
      return;
    }
    printDiagnostics(diagnostics, this.config, this);
    const hasErrors = filterDiagnosticsForDisplay(diagnostics, this.config)
      .some((diagnostic) => diagnostic.severity === DiagnosticSeverity.Error);
    if (hasErrors) {
      throw new Error('Encountered errors transpiling files');
    }
  }

  protected verifyParsedFiles() {
    const parsingDiagnostics = this.getDiagnostics();
    if (parsingDiagnostics.length > 0) {
      console.error('Encountered errors parsing files');
      printDiagnostics(parsingDiagnostics, this.config, this);
      // process.exit(1);
      throw new Error('Encountered errors parsing files');
    }
  }

  protected async execute() {
    let error: any;

    try {
      startBuildStep(BuildStep.All);

      // TEMPORARILY DISABLED: Start periodic timeout checking if configured
      // const timeoutMaxSeconds = this.config.maxSecondsBeforeTimeout;
      // console.info(`🔍 Timeout config: maxSeconds=${timeoutMaxSeconds}, refreshRate=${this.config.timeoutRefreshRateMs}ms`);
      // if (typeof timeoutMaxSeconds === 'number' && timeoutMaxSeconds > 0) {
      //   console.info(`⏰ Starting timeout checking: max=${timeoutMaxSeconds}s, refresh=${this.config.timeoutRefreshRateMs}ms`);
      //   startTimeoutChecking(timeoutMaxSeconds, () => {
      //     // This callback is no longer used - timeout is checked via flag
      //   }, this.config.timeoutRefreshRateMs);
      // } else {
      //   console.info(`⏰ No timeout checking configured (maxSeconds: ${timeoutMaxSeconds})`);
      // }

      // BuildStep.Parsing is timed around parseFiles() in run(); this only
      // verifies the already-parsed result
      this.verifyParsedFiles();

      startBuildStep(BuildStep.LoadingTSProgram);
      await this.loadTSProgram();
      endBuildStep(BuildStep.LoadingTSProgram);

      startBuildStep(BuildStep.StartingSourceGenerator);
      this.sourceGenerator.start();
      endBuildStep(BuildStep.StartingSourceGenerator);

      startBuildStep(BuildStep.AddNonCodeFilesToBuild);
      this.addNonCodeFilesToBuild();
      endBuildStep(BuildStep.AddNonCodeFilesToBuild);

      startBuildStep(BuildStep.Transpiling);
      this.transpile();
      endBuildStep(BuildStep.Transpiling);

      // Transpile-phase diagnostics (unsupported patterns detected during
      // emission, e.g. HS-1023 closure-variable writes) were pushed onto files
      // but never collected here — error-severity issues sailed through with
      // 'Build succeeded' and shipped broken BRS to the device. Gate on them
      // before any output is written, exactly like the parse phase does.
      this.verifyTranspiledFiles();

      startBuildStep(BuildStep.UpdatingGeneratedFiles);
      this.updateGeneratedFiles();
      endBuildStep(BuildStep.UpdatingGeneratedFiles);

      startBuildStep(BuildStep.FinishingSourceGeneration);
      this.sourceGenerator.finish();
      endBuildStep(BuildStep.FinishingSourceGeneration);

      startBuildStep(BuildStep.WritingFilesToDisk);
      await this.sourceGenerator.writeFiles(this.outputs?.beforeWrite);
      endBuildStep(BuildStep.WritingFilesToDisk);

      startBuildStep(BuildStep.CopyingStaticFiles);
      await this.writeStaticFiles();
      endBuildStep(BuildStep.CopyingStaticFiles);

      endBuildStep(BuildStep.All);

      // Save build hash after successful build (skip for virtual builds)
      if (!this.config.isVirtualBuild) {
        const finalHash = this.pendingBuildHash ?? computeBuildHash(this.config);
        this.outputs?.beforeWrite(path.join(this.config.outDir, '.hosanna-build-cache'));
        saveBuildHash(this.config.outDir, finalHash, this.tsProgram.buildInfo,
          this.tsProgram.getImplicitInputs(), this.moduleCache?.save(), this.outputs?.snapshot());
      }

      console.info();
      printTimeReport();

      console.info(`Finished transpiling. Output files are in ${this.config.outDir}`);
    } catch (e) {
      if (this.throwErroWhenErrorDetected) {
        throw e;
      }
      error = e;
    } finally {
      // Check timeout via flag (set by interval) and final duration check
      const maxSeconds = this.config.maxSecondsBeforeTimeout;
      if (typeof maxSeconds === 'number' && maxSeconds > 0) {
        // First check if timeout was exceeded during the build
        const timeoutCheck = wasTimeoutExceeded();
        if (timeoutCheck.exceeded) {
          console.info(`⏰ Timeout exceeded during build: ${timeoutCheck.actualSeconds.toFixed(3)}s > ${timeoutCheck.maxSeconds}s`);
          this.projectFile.addDiagnostic({
            ...DiagnosticMessages.buildTimeoutExceeded(timeoutCheck.maxSeconds, timeoutCheck.actualSeconds),
            range: createRange(0, 0, 0, 0)
          } as any);

          // Only throw timeout errors for real builds, not test runs
          // This allows tests to collect diagnostics even when they timeout
          if (!this.config.isVirtualBuild) {
            // eslint-disable-next-line no-unsafe-finally
            throw new Error(`Build exceeded maxSecondsBeforeTimeout (${timeoutCheck.maxSeconds}s)`);
          }
        }

        // Also check final duration as backup
        const durationMs = getOverallBuildDurationMs();
        if (typeof durationMs === 'number') {
          const actualSeconds = durationMs / 1000;
          console.info(`⏰ Final timeout check: ${actualSeconds.toFixed(3)}s vs ${maxSeconds}s limit`);
          if (actualSeconds > maxSeconds) {
            console.info(`⏰ Timeout exceeded at build completion: ${actualSeconds.toFixed(3)}s > ${maxSeconds}s`);
            this.projectFile.addDiagnostic({
              ...DiagnosticMessages.buildTimeoutExceeded(maxSeconds, actualSeconds),
              range: createRange(0, 0, 0, 0)
            } as any);

            // Only throw timeout errors for real builds, not test runs
            // This allows tests to collect diagnostics even when they timeout
            if (!this.config.isVirtualBuild) {
              // eslint-disable-next-line no-unsafe-finally
              throw new Error(`Build exceeded maxSecondsBeforeTimeout (${maxSeconds}s)`);
            }
          }
        }
      }

      // Stop timeout checking and clean up resources (only if timeout checking was actually started)
      // Since timeout checking is disabled for tests, we don't need to call stopTimeoutChecking()
      // This prevents interference with the diagnostic collection system

      this.restoreLogger();

      const diagnostics = this.getDiagnostics();
      if (diagnostics.length > 0) {
        console.info('');
        console.info('--------------------------------------------------------------------');
        console.info('These diagnostics occurred during parsing:');
        console.info('--------------------------------------------------------------------');
        console.info('');
        // When running tests, allow ignoring certain diagnostic codes via config.ignoreErrorCodes
        const ignoreSet = new Set((this.config.ignoreErrorCodes ?? []).map(c => c.toString()));
        const filtered = diagnostics.filter(d => !ignoreSet.has(d.code?.toString?.() ?? ''));
        printDiagnostics(filtered, this.config, this);
      }
    }

    if (error) {
      this.outputs?.rollback();
      console.error(`Parsing failed with unhandled error: ${error.message}`);
      console.trace(error);
    }
  }

  writeStaticFiles() {
    copyConfiguredStaticFiles(this.config, (src, dest) => {
      console.info(`Copying static file from ${src} to ${dest}`);
    }, this.outputs?.beforeWrite);
  }

  updateGeneratedFiles() {
    console.info('Updating generated files');

    this.reflectionFile._fileContents = this.moduleManager.getReflectionFileContents();
    this.reflectionFile.transpiledCode = this.reflectionFile._fileContents;

    console.info('Generated reflection file contents: ');
    // console.info(this.reflectionFile._fileContents);

    // Always generate bridge data (rootProjectPath + sourcePath for stack trace mapping).
    // Previously gated by generateBuildData, but empty hs_bridge_data.brs breaks stack traces.
    // Code libraries must not define the global hs_getBuildData — the host
    // app provides it; emit a comment stub instead.
    this.bridgeDataFile._fileContents = this.config.libraryMode === 'code'
      ? "' code library: hs_getBuildData is provided by the host app\n"
      : this.moduleManager.getBridgeDataFileContents();
    this.bridgeDataFile.transpiledCode = this.bridgeDataFile._fileContents;

    generateNodeLibraryWrappers(this);
    validateCoreRuntimeClasses(this);
  }

  private getXmlFiles(directory: string): string[] {
    const xmlFiles: string[] = [];
    try {
      const entries = readdirSync(directory, { withFileTypes: true });

      for (const entry of entries) {
        // node_modules paths are unconditionally filtered out downstream, and
        // .git never contains source xml - skip them to avoid walking huge trees
        if (entry.name === 'node_modules' || entry.name === '.git') {
          continue;
        }
        const fullPath = path.join(directory, entry.name);
        if (fullPath === this.config.outDir) continue;
        // resolve symlinks with stat (follows links), everything else is free
        const isDirectory = entry.isSymbolicLink() ? statSync(fullPath).isDirectory() : entry.isDirectory();
        if (isDirectory) {
          xmlFiles.push(...this.getXmlFiles(fullPath));
        } else if (entry.name.endsWith('.xml')) {
          xmlFiles.push(fullPath);
        }
      }
    } catch (e) {
      console.error(`Could not read directory XML files from: ${directory}, error: ${e}`);
    }

    return xmlFiles;
  }

  private addReflectionFile() {
    const reflectionSourcePath = getRealPath('hs_bridge_reflection.brs');
    console.info('loading reflection file from', reflectionSourcePath);
    this.reflectionFile = new HsFile(reflectionSourcePath);

    // code libraries emit a push-registration init function instead of the
    // global hs_getReflectionData — name the file after the library
    const reflectionOutName = this.config.libraryMode === 'code' && this.config.libraryName
      ? `${this.config.libraryName.replace(/[^a-zA-Z0-9_]/g, '_')}_lib_init.brs`
      : 'hs_bridge_reflection.brs';
    this.reflectionFile.setOutPath(path.resolve(this.config.outDir, reflectionOutName));
    this.reflectionFile.isTextFile = true;
    this.reflectionFile.isExcludedFromPlatform = false;
    this.reflectionFile.needsTranpsile = false;
    this.reflectionFile.isVirtual = true;
    this.reflectionFile.resolvedSourcePath = reflectionSourcePath;
    this.reflectionFile.setDestinationPkgPath(reflectionOutName);

    // Set the embedded content (not for virtual builds, as they generate content dynamically)
    if (!this.config.isVirtualBuild) {
      this.reflectionFile._fileContents = getEmbeddedBrsFile('hs_bridge_reflection.brs');
      this.reflectionFile.transpiledCode = this.reflectionFile._fileContents;
    } else {
      this.reflectionFile._fileContents = '';
      this.reflectionFile.transpiledCode = '';
    }

    this.files[reflectionSourcePath] = this.reflectionFile;
  }

  private addHsBridgeCoreFile() {
    const bridgeSourcePath = getRealPath('hs_bridge_core.brs');
    console.info('loading hs_bridge_core file from', bridgeSourcePath);
    const file = new HsFile(bridgeSourcePath);
    file.setOutPath(path.resolve(this.config.outDir, 'hs_bridge_core.brs'));

    file.isTextFile = true;
    file.isExcludedFromPlatform = true;
    file.needsTranpsile = false;
    file.isVirtual = true;
    file.resolvedSourcePath = bridgeSourcePath;
    file.setDestinationPkgPath('hs_bridge_core.brs');

    // Set the embedded content (fallback to disk if empty)
    let embedded = getEmbeddedBrsFile('hs_bridge_core.brs');
    if (!embedded || embedded.length === 0) {
      try {
        // Lazy read from disk to prevent empty runtime core
        embedded = readFileSync(bridgeSourcePath, 'utf8');
        console.warn('Embedded hs_bridge_core.brs was empty; loaded from disk instead');
      } catch (e) {
        console.error('Failed to load hs_bridge_core.brs from disk; runtime core may be empty', e);
        embedded = '';
      }
    }
    if (this.config.transpileOptions?.enableAsyncAwait !== true && this.config.transpileOptions?.deferPromiseCallbacks !== true) {
      embedded = stripAsyncRuntimeFromBridgeCore(embedded);
    }
    file._fileContents = embedded;
    file.transpiledCode = embedded;

    this.files[bridgeSourcePath] = file;
  }

  private addHsBridgeDataFile() {
    const bridgeDataPath = getRealPath('hs_bridge_data.brs');
    console.info('Loading hs_bridge_data from', bridgeDataPath);
    this.bridgeDataFile = new HsFile(bridgeDataPath);

    this.bridgeDataFile.setOutPath(path.resolve(this.config.outDir, 'hs_bridge_data.brs'));
    this.bridgeDataFile.setDestinationPkgPath('hs_bridge_data.brs');
    this.bridgeDataFile.isTextFile = true;
    this.bridgeDataFile.needsTranpsile = false;
    this.bridgeDataFile.isExcludedFromPlatform = false;
    this.bridgeDataFile.isVirtual = true;
    this.bridgeDataFile.resolvedSourcePath = bridgeDataPath;

    // Set the embedded content
    this.bridgeDataFile._fileContents = getEmbeddedBrsFile('hs_bridge_data.brs');
    this.bridgeDataFile.transpiledCode = this.bridgeDataFile._fileContents;

    this.files[bridgeDataPath] = this.bridgeDataFile;
  }

  private getNonCodeSourceRoot(rootDir: string): string {
    const resolvedRootDir = path.resolve(rootDir);
    const sourceRoot = path.join(resolvedRootDir, 'src');
    if (path.basename(resolvedRootDir) !== 'src' && existsSync(sourceRoot) && statSync(sourceRoot).isDirectory()) {
      return sourceRoot;
    }
    return resolvedRootDir;
  }

  addNonCodeFilesToBuild() {
    const configuredRootDir = this.tsProgram.tsProgram.getCompilerOptions().rootDir || this.config.rootDir;
    const rootDir = path.isAbsolute(configuredRootDir)
      ? configuredRootDir
      : path.resolve(this.config.cwd || this.config.rootDir, configuredRootDir);
    const sourceRoot = this.getNonCodeSourceRoot(rootDir);
    const xmlFiles = filterPathsWithConfiguredExcludes(this.getXmlFiles(sourceRoot), this.config, ['.xml']);

    for (const xmlFile of xmlFiles) {
      const relativePath = path.relative(sourceRoot, xmlFile);
      if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        continue;
      }
      const file = new HsFile(relativePath);

      file.setOutPath(path.resolve(this.config.outDir, relativePath));
      file.isTextFile = true;
      file.isExcludedFromPlatform = true;
      file.needsTranpsile = false;
      file.resolvedSourcePath = xmlFile;
      this.files[xmlFile] = file;
    }

    this.addHsBridgeCoreFile();
    this.addReflectionFile();
    this.addHsBridgeDataFile();
  }

  private async loadTSProgram() {
    if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
      console.debug('loading TS Program');
    }

    try {
      await this.tsProgram.load();
    } catch (e: any) {
      const errorMessage = e?.message || 'Unknown error';
      console.error(`Program failed Typescript validation ${errorMessage}`);
      if (!(e instanceof TypeScriptValidationError) || e.diagnosticCount === 0) {
        this.projectFile.addDiagnostic({
          ...DiagnosticMessages.genericParserMessage(
            `The Typescript project failed validation. Details: ${errorMessage}`
          ),
          range: createRange(0, 0, 0, 0),
        });
      }
    } finally {
      const diagnostics = this.getDiagnostics();
      if (diagnostics.length > 0) {
        printDiagnostics(diagnostics, this.config, this);
        // eslint-disable-next-line no-unsafe-finally
        throw new Error('TS Program failed validation');
      }
    }
    if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
      console.debug('TS Program loaded');
    }
  }

  private getProjectConfigDisplayName(): string {
    if (this.config.project) {
      return sanitizeDisplayPath(this.config.project, this.config.cwd, this.config.emitFullPaths);
    }
    return 'hsconfig.json';
  }

  private getTsConfigDisplayName(): string {
    if (this.config.tsConfig) {
      return sanitizeDisplayPath(this.config.tsConfig, this.config.cwd, this.config.emitFullPaths);
    }
    return 'default tsconfig';
  }

  /**
* Determine if the specified file is loaded in this program right now.
* @param filePath the absolute or relative path to the file
file: HsFile, state: anynormalizePath should the provided path be normalized before use
*/
  public hasFile(filePath: string, normalizePath = true) {
    return !!this.getFile(filePath, normalizePath);
  }

  public getFile(filePath: string, returnProjectFileIfUnknown = false): HsFile | undefined {
    let file;
    if (typeof filePath === 'string') {
      file = this.files[filePath];
      if (!file) {
        file = this.files[path.resolve(this.config.rootDir, filePath)];
      }
    }
    return file ? file : returnProjectFileIfUnknown ? this.projectFile : undefined;
  }

  public isFileExcluded(filePath: string): boolean {
    let absolutePath: string;
    const file = this.files[filePath];

    if (file && file.resolvedSourcePath) {
      absolutePath = file.resolvedSourcePath;
    } else {
      absolutePath = path.isAbsolute(filePath) ? filePath : path.resolve(this.config.rootDir, filePath);
    }

    return this.excludedFilePaths.has(absolutePath);
  }

  protected parseFiles() {
    if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
      console.debug('loading ASTs for files...');
    }

    const fileEntries = this.getFilePathsFromFiles(this.config.files);

    const rootPath = this.config.rootDir + path.sep;
    for (const fileEntry of fileEntries) {
      const filePath = fileEntry.filePath;
      //get text for file from fs
      //check file is not a folder
      if (!lstatSync(filePath).isDirectory()) {
        const relativePath = filePath.replace(rootPath, '');
        const wasExplicitInput = this.files[filePath]?.isExplicitInput === true;
        const file = new HsFile(relativePath);
        file.isExplicitInput = wasExplicitInput || fileEntry.isExplicitInput === true;
        file.globalFile = this.projectFile;
        if (fileEntry.destinationPkgPath) {
          file.setDestinationPkgPath(replaceExtension(fileEntry.destinationPkgPath, '.ts', file.destinationExtension));
        }
        // file.outPath = replaceExtension(path.resolve(this.config.outDir, file.srcPath), '.ts', file.destinationExtension);
        const destinationOutPath = path.resolve(this.config.outDir, file.destinationPkgPath || file.srcPath);
        file.setOutPath(
          path.extname(destinationOutPath) === '.ts'
            ? replaceExtension(destinationOutPath, '.ts', file.destinationExtension)
            : destinationOutPath
        );
        file.destinationExtension = file.destinationExtension.replace('.ts', file.destinationExtension);
        file.resolvedSourcePath = path.join(this.config.rootDir, file.srcPath);
        this.files[filePath] = file;
        this.parser.parse(file);
      } else {
        if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
          console.debug('skipping folder ' + filePath);
        }
      }
    }
  }

  private getFilePathsFromFiles(
    files: (string | HsTestFile | { src: string | string[]; dest?: string })[]
  ): ResolvedConfigFileEntry[] {
    const globconfig: fastGlob.Options = {
      cwd: this.config.rootDir,
      absolute: true,
      ignore: sourceGlobIgnores(this.config),
      onlyFiles: true,
    };

    const fileEntries = files
      .map((fp) => {
        if (typeof fp === 'string') {
          return this.resolveConfigFileEntry(fp, undefined, globconfig);
        } else if (fp && 'src' in fp) {
          const srcPatterns = Array.isArray(fp.src) ? fp.src : [fp.src];
          return srcPatterns
            .map((srcPattern) => this.resolveConfigFileEntry(srcPattern, fp.dest, globconfig))
            .flat();
        } else {
          console.error('Invalid file entry detected:', fp);
          throw new Error('Invalid file entry in getFilePathsFromFiles');
        }
      })
      .flat();

    const includedPaths = new Set(
      filterPathsWithConfiguredExcludes(
        fileEntries.map((fileEntry) => fileEntry.filePath),
        this.config,
        ['.ts']
      )
    );
    const returnEntries = fileEntries.filter((fileEntry) => includedPaths.has(fileEntry.filePath));

    // Check if no files were found
    if (!returnEntries.length) {
      console.error('No files found to parse');
      throw new Error('No files found to parse');
      // process.exit(1);
    }
    return returnEntries;
  }

  private resolveConfigFileEntry(
    srcPattern: string,
    destinationDirectory: string | undefined,
    globconfig: fastGlob.Options
  ): ResolvedConfigFileEntry[] {
    const filePaths = fastGlob.globSync(srcPattern, globconfig);
    const isExplicitInput = !fastGlob.isDynamicPattern(srcPattern);

    return filePaths.map((filePath) => ({
      filePath,
      destinationPkgPath: destinationDirectory
        ? this.getDestinationPkgPath(srcPattern, destinationDirectory, filePath)
        : undefined,
      isExplicitInput,
    }));
  }

  private getDestinationPkgPath(srcPattern: string, destinationDirectory: string, filePath: string): string {
    const sourceBase = this.getSourcePatternBase(srcPattern);
    const absoluteSourceBase = path.resolve(this.config.rootDir, sourceBase);
    const relativeSourcePath = path.relative(absoluteSourceBase, filePath);
    return path.join(destinationDirectory, relativeSourcePath);
  }

  private getSourcePatternBase(srcPattern: string): string {
    const normalizedPattern = srcPattern.replace(/\\/g, '/');
    const firstGlobCharacterIndex = normalizedPattern.search(/[*?[\]{}!+@]/);

    if (firstGlobCharacterIndex === -1) {
      return normalizedPattern.endsWith('/')
        ? normalizedPattern
        : path.posix.dirname(normalizedPattern);
    }

    const patternBeforeGlob = normalizedPattern.slice(0, firstGlobCharacterIndex);
    const lastSlashIndex = patternBeforeGlob.lastIndexOf('/');
    if (lastSlashIndex === -1) {
      return '.';
    }
    return patternBeforeGlob.slice(0, lastSlashIndex) || '.';
  }

  getDiagnostics() {
    const diagnostics = [...Object.values(this.files), this.projectFile]
      .map((f) => f.getDiagnostics())
      .flat()
      .map((diagnostic) => this.applyDiagnosticSeverityOverride(diagnostic));
    //sort by severity
    return diagnostics.sort((a, b) => a.severity - b.severity);
  }

  private applyDiagnosticSeverityOverride(diagnostic: HsDiagnostic): HsDiagnostic {
    const overrides = this.config.diagnosticSeverityOverrides ?? {};
    const normalizedCode = normalizeDiagnosticCode(diagnostic.code as any);
    let override = normalizedCode
      ? overrides[normalizedCode] ?? overrides[diagnostic.code?.toString?.() ?? '']
      : overrides[diagnostic.code?.toString?.() ?? ''];

    if (!override && normalizedCode) {
      for (const [rawCode, severity] of Object.entries(overrides)) {
        if (normalizeDiagnosticCode(rawCode) === normalizedCode) {
          override = severity;
          break;
        }
      }
    }

    if (!override) {
      return diagnostic;
    }

    const severityByName: Record<string, DiagnosticSeverity> = {
      error: DiagnosticSeverity.Error,
      warn: DiagnosticSeverity.Warning,
      info: DiagnosticSeverity.Information,
      hint: DiagnosticSeverity.Hint
    };
    const severity = severityByName[override.toLowerCase()];
    if (!severity) {
      return diagnostic;
    }
    return {
      ...diagnostic,
      severity
    };
  }

  protected transpile() {
    const transpileState = new TranspileState(this);
    let hasMissingExplicitInput = false;
    if (this.tsProgram.buildInfo && this.config.isWritingFiles && !this.config.transpileFiles?.length) {
      this.moduleCache = new ModuleCache(this, transpileState, this.previousModules);
    }

    //get all type info and ASTs for all files mapped
    for (const file of Object.values(this.files)) {
      if (!file.needsTranpsile) {
        file.load();
        file.isTextFile = this.isThisFileText(file);
        this.sourceGenerator.addNonTranspiledFile(file);

        continue;
      }

      if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
        console.debug('pre-transpiling file ' + file.srcPath);
      }
      transpileState.file = file;
      file.attachTsSourceFile(this.tsProgram);
      // file.typeChecker = this.tsProgram.checker;
      file.typeChecker = this.tsProgram.tsProgram.getTypeChecker();
      file.tsProgram = this.tsProgram.tsProgram;
      if (!file.tsSourceFile) {
        if (file.isExcludedFromPlatform) {
          continue;
        }
        if (file.isExplicitInput) {
          hasMissingExplicitInput = true;
          file.isErrorDetected = true;
          transpileState.isErrorDetected = true;
          const displayPath = sanitizeDisplayPath(
            file.resolvedSourcePath || file.srcPath,
            this.config.cwd,
            this.config.emitFullPaths,
            this.config.rootDir
          );
          file.addDiagnostic({
            ...DiagnosticMessages.explicitInputOmittedByTsConfig(
              displayPath,
              this.getProjectConfigDisplayName(),
              this.getTsConfigDisplayName()
            ),
            range: createRange(0, 0, 0, 0),
          } as any);
        } else {
          // Wildcard-discovered file omitted by tsconfig (e.g. browser-only
          // generated files): keep it out of Roku output without failing.
          file.isNotWriting = true;
          if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
            console.debug(`Skipping wildcard-discovered file omitted by tsconfig: ${file.srcPath}`);
          }
        }
        continue;
      }
      if (!this.moduleCache?.startFile(file)) this.prepareFile(file, transpileState);
      this.moduleCache?.finishFile(file);
    }
    if (!hasMissingExplicitInput) {
      this.classUtil.validateAndFinishProcessingClassesAndInterfaces(transpileState, this.moduleCache?.structuralReads);
    }

    if (transpileState.isErrorDetected) {
      const preprocessingDiagnostics = this.getDiagnostics();
      console.error('Encountered errors during preprocessing');
      if (preprocessingDiagnostics.length > 0) {
        printDiagnostics(preprocessingDiagnostics, this.config, this);
      }
      throw new Error(`Encountered errors during preprocessing${formatDiagnosticSummaryForError(preprocessingDiagnostics)}`);
    }

    //Note ViewStructs as aa's has been deprecated - the box is fast enough for the struct classes
    // identifyPotentialStructCalls(transpileState);
    this.finishTranspile(transpileState);
  }

  private prepareFile(file: HsFile, state: TranspileState, declarationsRegistered = false) {
    [file.tsNodeMap, file.tsNodeByEndPositionMap] = this.tsProgram.createTsNodeMap(file.tsSourceFile, file, state, declarationsRegistered);
    this.parser.preprocessAST(file, state, declarationsRegistered);
    file.tsNodeMap.clear();
    file.tsNodeByEndPositionMap.clear();
  }

  private finishTranspile(transpileState: TranspileState) {
    const transpiledFiles = this.filterTranspiledFiles(this.files, this.config.transpileFiles);
    for (const file of Object.values(transpiledFiles)) {
      if (!file.needsTranpsile) {
        continue;
      }
      if (file.isExcludedFromPlatform) {
        if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
          console.debug('not transpiling excluded file ' + file.srcPath);
        }
        continue;
      }
      if (!file.tsSourceFile) {
        continue;
      }
      if (this.config.logLevel && this.getLogLevelNumber(this.config.logLevel as any) >= 4) {
        console.debug('transpiling file ' + file.srcPath);
      }
      transpileState.file = file;

      const reuse = this.moduleCache?.restore(file);
      if (reuse === 'reused') continue;
      if (reuse === 'prepare-body') this.prepareFile(file, transpileState, true);
      if (!this.parser.transpile(file, transpileState)) {
        console.warn('errors detected during transpile');
        const parsingDiagnostics = this.getDiagnostics();
        if (parsingDiagnostics.length > 0) {
          console.error('Encountered errors parsing file', file.srcPath);
          printDiagnostics(parsingDiagnostics, this.config, this);
          throw new Error('Encountered errors parsing file');
        }
      }
      this.moduleCache?.record(file);
    }
    //now all files are parsed, let's transpile them
    for (const file of Object.values(this.files)) {
      if (file.isExcludedFromPlatform || !file.tsSourceFile) {
        continue;
      }
      if (!file.isErrorDetected && file.needsTranpsile) {
        transpileState.sourceGenerator.transpile(file);
      }
    }
  }

  isThisFileText(file: HsFile): boolean {
    return this.config.textFileExtensions.includes(file.extension);
  }

  filterTranspiledFiles(files: Record<string, HsFile>, transpiledFilesGlobs: string[] | undefined) {
    if (!transpiledFilesGlobs || transpiledFilesGlobs.length === 0) {
      return files;
    }

    console.info('transpiling only files that match the globs: ', transpiledFilesGlobs);
    const transpiledFiles = {} as Record<string, HsFile>;
    //only include files that match the globs in transpileFiles
    const globconfig: fastGlob.Options = {
      cwd: this.config.rootDir,
      absolute: true,
      ignore: ['**/node_modules/**'],
      onlyFiles: true,
    };

    transpiledFilesGlobs = transpiledFilesGlobs || [];
    const transpiledPaths = fastGlob.sync(transpiledFilesGlobs, globconfig);

    for (const [filePath, file] of Object.entries(files)) {
      if (transpiledPaths.includes(filePath)) {
        transpiledFiles[filePath] = file;
      } else {
        console.debug(`🚫 File excluded by transpileFiles filter: ${file.srcPath}`);
        file.isNotWriting = true;
      }
    }
    return transpiledFiles;
  }

  // Add cleanup method to prevent memory leaks
  cleanup() {
    // Clear TypeScript program caches
    if (this.tsProgram) {
      this.tsProgram.cleanup();
    }

    // Clear module manager caches
    if (this.moduleManager) {
      this.moduleManager.clearCaches();
    }

    // Clear class manager caches
    if (this.classUtil) {
      this.classUtil.cleanup();
    }

    // Clear function manager caches
    if (this.functionManager) {
      this.functionManager.cleanup();
    }

    // Clear file references
    this.moduleCache = undefined;
    this.files = {};

    // Clear global caches
    clearEnumMap();
    clearTypeCaches();
    cleanupTimerState();
    clearVirtualFiles();
    console.debug('🧹 Cleared global caches');
  }
}

function getRealPath(...segments) {
  const base = __dirname;
  const resolvedPath = path.resolve(
    base,
    ...segments
  );
  // Use runtime files from the installed package when available
  if (existsSync(resolvedPath)) {
    return resolvedPath;
  }
  // Fallback to CWD-based dist resolution (for local CLI)
  const fallback = path.resolve(
    process.cwd(),
    'dist',
    ...segments
  );
  if (existsSync(fallback)) {
    return fallback;
  }
  // Use a virtual path for runtime files supplied by embedded content
  return path.resolve(base, ...segments);
}

function formatDiagnosticSummaryForError(diagnostics: HsDiagnostic[]) {
  if (diagnostics.length === 0) {
    return '';
  }
  const summary = diagnostics
    .slice(0, 5)
    .map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`)
    .join('\n');
  const remaining = diagnostics.length > 5 ? `\n...and ${diagnostics.length - 5} more diagnostics` : '';
  return `:\n${summary}${remaining}`;
}

// Ensure embedded brs files are generated before tests
if (process.env.TEST_MODE === 'true') {
  console.info('🔍 Generating embedded .brs files for tests ...');
  generateEmbeddedBrsFileForTests();
}
