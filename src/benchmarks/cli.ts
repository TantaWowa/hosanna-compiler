#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import {
  formatJsonReport,
  formatMarkdownReport,
  formatReport,
} from './reporter';
import { runBenchmarks, type BenchmarkRunnerOptions } from './runner';
import type {
  BenchmarkGroupFilter,
  BenchmarkMode,
  BenchmarkOutputFormat,
  BenchmarkRunResult,
} from './types';

export interface ParsedBenchmarkCliOptions {
  mode: BenchmarkMode;
  group: BenchmarkGroupFilter;
  format: BenchmarkOutputFormat;
  baselineFilePath?: string;
  baselineGitRef?: string;
  updateBaseline: boolean;
  gitRef?: string;
  gitSha?: string;
  jsonOut?: string;
  markdownOut?: string;
  tolerancePercent?: number;
  minDeltaMs?: number;
  retries?: number;
  warmupRuns?: number;
  sampleRuns?: number;
  autoInDepth: boolean;
  featureFilter: string[];
  failOnMissingBaseline: boolean;
  help: boolean;
}

export function getCliUsage(): string {
  return [
    'Usage: node dist/benchmarks/cli.js [options]',
    '',
    'Run transpiled BrightScript runtime benchmarks in canary or in-depth mode.',
    '',
    'Options:',
    '  --mode <canary|in-depth>       Execution mode (default: canary)',
    '  --group <core|opt-in|all>      Workload group to run (default: core)',
    '  --format <text|json|markdown>  Stdout report format (default: text)',
    '  --baseline-file <path>         Path to benchmark baseline JSON file',
    '  --baseline-ref <gitRef>        Compare against a tagged baseline entry (e.g. v1.44.0)',
    '  --update-baseline              Write measured results as this machine baseline',
    '  --git-ref <ref>                Optional git ref metadata when updating baselines',
    '  --git-sha <sha>                Optional git commit SHA metadata when updating baselines',
    '  --json-out <path>              Write machine-readable JSON report to file',
    '  --markdown-out <path>          Write Markdown report to file',
    '  --tolerance <percent>          Override regression tolerance percentage (default: 25)',
    '  --min-delta-ms <ms>            Minimum ms slowdown floor to flag regression (default: 2)',
    '  --retries <count>              Canary retry attempts on regression (default: 1)',
    '  --warmup <count>               Override warmup runs for the requested mode',
    '  --samples <count>              Override measured sample runs for the requested mode',
    '  --no-auto-in-depth             Do not auto-trigger in-depth mode when canary regresses',
    '  --feature <id[,id...]>         Run only specified workload/feature IDs (repeatable)',
    '  --fail-on-missing-baseline     Exit 2 when no baseline exists for any feature',
    '  -h, --help                     Show this help text',
    '',
    'Exit codes:',
    '  0  Passed (or no baseline recorded yet)',
    '  1  Compile, execution, CLI argument, or checksum error',
    '  2  Performance regression detected',
  ].join('\n');
}

