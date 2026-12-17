import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { HsTestFile } from '../HsFile';
import { ProgramBuilder } from '../ProgramBuilder';
import { installCanvasFallback } from '../test-utils/canvas-fallback';
import { getTestTmpFolder } from '../utils';
import { computeSampleStats } from './baseline';
import type {
  BenchmarkWorkload,
  FeatureMeasurement,
  RawBrsBenchmarkEntry,
  WorkloadRunParams,
} from './types';

installCanvasFallback();

const nodeRequire = createRequire(__filename);
const brsEngineNodeEntry = path.join(
  path.dirname(nodeRequire.resolve('brs-engine/package.json')),
  'bin',
  'brs.node.js',
);

interface BrsEngineModule {
  createPayloadFromFiles: (paths: string[], deviceData: Record<string, any>) => any;
  executeFile: (payload: any, deviceData: Record<string, any>) => Promise<any>;
  registerCallback: (callback: (message: any) => void) => void;
}

let brsModule: BrsEngineModule | undefined;
let cachedHsBridgeCoreBrsText: string | undefined;

function getBrsEngine(): BrsEngineModule {
  if (!brsModule) {
    brsModule = nodeRequire(brsEngineNodeEntry) as BrsEngineModule;
    delete nodeRequire.cache[nodeRequire.resolve(brsEngineNodeEntry)];
    brsModule = nodeRequire(brsEngineNodeEntry) as BrsEngineModule;
    brsModule.registerCallback(() => {
      /* suppress initial display callback errors */
    });
  }
  return brsModule;
}

const deviceData = {
  audioCodecs: ['mp3', 'mpeg', 'ogg', 'oga', 'wav', 'aac', 'm4a', 'flac'],
  videoFormats: new Map([
    ['codecs', ['mpeg1', 'mpeg2', 'mpeg4 avc', 'vp9']],
    ['containers', ['mp4', 'm4v', 'mov', 'mkv', 'hls']],
  ]),
};

function getHsBridgeCoreFile(): HsTestFile {
  if (cachedHsBridgeCoreBrsText === undefined) {
    const candidates = [
      path.join(__dirname, '..', 'hs_bridge_core.brs'),
      path.join(__dirname, '..', '..', 'src', 'hs_bridge_core.brs'),
    ];
    const corePath = candidates.find(candidate => existsSync(candidate));
    if (!corePath) {
      throw new Error(`Unable to locate hs_bridge_core.brs (checked: ${candidates.join(', ')})`);
    }
    cachedHsBridgeCoreBrsText = readFileSync(corePath, 'utf-8');
  }
  const file = new HsTestFile('source/hs_bridge_core.brs', cachedHsBridgeCoreBrsText);
  file.isPreTranspiled = true;
  return file;
}

function getBenchUtilsFile(): HsTestFile {
  return new HsTestFile(
    'source/bench-utils.ts',
    `
    // hs:no-module
    function ht_return(value: any) {
      hs_native_roku(\`print "[LOG] " "$HSTO$" hs_JSON_stringify(value, invalid, invalid, true)\`);
    }

    function ht_asyncDrain() {
      hs_native_roku('if type(hs_async_drain) = "Function" then : hs_async_drain() : end if');
    }

    function ht_benchMeasure(
      feature: string,
      iterations: number,
      warmupRuns: number,
      sampleRuns: number,
      expectedChecksum: any,
      runOnce: () => any
    ) {
      const clock = CreateObject('roTimespan');
      const warmupMs: number[] = [];
      let lastChecksum: any = undefined;
      for (let w = 0; w < warmupRuns; w++) {
        const t0 = clock.TotalMilliseconds();
        lastChecksum = runOnce();
        warmupMs.push(clock.TotalMilliseconds() - t0);
      }

      const samplesMs: number[] = [];
      let failedChecksum: any = undefined;
      let hasFailed = false;
      for (let s = 0; s < sampleRuns; s++) {
        const t0 = clock.TotalMilliseconds();
        const current = runOnce();
        samplesMs.push(clock.TotalMilliseconds() - t0);
        lastChecksum = current;
        if (current !== expectedChecksum && !hasFailed) {
          failedChecksum = current;
          hasFailed = true;
        }
      }

      return {
        feature: feature,
        iterations: iterations,
        samplesMs: samplesMs,
        warmupMs: warmupMs,
        checksum: hasFailed ? failedChecksum : lastChecksum,
        expectedChecksum: expectedChecksum,
      };
    }

    declare function hs_native_log(...args: any): void;
    declare function hs_native_roku(text: string): void;
    declare function _main(): void;

    export function main() {
      hs_core_init();
      _main();
    }
    `,
  );
}

