import { describe, expect, it } from 'vitest';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';
import { eslintToHsMapping } from '../../eslintMappings.js';

const validCodes = new Set(Object.values(HsDiagnosticCode).map((c) => c.toLowerCase()));

describe('eslintToHsMapping', () => {
  it('every mapped code exists on HsDiagnosticCode', () => {
    for (const [rule, codes] of Object.entries(eslintToHsMapping)) {
      for (const code of [codes].flat()) {
        expect(validCodes.has(code.toLowerCase()), `${rule} maps to unknown code ${code}`).toBe(true);
      }
    }
  });
});
