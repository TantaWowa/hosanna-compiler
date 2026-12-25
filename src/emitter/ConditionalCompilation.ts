import {
  isBooleanLiteral, isIdentifier, isLogicalExpression, isParenthesizedExpression, isUnaryExpression,
  type Expression, type Identifier,
} from '../ir/index.js';
import { FinalizedHsConfig } from '../HsConfig.js';

export type ConditionalEvalResult = {
  canEvaluate: boolean;
  value?: boolean;
  isMixed?: boolean;
  isFlagExpression?: boolean; // true if composed solely of flag identifiers/booleans
};

export function evaluateConditionalFlagExpression(expr: Expression, config: FinalizedHsConfig): ConditionalEvalResult {
  const res = _eval(expr);
  return res;

  function _eval(node: Expression): ConditionalEvalResult {
    if (isBooleanLiteral(node)) {
      return { canEvaluate: true, value: node.value, isFlagExpression: false };
    }
    if (isParenthesizedExpression(node as any)) {
      return _eval((node as any).expression);
    }
    if (isIdentifier(node)) {
      const flagInfo = getFlagValue(node, config);
      if (flagInfo.isFlag) {
        if (typeof flagInfo.value === 'boolean') {
          return { canEvaluate: true, value: flagInfo.value, isFlagExpression: true };
        }
        return { canEvaluate: false, isFlagExpression: true };
      }
      return { canEvaluate: false, isMixed: true, isFlagExpression: false };
    }
    if (isUnaryExpression(node) && node.operator === '!') {
      const inner = _eval(node.argument as Expression);
      if (inner.canEvaluate && typeof inner.value === 'boolean') {
        return { canEvaluate: true, value: !inner.value, isFlagExpression: inner.isFlagExpression };
      }
      return { canEvaluate: false, isMixed: inner.isMixed ?? false, isFlagExpression: inner.isFlagExpression ?? false };
    }
    if (isLogicalExpression(node)) {
      const left = _eval(node.left as Expression);
      const right = _eval(node.right as Expression);
      const mixed = (left.isMixed || right.isMixed) ? true : false;
      if (left.canEvaluate && right.canEvaluate) {
        if (node.operator === '&&') {
          return { canEvaluate: true, value: Boolean(left.value && right.value), isFlagExpression: Boolean(left.isFlagExpression || right.isFlagExpression) };
        } else if (node.operator === '||') {
          return { canEvaluate: true, value: Boolean(left.value || right.value), isFlagExpression: Boolean(left.isFlagExpression || right.isFlagExpression) };
        }
      }
      return { canEvaluate: false, isMixed: mixed || (!left.canEvaluate && !right.canEvaluate), isFlagExpression: Boolean(left.isFlagExpression || right.isFlagExpression) };
    }

    // unsupported expression types in conditional compilation
    return { canEvaluate: false, isMixed: true, isFlagExpression: false };
  }
}

function getFlagValue(id: Identifier, config: FinalizedHsConfig): { isFlag: boolean; value?: boolean } {
  return getFlagValueForName(id.name || '', config);
}

export function getFlagValueForName(name: string, config: FinalizedHsConfig): { isFlag: boolean; value?: boolean } {
  if (!(name.length > 4 && name.startsWith('__') && name.endsWith('__'))) {
    return { isFlag: false };
  }
  const key = name.slice(2, -2);
  // Platform convenience: __ROKU__ maps to platform === 'roku' unless explicitly set in buildFlags
  const flags = (config as any).buildFlags as Record<string, boolean> | undefined;
  // Check for key in buildFlags (convention: "FLAG" in buildFlags maps to "__FLAG__" in code)
  if (flags && Object.prototype.hasOwnProperty.call(flags, key)) {
    return { isFlag: true, value: flags[key] };
  }
  if (key === 'ROKU_RENDER_LOOP_MAIN_THREAD') {
    return { isFlag: true, value: false };
  }
  if (key === 'ROKU') {
    return { isFlag: true, value: config.sourceGenerationOptions.platform === 'roku' };
  }
  if (key === 'PROD') {
    // default PROD to opposite of DEV when not provided
    const dev = flags?.DEV;
    if (typeof dev === 'boolean') {
      return { isFlag: true, value: !dev };
    }
  }
  return { isFlag: true };
}

// Fast pre-check to avoid work on non-flag if conditions
export function containsFlagIdentifier(expr: Expression): boolean {
  return _scan(expr);

  function _scan(node: Expression): boolean {
    if (isIdentifier(node)) {
      const n = node.name || '';
      return n.length > 4 && n.startsWith('__') && n.endsWith('__');
    }
    if (isBooleanLiteral(node)) {
      return false;
    }
    if (isParenthesizedExpression(node as any)) {
      return _scan((node as any).expression);
    }
    if (isUnaryExpression(node) && node.operator === '!') {
      return _scan(node.argument as Expression);
    }
    if (isLogicalExpression(node)) {
      return _scan(node.left as Expression) || _scan(node.right as Expression);
    }
    // Other expression types not relevant here
    return false;
  }
}

