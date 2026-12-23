import chalk from 'chalk';
import minimatch from 'minimatch';
import type { HsConfig } from './HsConfig.js';
import type { HsDiagnostic, IProgram } from './interfaces.js';
import type { Range } from 'vscode-languageserver';
import { URI } from 'vscode-uri';
import * as path from 'path';
import { HsFile, ISourceLocation } from './HsFile.js';
import { getRangeFromLoc, getRangeFromSourceLocation, toDiagnostic, createRange } from './utils.js';
import { TranspileState } from './babel/TranspileState.js';
import { DiagnosticMessages, HsDiagnosticCode } from './DiagnosticMessages.js';
import { eslintToHsMapping } from './eslintMappings.js';
import { sanitizeDisplayPath } from './diagnostic-path.js';

/** All valid HS diagnostic code values (lowercase) for validation */
const validHsCodes = new Set(
  Object.values(HsDiagnosticCode).map((c) => c.toLowerCase())
);

/**
 * Resolves a single token (HS code, enum name, or ESLint rule) to one or more HS diagnostic codes.
 * Used by block disable/enable directives.
 */
export function resolveToHsCodes(token: string): string[] {
  const lower = token.trim().toLowerCase();
  if (!lower) return [];

  if (lower === '*') return ['*'];

  // Direct HS code (e.g. hs-1019, hs-1010_1)
  if (/^hs-\d+(_\d+)?$/.test(lower) && validHsCodes.has(lower)) {
    return [lower];
  }

  // Enum name (e.g. ThisInNonArrowClosure)
  for (const [name, code] of Object.entries(HsDiagnosticCode)) {
    if (name.toLowerCase() === lower) {
      return [code.toLowerCase()];
    }
  }

  // ESLint rule name
  const mapped = eslintToHsMapping[lower] ?? eslintToHsMapping[token];
  if (mapped) {
    return (Array.isArray(mapped) ? mapped : [mapped]).map((c) => c.toLowerCase());
  }

  return [];
}
import { SourceLocation } from '@babel/types';
import { NodePath } from '@babel/traverse';
import ts from 'typescript';
import { DiagnosticSeverity } from './DiagnosticSeverity.js';
import { diagnosticCodesEqual } from './diagnostic-code-utils.js';
export { DiagnosticSeverity } from './DiagnosticSeverity.js';

export const MAX_RELATED_INFOS_COUNT = 3;

/** Format a range as "line X, col Y" (or "lines X-Y, cols A-B" for spans). 1-based for display. */
function formatLocation(range: Range | undefined): string {
  if (!range) return 'line?:col?';
  const sl = range.start.line;
  const sc = range.start.character;
  const el = range.end.line;
  const ec = range.end.character;
  if (sl === el && sc === ec) {
    return `line ${sl}, col ${sc}`;
  }
  return `lines ${sl}-${el}, cols ${sc}-${ec}`;
}

/** Group diagnostics with identical message and code for compact output. */
function groupDiagnosticsByMessageAndCode(diagnostics: HsDiagnostic[]): HsDiagnostic[][] {
  const key = (d: HsDiagnostic) => `${d.message}\0${d.code}`;
  const map = new Map<string, HsDiagnostic[]>();
  for (const d of diagnostics) {
    const k = key(d);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(d);
  }
  return [...map.values()];
}

/** Print a group of identical diagnostics in compact form: one message, all locations listed. */
function printDiagnosticGroup(
  options: ReturnType<typeof getPrintDiagnosticOptions>,
  severity: DiagnosticSeverity,
  filePath: string,
  lines: string[],
  group: HsDiagnostic[],
  lineOffset: number
) {
  const { includeDiagnostic, severityTextMap, typeColor } = options;
  if (!includeDiagnostic[severity]) return;

  const first = group[0];
  const locs = group.map(d => formatLocation(d.range)).join(' | ');
  const n = group.length;

  console.info('');
  console.info(
    chalk.cyan(filePath) +
    chalk.yellow(` (${n} occurrences: ${locs})`) +
    ' - ' +
    typeColor[severity](severityTextMap[severity]) +
    ' ' +
    chalk.grey(first.code) +
    ': ' +
    chalk.white(first.message)
  );
  // Show source line for first occurrence only
  const diagnosticLine = lines[(first.range?.start?.line ?? 1) - 1 + lineOffset] ?? '';
  if (first.range && diagnosticLine) {
    console.info(getDiagnosticLine(first, diagnosticLine, typeColor[severity]));
  }
  console.info('');
}

/**
 * Prepare print diagnostic formatting options
 */
