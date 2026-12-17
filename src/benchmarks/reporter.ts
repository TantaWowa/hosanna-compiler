import type {
  BenchmarkOutputFormat,
  BenchmarkRunResult,
  FeatureComparison,
  ModeRunReport,
} from './types';

const SEP = '='.repeat(88);
const THIN_SEP = '-'.repeat(88);

export function formatReport(
  result: BenchmarkRunResult,
  format: BenchmarkOutputFormat,
): string {
  switch (format) {
    case 'json':
      return formatJsonReport(result);
    case 'markdown':
      return formatMarkdownReport(result);
    case 'text':
    default:
      return formatTextReport(result);
  }
}

export function formatJsonReport(result: BenchmarkRunResult): string {
  return JSON.stringify(result, null, 2) + '\n';
}

export function formatTextReport(result: BenchmarkRunResult): string {
  const lines: string[] = [];
  const report = result.effectiveReport;
  const modeHeader = result.autoTriggeredInDepth
    ? 'CANARY -> IN-DEPTH (AUTO-TRIGGERED ON REGRESSION)'
    : report.mode.toUpperCase();

  lines.push(SEP);
  lines.push(`TRANSPILED BRIGHTSCRIPT BENCHMARK REPORT [${modeHeader}]`);
  lines.push(SEP);
  lines.push(`Status:      ${formatStatusLabel(result.status)}`);
  lines.push(
    `Machine:     ${report.machine.cpu} (${report.machine.cpuCores} cores, ${report.machine.totalMemoryGB}GB, ${report.machine.platform}/${report.machine.arch})`,
  );
  lines.push(`Fingerprint: ${report.machine.fingerprint}`);
  if (report.baselineFingerprint) {
    const refPart = report.baselineGitRef ? ` [ref: ${report.baselineGitRef}]` : '';
    const updatedPart = report.baselineUpdatedAt ? ` (updated ${report.baselineUpdatedAt})` : '';
    lines.push(`Baseline:    ${report.baselineFingerprint}${refPart}${updatedPart}`);
  } else {
    lines.push('Baseline:    none (no stored baseline for this machine)');
  }
  lines.push(
    `Timing:      BRS exec ${fmtMs(report.totalBrsExecutionMs)} | TS compile ${fmtMs(report.totalCompileMs)} | wall ${fmtMs(report.totalWallClockMs)}`,
  );
  lines.push(
    `Summary:     ${report.summary.total} total, ${report.summary.passed} pass, ${report.summary.improved} improved, ${report.summary.regressed} regressed, ${report.summary.noBaseline} no-baseline`,
  );

  if (result.autoTriggeredInDepth && result.canary) {
    lines.push(THIN_SEP);
    lines.push(
      `Canary flagged ${result.canary.summary.regressed} regression(s) in ${fmtMs(result.canary.totalBrsExecutionMs)} BRS exec (${fmtMs(result.canary.totalWallClockMs)} wall) and triggered in-depth analysis.`,
    );
  }

  lines.push(THIN_SEP);
  lines.push(formatTextTable(report));

  const regressions = getSortedRegressions(report.features);
  if (regressions.length > 0) {
    lines.push(THIN_SEP);
    lines.push('REGRESSION BREAKDOWN (slowest first):');
    for (const item of regressions) {
      lines.push(formatRegressionLine(item));
    }
  }

  if (report.mode === 'in-depth' && report.features.length > 0) {
    lines.push(THIN_SEP);
    lines.push('IN-DEPTH SAMPLE DISTRIBUTION (BrightScript roTimespan ms):');
    for (const item of report.features) {
      const a = item.actual;
      lines.push(
        `  ${item.feature}: median=${fmtMs(a.medianMs)} min=${fmtMs(a.minMs)} max=${fmtMs(a.maxMs)} mean=${fmtMs(a.meanMs)} warmup=${a.warmupRuns} samples=[${a.samplesMs.join(', ')}]`,
      );
    }
  }

  lines.push(SEP);
  return lines.join('\n') + '\n';
}

