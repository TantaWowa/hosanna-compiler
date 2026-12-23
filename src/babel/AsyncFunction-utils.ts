/**
 * Async/await lowering (experimental, gated by transpileOptions.enableAsyncAwait).
 *
 * A lowered async function becomes:
 *  - a WRAPPER with the original name/signature. It allocates one state AA per
 *    invocation (hs_async_createState), copies params into it, records the
 *    static try/catch region table, drives the state machine and returns the
 *    result HsPromise.
 *  - a STEP function: `function(__hsAsyncState as object) as integer` whose body
 *    is `while true` + an if/else-if dispatch over `__hsAsyncState.__hsStep`
 *    block ids. Locals declared on the "flattening spine" (the statement lists
 *    that get sliced into blocks) are hoisted into the state AA, so they survive
 *    suspensions without closures. A block returns 1 to suspend on an await
 *    (awaited value in __hsAwaited), returns 0 when the function completed
 *    (result in __hsResult), or sets __hsStep and falls out of the dispatch to
 *    jump to another block.
 *
 * The runtime trampoline (hs_async_* in hs_bridge_core.brs) queues every await
 * continuation, including plain values and already-settled promises, so the
 * wrapper always returns to its caller before the suspended step resumes.
 *
 * Error handling uses a STATIC region table: block id -> protecting catch-block
 * id (-1 when unprotected). Synchronous throws are caught by the trampoline
 * around the step invocation; rejected awaits arrive through a scheduled
 * rejection continuation. Both dispatch to the region's catch block with the error in
 * __hsError, or reject the result promise (JS semantics: async functions never
 * throw synchronously).
 *
 * Supported await grammar in this phase (everything else gets HS-1150..HS-1156):
 *   await e;   const x = await e;   x = await e;   this.x = await e;   return await e;
 * plus arguments of ordinary calls, ordinary array elements, if/else and try/catch/finally.
 */
import { ArrowFunctionExpression, ClassMethod, FunctionDeclaration, FunctionExpression, AwaitExpression, ForOfStatement, Identifier, YieldExpression, blockStatement, returnStatement, VISITOR_KEYS } from '@babel/types';
import { Binding, NodePath, Scope } from '@babel/traverse';
import ts from 'typescript';
import { ClosureInfoFlag } from '../typescript/TSProgram.js';
import type { HsDiagnostic } from '../interfaces.js';
import { createRange, getRangeFromLoc } from '../utils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { getCachedType, getHsModuleItemForStaticClassAccess, getNullSafeTrueValueChunks, isTsTypeBooleanLikeType } from '../TypeUtils.js';
import { chunks, createSourceNode, joinSourceNodes, HsIndent, HsOutdent, isIdentifierInTypePosition, isRoLongInteger } from './BabelUtils.js';
import { isBrightScriptReservedWord } from './brs-utils.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { HsSourceNode } from './HsSourceNode.js';
import { TranspileState } from './TranspileState.js';
import { FINALLY_JUMP_SENTINEL_KEY, FINALLY_RETURN_SENTINEL_KEY } from './TryCatch-utilts.js';

export const ASYNC_STATE = '__hsAsyncState';

/** Block-id budget: the dispatch is one if/else-if chain, keep well under the BRS clause limit */
const MAX_ASYNC_BLOCKS = 200;

/** BrightScript roAssociativeArray/ifEnum methods that dot/bracket access resolves to functions when a key is absent. */
const BRS_AA_INTRINSIC_METHODS = new Set([
  'addreplace',
  'append',
  'clear',
  'count',
  'delete',
  'doesexist',
  'isempty',
  'isnext',
  'items',
  'keys',
  'lookup',
  'lookupci',
  'next',
  'reset',
  'setmodecasesensitive',
]);

interface AsyncObjectParamBinding {
  key: any;
  keyName: string;
  useBracketAccess: boolean;
  useLookupAccess: boolean;
  target: any;
  stateKey: string;
  defaultRight?: any;
}

interface AsyncParamInfo {
  kind: 'identifier' | 'object';
  name: string;
  stateKey?: string;
  node: any;
  defaultRight?: any;
  bindings?: AsyncObjectParamBinding[];
}

export interface AsyncInfo {
  valid: boolean;
  isGenerator: boolean;
  hoistedNames: Set<string>;
  params: AsyncParamInfo[];
}

type AsyncFunctionNode = (FunctionDeclaration | ClassMethod | ArrowFunctionExpression) & Record<string, any>;

export function isAsyncAwaitEnabled(state: TranspileState): boolean {
  return state.config?.transpileOptions?.enableAsyncAwait === true;
}

// ---------------------------------------------------------------------------
// Find the first await in this subtree, not counting nested
// function bodies (they have their own async context).
// ---------------------------------------------------------------------------

const FUNCTION_BOUNDARY_TYPES = new Set([
  'FunctionExpression',
  'ArrowFunctionExpression',
  'FunctionDeclaration',
  'ClassMethod',
  'ClassPrivateMethod',
  'ObjectMethod',
  'ClassDeclaration',
]);

// Only traverse syntax children. Compiler metadata includes back-references.
function findInFunction(node: any, kind: 'await' | 'var'): any {
  if (!node || FUNCTION_BOUNDARY_TYPES.has(node.type)) return;
  if (kind === 'await') {
    if (node._hsContainsAwait === false) return;
    if (node.type === 'AwaitExpression' || node.type === 'YieldExpression' || (node.type === 'ForOfStatement' && node.await)) return node;
  } else if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    return node;
  }
  for (const key of VISITOR_KEYS[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        const found = findInFunction(item, kind);
        if (found) return found;
      }
    } else {
      const found = findInFunction(child, kind);
      if (found) return found;
    }
  }
  if (kind === 'await') node._hsContainsAwait = false;
}

function findAwait(node: any): AwaitExpression | ForOfStatement | undefined {
  return findInFunction(node, 'await');
}

function unwrapExpression(node: any) {
  while (
    node?.type === 'TSAsExpression'
    || node?.type === 'TSNonNullExpression'
    || node?.type === 'TSTypeAssertion'
    || node?.type === 'TSSatisfiesExpression'
    || node?.type === 'ParenthesizedExpression'
  ) {
    node = node.expression;
  }
  return node;
}

// ---------------------------------------------------------------------------
// Enter: validation + hoisted-local analysis
// ---------------------------------------------------------------------------

function reportAsyncDiagnostic(state: TranspileState, diagnostic: HsDiagnostic, at: any) {
  const keyword = at?.tsNode?.awaitModifier ?? at?.tsNode?.modifiers?.find((m: ts.ModifierLike) => m.kind === ts.SyntaxKind.AsyncKeyword);
  const start = at?.loc?.start;
  if (!keyword && start && (at.type === 'AwaitExpression' || at.async)) {
    diagnostic.range = createRange(start.line, start.column, start.line, start.column + 5);
  } else if (at?.loc && !keyword) {
    diagnostic.range = getRangeFromLoc(at.loc);
  }
  addTranspileDiagnostic(diagnostic, state, false, keyword ?? at?.tsNode);
}

export function checkForAwait(node: ForOfStatement, state: TranspileState) {
  if (node.await && (!isAsyncAwaitEnabled(state) || !state.nodePath.getFunctionParent()?.node.async)) {
    reportAsyncDiagnostic(state, DiagnosticMessages.awaitExpressionNotSupported(isAsyncAwaitEnabled(state)), node);
  }
}

function hasLoweredOnlyParam(node: any): boolean {
  if (!Array.isArray(node.params)) {
    return false;
  }
  if (node.type === 'ArrowFunctionExpression') {
    return node.params.some((p: any) => p.type === 'AssignmentPattern' || p.type === 'ObjectPattern');
  }
  return node.params.some((p: any) => p.type === 'AssignmentPattern' && p.left?.type === 'ObjectPattern');
}

export function willLowerAsyncFunction(node: any): boolean {
  if (!node?.async) {
    return false;
  }
  return Boolean(findAwait(node.body)) || hasLoweredOnlyParam(node);
}

export function onAsyncFunctionEnter(node: AsyncFunctionNode | FunctionExpression, state: TranspileState) {
  if (!node.async) {
    return;
  }
  if (node.type === 'FunctionDeclaration' && (state.nodePath as NodePath).getFunctionParent()) {
    // nested function declarations are invalid BRS; skip lowering so the exit
    // path falls through to handleFunctionDeclaration, whose
    // isFunctionDeclarationValid check reports HS-1035
    return;
  }
  if (!isAsyncAwaitEnabled(state)) {
    if (!node.generator && !findAwait(node.body)) {
      reportAsyncDiagnostic(state, DiagnosticMessages.asyncFunctionDisabled(), node);
    }
    return;
  }
  if (node.type === 'FunctionExpression') {
    reportAsyncDiagnostic(state, DiagnosticMessages.asyncFunctionExpressionNotSupported(), node);
    return;
  }
  if (node.type === 'ClassMethod') {
    if (node.static) {
      reportAsyncDiagnostic(state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'static async methods are not supported. Use an async module function instead.'), node.key);
      return;
    }
    if (node.kind !== 'method') {
      addTranspileDiagnostic(DiagnosticMessages.asyncFunctionUnsupportedFeature(
        `async is not supported on '${node.kind}' class members`), state, false);
      return;
    }
  }
  if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
    // Normalize the implicit return before visiting children so validation,
    // return-value handling and source mapping use the same statement path.
    const expression = node.body;
    // The original TS parent of a concise body is the arrow. Expression
    // emitters use that parent to distinguish boolean and value contexts.
    const result = Object.assign(returnStatement(expression), { loc: expression.loc, tsNode: node.tsNode });
    node.body = Object.assign(blockStatement([result]), { loc: expression.loc, tsNode: node.tsNode });
  }
  // FAST PATH: non-generator functions with no awaits need no state machine.
  // The body emits as normal sync code with plain locals; returns lower to
  // `return hs_async_resolved(X)` and the body is wrapped in try/catch so
  // sync throws become rejections. Hoisting and the identifier rewrite never
  // engage (asyncInfo stays unset).
  if (!node.generator && !findAwait(node.body) && !hasLoweredOnlyParam(node)) {
    node._hsAsyncFastPath = true;
    node._hsAsyncPushed = true;
    state.asyncFunctionStack.push(node);
    return;
  }
  node._hsAsyncPushed = true;
  state.asyncFunctionStack.push(node);
  node.isAsyncLowered = true;
  node.asyncInfo = validateFunction(node, state);
}

function diag(info: AsyncInfo, state: TranspileState, diagnostic: HsDiagnostic, at?: any) {
  reportAsyncDiagnostic(state, diagnostic, at);
  info.valid = false;
}

