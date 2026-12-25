import {
  readFileSync
} from 'fs';
import * as fsExtra from 'fs-extra';

import { ParseError, parse as parseJsonc, printParseErrorCode } from 'jsonc-parser';
import * as os from 'os';
import * as path from 'path';
import { LogLevel } from 'roku-deploy/dist/Logger.js';
import { DiagnosticMessages } from './DiagnosticMessages.js';
import { HsConfig, FinalizedHsConfig, SourceGenerationOptions, TranspileOptions } from './HsConfig.js';
import { HsDiagnostic } from './interfaces.js';
import { getRangeFromOffsetLength, getConfigFilePath } from './utils.js';
import { logLevelByName } from './emitter/TranspileState.js';
import { getTestTmpFolder } from './utils.js';
import { normalizeDiagnosticCode } from './diagnostic-code-utils.js';

const TRANSPILE_LOG_LEVELS = new Set(['off', 'log', 'error', 'warn', 'info', 'debug', 'trace']);
const HSC_CONFIG_ENV = 'HSC_CONFIG';
const PERSISTENT_DIAGNOSTIC_CONFIG_FIELDS = new Set([
  'diagnosticLevel',
  'diagnosticFilters',
  'diagnosticExcludePaths',
  'diagnosticSeverityOverrides'
]);
const DIAGNOSTIC_LEVELS_BY_NAME: Record<string, NonNullable<HsConfig['diagnosticLevel']>> = {
  error: 'error',
  warn: 'warn',
  info: 'info',
  hint: 'hint',
  transpileerror: 'transpileError'
};
const DIAGNOSTIC_SEVERITIES = new Set(['error', 'warn', 'info', 'hint']);

export type PersistentDiagnosticConfig = Partial<Pick<
  HsConfig,
  'diagnosticLevel' | 'diagnosticFilters' | 'diagnosticExcludePaths' | 'diagnosticSeverityOverrides'
>>;

export interface HscConfigPathInfo {
  path: string;
  explicit: boolean;
}

/**
 * Comma-separated KEY:true|false. Last duplicate key wins. Whitespace around segments is trimmed.
 * Example: `PERF_A:true, PERF_B:false, PERF_A:false` → PERF_A is false.
 */
export function parseBuildFlagsString(input: string): Record<string, boolean> {
  const trimmed = input.trim();
  if (trimmed === '') {
    return {};
  }
  const out: Record<string, boolean> = {};
  for (const segment of trimmed.split(',')) {
    const seg = segment.trim();
    if (seg === '') {
      continue;
    }
    const colon = seg.indexOf(':');
    if (colon < 0) {
      throw new Error(`Invalid --buildFlags segment "${seg}": expected KEY:true or KEY:false`);
    }
    const key = stripOptionalQuotes(seg.slice(0, colon).trim());
    if (key === '') {
      throw new Error(`Invalid --buildFlags segment "${seg}": empty key`);
    }
    const rawVal = seg.slice(colon + 1).trim().toLowerCase();
    if (rawVal !== 'true' && rawVal !== 'false') {
      throw new Error(`Invalid --buildFlags value for "${key}": expected true or false, got "${seg.slice(colon + 1).trim()}"`);
    }
    out[key] = rawVal === 'true';
  }
  return out;
}

function stripOptionalQuotes(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1);
  }
  return s;
}

/**
 * Comma-separated key:value pairs for transpileOptions. Supports quoted values, e.g. logLevel:"off".
 * Booleans: emitLogTimings, emitConsoleFilePathPrintStatements, remoteLogging, remoteLog, includeComments, indent, generateIndividualSourceWhenBundling, optimizeModuleConsts, optimizeConditionalAssignments, preserveObjectKeyCase, enableAsyncAwait, lazyInject, strictObjectEquality.
 */
