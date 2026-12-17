import { describe, expect, it } from 'vitest';
import { filterDiagnosticsForDisplay, DiagnosticSeverity } from '../../diagnosticUtils';
import { HsDiagnosticCode } from '../../DiagnosticMessages';

function diagnosticFor(srcPath: string, code: string = HsDiagnosticCode.ClosureVariableModification) {
  return {
    message: 'x',
    code,
    severity: DiagnosticSeverity.Error,
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    file: { srcPath },
  } as any;
}

const config = {
  rootDir: '/home/dev/hosanna-ui',
  diagnosticExcludePaths: ['**/hosanna-ui/**', '**/hosanna-bridge-targets/**'],
  diagnosticFilters: [],
} as any;

describe('diagnosticExcludePaths matching', () => {
  it('does not exclude project files just because the checkout directory is named hosanna-ui', () => {
    // Regression: absolute-path matching made '**/hosanna-ui/**' swallow every
    // diagnostic in any project whose checkout path contained /hosanna-ui/.
    const kept = filterDiagnosticsForDisplay([diagnosticFor('src/game/Thing.ts')], config);
    expect(kept).toHaveLength(1);
  });

  it('still excludes vendored framework subfolders inside the project', () => {
    const kept = filterDiagnosticsForDisplay([
      diagnosticFor('vendor/hosanna-ui/lib/View.ts'),
      diagnosticFor('src/hosanna-bridge-targets/web/Shim.ts'),
    ], config);
    expect(kept).toHaveLength(0);
  });

  it('does not hide TypeScript compiler errors from excluded paths', () => {
    const kept = filterDiagnosticsForDisplay([
      diagnosticFor('src/hosanna-ui/lib/View.ts', 'TS2322'),
    ], config);

    expect(kept).toHaveLength(1);
  });

  it('supports project-relative glob src filters with normalized diagnostic codes', () => {
    const kept = filterDiagnosticsForDisplay([
      diagnosticFor('/repo/src/debug/Overlay.ts', 'HS-1138'),
      diagnosticFor('/repo/src/debug/Overlay.ts', 'HS-1119'),
      diagnosticFor('/repo/src/main.ts', 'HS-1138'),
    ], {
      rootDir: '/repo',
      diagnosticExcludePaths: [],
      diagnosticFilters: [
        { src: 'src/debug/**', codes: [1138] }
      ],
    } as any);

    expect(kept.map(d => d.code)).toEqual(['HS-1119', 'HS-1138']);
  });
});