function markHoisted(idNode: any, info: AsyncInfo, state: TranspileState, allowRename = false) {
  const name = idNode.name;
  // state-AA field names: a user local called __hsThis/__hsStep/... would
  // silently corrupt the state machine (BRS names are case-insensitive)
  if (/^__hs/i.test(name)) {
    diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
      `variable or parameter name '${name}' is reserved by the async runtime (names beginning with __hs) - rename it`), idNode);
    return;
  }
  if (isBrightScriptReservedWord(name)) {
    diag(info, state, DiagnosticMessages.brightscriptReservedWord(name));
    return;
  }
  let stateKey = name;
  if (info.hoistedNames.has(name)) {
    if (allowRename) {
      // sibling catch clauses commonly reuse the same param name; their
      // lifetimes never overlap, so give each its own state-AA key
      let i = 2;
      while (info.hoistedNames.has(`${name}_${i}`)) {
        i++;
      }
      stateKey = `${name}_${i}`;
    } else {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        `variable '${name}' is declared more than once in this async function (shadowing) - rename one of the declarations`), idNode);
      return;
    }
  }
  if (idNode.extra?.isRoLongInteger || idNode.typeAnnotation?.typeAnnotation?.typeName?.name === 'roLongInteger') {
    diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
      `roLongInteger variable '${name}' cannot be hoisted into async state yet - compute it in a non-async helper`), idNode);
  }
  info.hoistedNames.add(stateKey);
  idNode.hsAsyncHoisted = true;
  idNode.hsAsyncStateKey = BRS_AA_INTRINSIC_METHODS.has(stateKey.toLowerCase()) ? `__hsVar_${stateKey}` : stateKey;
}

function toStatementList(stmtOrBlock: any): any[] {
  if (!stmtOrBlock) {
    return [];
  }
  return stmtOrBlock.type === 'BlockStatement' ? stmtOrBlock.body : [stmtOrBlock];
}

function markSuppressedAsyncParamPatterns(node: any) {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (node.type === 'ObjectPattern') {
    node._hsAsyncParamPattern = true;
    for (const prop of node.properties ?? []) {
      if (prop?.type === 'ObjectProperty') {
        markSuppressedAsyncParamPatterns(prop.value);
      } else if (prop?.type === 'RestElement') {
        markSuppressedAsyncParamPatterns(prop.argument);
      }
    }
  } else if (node.type === 'ArrayPattern') {
    node._hsAsyncParamPattern = true;
    for (const el of node.elements ?? []) {
      markSuppressedAsyncParamPatterns(el);
    }
  } else if (node.type === 'AssignmentPattern') {
    markSuppressedAsyncParamPatterns(node.left);
  } else if (node.type === 'RestElement') {
    markSuppressedAsyncParamPatterns(node.argument);
  }
}

function validateAsyncObjectPatternParam(pattern: any, info: AsyncInfo, state: TranspileState): AsyncObjectParamBinding[] | undefined {
  markSuppressedAsyncParamPatterns(pattern);
  const bindings: AsyncObjectParamBinding[] = [];
  let valid = true;

  for (const prop of pattern.properties ?? []) {
    if (prop.type === 'RestElement') {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'object rest properties in destructured parameters are not supported in async functions. Accept one object and read its properties instead.'), prop);
      valid = false;
      continue;
    }
    if (prop.type !== 'ObjectProperty') {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'only flat object destructured parameters are supported in async functions. Accept one object and read its properties instead.'), prop);
      valid = false;
      continue;
    }
    if (prop.computed) {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'computed property keys in destructured parameters are not supported in async functions. Accept one object and read its properties instead.'), prop);
      valid = false;
      continue;
    }
    let keyName: string;
    let useBracketAccess = false;
    let useLookupAccess = false;
    if (prop.key?.type === 'Identifier') {
      keyName = prop.key.name;
      useLookupAccess = BRS_AA_INTRINSIC_METHODS.has(keyName.toLowerCase());
      useBracketAccess = isBrightScriptReservedWord(keyName);
    } else if (prop.key?.type === 'StringLiteral') {
      keyName = prop.key.value;
      useLookupAccess = BRS_AA_INTRINSIC_METHODS.has(keyName.toLowerCase());
      useBracketAccess = true;
    } else if (prop.key?.type === 'NumericLiteral') {
      keyName = String(prop.key.value);
      useBracketAccess = true;
    } else {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'unsupported property key in destructured parameter of async function. Accept one object and read its properties instead.'), prop.key ?? prop);
      valid = false;
      continue;
    }

    let bindingTarget = prop.value;
    let propDefaultRight: any;
    if (prop.value?.type === 'AssignmentPattern') {
      bindingTarget = prop.value.left;
      propDefaultRight = prop.value.right;
    }
    if (bindingTarget?.type !== 'Identifier') {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'nested destructured parameters are not supported in async functions. Accept one object and read its properties instead.'), bindingTarget ?? prop);
      valid = false;
      continue;
    }
    if (isRoLongInteger(bindingTarget, state)) {
      bindingTarget.extra = { ...(bindingTarget.extra ?? {}), isRoLongInteger: true };
    }
    markHoisted(bindingTarget, info, state);
    bindings.push({
      key: prop.key,
      keyName,
      useBracketAccess,
      useLookupAccess,
      target: bindingTarget,
      stateKey: bindingTarget.hsAsyncStateKey ?? bindingTarget.name,
      defaultRight: propDefaultRight,
    });
  }

  return valid ? bindings : undefined;
}

function validateFunction(node: AsyncFunctionNode, state: TranspileState): AsyncInfo {
  const info: AsyncInfo = { valid: true, isGenerator: Boolean(node.generator), hoistedNames: new Set(), params: [] };

  const fnName = (node as any).id?.name;
  if (fnName && isBrightScriptReservedWord(fnName)) {
    diag(info, state, DiagnosticMessages.brightscriptReservedWord(fnName));
  }

  for (let index = 0; index < (node.params as any[]).length; index++) {
    const p = (node.params as any[])[index];
    if (p.type === 'RestElement') {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'rest parameters are not supported in async functions. Pass an array instead.'), p);
      continue;
    }
    let target: any = p;
    let defaultRight: any;
    if (p.type === 'AssignmentPattern') {
      target = p.left;
      defaultRight = p.right;
    }
    if (target?.type === 'Identifier') {
      markHoisted(target, info, state);
      info.params.push({
        kind: 'identifier',
        name: target.name,
        stateKey: target.hsAsyncStateKey ?? target.name,
        node: p,
        defaultRight,
      });
      continue;
    }
    if (target?.type === 'ObjectPattern') {
      const bindings = validateAsyncObjectPatternParam(target, info, state);
      if (bindings) {
        info.params.push({
          kind: 'object',
          name: `__hsAsyncParam${index}`,
          node: p,
          defaultRight,
          bindings,
        });
      }
      continue;
    }
    markSuppressedAsyncParamPatterns(target);
    diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
      'only flat object destructured parameters are supported in async functions. Accept one object or array and read its properties or elements instead.'), target);
  }

  const body = (node.body as any)?.body ?? [];
  validateStatements(body, info, state);
  return info;
}

type AsyncOperation =
  | { kind: 'save'; node: any; slot: string }
  | { kind: 'await'; node: AwaitExpression }
  | { kind: 'yield'; node: YieldExpression };

interface AsyncConditionalInit {
  declarator: any;
  conditional: any;
  consequentOps: AsyncOperation[];
  alternateOps: AsyncOperation[];
}

// Every saved operand is emitted once in its original position. The ordinary
// call/assignment emitters then see the slot in place of the operand, so they
// still own receiver binding, builtin remaps and closure calling conventions.
function saveOperand(ops: AsyncOperation[], node: any) {
  const slot = `${ASYNC_STATE}.__hsOperand${ops.length}`;
  node.hsAsyncSlot = slot;
  ops.push({ kind: 'save', node, slot });
}

function saveMember(ops: AsyncOperation[], member: any, state: TranspileState) {
  const object = member.object;
  // These receivers are compile-time namespaces, not BrightScript values.
  if (object.type === 'Identifier' && (getHsModuleItemForStaticClassAccess(object, member.property, state) ||
    (object.tsNode && state.file.typeChecker.getSymbolAtLocation(object.tsNode)?.valueDeclaration?.getSourceFile().isDeclarationFile))) return false;
  if (object.type !== 'ThisExpression' && object.type !== 'Super') saveOperand(ops, object);
  if (member.computed) saveOperand(ops, member.property);
  return true;
}

function isAsyncIterableType(type: ts.Type | undefined, checker: ts.TypeChecker): boolean {
  if (!type) return false;
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
    return true;
  }
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint ? isAsyncIterableType(constraint, checker) : false;
  }
  if (type.isUnion()) {
    const nonNullish = type.types.filter(
      t => (t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) === 0
    );
    return nonNullish.length > 0 && nonNullish.every(t => isAsyncIterableType(t, checker));
  }
  if (type.isIntersection()) {
    return type.types.some(t => isAsyncIterableType(t, checker));
  }
  const symName = type.getSymbol()?.getName() ?? type.aliasSymbol?.getName();
  if (symName === 'AsyncIterable' || symName === 'AsyncGenerator' || symName === 'AsyncIterableIterator') {
    return true;
  }
  for (const prop of checker.getPropertiesOfType(type)) {
    const escaped = String((prop as any).escapedName ?? prop.name ?? '');
    if (escaped === '__@asyncIterator' || escaped.startsWith('__@asyncIterator@')) {
      return true;
    }
  }
  return false;
}

function isAsyncIterableNode(node: any, state: TranspileState): boolean {
  const checker = state.file?.typeChecker;
  if (!checker || !node?.tsNode) {
    return false;
  }
  try {
    const type = getCachedType(checker, node.tsNode);
    return isAsyncIterableType(type, checker);
  } catch {
    return false;
  }
}

function markFlattenedConditionalAwaitOperand(node: any) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped?.type !== 'ConditionalExpression' || findAwait(unwrapped)) {
    return;
  }
  unwrapped.hsAsyncFlattenedConditional = true;
  markFlattenedConditionalAwaitOperand(unwrapped.consequent);
  markFlattenedConditionalAwaitOperand(unwrapped.alternate);
}