export function getPrintDiagnosticOptions(options: HsConfig) {
  const cwd = options?.cwd ? options.cwd : process.cwd();
  const rootDir = options?.rootDir ? options.rootDir : cwd;

  const emitFullPaths = options?.emitFullPaths === true;

  const diagnosticLevel = options?.diagnosticLevel ?? 'warn';

  const diagnosticSeverityMap = {} as Record<string, DiagnosticSeverity>;
  diagnosticSeverityMap.info = DiagnosticSeverity.Information;
  diagnosticSeverityMap.hint = DiagnosticSeverity.Hint;
  diagnosticSeverityMap.warn = DiagnosticSeverity.Warning;
  diagnosticSeverityMap.error = DiagnosticSeverity.Error;
  diagnosticSeverityMap.transpileError = DiagnosticSeverity.TranspileError;

  const severityLevel = diagnosticSeverityMap[diagnosticLevel] || DiagnosticSeverity.Warning;
  const order = [DiagnosticSeverity.Information, DiagnosticSeverity.Hint, DiagnosticSeverity.Warning, DiagnosticSeverity.Error, DiagnosticSeverity.TranspileError];
  const includeDiagnostic = order.slice(order.indexOf(severityLevel)).reduce((acc: any, value: any) => {
    acc[value] = true;
    return acc;
  }, {});

  const typeColor = {} as Record<any, any>;
  typeColor[DiagnosticSeverity.Information] = chalk.blue;
  typeColor[DiagnosticSeverity.Hint] = chalk.green;
  typeColor[DiagnosticSeverity.Warning] = chalk.yellow;
  typeColor[DiagnosticSeverity.Error] = chalk.red;
  typeColor[DiagnosticSeverity.TranspileError] = chalk.magenta;

  const severityTextMap = {} as Record<any, any>;
  severityTextMap[DiagnosticSeverity.Information] = 'info';
  severityTextMap[DiagnosticSeverity.Hint] = 'hint';
  severityTextMap[DiagnosticSeverity.Warning] = 'warning';
  severityTextMap[DiagnosticSeverity.Error] = 'error';
  severityTextMap[DiagnosticSeverity.TranspileError] = 'transpileError';

  return {
    cwd: cwd,
    rootDir: rootDir,
    emitFullPaths: emitFullPaths,
    severityLevel: severityLevel,
    includeDiagnostic: includeDiagnostic,
    typeColor: typeColor,
    severityTextMap: severityTextMap
  };
}

/**
 * Returns true if the diagnostic should be excluded from display based on
 * diagnosticExcludePaths and diagnosticFilters. Used for both regular diagnostics
 * and transpile errors (console.transpile).
 */
function isDiagnosticExcludedByConfig(diagnostic: HsDiagnostic, config: HsConfig): boolean {
  const rootDir = config.rootDir ?? config.cwd ?? process.cwd();

  // Apply diagnosticExcludePaths (glob patterns)
  const excludePaths = config.diagnosticExcludePaths;
  if (excludePaths && excludePaths.length > 0) {
    const normalizedPath = getProjectRelativeDiagnosticPath(diagnostic, rootDir);
    if (normalizedPath) {
      for (const pattern of excludePaths) {
        if (minimatch(normalizedPath, pattern)) {
          return true; // Exclude this diagnostic
        }
      }
    }
  }

  // Apply diagnosticFilters
  if (config.diagnosticFilters && config.diagnosticFilters.length > 0) {
    const normalizedPath = getProjectRelativeDiagnosticPath(diagnostic, rootDir);

    for (const filter of config.diagnosticFilters) {
      if (typeof filter === 'number' || typeof filter === 'string') {
        if (diagnosticCodesEqual(diagnostic.code, filter)) {
          return true;
        }
      } else if ('src' in filter && 'codes' in filter) {
        if (
          diagnosticPathMatchesFilter(normalizedPath, filter.src) &&
          filter.codes.some(c => diagnosticCodesEqual(diagnostic.code, c))
        ) {
          return true;
        }
      } else if ('src' in filter) {
        if (diagnosticPathMatchesFilter(normalizedPath, filter.src)) {
          return true;
        }
      } else if ('codes' in filter) {
        if (filter.codes.some(c => diagnosticCodesEqual(diagnostic.code, c))) {
          return true;
        }
      }
    }
  }

  return false;
}

function getProjectRelativeDiagnosticPath(diagnostic: HsDiagnostic, rootDir: string): string | undefined {
  const srcPath = diagnostic.file?.srcPath;
  if (!srcPath) {
    return undefined;
  }
  // Match against the PROJECT-RELATIVE path. Resolving to an absolute path
  // made patterns like '**/hosanna-ui/**' (meant for vendored framework
  // subfolders) match every file in any project whose checkout directory
  // happens to be named hosanna-ui — silently excluding ALL diagnostics.
  const relativePath = path.isAbsolute(srcPath)
    ? path.relative(rootDir, srcPath)
    : srcPath;
  return relativePath.split(path.sep).join(path.posix.sep);
}

