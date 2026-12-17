import { describe, expect, it } from 'vitest';
import { formatCliError } from '../../cli-error';

describe('CLI error formatting', () => {
  it('prints only the error message instead of an Error stack', () => {
    const error = new Error('Build failed with critical errors');
    error.stack = [
      'Error: Build failed with critical errors',
      '    at printDiagnostics (/tmp/diagnosticUtils.js:428:15)'
    ].join('\n');

    expect(formatCliError(error)).toBe('Build failed with critical errors');
  });

  it('preserves non-Error failures', () => {
    expect(formatCliError('plain failure')).toBe('plain failure');
  });
});