function planExpression(expr: any, ops: AsyncOperation[], info: AsyncInfo, state: TranspileState) {
  expr = unwrapExpression(expr);
  const at = findAwait(expr);
  if (!at) return;
  if (expr.type === 'AwaitExpression') {
    planExpression(expr.argument, ops, info, state);
    markFlattenedConditionalAwaitOperand(expr.argument);
    ops.push({ kind: 'await', node: expr });
    return;
  }
  if (expr.type === 'YieldExpression') {
    if (expr.delegate) {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        'yield* delegation is not supported in async generators. Yield each item explicitly with yield.'), expr);
      return;
    }
    if (expr.argument) {
      planExpression(expr.argument, ops, info, state);
    }
    ops.push({ kind: 'yield', node: expr });
    return;
  }
  if (expr.type === 'ArrayExpression') {
    if (expr.elements.some((el: any) => !el || el.type === 'SpreadElement')) {
      diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(expr.type), at);
      return;
    }
    // A later suspension overwrites __hsResumeValue. Evaluate and save every
    // preceding element left to right before starting the next suspension.
    let last = expr.elements.length - 1;
    while (last >= 0 && !findAwait(expr.elements[last])) last--;
    for (let i = 0; i <= last; i++) {
      const element = expr.elements[i];
      planExpression(element, ops, info, state);
      if (i < last) saveOperand(ops, element);
    }
    return;
  }
  if (expr.type !== 'CallExpression' || findAwait(expr.callee) || expr.arguments.some(arg => arg.type === 'SpreadElement')) {
    diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(expr.type), at);
    return;
  }

  const callee = unwrapExpression(expr.callee);
  const closureCall = expr.tsNode?.[ClosureInfoFlag.IsTranspiledAsFunctionCall] || callee.tsNode?.[ClosureInfoFlag.IsTranspiledAsFunctionCall];
  if (callee.type === 'MemberExpression') {
    // Native Roku methods cannot be read as values. Only snapshot callable
    // properties and user-defined methods, retaining their original receiver.
    if (saveMember(ops, callee, state) && (closureCall || expr._isUserDefined)) saveOperand(ops, callee);
  } else if (callee.type !== 'Identifier' || closureCall) {
    saveOperand(ops, callee);
  }

  // A later suspension overwrites __hsResumeValue. Save every preceding
  // argument (including entire nested calls) before starting the next one.
  let last = expr.arguments.length - 1;
  while (last >= 0 && !findAwait(expr.arguments[last])) last--;
  for (let i = 0; i <= last; i++) {
    const arg = expr.arguments[i];
    planExpression(arg, ops, info, state);
    if (i < last) saveOperand(ops, arg);
  }
}

function validateStatements(stmts: any[], info: AsyncInfo, state: TranspileState) {
  for (const stmt of stmts) {
    validateStatement(stmt, info, state);
  }
}

function jumpsAcrossTry(stmt: any, insideTry = false): boolean {
  switch (stmt?.type) {
    case 'BreakStatement':
    case 'ContinueStatement':
      return insideTry;
    case 'BlockStatement':
      return stmt.body.some((child: any) => jumpsAcrossTry(child, insideTry));
    case 'IfStatement':
      return jumpsAcrossTry(stmt.consequent, insideTry) || jumpsAcrossTry(stmt.alternate, insideTry);
    case 'TryStatement':
      return jumpsAcrossTry(stmt.block, true) || jumpsAcrossTry(stmt.handler?.body, true)
        || jumpsAcrossTry(stmt.finalizer, insideTry);
    default:
      return false;
  }
}