export function parseTranspileOptionsString(input: string): Partial<TranspileOptions> {
  const trimmed = input.trim();
  if (trimmed === '') {
    return {};
  }
  const out: Partial<TranspileOptions> = {};
  for (const segment of splitCommaSeparatedSegments(trimmed)) {
    const seg = segment.trim();
    if (seg === '') {
      continue;
    }
    const colon = seg.indexOf(':');
    if (colon < 0) {
      throw new Error(`Invalid --transpileOptions segment "${seg}": expected key:value`);
    }
    const key = stripOptionalQuotes(seg.slice(0, colon).trim());
    if (key === '') {
      throw new Error(`Invalid --transpileOptions segment "${seg}": empty key`);
    }
    let valueRaw = seg.slice(colon + 1).trim();
    if (valueRaw.startsWith('"')) {
      const endQuote = valueRaw.indexOf('"', 1);
      if (endQuote < 0) {
        throw new Error(`Invalid --transpileOptions value for "${key}": missing closing quote`);
      }
      valueRaw = valueRaw.slice(1, endQuote);
    }
    applyTranspileOptionKey(out, key, valueRaw);
  }
  return out;
}

/** Split on commas not inside double-quoted strings (simple scan). */
function splitCommaSeparatedSegments(input: string): string[] {
  const parts: string[] = [];
  let i = 0;
  let start = 0;
  let inQuote = false;
  while (i < input.length) {
    const c = input[i];
    if (c === '"') {
      inQuote = !inQuote;
    } else if (c === ',' && !inQuote) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  parts.push(input.slice(start));
  return parts;
}

function applyTranspileOptionKey(out: Partial<TranspileOptions>, key: string, valueRaw: string): void {
  const lower = valueRaw.toLowerCase();
  switch (key) {
    case 'logLevel': {
      const lv = lower;
      if (!TRANSPILE_LOG_LEVELS.has(lv)) {
        throw new Error(`Invalid transpileOptions logLevel "${valueRaw}". Use: ${[...TRANSPILE_LOG_LEVELS].join(', ')}`);
      }
      out.logLevel = lv as TranspileOptions['logLevel'];
      break;
    }
    case 'emitLogTimings':
    case 'emitConsoleFilePathPrintStatements':
    case 'remoteLogging':
    case 'remoteLog':
    case 'includeComments':
    case 'indent':
    case 'generateIndividualSourceWhenBundling':
    case 'optimizeModuleConsts':
    case 'optimizeConditionalAssignments':
    case 'preserveObjectKeyCase':
    case 'enableAsyncAwait':
    case 'lazyInject':
    case 'strictObjectEquality':
      if (lower !== 'true' && lower !== 'false') {
        throw new Error(`Invalid transpileOptions ${key}: expected true or false`);
      }
      (out as any)[key] = lower === 'true';
      break;
    default:
      throw new Error(`Unknown transpileOptions key "${key}"`);
  }
}

/**
 * If buildFlags / transpileOptions are CLI strings, parse them into objects (hosanna-transpiler CLI).
 */
export function applyCliParsedStringOverrides(options: HsConfig | undefined): HsConfig | undefined {
  if (!options) {
    return options;
  }
  const o = { ...options } as HsConfig & { buildFlags?: unknown; transpileOptions?: unknown };
  if (typeof o.buildFlags === 'string') {
    o.buildFlags = parseBuildFlagsString(o.buildFlags);
  }
  if (typeof o.transpileOptions === 'string') {
    o.transpileOptions = parseTranspileOptionsString(o.transpileOptions);
  }
  return o as HsConfig;
}

export function getGlobalHscConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = os.homedir()
): HscConfigPathInfo {
  const explicitConfigPath = env[HSC_CONFIG_ENV]?.trim();
  if (explicitConfigPath) {
    if (!path.isAbsolute(explicitConfigPath)) {
      throw new Error(`${HSC_CONFIG_ENV} must be an absolute path; received "${explicitConfigPath}"`);
    }
    return {
      path: explicitConfigPath,
      explicit: true
    };
  }
  return {
    path: path.join(homeDir, '.hsc', 'config.json'),
    explicit: false
  };
}

export function findLocalHscConfigPath(projectCwd: string, compilerCwd = process.cwd()): string | undefined {
  const stopDir = path.resolve(projectCwd);
  let currentDir = path.resolve(compilerCwd);

  if (!isPathInsideOrEqual(currentDir, stopDir)) {
    currentDir = stopDir;
  }

  while (true) {
    const candidate = path.join(currentDir, '.hsc', 'config.json');
    if (fsExtra.pathExistsSync(candidate)) {
      return candidate;
    }
    if (currentDir === stopDir) {
      return undefined;
    }
    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir || !isPathInsideOrEqual(parentDir, stopDir)) {
      return undefined;
    }
    currentDir = parentDir;
  }
}