function diagnosticPathMatchesFilter(normalizedPath: string | undefined, filterPath: string): boolean {
  if (!normalizedPath) {
    return false;
  }
  const normalizedFilterPath = filterPath.split(path.sep).join(path.posix.sep);
  return normalizedPath === normalizedFilterPath || minimatch(normalizedPath, normalizedFilterPath);
}

function isTypeScriptDiagnostic(diagnostic: HsDiagnostic): boolean {
  const code = diagnostic.code?.toString?.() ?? '';
  return diagnostic.source === 'typescript' || /^TS\d+$/i.test(code);
}

/**
 * Applies diagnosticExcludePaths and diagnosticFilters to produce the diagnostics
 * that would be shown to the user. Excludes TranspileError from the returned list
 * (those are printed separately). Exported for tests.
 */
export function filterDiagnosticsForDisplay(diagnostics: HsDiagnostic[], config: HsConfig): HsDiagnostic[] {
  return diagnostics.filter(diagnostic => {
    if (diagnostic.code === HsDiagnosticCode.TranspileError) {
      return false; // Exclude transpile errors from regular diagnostics
    }

    if (isTypeScriptDiagnostic(diagnostic)) {
      return true;
    }

    if (isDiagnosticExcludedByConfig(diagnostic, config)) {
      return false;
    }

    return true;
  });
}

/**
 * Returns transpile errors (console.transpile) that would be displayed, i.e. those not excluded
 * by diagnosticExcludePaths or diagnosticFilters. Exported for tests.
 */
export function getTranspileErrorsForDisplay(diagnostics: HsDiagnostic[], config: HsConfig): HsDiagnostic[] {
  const transpileErrors = diagnostics.filter(d => d.code === HsDiagnosticCode.TranspileError);
  return transpileErrors.filter(d => !isDiagnosticExcludedByConfig(d, config));
}

