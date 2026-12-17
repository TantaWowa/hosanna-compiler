import { Node } from '@babel/types';
import { ModuleItem } from '../interfaces.js';
import { MAX_ROKU_SAFE_INT } from '../utils.js';
import { escapeString } from './BabelUtils.js';
import type { ModuleManager } from './ModuleManager.js';

// Module-scope const literal inlining (perf/inline-module-consts).
//
// Motivation: every reference to a module-scope const otherwise emits as
// `__hs_m_ModuleName_NNN().CONST` — a lazy module-accessor FUNCTION CALL plus an
// AA read. In tight per-frame loops this is a measurable tax. When a module const
// is provably a compile-time literal primitive, we emit its VALUE directly at each
// reference site instead of the accessor read.
//
// Only real `const` bindings are eligible (const guarantees no reassignment).
// Inlinable initializers: numeric literals (incl. unary +/- number), boolean
// literals, and short string literals. Everything else (objects, arrays, template
// literals, calls, identifier references, long strings) keeps the accessor read.

const MAX_INLINE_STRING_LENGTH = 64;

/**
 * Render a literal initializer node to its BrightScript source text, or return
 * `null` if the node is not a provably-safe inlinable literal.
 *
 * Numbers are rendered to match the definition-site NumericLiteral visitor
 * (BabelVisitor.ts): plain decimal, with a trailing `&` (roLongInteger) suffix
 * when the value exceeds MAX_ROKU_SAFE_INT or was explicitly cast as roLongInteger.
 * We render the text ourselves here (rather than re-dispatching the AST node) so
 * that inlining at N reference sites does NOT re-raise the HS-1075
 * NumericLiteralExceedsMaxRokuSafeInt diagnostic N times — the diagnostic (if any)
 * is still produced once at the definition site, and reference sites just receive
 * the already-resolved literal text.
 */
