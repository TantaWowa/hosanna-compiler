import type { CallExpression, OptionalCallExpression } from '../ir/index.js';

/**
 * Values mirror `@tantawowa/hosanna-supported-apis` `src/roku-callfunc.ts` — keep in sync.
 * (Transpiler inlines them so builds work even if a published tarball omits `dist/roku-callfunc.js`.)
 */
export type RokuSgVariadicUnbundleRule = {
  variadicIndex: number;
  maxTotalArguments: number;
};

export const ROKU_CALLFUNC_MAX_TOTAL_ARGUMENTS = 6;

const CALLFUNC_RULE: RokuSgVariadicUnbundleRule = {
  variadicIndex: 1,
  maxTotalArguments: ROKU_CALLFUNC_MAX_TOTAL_ARGUMENTS,
};

export const ROKU_SG_VARIADIC_UNBUNDLE: Readonly<Record<string, RokuSgVariadicUnbundleRule>> = Object.freeze({
  CallFunc: CALLFUNC_RULE,
  callFunc: CALLFUNC_RULE,
});

export function getRokuSgVariadicUnbundleRule(methodName: string): RokuSgVariadicUnbundleRule | undefined {
  return ROKU_SG_VARIADIC_UNBUNDLE[methodName];
}

function unwrapCalleeTsNonNull(callee: unknown): { type?: string; property?: unknown } {
  let c = callee as { type?: string; expression?: unknown };
  while (c?.type === 'TSNonNullExpression' && c.expression) {
    c = c.expression as { type?: string; expression?: unknown };
  }
  return c as { type?: string; property?: unknown };
}

/**
 * When true, `handleCallExpression` should treat the call as non-variadic for emission:
 * map each argument with `createArgumentSourceNode` instead of `processVariadicArguments`.
 */
export function shouldUnbundleRokuSgVariadicCall(
  node: CallExpression | OptionalCallExpression
): { rule: RokuSgVariadicUnbundleRule } | null {
  if (!node['_isVariadic']) {
    return null;
  }

  const callee = unwrapCalleeTsNonNull(node.callee);
  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') {
    return null;
  }

  const prop = callee.property as { type?: string; name?: string };
  if (prop.type !== 'Identifier' || typeof prop.name !== 'string') {
    return null;
  }

  const rule = getRokuSgVariadicUnbundleRule(prop.name);
  if (!rule) {
    return null;
  }

  if (node['_variadicIndex'] !== rule.variadicIndex) {
    return null;
  }

  if (node['hasSpreadElementsThatNeedBundling']) {
    return null;
  }

  const variadicIndex = rule.variadicIndex;
  const callArgs = node.arguments;
  for (let i = variadicIndex; i < callArgs.length; i++) {
    if (callArgs[i]?.type === 'SpreadElement') {
      return null;
    }
  }

  return { rule };
}
