import * as fastGlob from 'fast-glob';
import {
  existsSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from 'fs';
import { createRequire } from 'module';
import { randomUUID } from 'crypto';
import * as path from 'path';
import { expect } from 'vitest';
import { HsTestFile } from '../HsFile';
import { getBrsLocationForBrightscriptErrorMessage, getSourceCodeForBrsLocation, getSourceFileForLocation, getSourceLocationForBrightscriptErrorMessage, getTranspiledCodeForBrsLocation } from '../SourceMapUtil';
import { addBrsRuntimeDiagnostic } from '../diagnosticUtils';
import { BuildStep, endBuildStep, startBuildStep } from '../timer-utils';
import { getTestTmpFolder } from '../utils';
import { installCanvasFallback } from './canvas-fallback';

installCanvasFallback();

/** Resolved path to `bin/brs.node.js` from the pinned `brs-engine` package. See repo root `brs-engine.md`. */
const nodeRequire = createRequire(__filename);
const brsEngineNodeEntry = path.join(
  path.dirname(nodeRequire.resolve('brs-engine/package.json')),
  'bin',
  'brs.node.js'
);

export enum BrsExitReason {
  Ok = 'EXIT_USER_NAV',
  Error = 'EXIT_ERROR',
}

let brs;
let createPayload, executeFile, registerCallback;
let reportedErrorLines = [];

export function resetBrs() {

  if (!brs) {
    // Node runner: load `brs-engine/bin/brs.node.js` (pinned in package.json). See `brs-engine.md`.
    brs = nodeRequire(brsEngineNodeEntry);

    delete nodeRequire.cache[nodeRequire.resolve(brsEngineNodeEntry)];

    brs = nodeRequire(brsEngineNodeEntry);
    createPayload = brs.createPayloadFromFiles;
    executeFile = brs.executeFile;
    registerCallback = brs.registerCallback;
    brs.registerCallback(() => { }); // register a callback to avoid display errors
  }
  reportedErrorLines = [];

}

const originalWrite = process.stdout.write;
// Cap the amount of captured stdout per test to prevent unbounded memory growth
const MAX_CAPTURED_OUTPUT_BYTES = Number(process.env.HS_MAX_CAPTURED_OUTPUT_BYTES || 2_000_000); // ~2MB by default
// Global quiet/echo flags (default: do NOT echo BRS output to console)
const explicitLogLevel = process.env.HS_LOG_LEVEL || process.env.LOG_LEVEL;
const isCI = ((process.env.CI || '').toLowerCase() === 'true') || ((process.env.GITHUB_ACTIONS || '').toLowerCase() === 'true');
const IS_NOISY = explicitLogLevel ? explicitLogLevel !== 'quiet' : !isCI;
const ECHO_BRS_STDOUT = process.env.HS_ECHO_BRS_OUTPUT === 'true' || false;
// const PRINT_BRS_SOURCES = process.env.HS_PRINT_BRS_SOURCES === 'true' || false;
const PRINT_BRS_SOURCES = IS_NOISY;
export class HsTestResult {
  returnValue: any;
  isCheckingJsonValues = false;
  constructor(public exitReason: BrsExitReason = BrsExitReason.Ok, public output?: string | Record<string, any>) {
  }
}

// const localTmpDir = `${process.cwd()}/tmp/brs-runner`;
const localTmpDir = `${getTestTmpFolder()}/brs-runner`;


// create localTmpDir if it does not exist
if (!existsSync(localTmpDir)) {
  mkdirSync(localTmpDir, { recursive: true });
}

/**
 * Formats an error object into a readable string message.
 * Handles Error instances, plain objects, and other types gracefully.
 */
function formatError(error: any): string {
  if (!error) {
    return 'Unknown error (error object is null or undefined)';
  }

  // Handle Error instances
  if (error instanceof Error) {
    const parts: string[] = [];
    if (error.message) {
      parts.push(`Message: ${error.message}`);
    }
    if (error.stack) {
      parts.push(`Stack:\n${error.stack}`);
    }
    if (error.name && error.name !== 'Error') {
      parts.push(`Error Type: ${error.name}`);
    }
    // Include any additional properties
    const extraProps = Object.keys(error).filter(key => !['message', 'stack', 'name'].includes(key));
    if (extraProps.length > 0) {
      const extra: Record<string, any> = {};
      for (const prop of extraProps) {
        extra[prop] = (error as any)[prop];
      }
      try {
        parts.push(`Additional properties: ${JSON.stringify(extra, null, 2)}`);
      } catch {
        parts.push(`Additional properties: ${String(extra)}`);
      }
    }
    return parts.join('\n');
  }

  // Handle plain objects
  if (typeof error === 'object') {
    try {
      return JSON.stringify(error, null, 2);
    } catch {
      // If JSON.stringify fails (circular reference, etc.), try to extract useful info
      const parts: string[] = [];
      if (error.message) {
        parts.push(`Message: ${error.message}`);
      }
      if (error.stack) {
        parts.push(`Stack: ${error.stack}`);
      }
      const keys = Object.keys(error).slice(0, 10); // Limit to first 10 keys
      if (keys.length > 0) {
        parts.push(`Properties: ${keys.join(', ')}`);
      }
      return parts.length > 0 ? parts.join('\n') : String(error);
    }
  }

  // Handle primitives
  return String(error);
}
export class HsTestScenario {
  tmpDir: string;
  constructor(public name: string, public files: HsTestFile[], public expectedResult: HsTestResult) {
    this.tmpDir = path.join(localTmpDir, `test-${process.pid}-${randomUUID()}`);
  }

  result: HsTestResult = new HsTestResult();
  async run(name: string, verify = true, ignoreRuntimeErrors = false) {

    startBuildStep(BuildStep.TestRunCleanup);
    resetBrs();
    endBuildStep(BuildStep.TestRunCleanup);
    // console.info(`Running test: ${name}`);

    startBuildStep(BuildStep.TestRunBrsEngineSetup);
    this.createTempFiles();

    capturedOutput = '';
    returnValue = undefined;
    // @ts-expect-error - access private method
    process.stdout.write = (chunk, encoding, callback) => {
      // Append but cap size
      capturedOutput += chunk;
      if (capturedOutput.length > MAX_CAPTURED_OUTPUT_BYTES) {
        // keep the last N bytes only
        capturedOutput = capturedOutput.slice(-MAX_CAPTURED_OUTPUT_BYTES);
      }
      // Only echo when explicitly requested
      if (ECHO_BRS_STDOUT || IS_NOISY) {
        originalWrite.apply(process.stdout, [chunk, encoding, callback]);
      } else if (typeof callback === 'function') {
        // If not echoing, still invoke callback to avoid blocking
        callback();
      }
    };

    try {

      const what = this.files.map(f => f.realPath);
      const payload = createPayload(this.files.map(f => f.realPath), deviceData);
      this.fixPayloadPaths(payload, what);
      registerCallback(messageCallback);
      endBuildStep(BuildStep.TestRunBrsEngineSetup);

      startBuildStep(BuildStep.TestRunExecute);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars, unused-imports/no-unused-vars
      const result = await executeFile(payload, deviceData);
      endBuildStep(BuildStep.TestRunExecute);
      startBuildStep(BuildStep.TestRunProcess);
      this.result.output = capturedOutput;
      this.result.exitReason = this.result.exitReason as BrsExitReason;
      this.result.returnValue = returnValue;
      await reportBrsErrors();
    } catch (error) {
      if (!ignoreRuntimeErrors) {
        const errorMessage = formatError(error);
        console.error(`Error running test: ${name}\n${errorMessage}`);
        endBuildStep(BuildStep.TestRunExecute);
        // expect.fail(`Error running test: ${name}`);
        throw error;
      } else {
        console.warn(`Ignoring runtime error for test: ${name}`, (error as any).message);
        endBuildStep(BuildStep.TestRunExecute);
      }
    }
    process.stdout.write = originalWrite;

    if (verify) {
      this.verify();
    }
    endBuildStep(BuildStep.TestRunProcess);

  }

  fixPayloadPaths(payload, paths: string[]) {
    //iterate through the paload.paths array, which is {url:string, type:string}

    for (let i = 0; i < payload.paths.length; i++) {
      //TODO - this might need some tweaking if we include real source files in here
      let payloadUrl = payload.paths[i].url;
      if (payloadUrl.endsWith('.brs')) {
        //FIX FOR BRS limitatin where everythign goes in source folder
        const realPath = paths.find(p => p.endsWith(payloadUrl.replace('source/', '')));
        if (realPath) {
          payloadUrl = realPath.replace(this.tmpDir, '');
        }
      }
    }
  }

  createTempFiles() {
    console.info('>>>>>>>>>>>>> CREATING FILES');

    console.info('brs files are written to ', this.tmpDir)

    // Ensure the tmp directory is empty
    if (existsSync(this.tmpDir)) {
      rmSync(this.tmpDir, { recursive: true, force: true });
    }
    mkdirSync(this.tmpDir);

    // Create files with their contents
    for (const file of this.files) {
      const destinationPath = file.isPreTranspiled ? file.path : file.hsFile.destinationPkgPath;
      const filePath = path.join(this.tmpDir, destinationPath);
      const fileDir = path.dirname(filePath);
      if (!existsSync(fileDir)) {
        mkdirSync(fileDir, { recursive: true });
      }

      addInitializationCodeToMain(file);
      writeFileSync(filePath, file.contents);
      file.realPath = filePath;

      if (PRINT_BRS_SOURCES && !filePath.endsWith('test-utils.brs') && !filePath.endsWith('hs_bridge_core.brs')) {
        // Print the path and contents for easier IDE debugging when enabled
        console.info('================ BRS FILE ==================');
        console.info(filePath);
        console.info('--------------------------------------------');
        console.info(file.contents);
        console.info('============================================');
      }
    };
  }

  verify() {
    expect(this.result?.exitReason).toBe(this.expectedResult.exitReason);
    //check if expected output is a record
    if (!this.result.returnValue) {
      expect.fail(`No return value returned from test. Did you use ht_return(...) !?`);
    } else if (typeof this.result.returnValue === 'object') {
      if (this.expectedResult.isCheckingJsonValues) {
        //this kind of test expects json objects of form v: e: where v is the value and e is the expected value
        for (const item of this.result.returnValue) {
          if (item.d) {
            try {
              expect(item.v).toEqual(item.e);
            } catch (error) {
              error['message'] += item.d ? ` Failed test: '${item.d}'` : '';
              const errorMessage = formatError(error);
              console.error(`Failed test: ${item.d}\n${errorMessage}`);
              (error as any).stack = this._removeHsTestScenarioFromStack((error as any).stack);
              throw error;
            }
          } else {
            expect(item.v).toEqual(item.e);
          }
        }
      } else {
        expect(this.result?.returnValue).toEqual(this.expectedResult.output);
      }
    } else if (this.result?.output) {
      if (this.result.output.startsWith('$ERROR$')) {

        expect.fail(typeof this.result.output === 'string' ? this.result.output : JSON.stringify(this.result.output));
      } else {
        expect(this.result?.output).toBe(this.expectedResult.output);
      }
    }
  }

  // Helper function to remove `HsTestScenario.verify` from the stack
  _removeHsTestScenarioFromStack(stack: string): string {
    const stackLines = stack.split('\n');
    // Filter out any line that references this utility function
    const filteredStack = stackLines.filter(line => !line.includes('HsTestScenario') && !line.includes('Module.transpileAndRunBrs'));
    return filteredStack.join('\n');
  }
}

export class BrsProjectRunner {
  constructor(private path: string) {
  }

  result: HsTestResult = new HsTestResult();
  async run() {
    resetBrs();
    // console.info(`Running test: ${name}`);

    this.createTempFiles();

    capturedOutput = '';
    returnValue = undefined;
    // @ts-expect-error private access
    process.stdout.write = (chunk, encoding, callback) => {
      capturedOutput += chunk;
      originalWrite.apply(process.stdout, [chunk, encoding, callback]);
    };

    try {
      const globconfig: fastGlob.Options = {
        cwd: this.path,
        absolute: true,
        ignore: ['**/node_modules/**'],
        onlyFiles: true
      }
      const paths = fastGlob.sync(['**/*.*', '*', '*.*'], globconfig);
      const payload = createPayload(paths, deviceData);
      this.fixPayloadPaths(payload, paths);
      registerCallback(messageCallback);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars, unused-imports/no-unused-vars
      const result = await executeFile(payload, deviceData);
      this.result.output = capturedOutput;
      this.result.exitReason = this.result.exitReason as BrsExitReason;
      this.result.returnValue = returnValue;
      await reportBrsErrors();
    } catch (error) {
      const errorMessage = formatError(error);
      console.error(`Error running brs with project\n${errorMessage}`);
      throw error;
    }
    process.stdout.write = originalWrite;
    this.verify();
  }

  fixPayloadPaths(payload, paths: string[]) {
    //iterate through the paload.paths array, which is {url:string, type:string}
    //for all files that end with .brs, - find the path that matches the url and replace it with the real path, minus the this.path bit

    for (let i = 0; i < payload.paths.length; i++) {
      let payloadUrl = payload.paths[i].url;
      if (payloadUrl.endsWith('.brs')) {
        //FIX FOR BRS limitatin where everythign goes in source folder
        const realPath = paths.find(p => p.endsWith(payloadUrl.replace('source/', '')));
        if (realPath) {
          payloadUrl = realPath.replace(this.path, '');
          payload.paths[i].url = path.join('source', payloadUrl);
        }
      }
    }
  }

  createTempFiles() {
    console.info('>>>>>>>>>>>>> CREATING FILES');
    //TODO add any additional files that are needed to compile the program
  }

  verify() {
    expect(this.result?.exitReason).toBe(BrsExitReason.Ok);
    if (this.result?.output) {
      //check if expected output is a record
      if (this.result.output.startsWith('$ERROR$')) {
        expect.fail(typeof this.result.output === 'string' ? this.result.output : JSON.stringify(this.result.output));
      }
    }
  }
}

const deviceData = {
  audioCodecs: audioCodecs(),
  videoFormats: videoFormats(),
};

function audioCodecs() {
  return ["mp3", "mpeg", "ogg", "oga", "wav", "aac", "m4a", "flac"];
}

function videoFormats() {
  const codecs = ["mpeg1", "mpeg2", "mpeg4 avc", "vp9"];
  const containers = ["mp4", "m4v", "mov", "mkv", "hls"];
  return new Map([
    ["codecs", codecs],
    ["containers", containers],
  ]);
}


let capturedOutput = '';
let returnValue: any = undefined;

function messageCallback(message: any, _?: any) {
  // console.info(message);
  {
    if (typeof message === "string") {
      const mType = message.split(",")[0];
      if (mType === "print") {
        const log = message.slice(6);
        if (log.endsWith('debugPrompt')) {
          process.stdout.write(log);
          console.info('[BRS PRINT] ' + log);
        } else if (log.includes('$HSTO$')) {
          returnValue = JSON.parse(log.split('$HSTO$')[1]);
        } else {
          process.stdout.write(log);
          console.info(log);
        }
      } else if (mType === "warning") {
        if (!message.startsWith('warning,Font file not found:')) {
          console.warn(message.slice(8).trimEnd());
        }
      } else if (mType === "error") {


        if (!message.endsWith('- No content')) {
          reportedErrorLines.push(message);
        }
        // let error = new Error('error detected during transpile');
        // (error as ny).stack = getLineOfCode(message);
        // process.stdout.write("$ERROR$ " + message);
      } else if (mType === "end") {
        // const msg = message.slice(mType.length + 1).trimEnd();
      } else if (!["start", "debug", "reset", "video", "audio"].includes(mType)) {
        console.info(message.trimEnd());
      }
    }
  }
}

async function getSourceInfoForMessage(message: string): Promise<string> {
  const transpiledLocation = await getBrsLocationForBrightscriptErrorMessage(message);
  const sourceLocation = await getSourceLocationForBrightscriptErrorMessage(message);
  if (sourceLocation) {
    const transpiledCode = getTranspiledCodeForBrsLocation(transpiledLocation);
    const sourceLine = getSourceCodeForBrsLocation(sourceLocation);
    return `
Source file: ${sourceLocation.path}(${sourceLocation.line}:${sourceLocation.column})
${sourceLine}

Transpiled as: ${transpiledLocation.path}(${transpiledLocation.line}:${transpiledLocation.column});
${transpiledCode}`;
  } else {
    return 'No source location found';
  }
}

function removeDuplicates(errors: string[]): string[] {
  return Array.from(new Set(errors));
}

function getErrorSummary(errors: string[]): string {
  const uniqueErrors = removeDuplicates(errors);
  const uniqueFiles = new Set(uniqueErrors.map(error => error.split(",")[1].split("(")[0]));
  return `${uniqueErrors.length} unique errors found in ${uniqueFiles.size} files`;
}

async function reportBrsErrors() {
  reportedErrorLines = removeDuplicates(reportedErrorLines);

  if (reportedErrorLines.length === 0) {
    return;
  }
  console.info('');
  console.info('');
  console.info('-------------------------------------------------------------------');
  console.info('Summary of Errors reported by BrightScript:');
  console.info(`  ` + getErrorSummary(reportedErrorLines));
  console.info('-------------------------------------------------------------------');

  let i = 0;
  for (const line of reportedErrorLines) {
    i++;
    const message = `
    Error ${i}
    ----------------
    Brs error:
    ${line.slice(6).trimEnd().replace('Syntax Error. ', 'Syntax Error. \n           ')}

    From source code:
    ${await getSourceInfoForMessage(line)}

    ----------------
`;
    console.error(message);
    const sourceLocation = await getSourceLocationForBrightscriptErrorMessage(line);
    if (sourceLocation) {
      const file = getSourceFileForLocation(sourceLocation);
      if (file) {
        addBrsRuntimeDiagnostic(file, message, sourceLocation)
      }

    }



  }
  expect.fail('Errors reported by BrightScript');
}

//if the file is called main.brs, then find the
function addInitializationCodeToMain(file: HsTestFile) {
  //if the file ends with main.brs, then find the main function in file.contents, and add the line
  // hs_createTypeMap() as the first line after function main()
  if (file.path.endsWith('main.brs')) {
    const mainIndex = file.contents.indexOf('function main()');
    if (mainIndex > -1) {
      file.contents = file.contents.slice(0, mainIndex + 15) + '\n  hs_createTypeMap()\n' + file.contents.slice(mainIndex + 15);
    }
  }
}
