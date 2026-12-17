const DIAGNOSTIC_CODE_WITH_PREFIX = /^hs-\d+(?:_\d+)?$/i;
const DIAGNOSTIC_CODE_WITHOUT_PREFIX = /^\d+(?:_\d+)?$/;

export function normalizeDiagnosticCode(code: number | string | undefined): string | undefined {
  if (typeof code === 'number') {
    if (!Number.isFinite(code) || !Number.isInteger(code)) {
      return undefined;
    }
    return `HS-${code}`;
  }

  if (typeof code !== 'string') {
    return undefined;
  }

  const trimmed = code.trim();
  if (DIAGNOSTIC_CODE_WITH_PREFIX.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (DIAGNOSTIC_CODE_WITHOUT_PREFIX.test(trimmed)) {
    return `HS-${trimmed.toUpperCase()}`;
  }
  return undefined;
}

export function diagnosticCodesEqual(left: number | string | undefined, right: number | string | undefined): boolean {
  const normalizedLeft = normalizeDiagnosticCode(left);
  const normalizedRight = normalizeDiagnosticCode(right);
  if (normalizedLeft && normalizedRight) {
    return normalizedLeft === normalizedRight;
  }
  return left?.toString().toLowerCase() === right?.toString().toLowerCase();
}