function validateStatement(stmt: any, info: AsyncInfo, state: TranspileState) {
  // nested declarations manage their own (async) context
  if (stmt.type === 'FunctionDeclaration' || stmt.type === 'ClassDeclaration') {
    return;
  }
  // spine declarations hoist into the state AA regardless of await
  if (stmt.type === 'VariableDeclaration') {
    for (const d of stmt.declarations) {
      if (d.id?.type !== 'Identifier') {
        diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
          'destructuring declarations are not supported in async function bodies. Assign to a const and read its properties instead.'), d.id);
      } else {
        markHoisted(d.id, info, state);
      }
    }
  }

  if (!findAwait(stmt)) {
    // atomic: emitted verbatim into whatever block is current. `var` is
    // function-scoped, so one declared INSIDE an atomic region but read after a
    // suspension would silently die with the step invocation - reject it.
    const nestedVar = stmt.type !== 'VariableDeclaration' && findInFunction(stmt, 'var');
    if (nestedVar) {
      diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
        `'var' declarations inside nested statements of an async function are not supported - declare the variable with let/const at the top level of the function`), nestedVar.declarations[0].id);
      return;
    }
    if (!jumpsAcrossTry(stmt)) return;
  }

  switch (stmt.type) {
    case 'ExpressionStatement':
    case 'VariableDeclaration':
    case 'ReturnStatement': {
      let expr = stmt.expression ?? stmt.argument;
      if (stmt.type === 'VariableDeclaration') {
        if (stmt.declarations[0].id.type !== 'Identifier') break;
        if (stmt.declarations.length !== 1) {
          diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(stmt.type), findAwait(stmt));
          break;
        }
        expr = stmt.declarations[0].init;
        const unwrapped = unwrapExpression(expr);
        if (unwrapped?.type === 'ConditionalExpression') {
          if (findAwait(unwrapped.test)) {
            diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(unwrapExpression(unwrapped.test).type), findAwait(unwrapped.test));
            break;
          }
          const consequentOps: AsyncOperation[] = [];
          const alternateOps: AsyncOperation[] = [];
          if (findAwait(unwrapped.consequent)) {
            planExpression(unwrapped.consequent, consequentOps, info, state);
          }
          if (findAwait(unwrapped.alternate)) {
            planExpression(unwrapped.alternate, alternateOps, info, state);
          }
          unwrapped.hsAsyncFlattenedConditional = true;
          stmt.hsAsyncConditionalInit = {
            declarator: stmt.declarations[0],
            conditional: unwrapped,
            consequentOps,
            alternateOps,
          } satisfies AsyncConditionalInit;
          stmt.hsFlatten = true;
          break;
        }
      }
      const ops: AsyncOperation[] = [];
      stmt.hsAsyncOps = ops;
      if (stmt.type === 'ExpressionStatement' && expr.type === 'AssignmentExpression' && expr.operator === '=' && !findAwait(expr.left)) {
        if (expr.left.type === 'MemberExpression') saveMember(ops, expr.left, state);
        expr = expr.right;
      }
      planExpression(expr, ops, info, state);
      break;
    }
    case 'IfStatement': {
      if (findAwait(stmt.test)) {
        diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(unwrapExpression(stmt.test).type), findAwait(stmt.test));
        break;
      }
      stmt.hsFlatten = true;
      validateStatements(toStatementList(stmt.consequent), info, state);
      if (stmt.alternate) {
        validateStatements(toStatementList(stmt.alternate), info, state);
      }
      break;
    }
    case 'TryStatement': {
      stmt.hsFlatten = true;
      validateStatements(stmt.block?.body ?? [], info, state);
      if (stmt.handler) {
        const param = stmt.handler.param;
        if (param) {
          if (param.type === 'Identifier') {
            markHoisted(param, info, state, true);
          } else {
            diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
              'destructured catch parameters are not supported in async functions. Use catch (error) and read error.message.'), param);
          }
        }
        validateStatements(stmt.handler.body?.body ?? [], info, state);
      }
      if (stmt.finalizer) {
        const nestedVar = findInFunction(stmt.finalizer, 'var');
        if (nestedVar) {
          diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
            `'var' declarations inside nested statements of an async function are not supported - declare the variable with let/const at the top level of the function`), nestedVar.declarations[0].id);
        } else {
          validateStatement(stmt.finalizer, info, state);
        }
      }
      break;
    }
    case 'BlockStatement': {
      stmt.hsFlatten = true;
      validateStatements(stmt.body, info, state);
      break;
    }
    case 'ForOfStatement': {
      if (stmt.await && !isAsyncIterableNode(stmt.right, state)) {
        diag(info, state, DiagnosticMessages.awaitInLoopNotSupported(true), stmt);
        break;
      }
      if (stmt.left?.type !== 'VariableDeclaration' || stmt.left.declarations.length !== 1) {
        diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
          stmt.await
            ? 'for-await-of loops require a single let or const binding.'
            : 'for-of loops with await require a single let or const binding.'), stmt.left ?? stmt);
        break;
      }
      if (stmt.left.kind === 'var') {
        diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
          `'var' declarations inside nested statements of an async function are not supported - declare the variable with let/const at the top level of the function`), stmt.left.declarations[0].id);
        break;
      }
      const leftId = stmt.left.declarations[0].id;
      if (leftId?.type !== 'Identifier') {
        diag(info, state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
          'destructuring declarations are not supported in async function bodies. Assign to a const and read its properties instead.'), leftId);
        break;
      }
      markHoisted(leftId, info, state, true);
      if (findAwait(stmt.right)) {
        const ops: AsyncOperation[] = [];
        stmt.hsAsyncOps = ops;
        planExpression(stmt.right, ops, info, state);
      }
      stmt.hsFlatten = true;
      validateStatements(toStatementList(stmt.body), info, state);
      break;
    }
    case 'WhileStatement':
    case 'DoWhileStatement': {
      if (!info.isGenerator) {
        diag(info, state, DiagnosticMessages.awaitInLoopNotSupported(), findAwait(stmt));
        break;
      }
      if (findAwait(stmt.test)) {
        diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(unwrapExpression(stmt.test).type), findAwait(stmt.test));
        break;
      }
      stmt.hsFlatten = true;
      validateStatements(toStatementList(stmt.body), info, state);
      break;
    }
    case 'ForStatement':
    case 'ForInStatement': {
      diag(info, state, DiagnosticMessages.awaitInLoopNotSupported(), findAwait(stmt));
      break;
    }
    case 'SwitchStatement': {
      diag(info, state, DiagnosticMessages.awaitInSwitchNotSupported(), findAwait(stmt));
      break;
    }
    default: {
      diag(info, state, DiagnosticMessages.awaitInUnsupportedPosition(), findAwait(stmt));
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Exit-time hooks used by other emitters
// ---------------------------------------------------------------------------

/** The async function currently being lowered, when the identifier/return being
 * emitted belongs to it directly (not to a nested closure). */
function activeAsyncFunction(state: TranspileState): AsyncFunctionNode | undefined {
  const ctx = state.currentAsyncFunction as AsyncFunctionNode | undefined;
  if (!ctx?.isAsyncLowered || state.nodePath.getFunctionParent()?.node !== ctx) {
    return undefined;
  }
  return ctx;
}

export function onAwaitExpressionExit(node: AwaitExpression & Record<string, any>, state: TranspileState): HsSourceNode | undefined {
  const ctx = activeAsyncFunction(state);
  if (!ctx) {
    // An unsupported async owner (e.g. a function expression) already has
    // its own diagnostic. Do not report a misleading flag-off error too.
    if (!isAsyncAwaitEnabled(state) || !state.nodePath.getFunctionParent()?.node.async) {
      reportAsyncDiagnostic(state, DiagnosticMessages.awaitExpressionNotSupported(isAsyncAwaitEnabled(state)), node);
      return undefined;
    }
    return createSourceNode(node, ['invalid']);
  }
  if (!ctx.asyncInfo?.valid) {
    // specific diagnostics were already reported at function enter
    return createSourceNode(node as any, ['invalid']);
  }
  return createSourceNode(node as any, [`${ASYNC_STATE}.__hsResumeValue`]);
}

export function onYieldExpressionExit(node: YieldExpression & Record<string, any>, state: TranspileState): HsSourceNode | undefined {
  const ctx = activeAsyncFunction(state);
  if (!ctx?.generator) {
    return undefined;
  }
  if (!ctx.asyncInfo?.valid) {
    return createSourceNode(node as any, ['invalid']);
  }
  return createSourceNode(node as any, [`${ASYNC_STATE}.__hsResumeValue`]);
}

// Hosanna closures capture values. A reassigned binding crossing an async
// arrow boundary would silently read a stale snapshot after suspension.
export function checkAsyncArrowCapture(binding: Binding, state: TranspileState) {
  if (binding.constant || !isAsyncAwaitEnabled(state) || !state.nodePath.isReferencedIdentifier()) return;
  const owner = binding.scope.getFunctionParent();
  if (!owner || !binding.constantViolations.some(write => write.scope.getFunctionParent() === owner)) return;
  let fn = state.nodePath.getFunctionParent();
  while (fn) {
    if (fn.isArrowFunctionExpression() && fn.node.async) {
      const reported: Set<Binding> = fn.node['_hsMutableCaptures'] ??= new Set();
      if (!reported.has(binding)) {
        reported.add(binding);
        const name = binding.identifier.name;
        reportAsyncDiagnostic(state, DiagnosticMessages.asyncFunctionUnsupportedFeature(
          `Async arrows cannot capture reassigned local '${name}' by reference. Store it in a const object and read or write state.${name} instead.`
        ), state.nodePath.node);
      }
      return;
    }
    if (fn.scope === owner) break;
    fn = fn.getFunctionParent();
  }
}

/**
 * In a lowered async function, hoisted locals/params read and write state AA
 * fields. Returns undefined when the identifier is not a hoisted async local
 * (or we are inside a nested closure, where the standard capture machinery
 * applies - see markFunctionAsClosureVarProvider for the capture-value side).
 */
export function maybeRewriteAsyncHoistedIdentifier(node: Identifier & Record<string, any>, state: TranspileState): HsSourceNode | undefined {
  const ctx = activeAsyncFunction(state);
  if (!ctx?.asyncInfo?.valid) {
    return undefined;
  }
  const name = node.name;
  const marked = resolveAsyncMarkedNode(node, state);
  if (!marked || state.nodePath.scope.getBinding(name)?.scope.getFunctionParent()?.block !== ctx) {
    return undefined;
  }
  if (isIdentifierInTypePosition(state.nodePath as any)) {
    return undefined;
  }
  const parent: any = state.nodePath.parent;
  if (parent) {
    if ((parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') && parent.property === node && !parent.computed) {
      return undefined;
    }
    if (parent.type === 'ObjectProperty') {
      if (parent.key === node && !parent.computed) {
        return undefined;
      }
      if (parent.value === node && (state.nodePath as NodePath).parentPath?.parent?.type === 'ObjectPattern') {
        return undefined;
      }
    }
    if ((parent.type === 'ObjectMethod' || parent.type === 'ClassMethod' || parent.type === 'ClassProperty') && parent.key === node) {
      return undefined;
    }
    // declaration positions render the plain name (wrapper signature, discarded catch chunk)
    if ((parent.type === 'FunctionDeclaration' || parent.type === 'ClassMethod' || parent.type === 'FunctionExpression' || parent.type === 'ArrowFunctionExpression')
      && (parent.params || []).includes(node)) {
      return undefined;
    }
    if (parent.type === 'AssignmentPattern' && parent.left === node) {
      const gp: any = (state.nodePath as NodePath).parentPath?.parent;
      if (gp && (gp.type === 'FunctionDeclaration' || gp.type === 'ClassMethod' || gp.type === 'FunctionExpression' || gp.type === 'ArrowFunctionExpression' || gp.type === 'ObjectProperty')) {
        return undefined;
      }
    }
    if (parent.type === 'CatchClause' && parent.param === node) {
      return undefined;
    }
    if (parent.type === 'RestElement' || parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') {
      return undefined;
    }
    if (parent.type === 'ImportSpecifier' || parent.type === 'ImportDefaultSpecifier' || parent.type === 'ImportNamespaceSpecifier' || parent.type === 'ExportSpecifier') {
      return undefined;
    }
    if (typeof parent.type === 'string' && parent.type.startsWith('TS')
      && parent.type !== 'TSAsExpression' && parent.type !== 'TSSatisfiesExpression' && parent.type !== 'TSNonNullExpression') {
      return undefined;
    }
  }
  const stateKey = marked.hsAsyncStateKey ?? name;
  node['_originalIdentifierName'] = name;
  node['hsAsyncStateTarget'] = ASYNC_STATE;
  node['hsAsyncStateKey'] = stateKey;
  node['hsAsyncStateRoLong'] = Boolean(marked.extra?.isRoLongInteger || marked.typeAnnotation?.typeAnnotation?.typeName?.name === 'roLongInteger');
  return createSourceNode(node as any, [`${ASYNC_STATE}.${stateKey}`]);
}

function resolveMarkedFromBinding(binding: Binding | undefined): any | undefined {
  if ((binding?.identifier as any)?.hsAsyncHoisted) {
    return binding!.identifier;
  }
  const declNode: any = binding?.path?.node;
  if (!declNode) {
    return undefined;
  }
  if (declNode.hsAsyncHoisted) {
    return declNode;
  }
  if (declNode.type === 'VariableDeclarator' && declNode.id?.hsAsyncHoisted) {
    return declNode.id;
  }
  if (declNode.type === 'AssignmentPattern' && declNode.left?.hsAsyncHoisted) {
    return declNode.left;
  }
  if (declNode.type === 'CatchClause' && declNode.param?.hsAsyncHoisted) {
    return declNode.param;
  }
  return undefined;
}

export function isAsyncHoistedBinding(binding: Binding | undefined): boolean {
  return resolveMarkedFromBinding(binding) !== undefined;
}

export function getAsyncOpPreludeTarget(path: NodePath, state: TranspileState): any | undefined {
  const ctx = state.currentAsyncFunction as AsyncFunctionNode | undefined;
  if (!ctx?.isAsyncLowered || !ctx.asyncInfo?.valid) {
    return undefined;
  }
  let fnParent = path.getFunctionParent();
  while (fnParent && (fnParent.node as any)['_hsInlineArrayCallback']) {
    fnParent = fnParent.getFunctionParent();
  }
  if (fnParent?.node !== ctx) {
    return undefined;
  }
  let current: NodePath | null = path;
  while (current && current.node !== ctx) {
    if (current.isStatement()) {
      return undefined;
    }
    const node = current.node as any;
    if (node.type === 'AwaitExpression' || node.type === 'YieldExpression') {
      return (node._hsAsyncOpPreludeTarget ??= {});
    }
    if (node.hsAsyncSlot) {
      return (node._hsAsyncSavePreludeTarget ??= {});
    }
    current = current.parentPath;
  }
  return undefined;
}

/** Resolve an identifier reference to the marked declaration node of an async
 * hoisted local/param/catch-param, or undefined when it is not one. */
function resolveAsyncMarkedNode(node: any, state: TranspileState): any | undefined {
  if (node.hsAsyncHoisted === true) {
    return node;
  }
  const binding = (state.nodePath as NodePath)?.scope?.getBinding?.(node.name);
  return resolveMarkedFromBinding(binding);
}

/**
 * Closure-capture support: when a closure inside an async body captures a
 * hoisted local, the snapshot must read the state AA field (the raw BRS local
 * no longer exists). Returns the capture-value expression, or undefined when
 * the variable is not an async-hoisted local of the owning function.
 */
export function getAsyncHoistedCaptureValue(node: Identifier & Record<string, any>, state: TranspileState, owningNode: any): string | undefined {
  if (!owningNode?.['isAsyncLowered'] || !owningNode['asyncInfo']?.valid) {
    return undefined;
  }
  const marked = resolveAsyncMarkedNode(node, state);
  if (!marked) {
    return undefined;
  }
  return `${ASYNC_STATE}.${marked.hsAsyncStateKey ?? node.name}`;
}

/**
 * Resolve an async-hoisted capture expression at a specific lexical scope so
 * renamed sibling/shadowed bindings (e.g. catch params or for-of variables)
 * map to the state-AA key active where the closure is created.
 */
export function getAsyncHoistedCaptureValueForScope(name: string, scope: Scope | null | undefined, owningNode: any): string | undefined {
  if (!owningNode?.['isAsyncLowered'] || !owningNode['asyncInfo']?.valid || !scope) {
    return undefined;
  }
  const binding = scope.getBinding(name);
  if (!binding || binding.scope.getFunctionParent()?.block !== owningNode) {
    return undefined;
  }
  const marked = resolveMarkedFromBinding(binding);
  if (!marked) {
    return undefined;
  }
  return `${ASYNC_STATE}.${marked.hsAsyncStateKey ?? name}`;
}

/** Async lowering for `return X`: record the result and exit the step machine.
 * Fast-path functions instead return a settled promise directly. */
export function getAsyncReturnChunks(node: any, owningFunctionNode: AsyncFunctionNode, state: TranspileState): HsSourceNode | undefined {
  if (owningFunctionNode?._hsAsyncFastPath) {
    return createSourceNode(node, [
      indentNode(node, ['return hs_async_resolved(', node.argument ? (chunks(node.argument) ?? 'invalid') : 'invalid', ')', '\n']),
    ]);
  }
  if (!owningFunctionNode?.isAsyncLowered || !owningFunctionNode.asyncInfo?.valid) {
    return undefined;
  }
  return createSourceNode(node, [
    indentNode(node, [`${ASYNC_STATE}.__hsResult = `, node.argument ? (chunks(node.argument) ?? 'invalid') : 'invalid', '\n']),
    indentNode(node, ['return 0', '\n']),
  ]);
}

/**
 * Fast-path body wrap: the (normally emitted, plain-locals) body runs inside
 * try/catch; a fall-through completes with a resolved-invalid promise and a
 * sync throw becomes a rejection - an async function never throws sync.
 */
export function renderAsyncFastPathBody(node: AsyncFunctionNode, bodyChunks: any, preludeChunks: any[] = []): any[] {
  return [
    indentNode(node, ['try', '\n']),
    HsIndent,
    ...preludeChunks,
    bodyChunks,
    '\n',
    indentNode(node, ['return hs_async_resolved(invalid)', '\n']),
    HsOutdent,
    indentNode(node, ['catch __hsFastErr', '\n']),
    HsIndent,
    indentNode(node, ['return hs_async_rejected(__hsFastErr)', '\n']),
    HsOutdent,
    indentNode(node, ['end try', '\n']),
  ];
}

// ---------------------------------------------------------------------------
// Assembly: statements -> dispatch blocks
// ---------------------------------------------------------------------------

interface AsyncBlock {
  chunks: any[];
  handler: number;
  terminated: boolean;
}

class AsyncAssembler {
  blocks: AsyncBlock[] = [];
  current!: AsyncBlock;
  handlerStack: number[] = [];
  finallyDepth = 0;
  isGenerator = false;
  nextLoopId = 0;
  nextTryId = 0;
  tryIds = new Map<any, number>();

  currentHandler(): number {
    return this.handlerStack.length ? this.handlerStack[this.handlerStack.length - 1] : -1;
  }

  getTryIndex(stmt: any): number {
    let id = this.tryIds.get(stmt);
    if (id === undefined) {
      id = this.nextTryId++;
      this.tryIds.set(stmt, id);
    }
    return id;
  }

  reserve(): number {
    const handler = this.currentHandler();
    this.blocks.push({ chunks: [], handler, terminated: false });
    return this.blocks.length - 1;
  }

  start(id: number) {
    this.current = this.blocks[id];
  }

  emit(...c: any[]) {
    this.current.chunks.push(...c);
  }

  emitLine(node: any, parts: any) {
    this.current.chunks.push(indentNode(node, parts));
  }

  jump(node: any, id: number) {
    this.emitLine(node, [`${ASYNC_STATE}.__hsStep = ${id}`, '\n']);
  }
}

function flattenStatements(asm: AsyncAssembler, stmts: any[], state: TranspileState) {
  for (const stmt of stmts) {
    if (asm.current.terminated) {
      break; // unreachable code after return/throw
    }
    flattenStatement(asm, stmt, state);
  }
}

function emitConditionalAwaitAssignment(asm: AsyncAssembler, conditional: any, locNode: any, state: TranspileState) {
  let testChunks: any;
  try {
    testChunks = getNullSafeTrueValueChunks(conditional.test, state);
  } catch {
    testChunks = ['hs_truthy(', chunks(conditional.test) ?? 'invalid', ')'];
  }
  asm.emitLine(locNode, ['if ', testChunks, ' then\n']);
  asm.emit(HsIndent);
  const consequent = unwrapExpression(conditional.consequent);
  const consequentLoc = conditional.consequent?.loc ? conditional.consequent : locNode;
  if (consequent?.hsAsyncFlattenedConditional) {
    emitConditionalAwaitAssignment(asm, consequent, consequentLoc, state);
  } else {
    asm.emitLine(consequentLoc, [`${ASYNC_STATE}.__hsAwaited = `, chunks(conditional.consequent) ?? 'invalid', '\n']);
  }
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  const alternate = unwrapExpression(conditional.alternate);
  const alternateLoc = conditional.alternate?.loc ? conditional.alternate : locNode;
  if (alternate?.hsAsyncFlattenedConditional) {
    emitConditionalAwaitAssignment(asm, alternate, alternateLoc, state);
  } else {
    asm.emitLine(alternateLoc, [`${ASYNC_STATE}.__hsAwaited = `, chunks(conditional.alternate) ?? 'invalid', '\n']);
  }
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
}

function emitAsyncOps(asm: AsyncAssembler, ops: AsyncOperation[], state: TranspileState) {
  for (const op of ops) {
    if (op.kind === 'save') {
      const savePrelude = op.node._hsAsyncSavePreludeTarget?.transpiledCodeBefore;
      if (savePrelude?.length) {
        asm.emit(...savePrelude);
      }
      asm.emitLine(op.node, [`${op.slot} = `, op.node.hsAsyncValue, '\n']);
      continue;
    }
    const opPrelude = (op.node as any)._hsAsyncOpPreludeTarget?.transpiledCodeBefore;
    if (opPrelude?.length) {
      asm.emit(...opPrelude);
    }
    if (op.kind === 'yield') {
      const resumeId = asm.reserve();
      asm.emitLine(op.node, [`${ASYNC_STATE}.__hsYielded = `, op.node.argument ? chunks(op.node.argument) : 'invalid', '\n']);
      asm.jump(op.node, resumeId);
      asm.emitLine(op.node, ['return 2', '\n']);
      asm.current.terminated = true;
      asm.start(resumeId);
      continue;
    }
    const resumeId = asm.reserve();
    const unwrappedArg = unwrapExpression(op.node.argument);
    if (unwrappedArg?.hsAsyncFlattenedConditional) {
      const locNode = { type: op.node.type, loc: op.node.loc, start: op.node.start, end: op.node.end };
      emitConditionalAwaitAssignment(asm, unwrappedArg, locNode, state);
    } else {
      asm.emitLine(op.node, [`${ASYNC_STATE}.__hsAwaited = `, chunks(op.node.argument), '\n']);
    }
    asm.jump(op.node, resumeId);
    asm.emitLine(op.node, ['return 1', '\n']);
    asm.current.terminated = true;
    asm.start(resumeId);
  }
}

function flattenStatement(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  if (stmt.hsAsyncOps) {
    emitAsyncOps(asm, stmt.hsAsyncOps as AsyncOperation[], state);
    // A discarded await or yield has no post-resume statement to execute.
    const unwrappedExpr = unwrapExpression(stmt.expression);
    if (unwrappedExpr?.type === 'AwaitExpression' || unwrappedExpr?.type === 'YieldExpression') return;
  }
  if (stmt.hsFlatten) {
    if (stmt.hsAsyncConditionalInit) {
      flattenConditionalInit(asm, stmt, state);
      return;
    }
    if (stmt.type === 'IfStatement') {
      flattenIf(asm, stmt, state);
      return;
    }
    if (stmt.type === 'TryStatement') {
      flattenTry(asm, stmt, state);
      return;
    }
    if (stmt.type === 'ForOfStatement') {
      if (stmt.await) {
        flattenForAwait(asm, stmt, state);
      } else {
        flattenForOf(asm, stmt, state);
      }
      return;
    }
    if (stmt.type === 'WhileStatement') {
      flattenWhile(asm, stmt, state);
      return;
    }
    if (stmt.type === 'DoWhileStatement') {
      flattenDoWhile(asm, stmt, state);
      return;
    }
    if (stmt.type === 'BlockStatement') {
      flattenStatements(asm, stmt.body, state);
      return;
    }
  }
  // atomic statement: reuse its normal emission
  asm.emit(chunks(stmt) ?? '', '\n');
  if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement'
    || stmt.type === 'BreakStatement' || stmt.type === 'ContinueStatement') {
    asm.current.terminated = true;
  }
}

function emitConditionalArm(
  asm: AsyncAssembler,
  targetField: string,
  armNode: any,
  ops: AsyncOperation[],
  isBooleanDeclaration: boolean,
  locNode: any,
  joinId: number,
  state: TranspileState,
) {
  if (ops.length > 0) {
    emitAsyncOps(asm, ops, state);
  }
  let valueChunks: any = chunks(armNode) ?? 'invalid';
  if (isBooleanDeclaration) {
    let isBooleanType = false;
    try {
      const armType = getCachedType(state.file.typeChecker, armNode.tsNode);
      isBooleanType = isTsTypeBooleanLikeType(armType);
    } catch {
      isBooleanType = false;
    }
    if (!isBooleanType) {
      valueChunks = ['hs_truthy(', valueChunks, ')'];
    }
  }
  asm.emitLine(armNode, [`${targetField} = `, valueChunks, '\n']);
  asm.jump(locNode, joinId);
  asm.current.terminated = true;
}

function flattenConditionalInit(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const { declarator, conditional, consequentOps, alternateOps } = stmt.hsAsyncConditionalInit as AsyncConditionalInit;
  const idNode = declarator.id;
  const targetField = `${ASYNC_STATE}.${idNode.hsAsyncStateKey ?? idNode.name}`;
  const annotatedType = idNode.typeAnnotation?.typeAnnotation?.type;
  const isBooleanDeclaration = annotatedType === 'TSBooleanKeyword' || annotatedType === 'TSBooleanLiteralTypeAnnotation';
  // Location-only node so any transpiledCodeBefore on stmt (from conditional.test)
  // is emitted once on the condition check rather than repeated on synthetic lines.
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };

  const joinId = asm.reserve();
  const thenId = asm.reserve();
  const elseId = asm.reserve();

  let testChunks: any;
  try {
    testChunks = getNullSafeTrueValueChunks(conditional.test, state);
  } catch {
    testChunks = ['hs_truthy(', chunks(conditional.test) ?? 'invalid', ')'];
  }
  asm.emitLine(stmt, ['if ', testChunks, '\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, thenId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else', '\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, elseId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if', '\n']);
  asm.current.terminated = true;

  asm.start(thenId);
  emitConditionalArm(asm, targetField, conditional.consequent, consequentOps, isBooleanDeclaration, locNode, joinId, state);

  asm.start(elseId);
  emitConditionalArm(asm, targetField, conditional.alternate, alternateOps, isBooleanDeclaration, locNode, joinId, state);

  asm.start(joinId);
}