function isPathInsideOrEqual(childPath: string, parentPath: string): boolean {
  const relativePath = path.relative(parentPath, childPath);
  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
}

export function loadPersistentDiagnosticConfig(
  configFilePath: string | undefined,
  options: { explicit?: boolean } = {}
): PersistentDiagnosticConfig | undefined {
  if (!configFilePath) {
    return undefined;
  }

  if (!fsExtra.pathExistsSync(configFilePath)) {
    if (options.explicit === true) {
      throw new Error(`Persistent hsc config file not found: ${configFilePath}`);
    }
    return undefined;
  }

  let configFileContents: string;
  try {
    configFileContents = readFileSync(configFilePath).toString();
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    throw new Error(`Failed to read persistent hsc config at ${configFilePath}: ${message}`);
  }

  const parseErrors = [] as ParseError[];
  const parsedConfig = parseJsonc(configFileContents, parseErrors, {
    allowEmptyContent: true,
    allowTrailingComma: true,
    disallowComments: false
  }) ?? {};

  if (parseErrors.length > 0) {
    throw new Error(
      `Invalid persistent hsc config JSON at ${configFilePath}: ${printParseErrorCode(parseErrors[0].error)}`
    );
  }

  return validatePersistentDiagnosticConfig(parsedConfig, configFilePath);
}