export function printDiagnostics(diagnostics: HsDiagnostic[], config: HsConfig, program: IProgram, lineOffset = 0) {
  const options = getPrintDiagnosticOptions(config);

  // Print transpile errors first (filter by diagnosticExcludePaths and diagnosticFilters)
  const transpileErrors = getTranspileErrorsForDisplay(diagnostics, config).filter((diagnostic) => {
    const severity = typeof diagnostic.severity === 'number' ? diagnostic.severity : DiagnosticSeverity.TranspileError;
    return options.includeDiagnostic[severity];
  });
  if (transpileErrors.length > 0) {
    console.info('');
    console.info('=======================================');
    console.info('⚠️  Your code contains the following transpiler errors, which you are working around.');
    console.info('Report transpiler issues at https://github.com/Tantawowa/hosanna-compiler/issues');
    console.info('=======================================\n');

    for (const diagnostic of transpileErrors) {
      const filePath = diagnostic.file?.srcPath ?? '<unknown>';
      const file = program?.getFile(filePath);
      const lines = (file as HsFile)?.fileContents?.split(/\r?\n/g) ?? [];
      const severity = typeof diagnostic.severity === 'number' ? diagnostic.severity : DiagnosticSeverity.TranspileError;

      printTranspileError(
        options,
        severity as DiagnosticSeverity,
        sanitizeDisplayPath(
          diagnostic.file?.resolvedSourcePath || filePath,
          options.cwd,
          options.emitFullPaths,
          options.rootDir
        ),
        lines,
        diagnostic,
        lineOffset
      );
    }
  }

  const filteredDiagnostics = filterDiagnosticsForDisplay(diagnostics, config).filter((diagnostic) => {
    return options.includeDiagnostic[diagnostic.severity];
  });

  if (transpileErrors.length === 0 && filteredDiagnostics.length === 0) {
    return;
  }

  // Group the filtered diagnostics by file
  const diagnosticsByFile = {} as Record<string, HsDiagnostic[]>;
  for (const diagnostic of filteredDiagnostics) {
    if (!diagnosticsByFile[diagnostic.file.srcPath]) {
      diagnosticsByFile[diagnostic.file.srcPath] = [];
    }
    diagnosticsByFile[diagnostic.file.srcPath].push(diagnostic);
  }

  const { cwd, emitFullPaths, rootDir } = options;

  const srcPaths = Object.keys(diagnosticsByFile).sort();
  const diagnosticCountsByType: Record<string, number> = {
    [DiagnosticSeverity.Information]: 0,
    [DiagnosticSeverity.Hint]: 0,
    [DiagnosticSeverity.Warning]: 0,
    [DiagnosticSeverity.Error]: 0,
  };

  // Update diagnostic counts based on filtered diagnostics
  for (const srcPath of srcPaths) {
    const diagnosticsForFile = diagnosticsByFile[srcPath];
    // Sort the diagnostics in line and column order
    const sortedDiagnostics = diagnosticsForFile.sort((a, b) => {
      return (
        ((a.range?.start.line ?? -1) + lineOffset - (b.range?.start.line ?? -1) + lineOffset) ||
        ((a.range?.start.character ?? -1) + lineOffset - (b.range?.start.character ?? -1) + lineOffset)
      );
    });
    // Update diagnostic counts
    for (const diagnostic of sortedDiagnostics) {
      diagnosticCountsByType[diagnostic.severity]++;
    }
  }

  // Iterate over all severities, and only print diagnostics of that severity
  const severityNames = {
    [DiagnosticSeverity.Error]: 'Error',
    [DiagnosticSeverity.Warning]: 'Warning',
    [DiagnosticSeverity.Hint]: 'Hint',
    [DiagnosticSeverity.Information]: 'Information',
  };
  for (const severity of [DiagnosticSeverity.Error, DiagnosticSeverity.Warning, DiagnosticSeverity.Hint, DiagnosticSeverity.Information].reverse()) {
    if (diagnosticCountsByType[severity] === 0) {
      continue;
    }
    console.info('');
    console.info('=======================================');
    console.info(`${severityNames[severity]} Diagnostics:`);
    console.info('=======================================');
    console.info('');

    for (const srcPath of srcPaths) {
      const diagnosticsForFile = diagnosticsByFile[srcPath];
      // Filter diagnostics by severity
      const diagnosticsForSeverity = diagnosticsForFile.filter(x => x.severity === severity);

      // Load the file text
      const file = program?.getFile(srcPath);
      const diagnosticFile = diagnosticsForSeverity[0]?.file;
      const filePath = sanitizeDisplayPath(
        diagnosticFile?.resolvedSourcePath || srcPath,
        cwd,
        emitFullPaths,
        rootDir
      );
      // Get the file's in-memory contents if available
      const lines = (file as HsFile)?.fileContents?.split(/\r?\n/g) ?? [];

      // Group identical diagnostics (same message+code) for compact output when 3+ repeats
      const groups = groupDiagnosticsByMessageAndCode(diagnosticsForSeverity);
      for (const group of groups) {
        if (group.length >= 3) {
          printDiagnosticGroup(
            options,
            severity as DiagnosticSeverity,
            filePath,
            lines,
            group,
            lineOffset
          );
        } else {
          for (const diagnostic of group) {
            const sev = typeof diagnostic.severity === 'number' ? diagnostic.severity : DiagnosticSeverity.Error;
            const relatedInformation = (toDiagnostic(diagnostic, diagnostic.source)?.relatedInformation ?? []).map(x => {
              const relatedInfoFilePath = sanitizeDisplayPath(
                URI.parse(x.location.uri).fsPath,
                cwd,
                emitFullPaths,
                rootDir
              );
              return {
                filePath: relatedInfoFilePath,
                range: x.location.range,
                message: x.message
              };
            });
            printDiagnostic(
              options,
              sev as DiagnosticSeverity,
              filePath,
              lines,
              diagnostic,
              relatedInformation,
              lineOffset
            );
          }
        }
      }
    }
  }

  // Print summary of diagnostics
  console.info('');
  console.info('=======================================');
  console.info('Summary:');
  console.info('=======================================');
  console.info('');

  for (const severity of [DiagnosticSeverity.Error, DiagnosticSeverity.Warning, DiagnosticSeverity.Hint, DiagnosticSeverity.Information]) {
    if (diagnosticCountsByType[severity] === 0) {
      continue;
    }
    console.info(severityNames[severity] + 's: ' + diagnosticCountsByType[severity]);
  }
  console.info('');

  const hasCriticalErrors = diagnosticCountsByType[DiagnosticSeverity.Error] > 0;
  if (hasCriticalErrors) {
    console.info(chalk.red('Build failed'));
  }
  if (hasCriticalErrors && program.throwErroWhenErrorDetected) {
    throw new Error('Build failed with critical errors');
  }
}


/**
 * Format output of one transpile error with enhanced details
 */