function getBenchGlobalsFile(): HsTestFile {
  return new HsTestFile(
    'src/globals.d.ts',
    `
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
    declare function ht_return(value: any): void;
    declare function ht_asyncDrain(): void;
    declare function ht_benchMeasure(
      feature: string,
      iterations: number,
      warmupRuns: number,
      sampleRuns: number,
      expectedChecksum: any,
      runOnce: () => any
    ): any;
    interface roTimespan {
      TotalMilliseconds(): number;
      Mark(): void;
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
    declare function CreateObject(type: 'roTimespan'): roTimespan;
    declare function CreateObject(type: 'roByteArray'): roByteArray;
    `,
  );
}

function getBenchmarkBridgeFiles(): HsTestFile[] {
  return [getBenchUtilsFile(), getHsBridgeCoreFile(), getBenchGlobalsFile()];
}

function addInitializationCodeToMain(file: HsTestFile): void {
  if (file.path.endsWith('main.brs')) {
    const mainIndex = file.contents.indexOf('function main()');
    if (mainIndex > -1) {
      file.contents =
        file.contents.slice(0, mainIndex + 15) +
        '\n  hs_createTypeMap()\n' +
        file.contents.slice(mainIndex + 15);
    }
  }
}

async function withMutedOutput<T>(fn: () => Promise<T>): Promise<T> {
  const origInfo = console.info;
  const origDebug = console.debug;
  const origWarn = console.warn;
  const origStdoutWrite = process.stdout.write;

  console.info = () => {
    /* mute noisy compiler/emulator logs during benchmark runs */
  };
  console.debug = () => {
    /* mute */
  };
  console.warn = () => {
    /* mute */
  };
  (process.stdout as any).write = (_chunk: any, _encoding?: any, callback?: any) => {
    if (typeof callback === 'function') {
      callback();
    } else if (typeof _encoding === 'function') {
      _encoding();
    }
    return true;
  };

  try {
    return await fn();
  } finally {
    console.info = origInfo;
    console.debug = origDebug;
    console.warn = origWarn;
    process.stdout.write = origStdoutWrite;
  }
}