function flattenIf(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const joinId = asm.reserve();
  const thenId = asm.reserve();
  const elseId = stmt.alternate ? asm.reserve() : joinId;
  let testChunks: any;
  try {
    testChunks = getNullSafeTrueValueChunks(stmt.test, state);
  } catch {
    testChunks = ['hs_truthy(', chunks(stmt.test) ?? 'invalid', ')'];
  }
  asm.emitLine(stmt, ['if ', testChunks, '\n']);
  asm.emit(HsIndent);
  asm.jump(stmt, thenId);
  asm.emit(HsOutdent);
  asm.emitLine(stmt, ['else', '\n']);
  asm.emit(HsIndent);
  asm.jump(stmt, elseId);
  asm.emit(HsOutdent);
  asm.emitLine(stmt, ['end if', '\n']);
  // block falls out of the dispatch chain -> while loops -> jumps to target

  asm.start(thenId);
  flattenStatements(asm, toStatementList(stmt.consequent), state);
  if (!asm.current.terminated) {
    asm.jump(stmt, joinId);
  }
  if (stmt.alternate) {
    asm.start(elseId);
    flattenStatements(asm, toStatementList(stmt.alternate), state);
    if (!asm.current.terminated) {
      asm.jump(stmt, joinId);
    }
  }
  asm.start(joinId);
}

function emitCatchSentinelPassthrough(
  asm: AsyncAssembler,
  locNode: any,
  targetId: number,
  pendingFields?: { hasErrState: string; errState: string },
) {
  const errRef = `${ASYNC_STATE}.__hsError`;
  asm.emitLine(locNode, [
    `if type(${errRef}) = "roAssociativeArray" and (${errRef}.${FINALLY_RETURN_SENTINEL_KEY} = true or ${errRef}.${FINALLY_JUMP_SENTINEL_KEY} = true) then\n`,
  ]);
  asm.emit(HsIndent);
  if (pendingFields) {
    asm.emitLine(locNode, [`${pendingFields.hasErrState} = true\n`]);
    asm.emitLine(locNode, [`${pendingFields.errState} = ${errRef}\n`]);
  }
  asm.jump(locNode, targetId);
  asm.emitLine(locNode, ['continue while\n']);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
}