export function renderInlinableLiteral(node: Node | undefined): string | null {
  if (!node) {
    return null;
  }
  // Unwrap `X as const` / `X as roLongInteger` / other `as`-casts and parenthesized
  // expressions to reach the underlying literal. The roLongInteger marker is placed
  // on the inner NumericLiteral's `extra` (see BabelProgram TSAsExpression handling),
  // so unwrapping preserves the `&`-suffix decision.
  if (node.type === 'TSAsExpression' || node.type === 'TSTypeAssertion' || node.type === 'TSNonNullExpression') {
    return renderInlinableLiteral((node as any).expression);
  }
  if (node.type === 'ParenthesizedExpression') {
    return renderInlinableLiteral((node as any).expression);
  }
  switch (node.type) {
    case 'NumericLiteral': {
      const value = (node as any).value as number;
      // Never inline non-finite / NaN (shouldn't occur for a literal, but be safe).
      if (!Number.isFinite(value)) {
        return null;
      }
      const isRoLongInteger =
        !!(node as any).extra?.isRoLongInteger || value > MAX_ROKU_SAFE_INT;
      const text = value.toString();
      return isRoLongInteger ? `${text}&` : text;
    }
    case 'StringLiteral': {
      const value = (node as any).value as string;
      if (typeof value !== 'string' || value.length > MAX_INLINE_STRING_LENGTH) {
        // Long strings keep the accessor to avoid bloating the emitted BRS.
        return null;
      }
      return `"${escapeString(value)}"`;
    }
    case 'BooleanLiteral': {
      return (node as any).value ? 'true' : 'false';
    }
    case 'UnaryExpression': {
      // Only unary +/- of a numeric literal (e.g. `const X = -5`). Anything else
      // (logical not, typeof, void, etc.) is not a safe compile-time constant.
      const unary = node as any;
      if (unary.operator !== '-' && unary.operator !== '+') {
        return null;
      }
      if (!unary.argument || unary.argument.type !== 'NumericLiteral') {
        return null;
      }
      const inner = renderInlinableLiteral(unary.argument);
      if (inner === null) {
        return null;
      }
      // `-` flips sign; `+` is a no-op. Preserve any `&` suffix on the magnitude.
      if (unary.operator === '+') {
        return inner;
      }
      return `-${inner}`;
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Module-init purity classification.
//
// Inlining a literal removes the `__hs_m_B()` accessor call that previously
// forced module B's `__hsModuleInit` to run. If B's init has observable side
// effects (a top-level `mark()` call, a mutation, a JSON load, ...), a consumer
// whose ONLY reference to B was the inlined const would silently skip them —
// violating ES import semantics (the source module must evaluate). To preserve
// them, a module consumer injects one idempotent `__hs_m_B()` call into its own
// `__hsModuleInit` for every IMPURE module it inlined a const from (see
// ModuleManager.createModuleInitializerFunction). PURE modules (declarations
// only, all initializers shallowly pure) need no injection: skipping their
// init is unobservable.
// ---------------------------------------------------------------------------

/**
 * Shallow purity of a module-scope initializer expression: `true` means
 * evaluating it cannot have observable side effects. Conservative — anything
 * not provably pure (calls, `new`, member reads which can hit getters or
 * module accessors, spreads, tagged templates, assignments, ...) is impure.
 */
export function isShallowlyPureExpression(node: Node | null | undefined): boolean {
  if (!node) {
    // A declarator with no initializer (`let x;`) evaluates nothing.
    return true;
  }
  switch (node.type) {
    case 'NumericLiteral':
    case 'StringLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
    case 'BigIntLiteral':
    case 'RegExpLiteral':
    case 'Identifier':
      return true;
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      // Defining a function value is pure (it is not executed).
      return true;
    case 'TemplateLiteral':
      return ((node as any).expressions as Node[]).every((e) => isShallowlyPureExpression(e));
    case 'UnaryExpression': {
      const op = (node as any).operator;
      if (op === '-' || op === '+' || op === '!' || op === '~' || op === 'typeof' || op === 'void') {
        return isShallowlyPureExpression((node as any).argument);
      }
      return false;
    }
    case 'BinaryExpression':
    case 'LogicalExpression':
      return isShallowlyPureExpression((node as any).left) && isShallowlyPureExpression((node as any).right);
    case 'ConditionalExpression':
      return isShallowlyPureExpression((node as any).test)
        && isShallowlyPureExpression((node as any).consequent)
        && isShallowlyPureExpression((node as any).alternate);
    case 'ArrayExpression':
      return ((node as any).elements as (Node | null)[]).every(
        (el) => el === null || (el.type !== 'SpreadElement' && isShallowlyPureExpression(el))
      );
    case 'ObjectExpression':
      return ((node as any).properties as any[]).every((p) => {
        if (p.type === 'ObjectMethod') {
          return true; // method definition, not executed
        }
        if (p.type === 'ObjectProperty') {
          return !p.computed && isShallowlyPureExpression(p.value);
        }
        return false; // SpreadElement etc. — conservative
      });
    case 'TSAsExpression':
    case 'TSTypeAssertion':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'ParenthesizedExpression':
      return isShallowlyPureExpression((node as any).expression);
    default:
      // MemberExpression, CallExpression, NewExpression, AssignmentExpression,
      // SequenceExpression, TaggedTemplateExpression, ClassExpression, Await...
      return false;
  }
}

/**
 * Classify a module's init as side-effect-FREE (`true`) or not, from the
 * statement buckets ModuleManager.collectModuleStatements produced:
 *  - moduleDeclarations: function/class declarations (pure definitions; class
 *    statics are classified separately below) and VariableDeclarations (pure
 *    iff every declarator initializer is shallowly pure).
 *  - moduleOtherStatements: non-exported VariableDeclarations (same rule);
 *    anything else (bare expression statements, JSON loaders, ...) → impure.
 *  - moduleStaticStatements: static class methods are pure definitions; static
 *    class properties are pure iff their value expression is shallowly pure.
 */
export function isModuleInitShallowlyPure(
  moduleDeclarations: Node[],
  moduleOtherStatements: Node[],
  moduleStaticStatements: Node[]
): boolean {
  for (const decl of moduleDeclarations) {
    if (decl.type === 'VariableDeclaration') {
      for (const d of (decl as any).declarations) {
        if (!isShallowlyPureExpression(d.init)) {
          return false;
        }
      }
    }
  }
  for (const stmt of moduleOtherStatements) {
    if (stmt.type === 'VariableDeclaration') {
      for (const d of (stmt as any).declarations) {
        if (!isShallowlyPureExpression(d.init)) {
          return false;
        }
      }
    } else {
      // Bare expression statements (calls, mutations), JSON loaders and any
      // other module-scope runtime statement: conservative → impure.
      return false;
    }
  }
  for (const stat of moduleStaticStatements) {
    if (stat.type === 'ClassProperty' || (stat.type as string) === 'PropertyDefinition') {
      if (!isShallowlyPureExpression((stat as any).value)) {
        return false;
      }
    }
    // ClassMethod: a static method definition is pure.
  }
  return true;
}

/** Result of resolving an inlinable module-const reference. */
export interface InlineLiteralResolution {
  /** Rendered BRS literal text to substitute at the reference site. */
  literal: string;
  /** Final defining module name (after following any re-export/alias chain). */
  definingModuleName: string;
}

/**
 * Given the ModuleItem that owns a const declaration (the *defining* item, resolved
 * across modules if imported), return the rendered BRS literal to inline at
 * reference sites, or `null` if the item is not an inlinable const.
 *
 * The result is memoized on the ModuleItem (`inlineLiteral`): `undefined` = not yet
 * computed, then a string (inlinable) or `null` (not inlinable).
 */
export function getInlineLiteralForModuleItem(definingItem: ModuleItem | undefined): string | null {
  if (!definingItem) {
    return null;
  }
  // Escape hatch: HS_DISABLE_CONST_INLINE=1 restores the previous accessor-read
  // emission (used to produce an apples-to-apples baseline and as a rollout kill
  // switch if a regression is ever traced to inlining).
  if (process.env.HS_DISABLE_CONST_INLINE === '1' || process.env.HS_DISABLE_CONST_INLINE === 'true') {
    return null;
  }
  if (definingItem.inlineLiteral !== undefined) {
    return definingItem.inlineLiteral;
  }
  let result: string | null = null;
  if (definingItem.declarationKind === 'const' && definingItem.constInitNode) {
    result = renderInlinableLiteral(definingItem.constInitNode);
  }
  definingItem.inlineLiteral = result;
  return result;
}

/**
 * Resolve a reference's `hsImportItem` to the *defining* module's ModuleItem for the
 * referenced member, following any re-export/alias chain, then compute its inline
 * literal. Works for both same-module (`isHSOwnImport`) and cross-module references.
 *
 * Returns the rendered BRS literal plus the defining module name (so the caller can
 * record a cross-module init dependency), or `null` if the referenced member is not
 * an inlinable const.
 */
export function resolveInlineLiteral(
  moduleManager: ModuleManager,
  referenceModuleName: string,
  referenceItemName: string
): InlineLiteralResolution | null {
  // Follow re-export/alias chain to the final defining module + item name.
  const resolvedReference = moduleManager.getModuleReferenceText(referenceModuleName, referenceItemName);
  const dotIndex = resolvedReference.indexOf('.');
  if (dotIndex < 0) {
    return null;
  }
  const resolvedModuleName = resolvedReference.slice(0, dotIndex);
  const resolvedItemName = resolvedReference.slice(dotIndex + 1);

  const definingFile = moduleManager.getFileByModuleName(resolvedModuleName);
  if (!definingFile) {
    return null;
  }
  // moduleItems is keyed by alias; for a module's own declarations name === alias.
  const definingItem = definingFile.moduleItems.get(resolvedItemName);
  const literal = getInlineLiteralForModuleItem(definingItem);
  if (literal === null) {
    return null;
  }
  return { literal, definingModuleName: resolvedModuleName };
}
