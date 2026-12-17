import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { tmpdir } from 'os';
import * as path from 'path';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { installCanvasFallback } from '../../test-utils/canvas-fallback.js';
import type { HsConfig } from '../../HsConfig.js';

installCanvasFallback();

const nodeRequire = createRequire(__filename);
const brsEngineNodeEntry = path.join(
  path.dirname(nodeRequire.resolve('brs-engine/package.json')),
  'bin',
  'brs.node.js'
);

const tempDirs: string[] = [];

afterEach(() => {
  for (const tempDir of tempDirs) {
    rmSync(tempDir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

interface RealBuildRunResult {
  outDir: string;
  readOutFile: (relativePath: string) => string;
  hasOutFile: (relativePath: string) => boolean;
  brsResult: unknown;
  brsErrors: string[];
  exitReason: string;
}

async function buildAndExecuteInBrs(options: {
  sourceFiles: Record<string, string>;
  emittedFiles: string[];
  mainBrs: string;
  transpileOptions?: HsConfig['transpileOptions'];
}): Promise<RealBuildRunResult> {
  const cwd = mkdtempSync(path.join(tmpdir(), 'hsc-imported-rolong-'));
  tempDirs.push(cwd);

  const srcDir = path.join(cwd, 'src');
  const outDir = path.join(cwd, 'out');
  mkdirSync(srcDir, { recursive: true });

  for (const [relPath, contents] of Object.entries(options.sourceFiles)) {
    const absPath = path.join(srcDir, relPath);
    mkdirSync(path.dirname(absPath), { recursive: true });
    writeFileSync(absPath, contents, 'utf8');
  }

  writeFileSync(
    path.join(cwd, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2020',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: false,
          rootDir: 'src',
        },
        include: ['src/**/*.ts'],
      },
      null,
      2
    ),
    'utf8'
  );

  const builder = new ProgramBuilder(true);
  await builder.run({
    cwd,
    rootDir: 'src',
    outDir: 'out',
    tsConfig: 'tsconfig.json',
    files: options.emittedFiles,
    isVirtualBuild: false,
    isWritingFiles: true,
    sourceGenerationOptions: {
      platform: 'roku',
      sourceMode: 'individual',
    },
    transpileOptions: options.transpileOptions,
  });

  const mainPath = path.join(outDir, 'main.brs');
  writeFileSync(mainPath, options.mainBrs, 'utf8');

  const brsFiles = [
    mainPath,
    ...options.emittedFiles.map((file) => path.join(outDir, file.replace(/\.ts$/, '.brs'))),
    path.join(outDir, 'hs_bridge_core.brs'),
    path.join(outDir, 'hs_bridge_reflection.brs'),
    path.join(outDir, 'hs_bridge_data.brs'),
  ];

  delete nodeRequire.cache[nodeRequire.resolve(brsEngineNodeEntry)];
  const brs = nodeRequire(brsEngineNodeEntry);

  const brsErrors: string[] = [];
  let brsResult: unknown;
  let exitReason = '';

  brs.registerCallback((msg: string) => {
    if (typeof msg !== 'string') return;
    if (msg.startsWith('print,')) {
      const text = msg.slice('print,'.length).trim();
      if (text.startsWith('RESULT_JSON:')) {
        brsResult = JSON.parse(text.slice('RESULT_JSON:'.length));
      }
    } else if (msg.startsWith('error,')) {
      brsErrors.push(msg.slice('error,'.length));
    } else if (msg.startsWith('end,')) {
      exitReason = msg.slice('end,'.length).trim();
    }
  });

  const payload = brs.createPayloadFromFiles(brsFiles, {});
  await brs.executeFile(payload);

  return {
    outDir,
    readOutFile: (relativePath: string) => readFileSync(path.join(outDir, relativePath), 'utf8'),
    hasOutFile: (relativePath: string) => existsSync(path.join(outDir, relativePath)),
    brsResult,
    brsErrors,
    exitReason,
  };
}

describe('Imported roLongInteger parameter reads', () => {
  it('matches TypeScript for imported roLongInteger parameters without emitting the type-only module', async () => {
    type RoLong = number & { __brand: 'roLongInteger' };
    class ReferenceClock {
      private read(ms: RoLong) {
        const seconds = (ms / 1000) as RoLong;
        return seconds;
      }
      sample() {
        return this.read(60000 as RoLong);
      }
      readLarge(ms: RoLong) {
        return this.read(ms);
      }
    }

    const tsClock = new ReferenceClock();
    const expected = {
      sample: tsClock.sample(),
      above32: String(tsClock.readLarge(6000000000000 as RoLong)),
      epochSec: String(tsClock.readLarge(1700000000000 as RoLong)),
    };

    const run = await buildAndExecuteInBrs({
      sourceFiles: {
        'brs-api.ts': `export type roLongInteger = number & { __brand: 'roLongInteger' };\n`,
        'probe.ts': `
import { roLongInteger } from './brs-api';
export class Clock {
  private read(ms: roLongInteger) {
    const seconds = ms / 1000 as roLongInteger;
    return seconds;
  }
  sample() {
    return this.read(60000 as roLongInteger);
  }
  readLarge(ms: roLongInteger) {
    return this.read(ms);
  }
}
`,
      },
      emittedFiles: ['probe.ts'],
      mainBrs: `
sub Main()
  hs_core_init()
  clock = __hs_m_probe_1().Clock()
  payload = {
    sample: clock.sample(),
    above32: hs_numberToString(clock.readLarge(6000000000000&)),
    epochSec: hs_numberToString(clock.readLarge(1700000000000&))
  }
  print "RESULT_JSON:" + FormatJson(payload)
end sub
`,
    });

    expect(run.hasOutFile('brs-api.brs')).toBe(false);
    expect(run.brsErrors).toEqual([]);
    expect(run.exitReason).toBe('EXIT_USER_NAV');
    expect(run.brsResult).toEqual(expected);

    const probeBrs = run.readOutFile('probe.brs');
    expect(probeBrs).toMatch(/instance\.read = function\(ms&\)/);
    expect(probeBrs).toMatch(/seconds& = ms& \/ 1000/);
    expect(probeBrs).toMatch(/return seconds&/);
    expect(probeBrs).not.toMatch(/= ms \/ 1000/);
  });

  it('matches JavaScript Date on the HsDate timestamp path with non-emitted brs-api.ts', async () => {
    const epochMs = 1700000000000;
    const jsDate = new Date(epochMs);
    const expected = {
      fromCtorTime: String(jsDate.getTime()),
      fromStaticTime: String(jsDate.getTime()),
      year: jsDate.getUTCFullYear(),
      month: jsDate.getUTCMonth(),
      date: jsDate.getUTCDate(),
      hours: jsDate.getUTCHours(),
      minutes: jsDate.getUTCMinutes(),
      seconds: jsDate.getUTCSeconds(),
    };

    const run = await buildAndExecuteInBrs({
      sourceFiles: {
        'globals.d.ts': `declare function CreateObject<T = any>(name: string): T;\n`,
        'brs-api.ts': `
export type roLongInteger = number & { __brand: 'roLongInteger' };
export interface ISGRODateTime {
  FromSeconds(numSeconds: number): void;
  AsSeconds(): number;
  GetYear(): number;
  GetMonth(): number;
  GetDayOfMonth(): number;
  GetHours(): number;
  GetMinutes(): number;
  GetSeconds(): number;
}
`,
        'hs-date-probe.ts': `
import { ISGRODateTime, roLongInteger } from './brs-api';

export type HsDateInit = string | number | HsDateProbe | undefined | roLongInteger;

export class HsDateProbe {
  private utcDate: ISGRODateTime;

  static fromTimestamp(ms: roLongInteger): HsDateProbe {
    return new HsDateProbe(ms);
  }

  constructor(year: HsDateInit = undefined) {
    this.utcDate = CreateObject<ISGRODateTime>('roDateTime');
    if (typeof year === 'number') {
      this.fromTimestamp(year as roLongInteger);
    }
  }

  private fromTimestamp(ms: roLongInteger) {
    const secondsLong = ms / 1000 as roLongInteger;
    this.utcDate.FromSeconds(secondsLong);
  }

  getTime(): roLongInteger {
    const seconds = this.utcDate.AsSeconds() as roLongInteger;
    return seconds * 1000 as roLongInteger;
  }

  getUTCFullYear(): number {
    return this.utcDate.GetYear();
  }

  getUTCMonth(): number {
    return this.utcDate.GetMonth() - 1;
  }

  getUTCDate(): number {
    return this.utcDate.GetDayOfMonth();
  }

  getUTCHours(): number {
    return this.utcDate.GetHours();
  }

  getUTCMinutes(): number {
    return this.utcDate.GetMinutes();
  }

  getUTCSeconds(): number {
    return this.utcDate.GetSeconds();
  }
}

export class DirectLongCtor {
  constructor(public ms: roLongInteger) {}
  seconds(): roLongInteger {
    return this.ms / 1000 as roLongInteger;
  }
}
`,
      },
      emittedFiles: ['hs-date-probe.ts'],
      mainBrs: `
sub Main()
  hs_core_init()
  modRef = __hs_m_hs_date_probe_1()
  fromCtor = modRef.HsDateProbe(1700000000000&)
  fromStatic = modRef.hs_staticMembers["HsDateProbe.fromTimestamp"](1700000000000&)
  directCtor = modRef.DirectLongCtor(6000000000000&)
  payload = {
    fromCtorTime: hs_numberToString(fromCtor.getTime()),
    fromStaticTime: hs_numberToString(fromStatic.getTime()),
    directSeconds: hs_numberToString(directCtor.seconds()),
    year: fromStatic.getUTCFullYear(),
    month: fromStatic.getUTCMonth(),
    date: fromStatic.getUTCDate(),
    hours: fromStatic.getUTCHours(),
    minutes: fromStatic.getUTCMinutes(),
    seconds: fromStatic.getUTCSeconds()
  }
  print "RESULT_JSON:" + FormatJson(payload)
end sub
`,
    });

    expect(run.hasOutFile('brs-api.brs')).toBe(false);
    expect(run.brsErrors).toEqual([]);
    expect(run.exitReason).toBe('EXIT_USER_NAV');
    expect(run.brsResult).toEqual({
      ...expected,
      directSeconds: '6000000000',
    });

    const dateBrs = run.readOutFile('hs-date-probe.brs');
    expect(dateBrs).toMatch(/instance\.fromTimestamp = function\(ms&\)/);
    expect(dateBrs).toMatch(/secondsLong& = ms& \/ 1000/);
    expect(dateBrs).toMatch(/m\.utcDate\.FromSeconds\(secondsLong&\)/);
    expect(dateBrs).toMatch(/m\.hs_staticMembers\["HsDateProbe\.fromTimestamp"\] = function\(ms&\)/);
    expect(dateBrs).toMatch(/return __hs_m_hs_date_probe_1\(\)\.HsDateProbe\(ms&\)/);
    expect(dateBrs).toMatch(/module\.DirectLongCtor = function\(ms&\)/);
    expect(dateBrs).toMatch(/instance\.constructor\(ms&\)/);
    expect(dateBrs).toMatch(/m\.ms = ms&/);
  });

  it('keeps local roLongInteger brand declarations working identically', async () => {
    const run = await buildAndExecuteInBrs({
      sourceFiles: {
        'probe.ts': `
type roLongInteger = number & { __brand: 'roLongInteger' };
export class Clock {
  private read(ms: roLongInteger) {
    const seconds = ms / 1000 as roLongInteger;
    return seconds;
  }
  sample() {
    return this.read(60000 as roLongInteger);
  }
  readLarge(ms: roLongInteger) {
    return this.read(ms);
  }
}
`,
      },
      emittedFiles: ['probe.ts'],
      mainBrs: `
sub Main()
  hs_core_init()
  clock = __hs_m_probe_1().Clock()
  payload = {
    sample: clock.sample(),
    above32: hs_numberToString(clock.readLarge(6000000000000&))
  }
  print "RESULT_JSON:" + FormatJson(payload)
end sub
`,
    });

    expect(run.brsErrors).toEqual([]);
    expect(run.exitReason).toBe('EXIT_USER_NAV');
    expect(run.brsResult).toEqual({ sample: 60, above32: '6000000000' });

    const probeBrs = run.readOutFile('probe.brs');
    expect(probeBrs).toMatch(/instance\.read = function\(ms&\)/);
    expect(probeBrs).toMatch(/seconds& = ms& \/ 1000/);
  });

  it('handles aliased imports, narrowing, closures, and ignores other numeric brands', async () => {
    const run = await buildAndExecuteInBrs({
      sourceFiles: {
        'brs-api.ts': `
export type roLongInteger = number & { __brand: 'roLongInteger' };
export type UserId = number & { __brand: 'UserId' };
`,
        'probe.ts': `
import { roLongInteger as LongInt, UserId } from './brs-api';
export class AliasedClock {
  readWithClosure(ms: LongInt) {
    if (ms === (0 as LongInt)) {
      return ms;
    }
    const compute = () => ms / 1000 as LongInt;
    return compute();
  }
  readUserId(id: UserId) {
    return id + 1;
  }
}
`,
      },
      emittedFiles: ['probe.ts'],
      mainBrs: `
sub Main()
  hs_core_init()
  clock = __hs_m_probe_1().AliasedClock()
  payload = {
    zero: hs_numberToString(clock.readWithClosure(0&)),
    large: hs_numberToString(clock.readWithClosure(6000000000000&)),
    userId: clock.readUserId(41)
  }
  print "RESULT_JSON:" + FormatJson(payload)
end sub
`,
    });

    expect(run.hasOutFile('brs-api.brs')).toBe(false);
    expect(run.brsErrors).toEqual([]);
    expect(run.exitReason).toBe('EXIT_USER_NAV');
    expect(run.brsResult).toEqual({
      zero: '0',
      large: '6000000000',
      userId: 42,
    });

    const probeBrs = run.readOutFile('probe.brs');
    expect(probeBrs).toMatch(/instance\.readWithClosure = function\(ms&\)/);
    expect(probeBrs).toMatch(/instance\.readUserId = function\(id\)/);
    expect(probeBrs).not.toMatch(/id&/);
  });

  it('preserves imported roLongInteger parameter reads with opt-in async/await enabled', async () => {
    const promisesStubCode = readFileSync(
      path.resolve(__dirname, '../closures/promises-stub.ts'),
      'utf8'
    );
    const run = await buildAndExecuteInBrs({
      sourceFiles: {
        'promises.ts': promisesStubCode,
        'brs-api.ts': `export type roLongInteger = number & { __brand: 'roLongInteger' };\n`,
        'probe.ts': `
import { roLongInteger } from './brs-api';
import { HsPromise } from './promises';
export class Clock {
  private read(ms: roLongInteger) {
    const seconds = ms / 1000 as roLongInteger;
    return seconds;
  }
  sample() {
    return this.read(60000 as roLongInteger);
  }
  async sampleAsync(): Promise<number> {
    const v = await HsPromise.resolve(this.read(6000000000000 as roLongInteger));
    return v;
  }
}
export function runAsyncSample(): { sync_sample: number; async_large: string } {
  const clock = new Clock();
  const out = { sync_sample: clock.sample(), async_large: '' };
  clock.sampleAsync().then((v) => {
    out.async_large = String(v);
  });
  return out;
}
`,
      },
      emittedFiles: ['probe.ts', 'promises.ts'],
      transpileOptions: {
        enableAsyncAwait: true,
      },
      mainBrs: `
sub Main()
  hs_core_init()
  out = __hs_m_probe_1().runAsyncSample()
  hs_async_drain()
  print "RESULT_JSON:" + FormatJson(out)
end sub
`,
    });

    expect(run.hasOutFile('brs-api.brs')).toBe(false);
    expect(run.brsErrors).toEqual([]);
    expect(run.exitReason).toBe('EXIT_USER_NAV');
    expect(run.brsResult).toEqual({
      sync_sample: 60,
      async_large: '6000000000',
    });
  });
});