function flattenTry(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };
  const outerHandler = asm.currentHandler();

  if (!stmt.finalizer) {
    // reserve join + handler OUTSIDE the try region (errors in the catch body
    // propagate to the enclosing region), then the try body inside it
    const joinId = asm.reserve();
    const handlerId = asm.reserve();
    asm.handlerStack.push(handlerId);
    const tryBodyId = asm.reserve();
    asm.jump(locNode, tryBodyId);
    asm.current.terminated = true;

    asm.start(tryBodyId);
    flattenStatements(asm, stmt.block?.body ?? [], state);
    if (!asm.current.terminated) {
      asm.jump(locNode, joinId);
    }
    asm.handlerStack.pop();

    asm.start(handlerId);
    if (asm.finallyDepth > 0 && outerHandler >= 0) {
      emitCatchSentinelPassthrough(asm, locNode, outerHandler);
    } else if (asm.isGenerator) {
      const errRef = `${ASYNC_STATE}.__hsError`;
      asm.emitLine(locNode, [
        `if type(${errRef}) = "roAssociativeArray" and ${errRef}.${FINALLY_RETURN_SENTINEL_KEY} = true then\n`,
      ]);
      asm.emit(HsIndent);
      if (outerHandler >= 0) {
        asm.jump(locNode, outerHandler);
        asm.emitLine(locNode, ['continue while\n']);
      } else {
        asm.emitLine(locNode, [`${ASYNC_STATE}.__hsResult = ${errRef}.value\n`]);
        asm.emitLine(locNode, ['return 0\n']);
      }
      asm.emit(HsOutdent);
      asm.emitLine(locNode, ['end if\n']);
    }
    const param = stmt.handler?.param;
    if (param?.type === 'Identifier') {
      asm.emitLine(locNode, [`${ASYNC_STATE}.${param.hsAsyncStateKey ?? param.name} = ${ASYNC_STATE}.__hsError`, '\n']);
    }
    flattenStatements(asm, stmt.handler?.body?.body ?? [], state);
    if (!asm.current.terminated) {
      asm.jump(locNode, joinId);
    }
    asm.start(joinId);
    return;
  }

  const tryIdx = asm.getTryIndex(stmt);
  const hasErrState = `${ASYNC_STATE}.__hsFinHasErr${tryIdx}`;
  const errState = `${ASYNC_STATE}.__hsFinErr${tryIdx}`;
  const hasErrLocal = `__hsFinHasErr${tryIdx}`;
  const errLocal = `__hsFinErr${tryIdx}`;
  const outerFinallyDepth = asm.finallyDepth;

  // Reserve join, finally, and finallyThrow OUTSIDE this try/finally region so
  // errors thrown by the finalizer route to the enclosing handler.
  const joinId = asm.reserve();
  const finallyId = asm.reserve();
  const finallyThrowId = asm.reserve();

  const emitNormalFinallyJump = () => {
    asm.emitLine(locNode, [`${hasErrState} = false\n`]);
    asm.emitLine(locNode, [`${errState} = invalid\n`]);
    asm.jump(locNode, finallyId);
  };

  asm.handlerStack.push(finallyThrowId);
  asm.finallyDepth++;

  let catchId = -1;
  if (stmt.handler) {
    catchId = asm.reserve();
    asm.handlerStack.push(catchId);
  }
  const tryBodyId = asm.reserve();
  asm.jump(locNode, tryBodyId);
  asm.current.terminated = true;

  asm.start(tryBodyId);
  flattenStatements(asm, stmt.block?.body ?? [], state);
  if (!asm.current.terminated) {
    emitNormalFinallyJump();
  }

  if (stmt.handler) {
    asm.handlerStack.pop(); // pop catchId; catch body is protected by finallyThrowId
    asm.start(catchId);
    emitCatchSentinelPassthrough(asm, locNode, finallyId, { hasErrState, errState });
    const param = stmt.handler.param;
    if (param?.type === 'Identifier') {
      asm.emitLine(locNode, [`${ASYNC_STATE}.${param.hsAsyncStateKey ?? param.name} = ${ASYNC_STATE}.__hsError`, '\n']);
    }
    flattenStatements(asm, stmt.handler.body?.body ?? [], state);
    if (!asm.current.terminated) {
      emitNormalFinallyJump();
    }
  }

  asm.finallyDepth--;
  asm.handlerStack.pop(); // pop finallyThrowId

  asm.start(finallyThrowId);
  asm.emitLine(locNode, [`${hasErrState} = true\n`]);
  asm.emitLine(locNode, [`${errState} = ${ASYNC_STATE}.__hsError\n`]);
  asm.jump(locNode, finallyId);

  asm.start(finallyId);
  flattenStatement(asm, stmt.finalizer, state);
  if (asm.current.terminated) {
    asm.start(joinId);
    return;
  }
  asm.emitLine(locNode, [`${hasErrLocal} = ${hasErrState}\n`]);
  asm.emitLine(locNode, [`${errLocal} = ${errState}\n`]);
  asm.emitLine(locNode, [`${hasErrState} = false\n`]);
  asm.emitLine(locNode, [`${errState} = invalid\n`]);
  asm.emitLine(locNode, [`if ${hasErrLocal} then\n`]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [
    `if type(${errLocal}) = "roAssociativeArray" and ${errLocal}.${FINALLY_JUMP_SENTINEL_KEY} = true and ${errLocal}.targetTry = ${tryIdx} then\n`,
  ]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsStep = ${errLocal}.step\n`]);
  asm.emit(HsOutdent);
  if (outerFinallyDepth === 0) {
    asm.emitLine(locNode, [
      `else if type(${errLocal}) = "roAssociativeArray" and ${errLocal}.${FINALLY_RETURN_SENTINEL_KEY} = true then\n`,
    ]);
    asm.emit(HsIndent);
    asm.emitLine(locNode, [`${ASYNC_STATE}.__hsResult = ${errLocal}.value\n`]);
    asm.emitLine(locNode, ['return 0\n']);
    asm.emit(HsOutdent);
  }
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsError = ${errLocal}\n`]);
  if (outerHandler >= 0) {
    asm.jump(locNode, outerHandler);
  } else {
    asm.emitLine(locNode, ['return -1\n']);
  }
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, joinId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);

  asm.start(joinId);
}

function wireFlattenedLoopJumps(
  asm: AsyncAssembler,
  stmt: any,
  breakTargetId: number,
  continueTargetId: number,
  locNode: any,
  enclosingCleanupTryIdx?: number,
) {
  for (const breakNode of stmt['breakStatements'] ?? []) {
    const targetFinally = breakNode._hsOutermostFinally;
    if (targetFinally?.hsFlatten) {
      const targetTry = asm.getTryIndex(targetFinally);
      breakNode.chunks = [`throw { ${FINALLY_JUMP_SENTINEL_KEY}: true, step: ${breakTargetId}, targetTry: ${targetTry} }`];
    } else if (targetFinally && enclosingCleanupTryIdx !== undefined) {
      breakNode.chunks = [`throw { ${FINALLY_JUMP_SENTINEL_KEY}: true, step: ${breakTargetId}, targetTry: ${enclosingCleanupTryIdx} }`];
    } else {
      breakNode.chunks = [
        `${ASYNC_STATE}.__hsStep = ${breakTargetId}\n`,
        indentNode(locNode as any, 'continue while'),
      ];
    }
  }
  for (const continueNode of stmt['continueStatements'] ?? []) {
    const targetFinally = continueNode._hsOutermostFinally;
    if (targetFinally?.hsFlatten) {
      const targetTry = asm.getTryIndex(targetFinally);
      continueNode.chunks = [`throw { ${FINALLY_JUMP_SENTINEL_KEY}: true, step: ${continueTargetId}, targetTry: ${targetTry} }`];
    } else if (targetFinally && enclosingCleanupTryIdx !== undefined) {
      continueNode.chunks = [`throw { ${FINALLY_JUMP_SENTINEL_KEY}: true, step: ${continueTargetId}, targetTry: ${enclosingCleanupTryIdx} }`];
    } else {
      continueNode.chunks = [
        `${ASYNC_STATE}.__hsStep = ${continueTargetId}\n`,
        indentNode(locNode as any, 'continue while'),
      ];
    }
  }
}

function emitConditionBranch(asm: AsyncAssembler, stmt: any, locNode: any, trueId: number, falseId: number, state: TranspileState) {
  let testChunks: any;
  try {
    testChunks = getNullSafeTrueValueChunks(stmt.test, state);
  } catch {
    testChunks = ['hs_truthy(', chunks(stmt.test) ?? 'invalid', ')'];
  }
  asm.emitLine(locNode, ['if ', testChunks, '\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, trueId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else', '\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, falseId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if', '\n']);
  asm.current.terminated = true;
}

function flattenWhile(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };
  const condId = asm.reserve();
  const bodyId = asm.reserve();
  const exitId = asm.reserve();

  wireFlattenedLoopJumps(asm, stmt, exitId, condId, locNode);

  asm.jump(locNode, condId);
  asm.current.terminated = true;

  asm.start(condId);
  emitConditionBranch(asm, stmt, locNode, bodyId, exitId, state);

  asm.start(bodyId);
  flattenStatements(asm, toStatementList(stmt.body), state);
  if (!asm.current.terminated) {
    asm.jump(locNode, condId);
  }

  asm.start(exitId);
}

function flattenDoWhile(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };
  const bodyId = asm.reserve();
  const condId = asm.reserve();
  const exitId = asm.reserve();

  wireFlattenedLoopJumps(asm, stmt, exitId, condId, locNode);

  asm.jump(locNode, bodyId);
  asm.current.terminated = true;

  asm.start(bodyId);
  flattenStatements(asm, toStatementList(stmt.body), state);
  if (!asm.current.terminated) {
    asm.jump(locNode, condId);
  }

  asm.start(condId);
  emitConditionBranch(asm, stmt, locNode, bodyId, exitId, state);

  asm.start(exitId);
}

