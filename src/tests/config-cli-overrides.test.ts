import { afterEach, describe, it, expect } from 'vitest';
import {
  applyCliParsedStringOverrides,
  normalizeAndResolveConfig,
  parseBuildFlagsString,
  parseTranspileOptionsString
} from '../config-utils';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

const tempDirs: string[] = [];

function writeConfig(config: object): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'hsc-cli-overrides-'));
  const file = path.join(dir, 'hsconfig.json');
  tempDirs.push(dir);
  writeFileSync(file, JSON.stringify(config));
  return file;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('parseBuildFlagsString', () => {
  it('parses two flags', () => {
    expect(parseBuildFlagsString('PERF_A:true, PERF_B:false')).toEqual({
      PERF_A: true,
      PERF_B: false
    });
  });

  it('last duplicate key wins', () => {
    expect(parseBuildFlagsString('PERF_LOG_CV:true, PERF_LOG_CV:false')).toEqual({
      PERF_LOG_CV: false
    });
  });

  it('trims whitespace around segments', () => {
    expect(parseBuildFlagsString('  A : true , B : false')).toEqual({
      A: true,
      B: false
    });
  });

  it('strips optional quotes around keys', () => {
    expect(parseBuildFlagsString('"MY_FLAG":true')).toEqual({ MY_FLAG: true });
  });

  it('returns empty object for empty input', () => {
    expect(parseBuildFlagsString('')).toEqual({});
    expect(parseBuildFlagsString('   ')).toEqual({});
  });

  it('throws on invalid value', () => {
    expect(() => parseBuildFlagsString('X:maybe')).toThrow(/true or false/);
  });

  it('throws on missing colon', () => {
    expect(() => parseBuildFlagsString('notpair')).toThrow(/KEY:true/);
  });
});

describe('parseTranspileOptionsString', () => {
  it('parses logLevel off unquoted', () => {
    const o = parseTranspileOptionsString('logLevel:off');
    expect(o.logLevel).toBe('off');
  });

  it('parses logLevel info and warn quoted', () => {
    expect(parseTranspileOptionsString('logLevel:"info"').logLevel).toBe('info');
    expect(parseTranspileOptionsString('logLevel:"warn"').logLevel).toBe('warn');
  });

  it('parses multiple options', () => {
    const o = parseTranspileOptionsString('logLevel:off, emitLogTimings:false, emitConsoleFilePathPrintStatements:true');
    expect(o.logLevel).toBe('off');
    expect(o.emitLogTimings).toBe(false);
    expect(o.emitConsoleFilePathPrintStatements).toBe(true);
  });

  it('parses remoteLogging', () => {
    expect(parseTranspileOptionsString('remoteLogging:true').remoteLogging).toBe(true);
    expect(parseTranspileOptionsString('remoteLogging:false').remoteLogging).toBe(false);
  });

  it('parses remoteLog', () => {
    expect(parseTranspileOptionsString('remoteLog:true').remoteLog).toBe(true);
    expect(parseTranspileOptionsString('remoteLog:false').remoteLog).toBe(false);
  });

  it('parses optimizeModuleConsts', () => {
    expect(parseTranspileOptionsString('optimizeModuleConsts:true').optimizeModuleConsts).toBe(true);
    expect(parseTranspileOptionsString('optimizeModuleConsts:false').optimizeModuleConsts).toBe(false);
  });

  it('parses optimizeConditionalAssignments', () => {
    expect(parseTranspileOptionsString('optimizeConditionalAssignments:true').optimizeConditionalAssignments).toBe(true);
    expect(parseTranspileOptionsString('optimizeConditionalAssignments:false').optimizeConditionalAssignments).toBe(false);
  });

  it('parses and validates the case-preserving-write flag', () => {
    expect(parseTranspileOptionsString('preserveObjectKeyCase:false').preserveObjectKeyCase).toBe(false);
    expect(parseTranspileOptionsString('preserveObjectKeyCase:true').preserveObjectKeyCase).toBe(true);
    expect(() => parseTranspileOptionsString('preserveObjectKeyCase:maybe')).toThrow(/true or false/);
  });

  it('parses and validates lazyInject', () => {
    expect(parseTranspileOptionsString('lazyInject:false').lazyInject).toBe(false);
    expect(parseTranspileOptionsString('lazyInject:true').lazyInject).toBe(true);
    expect(() => parseTranspileOptionsString('lazyInject:maybe')).toThrow(/true or false/);
  });

  it('throws on non-boolean optimize* value', () => {
    expect(() => parseTranspileOptionsString('optimizeModuleConsts:maybe')).toThrow(/true or false/);
    expect(() => parseTranspileOptionsString('optimizeConditionalAssignments:1')).toThrow(/true or false/);
  });

  it('throws on unknown key', () => {
    expect(() => parseTranspileOptionsString('unknownKey:true')).toThrow(/Unknown transpileOptions key/);
  });

  it('throws on invalid logLevel', () => {
    expect(() => parseTranspileOptionsString('logLevel:verbose')).toThrow(/Invalid transpileOptions logLevel/);
  });
});

