import { describe, expect, it } from 'vitest';
import { DiagnosticMessages } from '../../DiagnosticMessages';
import { DiagnosticSeverity } from '../../DiagnosticSeverity';
import { isLocalCompilerTranspilerVersion } from '../../Program';

describe('transpiler version mismatch diagnostics', () => {
  it('treats prerelease transpiler versions as local compiler compatible', () => {
    expect(isLocalCompilerTranspilerVersion('1.26.0-next')).toBe(true);
    expect(isLocalCompilerTranspilerVersion('1.26.1-next')).toBe(true);
    expect(isLocalCompilerTranspilerVersion('1.37.0-next')).toBe(true);
    expect(isLocalCompilerTranspilerVersion('1.26.0-dev')).toBe(true);
    expect(isLocalCompilerTranspilerVersion('1.26.0')).toBe(false);
  });

  it('emits the local compiler assumption as a warning', () => {
    const diagnostic = DiagnosticMessages.hosannaTranspilerVersionMismatchNextWarning('1.26.0', '1.26.0-next');
    expect(diagnostic.severity).toBe(DiagnosticSeverity.Warning);
    expect(diagnostic.message).toContain('ASSUMING USE OF LOCAL COMPILER FOR NEXT VERSION');
  });
});