function flattenForAwait(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const loopIndex = asm.nextLoopId++;
  const iterField = `${ASYNC_STATE}.__hsForAwaitIter${loopIndex}`;
  const hasErrState = `${ASYNC_STATE}.__hsForAwaitHasErr${loopIndex}`;
  const errState = `${ASYNC_STATE}.__hsForAwaitErr${loopIndex}`;
  const stepLocal = `__hsForAwaitStep${loopIndex}`;
  const closeLocal = `__hsForAwaitClose${loopIndex}`;
  const errLocal = `__hsForAwaitErr${loopIndex}`;
  const closeErrLocal = `__hsForAwaitCloseErr${loopIndex}`;
  const savedErrLocal = `__hsForAwaitSavedErr${loopIndex}`;
  const leftId = stmt.left.declarations[0].id;
  const itemField = `${ASYNC_STATE}.${leftId.hsAsyncStateKey ?? leftId.name}`;
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };
  const outerHandler = asm.currentHandler();
  const outerFinallyDepth = asm.finallyDepth;
  const forAwaitTryIdx = asm.getTryIndex(stmt);

  const condId = asm.reserve();
  const afterNextId = asm.reserve();
  const closeNormalId = asm.reserve();
  const exitId = asm.reserve();
  const bodyThrowId = asm.reserve();
  const closeAbruptErrorId = asm.reserve();
  const closeAbruptResumeId = asm.reserve();

  asm.handlerStack.push(closeAbruptErrorId);
  const closeAbruptId = asm.reserve();
  const closeAbruptAwaitId = asm.reserve();
  asm.handlerStack.pop();

  asm.handlerStack.push(bodyThrowId);
  asm.finallyDepth++;
  const bodyId = asm.reserve();

  wireFlattenedLoopJumps(asm, stmt, closeNormalId, condId, locNode, forAwaitTryIdx);

  asm.emitLine(stmt, [`${iterField} = hs_async_getIterator(`, chunks(stmt.right), ')\n']);
  asm.jump(locNode, condId);
  asm.current.terminated = true;

  asm.start(condId);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsAwaited = hs_async_iterNext(${iterField})\n`]);
  asm.jump(locNode, afterNextId);
  asm.emitLine(locNode, ['return 1\n']);
  asm.current.terminated = true;

  asm.start(afterNextId);
  asm.emitLine(locNode, [`${stepLocal} = ${ASYNC_STATE}.__hsResumeValue\n`]);
  asm.emitLine(locNode, [`if type(${stepLocal}) <> "roAssociativeArray" then\n`]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, ['throw hs_error("TypeError: Iterator result is not an object")\n']);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, [`else if hs_truthy(${stepLocal}.done) then\n`]);
  asm.emit(HsIndent);
  asm.jump(locNode, exitId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${itemField} = ${stepLocal}.value\n`]);
  asm.jump(locNode, bodyId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(bodyId);
  flattenStatements(asm, toStatementList(stmt.body), state);
  if (!asm.current.terminated) {
    asm.jump(locNode, condId);
  }

  asm.finallyDepth--;
  asm.handlerStack.pop();

  asm.start(bodyThrowId);
  asm.emitLine(locNode, [`${errLocal} = ${ASYNC_STATE}.__hsError\n`]);
  asm.emitLine(locNode, [
    `if type(${errLocal}) = "roAssociativeArray" and ${errLocal}.${FINALLY_JUMP_SENTINEL_KEY} = true and ${errLocal}.targetTry = ${forAwaitTryIdx} then\n`,
  ]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsStep = ${errLocal}.step\n`]);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${hasErrState} = true\n`]);
  asm.emitLine(locNode, [`${errState} = ${errLocal}\n`]);
  asm.jump(locNode, closeAbruptId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(closeNormalId);
  asm.emitLine(locNode, [`${closeLocal} = hs_async_iterClose(${iterField})\n`]);
  asm.emitLine(locNode, [`if ${closeLocal} <> invalid then\n`]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsAwaited = ${closeLocal}\n`]);
  asm.jump(locNode, exitId);
  asm.emitLine(locNode, ['return 1\n']);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, exitId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(closeAbruptId);
  asm.emitLine(locNode, [`${closeLocal} = hs_async_iterClose(${iterField})\n`]);
  asm.emitLine(locNode, [`if ${closeLocal} <> invalid then\n`]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsAwaited = ${closeLocal}\n`]);
  asm.jump(locNode, closeAbruptAwaitId);
  asm.emitLine(locNode, ['return 1\n']);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, closeAbruptResumeId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(closeAbruptAwaitId);
  asm.jump(locNode, closeAbruptResumeId);
  asm.current.terminated = true;

  asm.start(closeAbruptErrorId);
  asm.emitLine(locNode, [`${closeErrLocal} = ${ASYNC_STATE}.__hsError\n`]);
  asm.emitLine(locNode, [`${savedErrLocal} = ${errState}\n`]);
  asm.emitLine(locNode, [
    `if type(${savedErrLocal}) = "roAssociativeArray" and (${savedErrLocal}.${FINALLY_RETURN_SENTINEL_KEY} = true or ${savedErrLocal}.${FINALLY_JUMP_SENTINEL_KEY} = true) then\n`,
  ]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${hasErrState} = false\n`]);
  asm.emitLine(locNode, [`${errState} = invalid\n`]);
  asm.emitLine(locNode, [`${iterField} = invalid\n`]);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsError = ${closeErrLocal}\n`]);
  if (outerHandler >= 0) {
    asm.jump(locNode, outerHandler);
  } else {
    asm.emitLine(locNode, ['return -1\n']);
  }
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, closeAbruptResumeId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(closeAbruptResumeId);
  asm.emitLine(locNode, [`${errLocal} = ${errState}\n`]);
  asm.emitLine(locNode, [`${hasErrState} = false\n`]);
  asm.emitLine(locNode, [`${errState} = invalid\n`]);
  asm.emitLine(locNode, [`${iterField} = invalid\n`]);
  asm.emitLine(locNode, [
    `if type(${errLocal}) = "roAssociativeArray" and ${errLocal}.${FINALLY_JUMP_SENTINEL_KEY} = true and ${errLocal}.targetTry = ${forAwaitTryIdx} then\n`,
  ]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsStep = ${errLocal}.step\n`]);
  asm.emit(HsOutdent);
  if (outerFinallyDepth === 0) {
    asm.emitLine(locNode, [
      `else if type(${errLocal}) = "roAssociativeArray" and ${errLocal}.${FINALLY_RETURN_SENTINEL_KEY} = true then\n`,
    ]);
    asm.emit(HsIndent);
    asm.emitLine(locNode, [`${ASYNC_STATE}.__hsResult = ${errLocal}.value\n`]);
    asm.emitLine(locNode, ['return 0\n']);
    asm.emit(HsOutdent);
  }
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${ASYNC_STATE}.__hsError = ${errLocal}\n`]);
  if (outerHandler >= 0) {
    asm.jump(locNode, outerHandler);
  } else {
    asm.emitLine(locNode, ['return -1\n']);
  }
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(exitId);
  asm.emitLine(locNode, [`${iterField} = invalid\n`]);
}

function flattenForOf(asm: AsyncAssembler, stmt: any, state: TranspileState) {
  const loopIndex = asm.nextLoopId++;
  const itemsField = `${ASYNC_STATE}.__hsForOfItems${loopIndex}`;
  const idxField = `${ASYNC_STATE}.__hsForOfIdx${loopIndex}`;
  const leftId = stmt.left.declarations[0].id;
  const itemField = `${ASYNC_STATE}.${leftId.hsAsyncStateKey ?? leftId.name}`;
  // Location-only node so any transpiledCodeBefore on stmt (from stmt.right)
  // is emitted once on loop entry rather than repeated on synthetic lines.
  const locNode = { type: stmt.type, loc: stmt.loc, start: stmt.start, end: stmt.end };

  const condId = asm.reserve();
  const bodyId = asm.reserve();
  const exitId = asm.reserve();

  wireFlattenedLoopJumps(asm, stmt, exitId, condId, locNode);

  asm.emitLine(stmt, [`${itemsField} = hs_iterable_toArray(`, chunks(stmt.right), ')\n']);
  asm.emitLine(locNode, [`${idxField} = -1\n`]);
  asm.jump(locNode, condId);
  asm.current.terminated = true;

  asm.start(condId);
  asm.emitLine(locNode, [`${idxField} = ${idxField} + 1\n`]);
  asm.emitLine(locNode, [`if ${idxField} < ${itemsField}.count()\n`]);
  asm.emit(HsIndent);
  asm.emitLine(locNode, [`${itemField} = ${itemsField}[${idxField}]\n`]);
  asm.jump(locNode, bodyId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['else\n']);
  asm.emit(HsIndent);
  asm.jump(locNode, exitId);
  asm.emit(HsOutdent);
  asm.emitLine(locNode, ['end if\n']);
  asm.current.terminated = true;

  asm.start(bodyId);
  flattenStatements(asm, toStatementList(stmt.body), state);
  if (!asm.current.terminated) {
    asm.jump(locNode, condId);
  }

  asm.start(exitId);
  asm.emitLine(locNode, [`${itemsField} = invalid\n`]);
}