export function printTranspileError(
  options: ReturnType<typeof getPrintDiagnosticOptions>,
  severity: DiagnosticSeverity,
  filePath: string | undefined,
  lines: string[],
  diagnostic: HsDiagnostic,
  lineOffset = 0
) {
  const { includeDiagnostic, severityTextMap, typeColor } = options;

  if (!includeDiagnostic[severity]) {
    return;
  }

  const severityText = severityTextMap[severity];
  const data = diagnostic.data as { sourceCode?: string; transpiledCode?: string; workaround?: string } | undefined;

  // Header
  console.info('');
  console.info(
    chalk.cyan(filePath ?? '<unknown file>') +
    chalk.yellow(' ' + formatLocation(diagnostic.range)) +
    ' - ' +
    typeColor[severity](severityText)
  );

  // Description
  const description = diagnostic.message.replace('TranspileError: ', '');
  console.info(chalk.bold('Description:'), description);

  // Source Code
  if (data?.sourceCode) {
    console.info(chalk.bold('Source Code:'), data.sourceCode);
  }

  // Transpiled Code
  if (data?.transpiledCode) {
    console.info(chalk.bold('Transpiled Code:'), data.transpiledCode);
  }

  // Workaround
  console.info(chalk.bold('Workaround:'), data?.workaround || 'No workaround specified');

  // Context lines (2 before and 3 after)
  if (diagnostic.range) {
    const lineNumber = diagnostic.range.start.line ?? 0;
    const diagnosticLine = lines[lineNumber - 1 + lineOffset] ?? '';

    console.info('');
    console.info(chalk.bold('Context:'));

    // Print 2 lines before if available
    for (let i = 2; i >= 1; i--) {
      if (lineNumber > i) {
        const beforeLine = lines[lineNumber - i - 1 + lineOffset] ?? '';
        console.info(chalk.grey(`  ${lineNumber - i}: ${beforeLine}`));
      }
    }

    // Print the diagnostic line with highlighting
    const lineNumberText = chalk.bgWhite(' ' + chalk.black(lineNumber.toString()) + ' ') + ' ';
    const blankLineNumberText = chalk.bgWhite(' ' + chalk.white(' '.repeat(lineNumber.toString().length)) + ' ') + ' ';

    // Handle tab normalization
    const leadingText = diagnosticLine.slice(0, diagnostic.range.start.character);
    const leadingTextNormalized = leadingText.replace(/\t/g, '    ');
    const actualText = diagnosticLine.slice(diagnostic.range.start.character, diagnostic.range.end.character);
    const actualTextNormalized = actualText.replace(/\t/g, '    ');
    const startIndex = leadingTextNormalized.length;
    const endIndex = leadingTextNormalized.length + actualTextNormalized.length;

    const diagnosticLineNormalized = diagnosticLine.replace(/\t/g, '    ');
    const squigglyText = getDiagnosticSquigglyText(diagnosticLineNormalized, startIndex, endIndex);

    console.info(lineNumberText + diagnosticLineNormalized);
    console.info(blankLineNumberText + typeColor[severity](squigglyText));

    // Print 3 lines after if available
    for (let i = 1; i <= 3; i++) {
      if (lineNumber + i - 1 < lines.length) {
        const afterLine = lines[lineNumber + i - 1 + lineOffset] ?? '';
        console.info(chalk.grey(`  ${lineNumber + i}: ${afterLine}`));
      }
    }
  }

  console.info('');
}

/**
 * Format output of one diagnostic
 */
export function printDiagnostic(
  options: ReturnType<typeof getPrintDiagnosticOptions>,
  severity: DiagnosticSeverity,
  filePath: string | undefined,
  lines: string[],
  diagnostic: HsDiagnostic,
  relatedInformation?: Array<{ range: Range; filePath: string; message: string }>,
  lineOffset = 0
) {
  const { includeDiagnostic, severityTextMap, typeColor } = options;

  if (!includeDiagnostic[severity]) {
    return;
  }

  const severityText = severityTextMap[severity];

  const locStr = formatLocation(diagnostic.range);

  console.info('');
  console.info(
    chalk.cyan(filePath ?? '<unknown file>') +
    chalk.yellow(' ' + locStr) +
    ' - ' +
    typeColor[severity](severityText) +
    ' ' +
    chalk.grey(diagnostic.code) +
    ': ' +
    chalk.white(diagnostic.message)
  );
  console.info('');

  // Get the line referenced by the diagnostic. If we couldn't find a line,
  // default to an empty string so it doesn't crash the error printing below
  const diagnosticLine = lines[(diagnostic.range?.start?.line ?? 0) - 1 + lineOffset] ?? '';
  console.info(
    getDiagnosticLine(diagnostic, diagnosticLine, typeColor[severity])
  );

  // Print related information if present (only first few rows)
  const relatedInfoList = relatedInformation ?? [];
  const indent = '    ';
  for (let i = 0; i < relatedInfoList.length; i++) {
    const relatedInfo = relatedInfoList[i];
    // Only show the first MAX_RELATED_INFOS_COUNT relatedInfo links
    if (i < MAX_RELATED_INFOS_COUNT) {
      console.info('');
      console.info(
        indent,
        chalk.cyan(relatedInfo.filePath ?? '<unknown file>') +
        ' ' +
        chalk.yellow(
          relatedInfo.range
            ? formatLocation({
                start: { line: relatedInfo.range.start.line + 1, character: relatedInfo.range.start.character + 1 },
                end: { line: relatedInfo.range.end.line + 1, character: relatedInfo.range.end.character + 1 }
              })
            : 'line?:col?'
        )
      );
      console.info(indent, relatedInfo.message);
    } else {
      console.info(`\n ${indent} ...and ${relatedInfoList.length - i + 1} more`);
      break;
    }
  }
  console.info('');
}