export function parseBenchmarkCliArgs(argv: string[]): ParsedBenchmarkCliOptions {
  const opts: ParsedBenchmarkCliOptions = {
    mode: 'canary',
    group: 'core',
    format: 'text',
    updateBaseline: false,
    autoInDepth: true,
    featureFilter: [],
    failOnMissingBaseline: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--mode': {
        const value = requireValue(argv, ++i, '--mode');
        if (value !== 'canary' && value !== 'in-depth') {
          throw new Error(`Invalid --mode "${value}". Expected "canary" or "in-depth".`);
        }
        opts.mode = value;
        break;
      }
      case '--group': {
        const value = requireValue(argv, ++i, '--group');
        if (value !== 'core' && value !== 'opt-in' && value !== 'all') {
          throw new Error(`Invalid --group "${value}". Expected "core", "opt-in", or "all".`);
        }
        opts.group = value;
        break;
      }
      case '--format': {
        const value = requireValue(argv, ++i, '--format');
        if (value !== 'text' && value !== 'json' && value !== 'markdown') {
          throw new Error(`Invalid --format "${value}". Expected "text", "json", or "markdown".`);
        }
        opts.format = value;
        break;
      }
      case '--baseline-file':
        opts.baselineFilePath = requireValue(argv, ++i, '--baseline-file');
        break;
      case '--baseline-ref':
        opts.baselineGitRef = requireValue(argv, ++i, '--baseline-ref');
        break;
      case '--update-baseline':
        opts.updateBaseline = true;
        break;
      case '--git-ref':
        opts.gitRef = requireValue(argv, ++i, '--git-ref');
        break;
      case '--git-sha':
        opts.gitSha = requireValue(argv, ++i, '--git-sha');
        break;
      case '--json-out':
        opts.jsonOut = requireValue(argv, ++i, '--json-out');
        break;
      case '--markdown-out':
        opts.markdownOut = requireValue(argv, ++i, '--markdown-out');
        break;
      case '--tolerance':
        opts.tolerancePercent = parseNonNegativeNumber(requireValue(argv, ++i, '--tolerance'), '--tolerance');
        break;
      case '--min-delta-ms':
        opts.minDeltaMs = parseNonNegativeNumber(requireValue(argv, ++i, '--min-delta-ms'), '--min-delta-ms');
        break;
      case '--retries':
        opts.retries = parseNonNegativeInt(requireValue(argv, ++i, '--retries'), '--retries');
        break;
      case '--warmup':
        opts.warmupRuns = parseNonNegativeInt(requireValue(argv, ++i, '--warmup'), '--warmup');
        break;
      case '--samples':
        opts.sampleRuns = parsePositiveInt(requireValue(argv, ++i, '--samples'), '--samples');
        break;
      case '--no-auto-in-depth':
        opts.autoInDepth = false;
        break;
      case '--feature': {
        const raw = requireValue(argv, ++i, '--feature');
        for (const item of raw.split(',')) {
          const trimmed = item.trim();
          if (trimmed) {
            opts.featureFilter.push(trimmed);
          }
        }
        break;
      }
      case '--fail-on-missing-baseline':
        opts.failOnMissingBaseline = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

export async function runBenchmarkCli(
  argv: string[],
  overrides: Partial<BenchmarkRunnerOptions> = {},
): Promise<{ exitCode: number; output: string; result?: BenchmarkRunResult }> {
  const parsed = parseBenchmarkCliArgs(argv);
  if (parsed.help) {
    return { exitCode: 0, output: getCliUsage() + '\n' };
  }

  const result = await runBenchmarks({
    mode: parsed.mode,
    group: parsed.group,
    baselineFilePath: parsed.baselineFilePath,
    baselineGitRef: parsed.baselineGitRef,
    updateBaseline: parsed.updateBaseline,
    gitRef: parsed.gitRef,
    gitSha: parsed.gitSha,
    tolerancePercent: parsed.tolerancePercent,
    minDeltaMs: parsed.minDeltaMs,
    retries: parsed.retries,
    warmupRuns: parsed.warmupRuns,
    sampleRuns: parsed.sampleRuns,
    autoInDepth: parsed.autoInDepth,
    featureFilter: parsed.featureFilter.length > 0 ? parsed.featureFilter : undefined,
    failOnMissingBaseline: parsed.failOnMissingBaseline,
    ...overrides,
  });

  if (parsed.jsonOut) {
    writeReportFile(parsed.jsonOut, formatJsonReport(result));
  }
  if (parsed.markdownOut) {
    writeReportFile(parsed.markdownOut, formatMarkdownReport(result));
  }

  const output = formatReport(result, parsed.format);
  return { exitCode: result.exitCode, output, result };
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index];
  if (value === undefined || value.startsWith('--')) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function parseNonNegativeNumber(raw: string, flag: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Invalid number for ${flag}: "${raw}"`);
  }
  return n;
}

function parseNonNegativeInt(raw: string, flag: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`Invalid integer for ${flag}: "${raw}"`);
  }
  return n;
}

function parsePositiveInt(raw: string, flag: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid positive integer for ${flag}: "${raw}"`);
  }
  return n;
}

function writeReportFile(filePath: string, content: string): void {
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(resolved, content, 'utf-8');
}

if (require.main === module) {
  runBenchmarkCli(process.argv.slice(2))
    .then(({ exitCode, output }) => {
      process.stdout.write(output);
      process.exit(exitCode);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Benchmark runner error: ${message}`);
      process.exit(1);
    });
}
