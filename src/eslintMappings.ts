import { toEslintToHsMapping } from '@tantawowa/hosanna-supported-apis';

/**
 * Fallback rules when @tantawowa/hosanna-supported-apis is older than the ESLint rules
 * (e.g. npm still on 1.4.x): eslint-disable-next-line must still map to HS codes for suppression.
 * Package mapping wins on conflict.
 */
const ESLINT_RULE_TO_HS_FALLBACK: Record<string, string | string[]> = {
  'no-any-unknown-equality-unsafe': 'HS-1118',
  'no-unsafe-any-operation': 'HS-1163',
  'no-unsigned-right-shift': 'HS-1119',
  'no-member-assignment-on-callable-reference': 'HS-1121',
  'no-for-in-over-scenegraph-node': 'HS-1122',
  'no-for-in-unsupported-rhs': 'HS-1123',
  'bitwise-operator-polyfill': 'HS-1126',
  'logical-compound-assignment-lowered': 'HS-1127',
  'weakmap-converted-to-map': 'HS-1128',
  'no-top-level-runtime-in-no-module': 'HS-1133',
  'no-invalid-node-library-decorators': 'HS-1134',
  'arrow-assigned-to-method-signature-member': 'HS-1135',
  'interface-function-property-dual-dispatch': 'HS-1138',
  'no-build-flag-runtime-lookup': 'HS-1142',
};

function mergeNoBasicTypeBinaryHsCodes(
  fromPackage: string | string[] | undefined
): string | string[] {
  const base = fromPackage
    ? Array.isArray(fromPackage)
      ? [...fromPackage]
      : [fromPackage]
    : ['HS-1019', 'HS-1054', 'HS-1058'];
  const lower = new Set(base.map((c) => c.toLowerCase()));
  if (!lower.has('hs-1118')) {
    base.push('HS-1118');
  }
  return base.length === 1 ? base[0]! : base;
}

const pkgMapping = toEslintToHsMapping();

/** Mapping from ESLint rules to HS diagnostic codes (supported-apis + fallbacks for older semver). */
export const eslintToHsMapping: Record<string, string | string[]> = {
  ...ESLINT_RULE_TO_HS_FALLBACK,
  ...pkgMapping,
  // Published metadata through 2.0.0 maps only the disabled case.
  'no-await-expression': Array.isArray(pkgMapping['no-await-expression'])
    ? pkgMapping['no-await-expression'].filter(code => code !== 'HS-1153')
    : ['HS-1032', 'HS-1150', 'HS-1151', 'HS-1152', 'HS-1154', 'HS-1155', 'HS-1156'],
  'no-basic-type-binary-comparison': mergeNoBasicTypeBinaryHsCodes(
    pkgMapping['no-basic-type-binary-comparison'] ?? ESLINT_RULE_TO_HS_FALLBACK['no-basic-type-binary-comparison']
  ),
};
