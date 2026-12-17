import { describe, expect, it } from 'vitest';
import { ESLINT_RULE_TO_HS_CODES } from '@tantawowa/hosanna-supported-apis';
import { HsDiagnosticCode } from '../../DiagnosticMessages.js';

const validCodes = new Set(Object.values(HsDiagnosticCode).map((c) => c.toLowerCase()));

describe('ESLINT_RULE_TO_HS_CODES', () => {
  it('every mapped code exists on HsDiagnosticCode', () => {
    for (const codes of Object.values(ESLINT_RULE_TO_HS_CODES)) {
      for (const code of codes) {
        expect(validCodes.has(code.toLowerCase()), `missing ${code}`).toBe(true);
      }
    }
  });
});