function validatePersistentDiagnosticConfig(rawConfig: unknown, configFilePath: string): PersistentDiagnosticConfig {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    throw new Error(`Invalid persistent hsc config at ${configFilePath}: expected a JSON object`);
  }

  const source = rawConfig as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    if (!PERSISTENT_DIAGNOSTIC_CONFIG_FIELDS.has(key)) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: unsupported field "${key}"`);
    }
  }

  const result: PersistentDiagnosticConfig = {};

  if (source.diagnosticLevel !== undefined) {
    if (typeof source.diagnosticLevel !== 'string') {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticLevel must be a string`);
    }
    const diagnosticLevel = DIAGNOSTIC_LEVELS_BY_NAME[source.diagnosticLevel.toLowerCase()];
    if (!diagnosticLevel) {
      throw new Error(
        `Invalid persistent hsc config at ${configFilePath}: diagnosticLevel must be one of error, warn, info, hint, transpileError`
      );
    }
    result.diagnosticLevel = diagnosticLevel;
  }

  if (source.diagnosticExcludePaths !== undefined) {
    if (!Array.isArray(source.diagnosticExcludePaths) || !source.diagnosticExcludePaths.every(x => typeof x === 'string')) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticExcludePaths must be an array of strings`);
    }
    result.diagnosticExcludePaths = [...source.diagnosticExcludePaths];
  }

  if (source.diagnosticSeverityOverrides !== undefined) {
    if (
      !source.diagnosticSeverityOverrides ||
      typeof source.diagnosticSeverityOverrides !== 'object' ||
      Array.isArray(source.diagnosticSeverityOverrides)
    ) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticSeverityOverrides must be an object`);
    }

    const overrides: NonNullable<PersistentDiagnosticConfig['diagnosticSeverityOverrides']> = {};
    for (const [rawCode, rawSeverity] of Object.entries(source.diagnosticSeverityOverrides as Record<string, unknown>)) {
      const code = normalizeDiagnosticCode(rawCode);
      if (!code) {
        throw new Error(`Invalid persistent hsc config at ${configFilePath}: invalid diagnostic code "${rawCode}"`);
      }
      if (typeof rawSeverity !== 'string') {
        throw new Error(`Invalid persistent hsc config at ${configFilePath}: severity for ${rawCode} must be a string`);
      }
      const severity = rawSeverity.toLowerCase();
      if (!DIAGNOSTIC_SEVERITIES.has(severity)) {
        throw new Error(
          `Invalid persistent hsc config at ${configFilePath}: severity for ${rawCode} must be one of error, warn, info, hint`
        );
      }
      overrides[code] = severity as NonNullable<PersistentDiagnosticConfig['diagnosticSeverityOverrides']>[string];
    }
    result.diagnosticSeverityOverrides = overrides;
  }

  if (source.diagnosticFilters !== undefined) {
    if (!Array.isArray(source.diagnosticFilters)) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticFilters must be an array`);
    }
    result.diagnosticFilters = source.diagnosticFilters.map((filter, index) => {
      return validatePersistentDiagnosticFilter(filter, configFilePath, index);
    });
  }

  return result;
}

function validatePersistentDiagnosticFilter(
  filter: unknown,
  configFilePath: string,
  index: number
): NonNullable<PersistentDiagnosticConfig['diagnosticFilters']>[number] {
  if (typeof filter === 'number' || typeof filter === 'string') {
    const code = normalizeDiagnosticCode(filter);
    if (!code) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: invalid diagnosticFilters[${index}] code "${filter}"`);
    }
    return code;
  }

  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
    throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticFilters[${index}] must be a code or object`);
  }

  const filterObject = filter as Record<string, unknown>;
  const allowedKeys = new Set(['src', 'codes']);
  for (const key of Object.keys(filterObject)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: unsupported diagnosticFilters[${index}] field "${key}"`);
    }
  }

  const hasSrc = Object.prototype.hasOwnProperty.call(filterObject, 'src');
  const hasCodes = Object.prototype.hasOwnProperty.call(filterObject, 'codes');
  if (!hasSrc && !hasCodes) {
    throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticFilters[${index}] requires src or codes`);
  }

  const result: { src?: string; codes?: (number | string)[] } = {};
  if (hasSrc) {
    if (typeof filterObject.src !== 'string') {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticFilters[${index}].src must be a string`);
    }
    result.src = filterObject.src;
  }

  if (hasCodes) {
    if (!Array.isArray(filterObject.codes)) {
      throw new Error(`Invalid persistent hsc config at ${configFilePath}: diagnosticFilters[${index}].codes must be an array`);
    }
    result.codes = filterObject.codes.map((rawCode, codeIndex) => {
      if (typeof rawCode !== 'number' && typeof rawCode !== 'string') {
        throw new Error(
          `Invalid persistent hsc config at ${configFilePath}: diagnosticFilters[${index}].codes[${codeIndex}] must be a code`
        );
      }
      const code = normalizeDiagnosticCode(rawCode);
      if (!code) {
        throw new Error(
          `Invalid persistent hsc config at ${configFilePath}: invalid diagnosticFilters[${index}].codes[${codeIndex}] code "${rawCode}"`
        );
      }
      return code;
    });
  }

  if (result.src && result.codes) {
    return { src: result.src, codes: result.codes };
  }
  if (result.src) {
    return { src: result.src };
  }
  return { codes: result.codes ?? [] };
}

export function loadConfigFile(configFilePath: string | undefined, parentProjectPaths?: string[], cwd = process.cwd()): HsConfig | undefined {
  if (configFilePath) {
    //if the config file path starts with question mark, then it's optional. return undefined if it doesn't exist
    if (configFilePath.startsWith('?')) {
      //remove leading question mark
      configFilePath = configFilePath.substring(1);
      if (fsExtra.pathExistsSync(path.resolve(cwd, configFilePath)) === false) {
        return undefined;
      }
    }
    //keep track of the inheritance chain
    parentProjectPaths = parentProjectPaths ? parentProjectPaths : [];
    configFilePath = path.resolve(cwd, configFilePath);
    if (parentProjectPaths?.includes(configFilePath)) {
      parentProjectPaths.push(configFilePath);
      parentProjectPaths.reverse();
      throw new Error('Circular dependency detected: "' + parentProjectPaths.join('" => ') + '"');
    }
    //load the project file
    const projectFileContents = readFileSync(configFilePath).toString();
    const parseErrors = [] as ParseError[];
    const projectConfig = parseJsonc(projectFileContents, parseErrors, {
      allowEmptyContent: true,
      allowTrailingComma: true,
      disallowComments: false
    }) as HsConfig ?? {};
    if (parseErrors.length > 0) {
      const err = parseErrors[0];
      const diagnostic = {
        ...DiagnosticMessages.hsConfigJsonHasSyntaxErrors(printParseErrorCode(parseErrors[0].error)),
        file: {
          srcPath: configFilePath
        },
        range: getRangeFromOffsetLength(projectFileContents, err.offset, err.length)
      } as HsDiagnostic;
      throw diagnostic;
    }

    const projectFileCwd = path.dirname(configFilePath);

    const result: HsConfig = projectConfig;
    //if the project has a base file, load it
    const ancestors = parentProjectPaths ? parentProjectPaths : [];
    ancestors.push(configFilePath);
    (result as any)._ancestors = parentProjectPaths;

    //make any paths in the config absolute (relative to the CURRENT config file)
    if (result.rootDir) {
      result.rootDir = path.resolve(projectFileCwd, result.rootDir);
    }
    if (result.cwd) {
      result.cwd = path.resolve(projectFileCwd, result.cwd);
    }
    return result;
  }
}

