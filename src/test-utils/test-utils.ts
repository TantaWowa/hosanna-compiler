/* eslint-disable no-useless-escape */
import * as path from 'path';
import { readFileSync } from 'fs';
import { expect } from 'vitest';
import { HsTestFile } from '../HsFile'
import { ProgramBuilder } from '../ProgramBuilder';
import { HsTestScenario, HsTestResult, BrsExitReason } from './brs-runner'
import { HsConfig } from '../HsConfig';
import { startBuildStep, BuildStep, endBuildStep } from '../timer-utils';
import { printDiagnostics } from '../diagnosticUtils';
//import { __dirname } from '../dirname.js';

export async function transpileAndRunBrsWithoutVerifying(testFiles: HsTestFile[]) {
  return await transpileAndRunBrs(testFiles, [], false);
}

export async function transpileAndExpectBrsErrors(
  testFiles: HsTestFile[],
  expectedDiagnosticRegex?: RegExp | RegExp[],
  legacyReflectionFlag = false,
  configOverrides: Partial<HsConfig> = {}
) {
  testFiles.push(new HsTestFile('src/globals.d.ts', `
    interface Console {
      transpileError(description: string, sourceCode: string, transpiledCode?: string, workaround?: string): void;
    }
    declare var console: Console;
  `));
  return await transpileAndRunBrs(testFiles, undefined, false, expectedDiagnosticRegex, legacyReflectionFlag, configOverrides);
}

const console_log = console.info;
const console_error = console.error;
const console_warn = console.warn;
const console_debug = console.debug;
const originalProcessStdoutWrite = process.stdout.write;

// When fully quiet, route console methods and process.stdout to no-ops to prevent any output
function hardMuteAllOutput() {
  // Silence console
  console.info = () => { };
  console.error = () => { };
  console.warn = () => { };
  console.debug = () => { };
  // Silence process stdout writes (vitest still reports dots/summaries separately)
  // Cast to any to avoid type issues when overriding for test harness
  (process.stdout as any).write = () => true;
}

function restoreAllOutput() {
  console.info = console_log;
  console.error = console_error;
  console.warn = console_warn;
  console.debug = console_debug;
  process.stdout.write = originalProcessStdoutWrite;
}

// Control verbosity via env. Default: noisy locally, quiet on CI
const isCi = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true';
const defaultLogLevel = isCi ? 'quiet' : 'debug';
const isNoisy = ((process.env.HS_LOG_LEVEL || process.env.LOG_LEVEL) || defaultLogLevel) !== 'quiet';

// Track test counter to help correlate memory growth across runs
let testRunCounter = 0;

function logMemoryHeartbeat(label: string) {
  if (process.env.HS_MEM_HEARTBEAT !== 'true') {
    return;
  }
  try {
    const mu = process.memoryUsage();
    const mb = (mu.heapUsed / 1024 / 1024).toFixed(1);
    // Bypass console mute: write directly to stderr
    (process.stderr as any).write(`MEM ${label} | heapUsed=${mb}MB | test#=${testRunCounter}\n`);
  } catch { /* ignore */ }
}

function toggleLogOutput(enabled: boolean) {

  if (!enabled) {
    console.info = () => { };
    console.error = () => { };
    console.warn = () => { };
    console.debug = () => { };

  } else {
    console.info = console_log;
    console.error = console_error;
    console.warn = console_warn;
    console.debug = console_debug;
  }
}