export function getDiagnosticLine(diagnostic: HsDiagnostic, diagnosticLine: string, colorFunction: any) {
  let result = '';

  //only print the line information if we have some
  if (diagnostic.range && diagnosticLine) {
    const lineNumberText = chalk.bgWhite(' ' + chalk.black((diagnostic.range.start.line).toString()) + ' ') + ' ';
    const blankLineNumberText = chalk.bgWhite(' ' + chalk.white(' '.repeat((diagnostic.range.start.line + 1).toString().length)) + ' ') + ' ';

    //remove tabs in favor of spaces to make diagnostic printing more consistent
    const leadingText = diagnosticLine.slice(0, diagnostic.range.start.character);
    const leadingTextNormalized = leadingText.replace(/\t/g, '    ');
    const actualText = diagnosticLine.slice(diagnostic.range.start.character, diagnostic.range.end.character);
    const actualTextNormalized = actualText.replace(/\t/g, '    ');
    const startIndex = leadingTextNormalized.length;
    const endIndex = leadingTextNormalized.length + actualTextNormalized.length;

    const diagnosticLineNormalized = diagnosticLine.replace(/\t/g, '    ');

    const squigglyText = getDiagnosticSquigglyText(diagnosticLineNormalized, startIndex, endIndex);
    result +=
      lineNumberText + diagnosticLineNormalized + '\n' +
      blankLineNumberText + colorFunction(squigglyText);
  }
  return result;
}

/**
 * Given a diagnostic, compute the range for the squiggly
 */
export function getDiagnosticSquigglyText(line: string | undefined, startCharacter: number | undefined, endCharacter: number | undefined) {
  let squiggle: string;
  //fill the entire line
  if (
    //there is no range
    typeof startCharacter !== 'number' || typeof endCharacter !== 'number' ||
    //there is no line
    !line ||
    //both positions point to same location
    startCharacter === endCharacter ||
    //the diagnostic starts after the end of the line
    startCharacter >= line.length
  ) {
    squiggle = ''.padStart(line?.length ?? 0, '~');
  } else {

    let endIndex = Math.max(endCharacter, line.length);
    endIndex = endIndex > 0 ? endIndex : 0;
    if (line?.length < endIndex) {
      endIndex = line.length;
    }

    const leadingWhitespaceLength = startCharacter;
    let squiggleLength: number;
    if (endCharacter === Number.MAX_VALUE) {
      squiggleLength = line.length - leadingWhitespaceLength;
    } else {
      squiggleLength = endCharacter - startCharacter;
    }
    const trailingWhitespaceLength = endIndex - endCharacter;

    //opening whitespace
    squiggle =
      ''.padStart(leadingWhitespaceLength, ' ') +
      //squiggle
      ''.padStart(squiggleLength, '~') +
      //trailing whitespace
      ''.padStart(trailingWhitespaceLength, ' ');

    //trim the end of the squiggle so it doesn't go longer than the end of the line
    if (squiggle.length > endIndex) {
      squiggle = squiggle.slice(0, endIndex);
    }
  }
  return squiggle;
}