function mergeHsConfigLayer(base: HsConfig, overlay: HsConfig | undefined): HsConfig {
  if (!overlay) {
    return { ...base };
  }

  const cleanOverlay = Object.fromEntries(
    Object.entries(overlay).filter(([, value]) => value !== undefined)
  ) as HsConfig;
  const result = Object.assign({}, base, cleanOverlay) as HsConfig;

  if (overlay.buildFlags !== undefined) {
    result.buildFlags = { ...(base.buildFlags ?? {}), ...(overlay.buildFlags ?? {}) };
  }
  if (overlay.transpileOptions !== undefined) {
    result.transpileOptions = { ...(base.transpileOptions ?? {}), ...(overlay.transpileOptions ?? {}) };
  }
  if (overlay.diagnosticSeverityOverrides !== undefined) {
    result.diagnosticSeverityOverrides = {
      ...(base.diagnosticSeverityOverrides ?? {}),
      ...normalizeDiagnosticSeverityOverrideKeys(overlay.diagnosticSeverityOverrides)
    };
  } else if (base.diagnosticSeverityOverrides !== undefined) {
    result.diagnosticSeverityOverrides = normalizeDiagnosticSeverityOverrideKeys(base.diagnosticSeverityOverrides);
  }

  return result;
}

function normalizeDiagnosticSeverityOverrideKeys(
  overrides: HsConfig['diagnosticSeverityOverrides']
): HsConfig['diagnosticSeverityOverrides'] {
  if (!overrides) {
    return overrides;
  }
  const normalized: NonNullable<HsConfig['diagnosticSeverityOverrides']> = {};
  for (const [rawCode, severity] of Object.entries(overrides)) {
    const code = normalizeDiagnosticCode(rawCode) ?? rawCode;
    normalized[code] = severity;
  }
  return normalized;
}

function getProjectConfigPath(config: HsConfig | undefined): string | undefined {
  if (!config || !config.project) {
    return getConfigFilePath(config?.cwd);
  }
  return path.resolve(config.cwd ?? process.cwd(), config.project);
}

function getEffectiveProjectCwd(
  inputConfig: HsConfig | undefined,
  projectConfigPath: string | undefined,
  projectConfig: HsConfig | undefined
): string {
  if (inputConfig?.cwd) {
    return path.resolve(process.cwd(), inputConfig.cwd);
  }
  if (projectConfig?.cwd) {
    return projectConfig.cwd;
  }
  if (projectConfigPath) {
    return path.dirname(projectConfigPath);
  }
  return process.cwd();
}

/**
 * Given a HsConfig object, start with defaults,
 * merge with hsconfig.json and the provided options.
 * @param config a bsconfig object to use as the baseline for the resulting config
 */