export async function transpileAndRunBrs(
  testFiles: HsTestFile[],
  expectedOutput?: string | Record<string, any>,
  verify = true,
  expectedDiagnosticRegex?: RegExp | RegExp[],
  legacyReflectionFlag = false,
  configOverrides: Partial<HsConfig> = {},
  ignoreRuntimeErrors = false
) {
  const name = expect.getState().currentTestName;
  let isLogEnabled = isNoisy;
  if (!isLogEnabled) {
    // Ensure we start fully muted for quiet runs
    hardMuteAllOutput();
  }

  let runCount = 0;

  while (runCount < 2) {
    runCount++;
    // Enable verbose logs only on rerun or when explicitly requested
    if (runCount > 1) {
      isLogEnabled = true;
    }
    // Apply log toggle BEFORE any printing below
    if (isLogEnabled) {
      restoreAllOutput();
    } else {
      hardMuteAllOutput();
    }

    if (isLogEnabled) {
      console.info('');
      console.info('---------------------------------------------------------------------------------------------------------------------------');
      console.info(runCount > 1
        ? `Rerunning test scenario with full logs: ${name}`
        : `Starting test scenario: ${name}`);
      console.info('---------------------------------------------------------------------------------------------------------------------------');
    }

    const builder = new ProgramBuilder();
    testFiles.push(...getBridgeFiles());
    await builder.runTestFiles(testFiles, legacyReflectionFlag, configOverrides);

    const transpiledFiles = testFiles
      .filter(file => !file.isPreTranspiled)
      .map(file => file.cloneWithTranspiledCode(file.hsFile));

    if (builder.program?.reflectionFile) {
      const reflectionTestFile = new HsTestFile('source/hs_bridge_reflection.brs', builder.program.reflectionFile.transpiledCode);
      reflectionTestFile.isGenerated = true;
      reflectionTestFile.isPreTranspiled = true;
      reflectionTestFile.destinationPkgPath = 'hs_bridge_reflection.brs';
      transpiledFiles.push(reflectionTestFile);
    }

    if (builder.program?.bridgeDataFile) {
      const bridgeDataTestFile = new HsTestFile('source/hs_bridge_data.brs', builder.program.bridgeDataFile.transpiledCode);
      bridgeDataTestFile.isGenerated = true;
      bridgeDataTestFile.isPreTranspiled = true;
      bridgeDataTestFile.destinationPkgPath = 'hs_bridge_data.brs';
      transpiledFiles.push(bridgeDataTestFile);
    }

    if (isLogEnabled) {
      console.info('>> TRANSPILED FILES');
    }

    const isPrintingFrameworkFiles = false;
    if (isPrintingFrameworkFiles) {
      console.info('<< FRAMEWORK FILES');
      for (const file of testFiles) {
        console.info(file.path + '\n' + file.getDebugContents());
      }
      console.info('>> FRAMEWORK FILES');
      console.info('');
    }

    const filesToNotPrint = {
      'source/hs_bridge_core.brs': true,
      'source/hs_bridge_reflection.brs': true,
      'source/test-utils.brs': true,
      'source/hs_bridge_data': true,
    }

    if (!isLogEnabled) {
      toggleLogOutput(true);
    }
    // Only print transpiled test files when explicitly requested and logging is enabled
    const isPrintingTestFiles = process.env.HS_PRINT_CODE === 'true' && isLogEnabled;
    if (isPrintingTestFiles) {
      console.info('>> CODE');
      for (const file of transpiledFiles) {
        if (filesToNotPrint[file.path]) {
          continue;
        }

        console.info('===================================================================');
        console.info(file.path + '\n' + file.getDebugContents());
      }
      console.info('<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<');
    }
    if (!isLogEnabled) {
      toggleLogOutput(false);
    }

    //only get error diagnostics - ignore warnings
    const diagnostics = expectedDiagnosticRegex
      ? builder.program.getDiagnostics()
      : builder.program.getDiagnostics().filter(d => d.severity === 1);

    // Now that diagnostics are collected, cleanup the program
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }

    transpiledFiles.push(...testFiles.filter(file => file.isPreTranspiled));

    if (expectedDiagnosticRegex) {
      const regexArray = Array.isArray(expectedDiagnosticRegex)
        ? expectedDiagnosticRegex
        : [expectedDiagnosticRegex];

      for (const regex of regexArray) {
        const diagnosticMessages = diagnostics.map(d => d.message);
        expect(diagnostics.length).toBeGreaterThan(0);
        if (!diagnosticMessages.some(m => regex.test(m))) {
          expect.fail(`Expected diagnostic message matching ${regex} but none found`);
        }
      }
      return;
    }

    if (diagnostics.length > 0) {
      console.error('Unexpected Diagnostics:');
      for (const diagnostic of diagnostics) {
        console.error(diagnostic.message);
      }
    }
    expect(diagnostics.length).toBe(0);

    let result: HsTestResult;
    if (expectedOutput) {
      result = new HsTestResult(BrsExitReason.Ok, expectedOutput);
    } else {
      result = new HsTestResult(BrsExitReason.Ok, {});
      result.isCheckingJsonValues = true;
    }

    const suite = new HsTestScenario(name, transpiledFiles, result);

    testRunCounter++;
    console.info('');
    console.info('---------------------------------------------------------------------------------------------------------------------------');
    console.info(`Running test scenario (#${testRunCounter}): ${suite.name}`);
    console.info('---------------------------------------------------------------------------------------------------------------------------');
    console.info('');
    startBuildStep(BuildStep.TestRunAll);
    await suite.run(name, verify, ignoreRuntimeErrors);
    endBuildStep(BuildStep.TestRunAll);

    logMemoryHeartbeat(name || 'unknown');

    console.info('-----------------------------------------');
    console.info('');
    toggleLogOutput(true);
    toggleLogOutput(isLogEnabled);

    return suite;
  }
}