export function formatMarkdownReport(result: BenchmarkRunResult): string {
  const lines: string[] = [];
  const report = result.effectiveReport;
  const modeTitle = result.autoTriggeredInDepth
    ? 'Canary -> In-Depth (Auto-Triggered)'
    : report.mode === 'in-depth'
      ? 'In-Depth'
      : 'Canary';

  lines.push(`## Transpiled BrightScript Benchmark Report (${modeTitle})`);
  lines.push('');
  lines.push(`- **Status:** \`${result.status}\``);
  lines.push(
    `- **Machine:** ${report.machine.cpu} (${report.machine.cpuCores} cores, ${report.machine.totalMemoryGB}GB, ${report.machine.platform}/${report.machine.arch}, fingerprint \`${report.machine.fingerprint}\`)`,
  );
  if (report.baselineFingerprint) {
    const refPart = report.baselineGitRef ? ` (\`${report.baselineGitRef}\`)` : '';
    lines.push(`- **Baseline:** \`${report.baselineFingerprint}\`${refPart}`);
  } else {
    lines.push('- **Baseline:** none');
  }
  lines.push(
    `- **Timing:** BrightScript execution \`${fmtMs(report.totalBrsExecutionMs)}\`, TypeScript compile \`${fmtMs(report.totalCompileMs)}\`, wall clock \`${fmtMs(report.totalWallClockMs)}\``,
  );
  lines.push(
    `- **Summary:** ${report.summary.total} total, ${report.summary.passed} pass, ${report.summary.improved} improved, ${report.summary.regressed} regressed, ${report.summary.noBaseline} no-baseline`,
  );

  if (result.autoTriggeredInDepth && result.canary) {
    lines.push('');
    lines.push(
      `> Canary detected ${result.canary.summary.regressed} regression(s) and automatically ran in-depth verification.`,
    );
  }

  lines.push('');
  lines.push(
    '| Feature | Status | BRS Median | Base (scaled) | us/op | Base us/op | Delta | Ratio | Compile |',
  );
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');

  for (const item of report.features) {
    const a = item.actual;
    const baseMs =
      item.expectedMsAtActualIterations !== undefined
        ? fmtMs(item.expectedMsAtActualIterations)
        : '-';
    const baseUs = item.baseline ? fmtUs(item.baseline.usPerOp) : '-';
    const delta = formatDeltaCell(item);
    const ratio = item.ratio !== undefined && Number.isFinite(item.ratio) ? `${item.ratio.toFixed(2)}x` : '-';
    lines.push(
      `| \`${item.feature}\` | ${formatFeatureStatus(item.status)} | ${fmtMs(a.medianMs)} | ${baseMs} | ${fmtUs(a.usPerOp)} | ${baseUs} | ${delta} | ${ratio} | ${fmtMs(a.compileMs)} |`,
    );
  }

  const regressions = getSortedRegressions(report.features);
  if (regressions.length > 0) {
    lines.push('');
    lines.push('### Slowdown Breakdown');
    lines.push('');
    for (const item of regressions) {
      const pct = fmtSignedPercent(item.deltaPercent);
      const ms = fmtSignedMs(item.deltaMs);
      const ratio =
        item.ratio !== undefined && Number.isFinite(item.ratio) ? `${item.ratio.toFixed(2)}x` : 'n/a';
      lines.push(
        `- **\`${item.feature}\`**: ${pct} (${ms}, ${ratio} of baseline; tolerance +${item.tolerancePercent}%, actual ${fmtUs(item.actual.usPerOp)} us/op vs baseline ${fmtUs(item.baseline?.usPerOp ?? 0)} us/op)`,
      );
    }
  }

  if (report.mode === 'in-depth' && report.features.length > 0) {
    lines.push('');
    lines.push('### In-Depth Sample Stats');
    lines.push('');
    lines.push('| Feature | Iterations | Warmup | Min | Median | Max | Mean | Samples (ms) |');
    lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
    for (const item of report.features) {
      const a = item.actual;
      lines.push(
        `| \`${item.feature}\` | ${a.iterations} | ${a.warmupRuns} | ${fmtMs(a.minMs)} | ${fmtMs(a.medianMs)} | ${fmtMs(a.maxMs)} | ${fmtMs(a.meanMs)} | \`[${a.samplesMs.join(', ')}]\` |`,
      );
    }
  }

  return lines.join('\n') + '\n';
}