function assemble(node: AsyncFunctionNode, state: TranspileState): AsyncAssembler | undefined {
  const asm = new AsyncAssembler();
  asm.isGenerator = Boolean(node.generator);
  asm.start(asm.reserve());
  flattenStatements(asm, (node.body as any)?.body ?? [], state);
  if (!asm.current.terminated) {
    asm.emitLine(node, [`${ASYNC_STATE}.__hsResult = invalid`, '\n']);
    asm.emitLine(node, ['return 0', '\n']);
  }
  if (asm.blocks.length > MAX_ASYNC_BLOCKS) {
    addTranspileDiagnostic(DiagnosticMessages.asyncFunctionTooComplex(asm.blocks.length), state, false);
    return undefined;
  }
  return asm;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderWrapperParams(node: AsyncFunctionNode): any {
  const params = joinSourceNodes((node.params as any[]).map((p: any, index: number) => {
    if (p.type === 'AssignmentPattern') {
      // JS semantics: passing undefined must trigger the default, so the real
      // default is applied in the wrapper body against the state AA
      if (p.left?.type === 'ObjectPattern') {
        return [`__hsAsyncParam${index}`, ' = invalid'];
      }
      return [chunks(p.left) ?? p.left?.name ?? 'unknown', ' = invalid'];
    }
    if (p.type === 'ObjectPattern') {
      return [`__hsAsyncParam${index}`, p.optional ? ' = invalid' : ''];
    }
    return [p.bs?.sourceNode ?? p.name ?? 'unknown', p.optional ? ' = invalid' : ''];
  }));
  // arity padding for async methods that narrow an implemented signature
  // (computed in the ClassMethod exit handler before the wrapper is staged)
  const pad = (node as any)['hsArityPad'] ?? 0;
  if (pad > 0) {
    const pads = Array.from({ length: pad }, (_, i) => `__hsArityPad${i + 1} = invalid`).join(', ');
    return [params, (node.params as any[]).length > 0 ? `, ${pads}` : pads];
  }
  return params;
}

function renderObjectParamPropertyAccess(paramVar: string, binding: AsyncObjectParamBinding): any[] {
  if (!binding.useBracketAccess && !binding.useLookupAccess) {
    return [`${paramVar}.${binding.keyName}`];
  }
  if (binding.key?.type === 'StringLiteral') {
    return [paramVar, '[', chunks(binding.key) ?? JSON.stringify(binding.keyName), ']'];
  }
  return [`${paramVar}[${JSON.stringify(binding.keyName)}]`];
}

function renderWrapperBody(node: AsyncFunctionNode, info: AsyncInfo, asm: AsyncAssembler, stepRef: string, captureScope = false): any[] {
  const c: any[] = [];
  const createHelper = info.isGenerator ? 'hs_async_createGenerator' : 'hs_async_createState';
  c.push(indentNode(node, [`${ASYNC_STATE} = ${createHelper}(m, ${stepRef})`, '\n']));
  c.push(indentNode(node, [`${ASYNC_STATE}.__hsRegions = [${asm.blocks.map(b => b.handler).join(', ')}]`, '\n']));
  if (captureScope) {
    // Bounded closures can be recycled immediately after the wrapper returns.
    // Copy their bindings, preserving the identity of captured objects.
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsScope = { vars: {} }\n`]));
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsScope.vars.append(__hsScope.vars)\n`]));
  }
  const hasParamInit = info.params.some(p => p.kind === 'object' || p.defaultRight);
  const emitParamInits = (out: any[]) => {
    info.params.forEach((p, index) => {
      const rawArg = node.type === 'ArrowFunctionExpression' ? `arguments[${index}]` : p.name;
      if (p.kind === 'identifier') {
        const stateKey = p.stateKey ?? p.name;
        out.push(indentNode(node, [`${ASYNC_STATE}.${stateKey} = ${rawArg}`, '\n']));
        if (p.defaultRight) {
          out.push(indentNode(node, [`if ${ASYNC_STATE}.${stateKey} = invalid`, '\n']));
          out.push(HsIndent);
          out.push(indentNode(node, [`${ASYNC_STATE}.${stateKey} = `, chunks(p.defaultRight) ?? 'invalid', '\n']));
          out.push(HsOutdent);
          out.push(indentNode(node, ['end if', '\n']));
        }
        return;
      }
      if (node.type === 'ArrowFunctionExpression') {
        out.push(indentNode(node, [`${p.name} = ${rawArg}`, '\n']));
      }
      if (p.defaultRight) {
        out.push(indentNode(node, [`if ${p.name} = invalid`, '\n']));
        out.push(HsIndent);
        out.push(indentNode(node, [`${p.name} = `, chunks(p.defaultRight) ?? 'invalid', '\n']));
        out.push(HsOutdent);
        out.push(indentNode(node, ['end if', '\n']));
      }
      out.push(indentNode(node, [`if ${p.name} = invalid then throw "Cannot destructure undefined parameter"`, '\n']));
      for (const binding of p.bindings ?? []) {
        if (binding.useLookupAccess) {
          out.push(indentNode(binding.target, [`if ${p.name}.doesExist(${JSON.stringify(binding.keyName)})`, '\n']));
          out.push(HsIndent);
          out.push(indentNode(binding.target, [`${ASYNC_STATE}.${binding.stateKey} = `, ...renderObjectParamPropertyAccess(p.name, binding), '\n']));
          out.push(HsOutdent);
          out.push(indentNode(binding.target, ['else', '\n']));
          out.push(HsIndent);
          out.push(indentNode(binding.target, [`${ASYNC_STATE}.${binding.stateKey} = invalid`, '\n']));
          out.push(HsOutdent);
          out.push(indentNode(binding.target, ['end if', '\n']));
        } else {
          out.push(indentNode(binding.target, [`${ASYNC_STATE}.${binding.stateKey} = `, ...renderObjectParamPropertyAccess(p.name, binding), '\n']));
        }
        if (binding.defaultRight) {
          out.push(indentNode(binding.target, [`if ${ASYNC_STATE}.${binding.stateKey} = invalid`, '\n']));
          out.push(HsIndent);
          out.push(indentNode(binding.target, [`${ASYNC_STATE}.${binding.stateKey} = `, chunks(binding.defaultRight) ?? 'invalid', '\n']));
          out.push(HsOutdent);
          out.push(indentNode(binding.target, ['end if', '\n']));
        }
      }
    });
  };
  if (!hasParamInit || info.isGenerator) {
    emitParamInits(c);
  } else {
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsDefaultFailed = false`, '\n']));
    c.push(indentNode(node, ['try', '\n']));
    c.push(HsIndent);
    emitParamInits(c);
    c.push(HsOutdent);
    c.push(indentNode(node, ['catch __hsAsyncDefaultError', '\n']));
    c.push(HsIndent);
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsDefaultFailed = true`, '\n']));
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsDefaultError = __hsAsyncDefaultError`, '\n']));
    c.push(HsOutdent);
    c.push(indentNode(node, ['end try', '\n']));
    c.push(indentNode(node, [`if ${ASYNC_STATE}.__hsDefaultFailed`, '\n']));
    c.push(HsIndent);
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsSettled = true`, '\n']));
    c.push(indentNode(node, [`${ASYNC_STATE}.__hsPromise.reject(${ASYNC_STATE}.__hsDefaultError)`, '\n']));
    c.push(indentNode(node, [`return ${ASYNC_STATE}.__hsPromise`, '\n']));
    c.push(HsOutdent);
    c.push(indentNode(node, ['end if', '\n']));
  }
  if (info.isGenerator) {
    c.push(indentNode(node, [`return ${ASYNC_STATE}.__hsGenerator`, '\n']));
  } else {
    c.push(indentNode(node, [`hs_async_drive(${ASYNC_STATE})`, '\n']));
    c.push(indentNode(node, [`return ${ASYNC_STATE}.__hsPromise`, '\n']));
  }
  return c;
}

function renderStepFunction(node: AsyncFunctionNode, asm: AsyncAssembler, header: string, captureScope = false): any[] {
  const c: any[] = [];
  c.push(header);
  c.push(HsIndent);
  if (captureScope) {
    c.push(indentNode(node, [`__hsScope = ${ASYNC_STATE}.__hsScope\n`]));
  }
  c.push(indentNode(node, ['while true', '\n']));
  c.push(HsIndent);
  asm.blocks.forEach((block, i) => {
    c.push(indentNode(node, [`${i === 0 ? 'if' : 'else if'} ${ASYNC_STATE}.__hsStep = ${i}`, '\n']));
    c.push(HsIndent);
    if (block.chunks.length > 0) {
      c.push(...block.chunks);
    } else {
      // defensive: an empty block must complete rather than spin the dispatch loop
      c.push(indentNode(node, [`${ASYNC_STATE}.__hsResult = invalid`, '\n']));
      c.push(indentNode(node, ['return 0', '\n']));
    }
    c.push(HsOutdent);
  });
  c.push(indentNode(node, ['else', '\n']));
  c.push(HsIndent);
  c.push(indentNode(node, [`throw "hs_async: invalid step in ${getFunctionDisplayName(node)}"`, '\n']));
  c.push(HsOutdent);
  c.push(indentNode(node, ['end if', '\n']));
  c.push(HsOutdent);
  c.push(indentNode(node, ['end while', '\n']));
  c.push(indentNode(node, ['return 0', '\n']));
  c.push(HsOutdent);
  c.push(indentNode(node, ['end function']));
  return c;
}

function getFunctionDisplayName(node: AsyncFunctionNode): string {
  if (node.type === 'ClassMethod') {
    return (node.key as any)?.name ?? 'method';
  }
  return (node as any).id?.name ?? 'anonymous';
}

/** Keep the normal closure ABI (including lexical m) and allocate a fresh
 * async state for each invocation, even if the closure shell is reused. */
export function renderAsyncArrowBody(node: ArrowFunctionExpression & Record<string, any>, state: TranspileState, captureScope: boolean): any[] {
  state.asyncFunctionStack.pop();
  if (node._hsAsyncFastPath) {
    return renderAsyncFastPathBody(node, chunks(node.body));
  }
  const asm = node.asyncInfo?.valid && assemble(node, state);
  if (!asm) return ['return invalid'];
  const step = renderStepFunction(node, asm, `function(${ASYNC_STATE} as object) as integer\n`, captureScope);
  return [
    indentNode(node, ['__hsAsyncStep = ', ...step, '\n']),
    ...renderWrapperBody(node, node.asyncInfo, asm, '__hsAsyncStep', captureScope),
  ];
}

/**
 * FunctionDeclaration exit. Pops the async context. Returns the lowered
 * wrapper+step source node, or null when the caller should fall through to the
 * normal (non-async) emission path (flag off, invalid subset, assembly error).
 */
export function onAsyncFunctionDeclarationExit(node: AsyncFunctionNode, state: TranspileState): HsSourceNode | null {
  if (!node._hsAsyncPushed) {
    return null;
  }
  state.asyncFunctionStack.pop();
  const info: AsyncInfo | undefined = node.asyncInfo;
  if (!info?.valid) {
    return null;
  }
  const asm = assemble(node, state);
  if (!asm) {
    return null;
  }
  const fnName = (node as any).id?.name ?? 'anonymous';
  const isModuleItem = node['isOwnModuleItem'] === true;
  const stepName = `__hsAsync_${fnName}_step`;
  const stepRef = isModuleItem ? `m.${stepName}` : stepName;

  const wrapper: any[] = [
    'function ',
    isModuleItem ? '' : fnName,
    '(',
    renderWrapperParams(node),
    ')\n',
    HsIndent,
    ...renderWrapperBody(node, info, asm, stepRef),
    HsOutdent,
    indentNode(node, ['end function', '\n']),
  ];

  if (isModuleItem) {
    // assigned as `module.<name> = <wrapper>` by ModuleManager; the step
    // function is homed on the module AA right below it
    const step = renderStepFunction(node, asm, `function(${ASYNC_STATE} as object) as integer\n`);
    return createSourceNode(node as any, [
      ...wrapper,
      indentNode(node, [`module.${stepName} = `]),
      ...step,
      '\n\n',
    ]);
  }
  const step = renderStepFunction(node, asm, `function ${stepName}(${ASYNC_STATE} as object) as integer\n`);
  return createSourceNode(node as any, [...wrapper, '\n', ...step, '\n\n']);
}

/**
 * ClassMethod exit. Pops the async context and stages the wrapper/step
 * expressions for the class builder (which emits
 * `instance.<name> = <wrapper>` and `instance.<stepName> = <step>`).
 * Step names are class-qualified so subclass overrides never clobber the base
 * class's state machine (super calls resolve through superN_ wrappers).
 */
export function onAsyncClassMethodExit(node: AsyncFunctionNode, state: TranspileState): void {
  if (!node._hsAsyncPushed) {
    return;
  }
  state.asyncFunctionStack.pop();
  const info: AsyncInfo | undefined = node.asyncInfo;
  if (!info?.valid) {
    return;
  }
  const classDeclPath = (state.nodePath as NodePath).findParent((p: any) => p.isClassDeclaration?.());
  const className = (classDeclPath?.node as any)?.id?.name ?? 'UnknownClass';
  const methodName = (node.key as any)?.name ?? 'method';
  const asm = assemble(node, state);
  if (!asm) {
    return;
  }
  const stepName = `__hsAsync_${className}_${methodName}_step`;
  node.asyncParts = {
    stepName,
    wrapperExpr: createSourceNode(node as any, [
      'function(',
      renderWrapperParams(node),
      ')\n',
      HsIndent,
      ...renderWrapperBody(node, info, asm, `m.${stepName}`),
      HsOutdent,
      indentNode(node, ['end function']),
    ]),
    stepExpr: createSourceNode(node as any, renderStepFunction(node, asm, `function(${ASYNC_STATE} as object) as integer\n`)),
  };
}