export async function transpileAndExpectWarnings(
  testFiles: HsTestFile[],
  expectedWarningRegex: RegExp | RegExp[],
  legacyReflectionFlag = false,
  configOverrides: Partial<HsConfig> = {}
) {
  const builder = new ProgramBuilder();
  testFiles.push(...getBridgeFiles());
  await builder.runTestFiles(testFiles, legacyReflectionFlag, configOverrides);

  const diagnostics = builder.program.getDiagnostics(); // includes warnings

  // Optional: print diagnostics when explicitly requested
  if (process.env.HS_PRINT_DIAGNOSTICS === 'true') {
    printDiagnostics(diagnostics as any, builder.options as any, builder.program);
  }

  const regexArray = Array.isArray(expectedWarningRegex)
    ? expectedWarningRegex
    : [expectedWarningRegex];

  const diagnosticMessages = diagnostics.map(d => d.message);

  for (const regex of regexArray) {
    if (!diagnosticMessages.some(m => regex.test(m))) {
      expect.fail(`Expected warning message matching ${regex} but none found. Diagnostics were:\n${diagnosticMessages.join('\n')}`);
    }
  }
}

/** In-memory cache for `hs_bridge_core.brs` to avoid thousands of `readFileSync` calls in the test suite. */
let cachedHsBridgeCoreBrsText: string | undefined;

export function getBridgeFiles(): HsTestFile[] {
  return [
    getTestUtilsFile(),
    getHsBridgeCoreFile(),
    getGlobalsFile(),
  ]
}
function getTestUtilsFile(): HsTestFile {
  return new HsTestFile('source/test-utils.ts', `
    // hs:no-module
    function ht_return(value){
      hs_native_roku(\`print "[LOG] " "$HSTO$" hs_JSON_stringify(value, invalid, invalid, true)\`)
    }
    function ht_testResult(value, expected, description = ""){
      return {v: value, e:expected, d:description?.replace('\"', "'")};
      return {v: value, e:expected, d:description};
    }
    function ht_asyncDrain() {
      hs_native_roku('if type(hs_async_drain) = "Function" then : hs_async_drain() : end if');
    }

    declare function hs_native_log(...args: any): void;
    declare function hs_native_roku(text: string): void;

    declare function hs_observe(target: any, field: string, callback: Function): string;

    declare function hs_unobserve(target: any, field: string, observerKey?: string | undefined): void;

    // Declared for tests that define an entrypoint
    declare function _main(): void;

    // Wrapper main for tests that define _main
    export function main() {
      hs_core_init();
      _main();
    }
    `)
}

function getGlobalsFile(): HsTestFile {
  return new HsTestFile('src/globals.d.ts', `
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    declare const __hsAsyncFpBrand: unique symbol;
    declare type AsyncFunctionPointer<T extends (...args: any[]) => any = (...args: any[]) => any> = T & {
      readonly [__hsAsyncFpBrand]?: never;
    };
    declare function hs_native_roku(text: string): void;
    declare function hs_native_log(...args: any): void;
    declare function hs_observe(target: any, field: string, callback: Function): void;
    declare function hs_unobserve(target: any, field: string, observerKey?: string | undefined): void;
    declare function hs_resolveAsyncFunctionPointer<T extends (...args: any[]) => any>(ptr: AsyncFunctionPointer<T>): T;
    declare function hs_getClassByName(className: string): any;
    declare function hs_isFunction(value: any): boolean;
    interface Console {
      /** Hosanna: forwarded to Roku \`hs_console_remote\` when \`transpileOptions.remoteLogging\` is true. */
      remote(...args: any[]): void;
      transpileError(
        description: string,
        sourceCode: string,
        transpiledCode?: string,
        workaround?: string
      ): void;
    }
    interface roByteArray {
      Count(): number;
      Push(value: number): void;
      ReadFile(path: string): boolean;
      WriteFile(path: string): boolean;
      Slice(start: number, end: number): roByteArray;
      SetResize(size: number, fill: boolean): void;
      [index: number]: number;
    }
    declare function CreateObject(type: "roByteArray"): roByteArray;
  `);
}

function getHsBridgeCoreFile(): HsTestFile {
  try {
    if (cachedHsBridgeCoreBrsText === undefined) {
      const corePath = path.join(__dirname, '..', 'hs_bridge_core.brs');
      cachedHsBridgeCoreBrsText = readFileSync(corePath).toString();
    }
    const file = new HsTestFile('source/hs_bridge_core.brs', cachedHsBridgeCoreBrsText);
    file.isPreTranspiled = true;
    return file;
  } catch (error) {
    const errorMessage = error instanceof Error
      ? `${error.message}${error.stack ? '\n' + error.stack : ''}`
      : typeof error === 'object' && error !== null
      ? JSON.stringify(error, null, 2)
      : String(error);
    console.error(`Error reading hs_bridge_core.brs:\n${errorMessage}`);
  }
}