export function addTranspileDiagnostic(diagnostic: HsDiagnostic, state: TranspileState, isFatal = false, tsNode?: ts.Node, program?: IProgram) {
  if (state?.isSuppressingDiagnostics) {
    return;
  }

  let loc;

  // Determine the node and source file
  if (tsNode) {
    loc = getNodeLocForTsNode(tsNode, tsNode.getSourceFile()) as any;
  } else if (state?.nodePath) {
    loc = state?.nodePath?.node?.loc;
  } else if (state?.tsNode) {
    loc = getNodeLocForTsNode(state.tsNode, state.tsNode.getSourceFile()) as any;
  } else {
    loc = state?.node?.loc;
  }

  // Check if the diagnostic should be ignored based on comments
  if (state && shouldIgnoreDiagnostic(state?.nodePath, state?.file, 'roku', `${diagnostic.code}`.toLowerCase())) {
    return; // Skip adding the diagnostic
  }

  // TS-pass diagnostics (e.g. HS-1135 raised from doPostProcessing) carry a tsNode but no Babel
  // nodePath, so the nodePath-based check above cannot see hs:disable-next-line / hs:ignore. Fall
  // back to a tsNode-line lookup against the owning file's precomputed suppression map.
  if (tsNode) {
    const tsFile = tsNode.getSourceFile();
    const tsLine = tsFile.getLineAndCharacterOfPosition(tsNode.getStart(tsFile)).line + 1;
    const sourcePath = tsFile.fileName;
    const targetFile = state?.program?.getFile(sourcePath, true) ?? program?.getFile(sourcePath, true) ?? state?.file;
    const suppressed = targetFile?.suppressedDiagnostics?.[tsLine];
    if (suppressed) {
      const lowerCode = `${diagnostic.code}`.toLowerCase();
      if (suppressed.has('*') || suppressed.has(lowerCode)) {
        return;
      }
      // Also honor the enum name (e.g. ArrowAssignedToMethodSignatureMember instead of HS-1135).
      for (const [name, code] of Object.entries(HsDiagnosticCode)) {
        if (code.toLowerCase() === lowerCode && suppressed.has(name.toLowerCase())) {
          return;
        }
      }
    }
  }
  // Only override the range if it's not already set (i.e., is the default 0,0,0,0)
  // This allows diagnostics that explicitly set their location (like caseInsensitiveClassCollision)
  // to preserve their intended location instead of being overwritten by state.nodePath
  const defaultRange = createRange(0, 0, 0, 0);
  const isDefaultRange = diagnostic.range &&
    diagnostic.range.start.line === defaultRange.start.line &&
    diagnostic.range.start.character === defaultRange.start.character &&
    diagnostic.range.end.line === defaultRange.end.line &&
    diagnostic.range.end.character === defaultRange.end.character;
  if (isDefaultRange || !diagnostic.range) {
    diagnostic.range = getRangeFromLoc(loc);
  }
  if (state) {
    if (!state.isErrorDetected) {
      state.isErrorDetected = isFatal;
    }
  }
  let file = state?.file;
  if (state?.program && file?.srcPath) {
    file = state.program.getFile(file.srcPath) ??
      (file.resolvedSourcePath ? state.program.getFile(file.resolvedSourcePath) : undefined) ??
      file;
  }
  if (tsNode) {
    const sourcePath = tsNode.getSourceFile().fileName;
    if (state) {
      file = state.program.getFile(sourcePath, true);
    } else if (program) {
      file = program.getFile(sourcePath, true);
    }
  }
  if (file) {
    if (state?.file && state.file !== file) state.file.reportsOtherFiles = true;
    file.addDiagnostic(diagnostic as any);
  } else {
    console.error(
      `Failed to add diagnostic: ${diagnostic.message} - File not found for source path: ${tsNode?.getSourceFile()?.fileName || state?.file?.srcPath}`
    );
  }
}

export function addBrsRuntimeDiagnostic(file: HsFile, message: string, sourceLocation: ISourceLocation) {
  const diagnostic = DiagnosticMessages.brsRuntimeError(message);
  diagnostic.file = file;
  diagnostic.range = getRangeFromSourceLocation(sourceLocation);
  file.addDiagnostic(diagnostic as any);
}

function getNodeLocForTsNode(tsNode: ts.Node, sourceFile: ts.SourceFile): SourceLocation {
  const start = sourceFile.getLineAndCharacterOfPosition(tsNode.getStart(sourceFile));
  const end = sourceFile.getLineAndCharacterOfPosition(tsNode.getEnd());

  return {
    start: {
      line: start.line + 1, // Lines are 0-indexed, so add 1 to match typical line numbers
      column: start.character,
      index: 0
    },
    end: {
      line: end.line + 1, // Adjust for 0-indexing
      column: end.character,
      index: 0
    },
    filename: sourceFile.fileName, // Add the filename property
    identifierName: null // Add the identifierName property
  };
}