describe('applyCliParsedStringOverrides', () => {
  it('parses string buildFlags and transpileOptions into objects', () => {
    const r = applyCliParsedStringOverrides({
      project: 'hsconfig.json',
      buildFlags: 'DEV:true, WEB:false',
      transpileOptions: 'logLevel:info'
    } as any);
    expect(r!.buildFlags).toEqual({ DEV: true, WEB: false });
    expect(r!.transpileOptions).toEqual({ logLevel: 'info' });
  });
});

describe('normalizeAndResolveConfig deep merge', () => {
  it('keeps case-preserving writes off by default and honors project/CLI opt-in', () => {
    expect(normalizeAndResolveConfig({ project: writeConfig({}) } as any).transpileOptions.preserveObjectKeyCase).toBe(false);
    const project = writeConfig({ transpileOptions: { preserveObjectKeyCase: true } });
    expect(normalizeAndResolveConfig({ project } as any).transpileOptions.preserveObjectKeyCase).toBe(true);
    expect(normalizeAndResolveConfig({ project, transpileOptions: { preserveObjectKeyCase: false } } as any).transpileOptions.preserveObjectKeyCase).toBe(false);
  });

  it('keeps lazyInject off by default and honors hsconfig JSON and CLI overrides', () => {
    expect(normalizeAndResolveConfig({ project: writeConfig({}) } as any).transpileOptions.lazyInject).toBe(false);
    const project = writeConfig({ transpileOptions: { lazyInject: true } });
    expect(normalizeAndResolveConfig({ project } as any).transpileOptions.lazyInject).toBe(true);
    expect(normalizeAndResolveConfig({ project, transpileOptions: { lazyInject: false } } as any).transpileOptions.lazyInject).toBe(false);
  });

  it('keeps strictObjectEquality off by default and honors hsconfig JSON and CLI overrides', () => {
    expect(normalizeAndResolveConfig({ project: writeConfig({}) } as any).transpileOptions.strictObjectEquality).toBe(false);
    const project = writeConfig({ transpileOptions: { strictObjectEquality: true } });
    expect(normalizeAndResolveConfig({ project } as any).transpileOptions.strictObjectEquality).toBe(true);
    expect(normalizeAndResolveConfig({ project, transpileOptions: { strictObjectEquality: false } } as any).transpileOptions.strictObjectEquality).toBe(false);
    expect(parseTranspileOptionsString('strictObjectEquality:true')).toEqual({ strictObjectEquality: true });
    expect(parseTranspileOptionsString('strictObjectEquality:false')).toEqual({ strictObjectEquality: false });
  });

  it('merges CLI buildFlags over file without dropping file-only flags', () => {
    const result = normalizeAndResolveConfig({
      project: writeConfig({ buildFlags: { DEV: true, ROKU: true } }),
      buildFlags: { ROKU: false }
    } as any);

    expect(result.buildFlags).toEqual({ DEV: true, ROKU: false });
  });

  it('merges CLI transpileOptions over file without dropping file-only keys', () => {
    const result = normalizeAndResolveConfig({
      project: writeConfig({
        transpileOptions: {
          emitLogTimings: false,
          emitConsoleFilePathPrintStatements: true
        }
      }),
      transpileOptions: { logLevel: 'warn' }
    } as any);

    expect(result.transpileOptions.emitLogTimings).toBe(false);
    expect(result.transpileOptions.emitConsoleFilePathPrintStatements).toBe(true);
    expect(result.transpileOptions.logLevel).toBe(2);
    expect(result.transpileOptions.remoteLogging).toBe(false);
    expect(result.transpileOptions.remoteLog).toBe(false);
  });

  it('defaults optimize* flags to true when absent', () => {
    const result = normalizeAndResolveConfig({
      project: writeConfig({})
    } as any);

    expect(result.transpileOptions.optimizeModuleConsts).toBe(true);
    expect(result.transpileOptions.optimizeConditionalAssignments).toBe(true);
  });

  it('preserves explicit optimize* false through finalize', () => {
    const result = normalizeAndResolveConfig({
      project: writeConfig({
        transpileOptions: { optimizeModuleConsts: false }
      })
    } as any);

    expect(result.transpileOptions.optimizeModuleConsts).toBe(false);
    // a sibling flag left unset still defaults to true
    expect(result.transpileOptions.optimizeConditionalAssignments).toBe(true);
  });

  it('merges CLI optimize* override over file without dropping file-only keys', () => {
    const result = normalizeAndResolveConfig({
      project: writeConfig({
        transpileOptions: { optimizeModuleConsts: false }
      }),
      transpileOptions: { optimizeConditionalAssignments: false }
    } as any);

    expect(result.transpileOptions.optimizeModuleConsts).toBe(false);
    expect(result.transpileOptions.optimizeConditionalAssignments).toBe(false);
  });
});