function formatTextTable(report: ModeRunReport): string {
  const headers = [
    'Feature',
    'Status',
    'BRS (med)',
    'Base',
    'us/op',
    'Delta',
    'Ratio',
    'Compile',
  ];

  const rows = report.features.map(item => [
    item.feature,
    formatFeatureStatus(item.status),
    fmtMs(item.actual.medianMs),
    item.expectedMsAtActualIterations !== undefined
      ? fmtMs(item.expectedMsAtActualIterations)
      : '-',
    fmtUs(item.actual.usPerOp),
    formatDeltaCell(item),
    item.ratio !== undefined && Number.isFinite(item.ratio) ? `${item.ratio.toFixed(2)}x` : '-',
    fmtMs(item.actual.compileMs),
  ]);

  const widths = headers.map((header, idx) =>
    Math.max(header.length, ...rows.map(row => row[idx].length)),
  );

  const renderRow = (cols: string[]) =>
    cols
      .map((col, idx) => (idx <= 1 ? col.padEnd(widths[idx]) : col.padStart(widths[idx])))
      .join('  ');

  const out = [renderRow(headers), widths.map(w => '-'.repeat(w)).join('  ')];
  for (const row of rows) {
    out.push(renderRow(row));
  }
  return out.join('\n');
}

function getSortedRegressions(features: FeatureComparison[]): FeatureComparison[] {
  return features
    .filter(item => item.status === 'fail_regression')
    .sort((a, b) => (b.deltaPercent ?? 0) - (a.deltaPercent ?? 0));
}

function formatRegressionLine(item: FeatureComparison): string {
  const pct = fmtSignedPercent(item.deltaPercent);
  const ms = fmtSignedMs(item.deltaMs);
  const ratio =
    item.ratio !== undefined && Number.isFinite(item.ratio) ? `${item.ratio.toFixed(2)}x` : 'n/a';
  const baseUs = item.baseline ? fmtUs(item.baseline.usPerOp) : '-';
  return `  - ${item.feature}: ${pct} (${ms}, ${ratio}; actual ${fmtUs(item.actual.usPerOp)} us/op vs base ${baseUs} us/op, limit +${item.tolerancePercent}%)`;
}

function formatDeltaCell(item: FeatureComparison): string {
  if (item.deltaPercent === undefined) {
    return item.deltaMs !== undefined ? fmtSignedMs(item.deltaMs) : '-';
  }
  if (!Number.isFinite(item.deltaPercent)) {
    return fmtSignedMs(item.deltaMs);
  }
  return `${fmtSignedPercent(item.deltaPercent)} (${fmtSignedMs(item.deltaMs)})`;
}

function formatStatusLabel(status: BenchmarkRunResult['status']): string {
  switch (status) {
    case 'pass':
      return 'PASS';
    case 'fail_regression':
      return 'FAIL (REGRESSION)';
    case 'warn_no_baseline':
      return 'WARN (NO BASELINE)';
  }
}

function formatFeatureStatus(status: FeatureComparison['status']): string {
  switch (status) {
    case 'pass':
      return 'PASS';
    case 'improved':
      return 'IMPROVED';
    case 'fail_regression':
      return 'REGRESSION';
    case 'warn_no_baseline':
      return 'NO BASELINE';
  }
}

function fmtMs(ms: number): string {
  if (ms < 1000) {
    return `${ms.toFixed(1)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

function fmtSignedMs(ms: number | undefined): string {
  if (ms === undefined) return '-';
  const sign = ms >= 0 ? '+' : '';
  if (Math.abs(ms) >= 1000) {
    return `${sign}${(ms / 1000).toFixed(2)}s`;
  }
  return `${sign}${ms.toFixed(1)}ms`;
}

function fmtSignedPercent(pct: number | undefined): string {
  if (pct === undefined) return '-';
  if (!Number.isFinite(pct)) return '+inf%';
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function fmtUs(us: number): string {
  return us.toFixed(2);
}