function shouldIgnoreDiagnostic(
  nodePath: NodePath | undefined,
  file: HsFile,
  platform: string,
  diagnosticCode: string // Add diagnostic code to check against specific suppressions
): boolean {
  if (file.isExcludedFromPlatform === true) {
    return true;
  }
  if (!nodePath) return false;

  // Find the statement parent to check for comments

  // Get leading comments, handling IfStatement specially
  let comments = file.directiveMap[nodePath.node.loc.start.line - 1];

  if (comments === undefined || comments.length === 0) {
    const statementParentPath = findStatementParent(nodePath);
    comments = file.directiveMap[statementParentPath.node.loc.start.line - 1];
  }
  //TODO get directives

  if (!comments || comments.length === 0) return false;

  // Check each comment for suppression directives
  for (const comment of comments) {
    const commentText = comment.trim().toLowerCase();

    // Check for // hs:ignore
    if (commentText.includes('hs:ignore')) {
      return true;
    }

    // Check for // hs:disable-next-line
    if (commentText.match(/hs:\s*disable-next-line/)) {
      // Check if specific codes are listed, e.g., // hs:disable-next-line HS-1005, HS-1002
      const codeMatch = commentText.match(/hs:\s*disable-next-line\s*(.+)/);
      if (codeMatch) {
        const codes = codeMatch[1]
          .split(',')
          .map(code => code.trim().toLowerCase())
          .filter(code => code.length > 0);
        // If the diagnostic code matches one of the suppressed codes, ignore it
        if (codes.includes(diagnosticCode)) {
          return true;
        }
      } else {
        // No specific codes, suppress all diagnostics on the next line
        return true;
      }
    }

    // Check for // hs:exclude-from-platform roku
    const excludeMatch = commentText.match(/hs:exclude-from-platform\s+([a-zA-Z]+)/);
    if (excludeMatch) {
      const excludedPlatform = excludeMatch[1];
      if (excludedPlatform === platform) {
        return true;
      }
    }

    // Check for // eslint:disable-next-line
    if (commentText.match(/eslint:\s*disable-next-line/)) {
      const ruleMatch = commentText.match(/eslint:\s*disable-next-line\s*(.+)/);
      if (ruleMatch) {
        let rules = ruleMatch[1].split(',').map(r => r.trim());
        rules = rules.map(rule => rule.replace(/^@hosanna-eslint\//, ''));
        for (const rule of rules) {
          const hsCodes = eslintToHsMapping[rule];
          if (hsCodes) {
            const codes = Array.isArray(hsCodes) ? hsCodes : [hsCodes];
            if (codes.some(code => code.toLowerCase() === diagnosticCode)) {
              return true;
            }
          }
        }
      }
    }
  }

  // New: Check precomputed suppression map
  const nodeLine = nodePath?.node.loc?.start.line;
  if (nodeLine && file.suppressedDiagnostics[nodeLine]) {
    const suppressed = file.suppressedDiagnostics[nodeLine];
    // Suppression map stores lowercase codes, so compare case-insensitively
    const lowerCode = diagnosticCode.toLowerCase();
    if (suppressed.has('*') || suppressed.has(lowerCode)) {
      return true;
    }
    // Also check if user used the enum name (e.g., ThisInNonArrowClosure instead of HS-1098)
    // Find the enum name that maps to this code
    for (const [name, code] of Object.entries(HsDiagnosticCode)) {
      if (code.toLowerCase() === lowerCode && suppressed.has(name.toLowerCase())) {
        return true;
      }
    }
  }
  return false;
}

export function findStatementParent(nodePath: NodePath | undefined): NodePath | undefined {
  let current = nodePath;

  while (current) {
    const nodeType = current.node.type;
    if (
      nodeType === 'VariableDeclaration' ||
      nodeType === 'ExpressionStatement' ||
      nodeType === 'IfStatement' ||
      nodeType === 'ForStatement' ||
      nodeType === 'ForOfStatement' ||
      nodeType === 'ForInStatement' ||
      nodeType === 'WhileStatement' ||
      nodeType === 'DoWhileStatement' ||
      nodeType === 'ReturnStatement' ||
      nodeType === 'BreakStatement' ||
      nodeType === 'ContinueStatement' ||
      nodeType === 'SwitchStatement' ||
      nodeType === 'ThrowStatement' ||
      nodeType === 'TryStatement' ||
      nodeType === 'BlockStatement' ||
      nodeType === 'ObjectProperty' || // Add ObjectProperty to capture comments on AA declarators
      nodeType === 'ArrayExpression' || // Add ObjectProperty to capture comments on AA declarators
      nodeType === 'Program' // Stop at the program level
    ) {
      return current;
    }
    current = current.parentPath;
  }

  return nodePath; // Fallback to the original nodePath if no statement parent is found
}