export function normalizeAndResolveConfig(config: HsConfig | undefined): FinalizedHsConfig {
  let result: HsConfig = normalizeConfig({});

  const projectConfigPath = getProjectConfigPath(config);
  const projectConfig = projectConfigPath ? loadConfigFile(projectConfigPath, undefined, config?.cwd) : undefined;
  result.project = config?.project ?? projectConfigPath;

  const globalHscConfigPath = getGlobalHscConfigPath();
  const globalHscConfig = loadPersistentDiagnosticConfig(globalHscConfigPath.path, {
    explicit: globalHscConfigPath.explicit
  });
  result = mergeHsConfigLayer(result, globalHscConfig);

  const effectiveProjectCwd = getEffectiveProjectCwd(config, projectConfigPath, projectConfig);
  const compilerCwd = config?.cwd ? path.resolve(process.cwd(), config.cwd) : process.cwd();
  const localHscConfigPath = findLocalHscConfigPath(effectiveProjectCwd, compilerCwd);
  const localHscConfig = loadPersistentDiagnosticConfig(localHscConfigPath);
  result = mergeHsConfigLayer(result, localHscConfig);

  result = mergeHsConfigLayer(result, projectConfig);
  result = mergeHsConfigLayer(result, config ?? {});

  if (config?.project === undefined) {
    result.project = projectConfigPath;
  }
  result.rootDir = result.rootDir ?? '';
  return normalizeConfig(result);
}

/**
 * The hosanna-core runtime profile: the explicit set of source globs every
 * standalone target (game runtime, node libraries) needs. Targets opt in with
 * `includeHosannaCore: true` instead of hand-picking core files per hsconfig.
 */
export const DEFAULT_HOSANNA_CORE_FILES = [
  'src/hosanna-bridge-core/**/*.ts',
  'src/hosanna-bridge-targets/common/lib/RokuSystemService.ts',
];

function applyHosannaCoreProfile(
  config: HsConfig,
  files: NonNullable<HsConfig['files']>
): NonNullable<HsConfig['files']> {
  if (config.includeHosannaCore !== true) {
    return files;
  }
  const coreFiles = config.hosannaCoreFiles ?? DEFAULT_HOSANNA_CORE_FILES;
  const existing = new Set(files.filter(item => typeof item === 'string'));
  return [...coreFiles.filter(glob => !existing.has(glob)), ...files];
}

/**
 * Set defaults for any missing items
 * @param config a bsconfig object to use as the baseline for the resulting config
 */
