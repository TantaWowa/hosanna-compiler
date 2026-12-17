import { DiagnosticSeverity as LspSeverity } from 'vscode-languageserver';

/**
 * Extended Diagnostic Severity enum.
 */
export const DiagnosticSeverity = {
  ...LspSeverity,
  TranspileError: 5
} as const;

export type DiagnosticSeverity = typeof DiagnosticSeverity[keyof typeof DiagnosticSeverity];