export async function executeWorkload(
  workload: BenchmarkWorkload,
  params: WorkloadRunParams,
): Promise<FeatureMeasurement[]> {
  const inputFiles = [...workload.createFiles(params), ...getBenchmarkBridgeFiles()];

  // Step 1: Transpile TypeScript to BrightScript once and measure compile time separately.
  const compileStart = performance.now();
  const { transpiledFiles, compileErrors } = await withMutedOutput(async () => {
    const builder = new ProgramBuilder();
    await builder.runTestFiles(inputFiles, false, workload.configOverrides ?? {});

    const outFiles = inputFiles
      .filter(file => !file.isPreTranspiled)
      .map(file => file.cloneWithTranspiledCode(file.hsFile));

    if (builder.program?.reflectionFile) {
      const reflectionTestFile = new HsTestFile(
        'source/hs_bridge_reflection.brs',
        builder.program.reflectionFile.transpiledCode,
      );
      reflectionTestFile.isGenerated = true;
      reflectionTestFile.isPreTranspiled = true;
      reflectionTestFile.destinationPkgPath = 'hs_bridge_reflection.brs';
      outFiles.push(reflectionTestFile);
    }

    if (builder.program?.bridgeDataFile) {
      const bridgeDataTestFile = new HsTestFile(
        'source/hs_bridge_data.brs',
        builder.program.bridgeDataFile.transpiledCode,
      );
      bridgeDataTestFile.isGenerated = true;
      bridgeDataTestFile.isPreTranspiled = true;
      bridgeDataTestFile.destinationPkgPath = 'hs_bridge_data.brs';
      outFiles.push(bridgeDataTestFile);
    }

    const errors = builder.program
      .getDiagnostics()
      .filter(d => d.severity === 1)
      .map(d => d.message);

    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }

    outFiles.push(...inputFiles.filter(file => file.isPreTranspiled));
    return { transpiledFiles: outFiles, compileErrors: errors };
  });
  const compileMs = Math.round((performance.now() - compileStart) * 1000) / 1000;

  if (compileErrors.length > 0) {
    throw new Error(
      `Benchmark workload "${workload.id}" failed to transpile:\n${compileErrors.join('\n')}`,
    );
  }

  // Step 2: Write transpiled BrightScript files and execute inside brs-engine.
  const baseTmpDir = path.join(getTestTmpFolder(), 'brs-bench');
  if (!existsSync(baseTmpDir)) {
    mkdirSync(baseTmpDir, { recursive: true });
  }
  const runTmpDir = path.join(baseTmpDir, `bench-${process.pid}-${randomUUID()}`);
  mkdirSync(runTmpDir, { recursive: true });

  try {
    for (const file of transpiledFiles) {
      const destinationPath = file.isPreTranspiled ? file.path : file.hsFile.destinationPkgPath;
      const filePath = path.join(runTmpDir, destinationPath);
      const fileDir = path.dirname(filePath);
      if (!existsSync(fileDir)) {
        mkdirSync(fileDir, { recursive: true });
      }
      addInitializationCodeToMain(file);
      writeFileSync(filePath, file.contents, 'utf-8');
      file.realPath = filePath;
    }

    const brs = getBrsEngine();
    let parsedReturnValue: unknown;
    const runtimeErrors: string[] = [];

    await withMutedOutput(async () => {
      const filePaths = transpiledFiles.map(file => file.realPath);
      const payload = brs.createPayloadFromFiles(filePaths, deviceData);
      brs.registerCallback((message: any) => {
        if (typeof message !== 'string') return;
        const commaIdx = message.indexOf(',');
        const mType = commaIdx >= 0 ? message.slice(0, commaIdx) : message;
        if (mType === 'print') {
          const log = message.slice(6);
          if (log.includes('$HSTO$')) {
            const jsonText = log.split('$HSTO$')[1];
            parsedReturnValue = JSON.parse(jsonText);
          }
        } else if (mType === 'error') {
          if (!message.endsWith('- No content')) {
            runtimeErrors.push(message.slice(6).trim());
          }
        }
      });

      await brs.executeFile(payload, deviceData);
    });

    if (runtimeErrors.length > 0) {
      const uniqueErrors = Array.from(new Set(runtimeErrors));
      throw new Error(
        `BrightScript runtime error(s) in workload "${workload.id}":\n${uniqueErrors.join('\n')}`,
      );
    }

    const rawEntries = normalizeRawEntries(parsedReturnValue, workload.id);
    const measurements: FeatureMeasurement[] = [];

    for (const entry of rawEntries) {
      if (entry.checksum !== entry.expectedChecksum) {
        throw new Error(
          `Checksum mismatch for feature "${entry.feature}" in workload "${workload.id}": expected ${String(entry.expectedChecksum)}, got ${String(entry.checksum)}`,
        );
      }
      if (!Array.isArray(entry.samplesMs) || entry.samplesMs.length === 0) {
        throw new Error(
          `Workload "${workload.id}" feature "${entry.feature}" produced no timing samples`,
        );
      }
      const numericSamples = entry.samplesMs.map(Number);
      const stats = computeSampleStats(numericSamples, Number(entry.iterations));

      measurements.push({
        workloadId: workload.id,
        feature: entry.feature,
        iterations: Number(entry.iterations),
        warmupRuns: params.warmupRuns,
        sampleRuns: numericSamples.length,
        samplesMs: numericSamples,
        medianMs: stats.medianMs,
        minMs: stats.minMs,
        maxMs: stats.maxMs,
        meanMs: stats.meanMs,
        usPerOp: stats.usPerOp,
        compileMs,
        checksumPassed: true,
      });
    }

    return measurements;
  } finally {
    rmSync(runTmpDir, { recursive: true, force: true });
  }
}

function normalizeRawEntries(
  returnValue: unknown,
  workloadId: string,
): RawBrsBenchmarkEntry[] {
  if (!returnValue) {
    throw new Error(
      `Benchmark workload "${workloadId}" returned no data. Ensure _main() calls ht_return([...]).`,
    );
  }
  const entries = Array.isArray(returnValue) ? returnValue : [returnValue];
  for (const item of entries) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof (item as any).feature !== 'string' ||
      typeof (item as any).iterations !== 'number'
    ) {
      throw new Error(
        `Benchmark workload "${workloadId}" returned invalid benchmark entry: ${JSON.stringify(item)}`,
      );
    }
  }
  return entries as RawBrsBenchmarkEntry[];
}