export function normalizeConfig(config: HsConfig | undefined): FinalizedHsConfig {
  config = config ?? {} as HsConfig;

  const cwd = config.cwd ?? process.cwd();

  let logLevel: LogLevel = LogLevel.log;

  if (typeof config.logLevel === 'string') {
    logLevel = logLevelByName[(config.logLevel as string).toLowerCase() as keyof typeof LogLevel] ?? LogLevel.log;

  }

  // env override for maxSecondsBeforeTimeout
  const envTimeout = process.env.HSC_MAX_SECONDS_BEFORE_TIMEOUT;
  const maxSecondsBeforeTimeout = typeof envTimeout === 'string' && envTimeout.trim() !== ''
    ? Number(envTimeout)
    : config.maxSecondsBeforeTimeout;

  // env override for timeoutRefreshRateMs
  const envRefreshRate = process.env.HSC_TIMEOUT_REFRESH_RATE_MS;
  const timeoutRefreshRateMs = typeof envRefreshRate === 'string' && envRefreshRate.trim() !== ''
    ? Number(envRefreshRate)
    : config.timeoutRefreshRateMs;

  const defaultSourceGenerationOptions: SourceGenerationOptions = {
    platform: config.sourceGenerationOptions?.platform ?? 'roku',
    sourceMode: 'individual',
    maxLines: 60000,
    maxKb: 800,
    bundlePath: config.sourceGenerationOptions?.platform === 'roku' || config.sourceGenerationOptions?.platform === undefined
      ? '../source'
      : 'components',
    bundleFileTemplate: 'source-${index}.brs',
  };

  const configWithDefaults: FinalizedHsConfig = {
    cwd: cwd,
    //TODO rootDir and sourceDir are wrong
    outDir: path.resolve(cwd, config.outDir ? config.outDir : 'out'),
    rootDir: path.resolve(cwd, config.rootDir ? config.rootDir : 'src'),
    sourceOutputFolder: config.sourceOutputFolder ?? `${getTestTmpFolder()}/hosanna-files`,
    //use default files array from rokuDeploy
    files: applyHosannaCoreProfile(config, config.files ?? ['**/*.*', '*.*', '*']),
    staticFiles: config.staticFiles ?? [],
    transpileFiles: config.transpileFiles ?? [],
    isVirtualBuild: config.isVirtualBuild === true ? true : false,
    isWritingFiles: config.isWritingFiles === false ? false : true,
    isWritingSourceFiles: config.isWritingSourceFiles === true ? true : false,
    sourceMap: config.sourceMap === false ? false : true,
    watch: config.watch === true ? true : false,
    emitFullPaths: config.emitFullPaths === true ? true : false,
    generateBuildData: config.generateBuildData === true ? true : false,
    ignoreErrorCodes: config.ignoreErrorCodes ?? [],
    diagnosticFilters: config.diagnosticFilters ?? [],
    diagnosticExcludePaths: config.diagnosticExcludePaths ?? ['**/hosanna-ui/**', '**/hosanna-bridge-targets/**'],
    pruneEmptyCodeFiles: config.pruneEmptyCodeFiles === true ? true : false,
    logLevel: logLevel,
    tsConfig: config.tsConfig ?? '',
    tsCompilerOptions: config.tsCompilerOptions ?? {},
    diagnosticSeverityOverrides: config.diagnosticSeverityOverrides ?? {},
    transpileOptions: {
      indent: true,
      logLevel: LogLevel.log,
      generateIndividualSourceWhenBundling: false,
      includeComments: false,
      emitConsoleFilePathPrintStatements: true,
      emitLogTimings: true,
      remoteLogging: false,
      remoteLog: false,
      optimizeModuleConsts: true,
      optimizeConditionalAssignments: true,
      preserveObjectKeyCase: false,
      lazyInject: false,
      strictObjectEquality: false,
      ...config.transpileOptions // merge user-provided options with defaults
    },
    sourceGenerationOptions: {
      ...defaultSourceGenerationOptions,
      ...(config.sourceGenerationOptions ?? {}),
    },
    textFileExtensions: config.textFileExtensions ?? ['.xml', '.brs', '.css', '.json', '.md', '.txt', '.css', '', '.ts'],
    maxSecondsBeforeTimeout: typeof maxSecondsBeforeTimeout === 'number' && isFinite(maxSecondsBeforeTimeout) && maxSecondsBeforeTimeout > 0 ? maxSecondsBeforeTimeout : undefined,
    timeoutRefreshRateMs: typeof timeoutRefreshRateMs === 'number' && isFinite(timeoutRefreshRateMs) && timeoutRefreshRateMs > 0 ? timeoutRefreshRateMs : 5000,
    buildFlags: config.buildFlags ?? {},
    ignoreVersionMismatch: config.ignoreVersionMismatch === true ? true : false,
    forceRebuild: config.forceRebuild === true ? true : false,
  };

  // Standalone library builds have no app shell XML — only the generated
  // node-library templates apply (registered by the NodeLibraryGenerator).
  const defaultXmlScriptTemplates = config.libraryMode ? [] : [
    {
      path: 'components/HosannaApp.xml',
      scriptPlaceholder: '<!-- HOSANNA_SCRIPT_IMPORTS -->',
      scope: ['all']
    },
    {
      path: 'components/AsyncManagerTask.xml',
      scriptPlaceholder: '<!-- HOSANNA_SCRIPT_IMPORTS -->',
      scope: ['all']
    }
  ];
  configWithDefaults.sourceGenerationOptions.xmlScriptTemplates = configWithDefaults.sourceGenerationOptions.xmlScriptTemplates ?? defaultXmlScriptTemplates;
  configWithDefaults.transpileOptions.logLevel = getLogLevelNumber(configWithDefaults.transpileOptions.logLevel);
  //mutate `config` in case anyone is holding a reference to the incomplete one
  const merged: FinalizedHsConfig = Object.assign(config, configWithDefaults);

  return merged;
}
function getLogLevelNumber(logLevel: string | LogLevel): LogLevel | "error" | "warn" | "log" | "info" | "debug" | "trace" | "off" {
  if (typeof logLevel === 'string') {
    return logLevelByName[(logLevel as string).toLowerCase() as keyof typeof LogLevel] ?? LogLevel.log;
  }
  return logLevel;
}
