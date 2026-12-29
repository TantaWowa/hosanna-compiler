import {
  isArrowParameterDefault, isCallExpression, isIdentifier, isMemberExpression, isStatement, isUpdateExpression,
  type BinaryExpression, type ConditionalExpression, type Identifier, type LogicalExpression, type Node,
  type NodePath,
} from '../ir/index.js';
import { convertedBranches } from './TypeofExpression.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js'
import { TranspileState } from './TranspileState.js'
import { HsIndent, HsOutdent, addTranspiledCodeBefore, chunks, createSourceNode, getTempVariableName, isRoLongInteger } from './EmitUtils.js'
import { DiagnosticMessages } from '../DiagnosticMessages.js'
import { indentNode } from '../lib/SourceIndentationUtil.js'
import { getNullSafeTrueValueChunks, getCachedType, isTsTypeBooleanLikeType } from '../TypeUtils.js'
import { resolveInlineArrayCallbackName } from './InlineArrayCallbackLowering.js'
import { getLiveClosureBinding } from './LiveClosureBindings.js'
import { getEmittedLocalName } from './LocalIdentifierBindings.js'
import { ASYNC_STATE, getAsyncOpPreludeTarget, isAsyncHoistedBinding } from './AsyncFunction-utils.js'
// import { getStructDataSourceNodeOnExitCallExpression, processStructOnEnter } from './StructData.js'

export const OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES = new Set([
  'ParenthesizedExpression',
  'TSAsExpression',
  'TSNonNullExpression',
  'TSSatisfiesExpression',
  'TypeCastExpression'
]);

const HOISTED_SLOW_PATH_HELPERS = 'hoistedSlowPathHelpers';
const CLOSURE_REQUIRED_SCOPE_VARS = 'closureRequiredScopeVars';

function isDeferredFunction(path: NodePath): boolean {
  return path.isArrowFunctionExpression()
    || path.isFunctionExpression()
    || (path.isFunctionDeclaration() && Boolean(path.getFunctionParent()));
}

function collectDeferredFunctionCaptures(node: Node, variables: Set<string>) {
  const requiredScopeVars = node['tsNode']?.[CLOSURE_REQUIRED_SCOPE_VARS];
  if (requiredScopeVars instanceof Set) {
    for (const name of requiredScopeVars) {
      if (typeof name === 'string') {
        variables.add(name);
      }
    }
    return;
  }

  for (const identifier of node['closureVars'] ?? []) {
    if (isIdentifier(identifier)) {
      variables.add(identifier.name);
    }
  }
}

function collectHoistedSlowPathHelpers(path: NodePath): string[] {
  const helperNames = new Set<string>();
  const collectFromNode = (node: Node) => {
    for (const helperName of node[HOISTED_SLOW_PATH_HELPERS] ?? []) {
      helperNames.add(helperName);
    }
  };

  if (isDeferredFunction(path)) {
    return [];
  }

  collectFromNode(path.node);
  path.traverse({
    enter(innerPath) {
      if (isDeferredFunction(innerPath)) {
        innerPath.skip();
        return;
      }
      collectFromNode(innerPath.node);
    }
  });

  return [...helperNames];
}

/**
 * Find the nearest location where a slow-path helper can be emitted without
 * escaping the runtime scope that evaluates it. Concise arrow bodies do not
 * have a statement of their own, so their prelude is attached to the arrow
 * and FunctionManager renders it inside the generated closure before return.
 */
function getSlowPathHoistTarget(path: NodePath, state: TranspileState): Node {
  const asyncOpTarget = getAsyncOpPreludeTarget(path, state);
  if (asyncOpTarget) {
    return asyncOpTarget;
  }
  let parentPath = path.parentPath;
  while (parentPath) {
    if (isArrowParameterDefault(parentPath.node, parentPath.parent)) return parentPath.node;
    if (parentPath.isArrowFunctionExpression() && !parentPath.get('body').isBlockStatement()) {
      return parentPath.node;
    }
    // The IR does not classify a class field as a Statement, so the generic
    // search would continue to the ClassDeclaration. Class builders render a
    // class node at several insertion points; attaching the helper there
    // duplicates it throughout the generated builder and produces invalid BRS.
    // The field initializer renderer consumes this prelude once, in the
    // generated constructor, which is also the scope where the helper runs.
    if (parentPath.isClassProperty()) {
      return parentPath.node;
    }
    if (isStatement(parentPath.node)) {
      return parentPath.node;
    }
    parentPath = parentPath.parentPath;
  }
  throw new Error('Slow path must be contained in a statement or concise arrow function');
}

function getEnclosingClosure(path: NodePath): NodePath | undefined {
  let current = path.parentPath;
  while (current) {
    if (current.isFunction()) {
      if ((current.node as any)['_hsInlineArrayCallback']) {
        current = current.parentPath;
        continue;
      }
      if (
        current.isFunctionExpression() ||
        current.isArrowFunctionExpression() ||
        (current.isFunctionDeclaration() && Boolean(current.node['isFunctionObject']))
      ) {
        return current;
      }
      return undefined;
    }
    if (current.isClassProperty()) {
      return undefined;
    }
    current = current.parentPath;
  }
  return undefined;
}

function getEnclosingLoweredAsyncFunction(path: NodePath): NodePath | undefined {
  let current = path.parentPath;
  while (current) {
    if (current.isFunction()) {
      if ((current.node as any)['_hsInlineArrayCallback']) {
        current = current.parentPath;
        continue;
      }
      const fnNode = current.node as any;
      return fnNode.isAsyncLowered && fnNode.asyncInfo?.valid ? current : undefined;
    }
    if (current.isClassProperty()) {
      return undefined;
    }
    current = current.parentPath;
  }
  return undefined;
}

/** Values needed when evaluating these expressions inside a generated function. */
export function getLazyExpressionCaptures(paths: NodePath[], state: TranspileState,
  names = paths.flatMap(path => collectUsedVariablesAndCalls(path).variables)): string[] {
  const locals = [...new Set(names)].sort();
  const helpers = new Set(paths.flatMap(collectHoistedSlowPathHelpers));
  const loweredAsync = getEnclosingLoweredAsyncFunction(state.nodePath);
  if (loweredAsync) {
    let needsHsScope = false;
    const stepLocals: string[] = [];
    for (const name of locals) {
      if (resolveInlineArrayCallbackName(name, state.nodePath, state) !== name) {
        stepLocals.push(name);
        continue;
      }
      const binding = state.nodePath.scope.getBinding(name);
      if (!binding || binding.scope.path.isProgram()) {
        continue;
      }
      const bindingFn = binding.scope.getFunctionParent();
      if (bindingFn && bindingFn !== loweredAsync.scope) {
        needsHsScope = true;
        continue;
      }
      if (isAsyncHoistedBinding(binding)) {
        continue;
      }
      stepLocals.push(name);
    }
    const asyncCaptures = [ASYNC_STATE, ...(needsHsScope ? ['__hsScope'] : [])];
    return ['m', ...helpers, ...asyncCaptures, ...getCapturedVariableNames(stepLocals, state)];
  }
  const closure = getEnclosingClosure(state.nodePath);
  const captured = closure
    ? [
      ...locals.filter(name => {
        if (resolveInlineArrayCallbackName(name, state.nodePath, state) !== name) {
          return true;
        }
        if (closure.node['paramIndexMap'] && Object.prototype.hasOwnProperty.call(closure.node['paramIndexMap'], name)) {
          const paramBinding = state.nodePath.scope.getBinding(name);
          if (!getLiveClosureBinding(paramBinding, state)) {
            return false;
          }
        }
        const binding = state.nodePath.scope.getBinding(name);
        if (binding && binding.scope.getFunctionParent() !== closure.scope) {
          return false;
        }
        return true;
      }),
      '__hsScope',
      'arguments',
    ]
    : locals;
  return ['m', ...helpers, ...getCapturedVariableNames(captured, state)];
}

export function getConditionalInfo(path: NodePath) {
  const { variables: consequentNames, calls: consequentCalls } = collectUsedVariablesAndCalls(path.get('consequent') as NodePath);
  const { variables: alternateNames, calls: alternateCalls } = collectUsedVariablesAndCalls(path.get('alternate') as NodePath);

  return {
    consequentNames: Array.from(consequentNames),
    alternateNames: Array.from(alternateNames),
    consequentCalls,
    alternateCalls,
  };
}

function getNullishCoalescingInfo(path: NodePath) {
  const leftNames = new Set<string>();
  const rightNames = new Set<string>();
  const leftCalls = new Set<Node>();
  const rightCalls = new Set<Node>();

  // Traverse the `left` and `right` parts to collect used variables and method calls
  const { variables: leftVars, calls: leftCallExpressions } = collectUsedVariablesAndCalls(path.get('left') as NodePath);
  const { variables: rightVars, calls: rightCallExpressions } = collectUsedVariablesAndCalls(path.get('right') as NodePath);

  leftVars.forEach(variable => leftNames.add(variable));
  rightVars.forEach(variable => rightNames.add(variable));
  leftCallExpressions.forEach(call => leftCalls.add(call));
  rightCallExpressions.forEach(call => rightCalls.add(call));

  return { leftNames, rightNames, leftCalls, rightCalls };

}

export function createNullishCoalescingExpression(path: NodePath, state: TranspileState, leftNode: Node, rightNode: Node) {
  const node = path.node as LogicalExpression;

  if (processOptimizedNullishCoalescingExpression(node, state)) {
    return undefined;
  }

  const info = getNullishCoalescingInfo(path);

  const mutatingExpressions = [
    ...info.leftCalls,
    ...info.rightCalls
  ];

  const rightRefsLeft = [...info.rightNames].some((name) => info.leftNames.has(name));
  const isUnsafeNullishCoalescing = rightRefsLeft;

  if (mutatingExpressions.length > 0 || isUnsafeNullishCoalescing) {
    const functionArguments = getLazyExpressionCaptures(
      [path.get('left'), path.get('right')] as NodePath[], state, [...info.leftNames, ...info.rightNames]
    );
    const functionName = getTempVariableName();
    node[HOISTED_SLOW_PATH_HELPERS] = [functionName];
    addTranspileDiagnostic(DiagnosticMessages.nullishCoalescingIifeSlowPath(), state);
    addTranspiledCodeBefore(getSlowPathHoistTarget(state.nodePath, state), [
      indentNode(node, `${functionName} = function(${functionArguments.join(', ')})`),
      state.newline,
      HsIndent,
      indentNode(leftNode, [`__hsCondition = `,
        ...chunks(leftNode),
        state.newline,

        `if __hsCondition <> invalid then`,
        state.newline,
      ]),
      HsIndent,
      indentNode(node.left, `return __hsCondition`),
      state.newline,
      HsOutdent,
      `else`,
      state.newline,
      HsIndent,
      indentNode(rightNode, `return `),
      ...chunks(rightNode),
      state.newline,
      HsOutdent,
      `end if`,
      state.newline,
      HsOutdent,
      indentNode(node, `end function`),
      state.newline,
    ]);
    return createSourceNode(node, [
      `${functionName}(`,
      `${functionArguments.join(', ')})`,
    ]);
  } else {
    return createSourceNode(node, [
      `hs_coalesce(`,
      ...chunks(node.left),
      `, `,
      ...chunks(node.right),
      `)`
    ]);
  }
}

export function handleConditionalExpression(node: ConditionalExpression, state: TranspileState) {
  if (node['hsAsyncGuardSlot']) {
    return createSourceNode(node, [node['hsAsyncGuardSlot']]);
  }
  if ((node as any).hsAsyncFlattenedConditional) {
    return createSourceNode(node, ['invalid']);
  }
  //1. check for optimized rendering
  if (node['isClosureCaptured']) {
    //not supported
    addTranspileDiagnostic(DiagnosticMessages.closureVariableModification(), state, false);
    return undefined;
  }
  if (processOptimizedConditionalExpression(node, state)) {
    return undefined;
  }
  const branches = convertedBranches(node, state);
  const consequent = branches?.consequent ?? chunks(node.consequent);
  const alternate = branches?.alternate ?? chunks(node.alternate);
  const { variables: consequentNames, calls: consequentCalls } = collectUsedVariablesAndCalls(state.nodePath.get('consequent') as NodePath, true);
  const { variables: alternateNames, calls: alternateCalls } = collectUsedVariablesAndCalls(state.nodePath.get('alternate') as NodePath, true);


  const mutatingExpressions = [
    ...consequentCalls,
    ...alternateCalls
  ];

  // Unsafe ternary: when consequent or alternate references identifiers from the test,
  // hs_ternary would eagerly evaluate both branches. E.g. s.logoImage ? path + s.logoImage : ''
  // would evaluate path + s.logoImage even when s.logoImage is invalid. Use IIFE for short-circuit.
  // For comparison tests (===, !==), only variable-side identifiers are risky; enum/literal overlap is safe.
  const riskyTestIdentifiers = getRiskyTestIdentifiers(state.nodePath.get('test') as NodePath);
  const consequentRefsTest = consequentNames.some((name) => riskyTestIdentifiers.has(name));
  const alternateRefsTest = alternateNames.some((name) => riskyTestIdentifiers.has(name));
  const isUnsafeTernary = consequentRefsTest || alternateRefsTest;

  if (mutatingExpressions.length > 0 || isUnsafeTernary || branches?.lazy) {
    const functionArguments = getLazyExpressionCaptures(
      [state.nodePath.get('consequent'), state.nodePath.get('alternate')] as NodePath[], state, [...consequentNames, ...alternateNames]
    );
    const functionName = getTempVariableName();
    node[HOISTED_SLOW_PATH_HELPERS] = [functionName];
    addTranspileDiagnostic(DiagnosticMessages.ternaryIifeSlowPath(), state);
    addTranspiledCodeBefore(getSlowPathHoistTarget(state.nodePath, state), [
      indentNode(node, `${functionName} = function(${['__hsCondition', ...functionArguments].join(', ')})`),
      state.newline,
      HsIndent,
      `if __hsCondition then`,
      state.newline,
      HsIndent,
      indentNode(node.consequent, `return `),
      ...consequent,
      state.newline,
      HsOutdent,
      `else`,
      state.newline,
      HsIndent,
      indentNode(node.alternate, `return `),
      ...alternate,
      state.newline,
      HsOutdent,
      `end if`,
      state.newline,
      HsOutdent,
      indentNode(node, `end function`),
      state.newline,
    ]);
    return createSourceNode(node, [
      `${functionName}(`,
      ...getNullSafeTrueValueChunks(node.test as any, state),
      `${[', m', ...functionArguments.slice(1)].join(', ')})`
    ]);
  } else {
    return createSourceNode(node, [
      `hs_ternary(`,
      //CHECKME - recently updated
      ...getNullSafeTrueValueChunks(node.test as any, state),
      `, `,
      ...consequent,
      `, `,
      ...alternate,
      `)`
    ]);
  }
}

/**
 * Collects identifier names from the test expression.
 * Used to detect "unsafe" ternaries: when consequent/alternate references the test variable,
 * hs_ternary would eagerly evaluate both branches. If the consequent does path + s.logoImage
 * and s.logoImage is invalid, we'd evaluate string+invalid before the call. Use IIFE instead.
 */
function collectTestIdentifiers(path: NodePath): Set<string> {
  const identifiers = new Set<string>();
  if (isIdentifier(path.node)) {
    identifiers.add(path.node.name);
  } else if (path.isThisExpression()) {
    identifiers.add('this');
  }
  path.traverse({
    ThisExpression() {
      identifiers.add('this');
    },
    Identifier(innerPath) {
      identifiers.add(innerPath.node.name);
    }
  });
  return identifiers;
}

const EQUALITY_OPERATORS = ['===', '!==', '==', '!='] as const;

function isLiteral(operand: Node): boolean {
  return (
    operand.type === 'NullLiteral' ||
    operand.type === 'NumericLiteral' ||
    operand.type === 'StringLiteral' ||
    operand.type === 'BooleanLiteral'
  );
}

/**
 * Returns identifiers from the test that are "risky" - i.e. when the branch uses them,
 * we need IIFE for correct short-circuit. For comparison tests (===, !==, etc.), only
 * variable-side identifiers are risky; constant-side (enum, literal) overlaps are safe.
 */
function getRiskyTestIdentifiers(testPath: NodePath): Set<string> {
  const node = testPath.node;
  if (node.type !== 'BinaryExpression' || !EQUALITY_OPERATORS.includes((node as BinaryExpression).operator as any)) {
    return collectTestIdentifiers(testPath);
  }
  const bin = node as BinaryExpression;
  const leftPath = testPath.get('left') as NodePath;
  const rightPath = testPath.get('right') as NodePath;

  const risky = new Set<string>();

  if (isLiteral(bin.left) || isLiteral(bin.right)) {
    // When one side is a literal (e.g. x != null, s.logoImage != null), the other side is the variable
    if (!isLiteral(bin.left)) {
      collectTestIdentifiers(leftPath).forEach((id) => risky.add(id));
    }
    if (!isLiteral(bin.right)) {
      collectTestIdentifiers(rightPath).forEach((id) => risky.add(id));
    }
    return risky;
  }

  // Both sides non-literal: e.g. a === ViewStatus.Focused. The constant is MemberExpression(Identifier)
  // (enum-like); the variable is Identifier or this.x.
  function isConstantLikeOperand(operand: Node): boolean {
    if (operand.type === 'MemberExpression') {
      const obj = (operand as any).object;
      return obj.type === 'Identifier';
    }
    return false;
  }

  if (!isConstantLikeOperand(bin.left)) {
    collectTestIdentifiers(leftPath).forEach((id) => risky.add(id));
  }
  if (!isConstantLikeOperand(bin.right)) {
    collectTestIdentifiers(rightPath).forEach((id) => risky.add(id));
  }
  return risky;
}

export function collectUsedVariablesAndCalls(path: NodePath, includeThisReceiver = false) {
  const variables = new Set<string>();
  const calls = new Set<Node>();

  if (isDeferredFunction(path)) {
    collectDeferredFunctionCaptures(path.node, variables);
    return { variables: Array.from(variables), calls: Array.from(calls) };
  }

  // path.traverse only visits descendants, so a bare-identifier operand (the root
  // node itself) would never be collected and the IIFE would not capture it
  if (isIdentifier(path.node)) {
    const binding = path.scope.getBinding(path.node.name);
    if (binding) {
      variables.add(path.node.name);
    }
  } else if (includeThisReceiver && path.isThisExpression()) {
    variables.add('this');
  }

  path.traverse({
    ThisExpression() {
      // Track guarded receiver reads without adding a capture: the lazy helper
      // already receives m, and `this` has no lexical binding to capture.
      if (includeThisReceiver) variables.add('this');
    },
    ArrowFunctionExpression(innerPath) {
      collectDeferredFunctionCaptures(innerPath.node, variables);
      innerPath.skip();
    },
    FunctionExpression(innerPath) {
      collectDeferredFunctionCaptures(innerPath.node, variables);
      innerPath.skip();
    },
    Identifier(innerPath) {
      const { name, role } = innerPath.node;
      const importedType = role === 'type' && innerPath.parent.type === 'TSTypeReference'
        && innerPath.scope.getBinding(name)?.kind === 'module';
      if (importedType || (innerPath.isReferencedIdentifier() && innerPath.scope.getBinding(name))) {
        variables.add(name);
      }
    },
    CallExpression(innerPath) {
      const callee = innerPath.node.callee as Identifier;
      if (isIdentifier(callee)) {
        calls.add(callee);
        //TODO FIXME this as any is weird
      } else if (isMemberExpression(callee) && isIdentifier((callee as any).property)) {
        calls.add(callee);
      }
    },
    UpdateExpression(innerPath) {
      calls.add(innerPath.node);
      const arg = innerPath.node.argument;
      if (isIdentifier(arg) && innerPath.scope.getBinding(arg.name)) {
        variables.add(arg.name);
      }
    }
  });

  const currentNode = path.node;
  if (isCallExpression(currentNode)) {
    const callee = currentNode.callee;
    if (isIdentifier(callee)) {
      calls.add(callee);
    } else if (isMemberExpression(callee) && isIdentifier(callee.property)) {
      calls.add(callee);
    }
  } else if (isUpdateExpression(currentNode)) {
    calls.add(currentNode);
    const arg = currentNode.argument;
    if (isIdentifier(arg) && path.scope.getBinding(arg.name)) {
      variables.add(arg.name);
    }
  }

  return { variables: Array.from(variables), calls: Array.from(calls) };
}

function getCapturedVariableNames(variableNames: string[], state: TranspileState): string[] {
  const capturedNames: string[] = [];
  for (const name of variableNames) {
    const binding = state.nodePath.scope.getBinding(name);
    const identifier = binding?.identifier as Identifier | undefined;

    // Helpers emitted inside closures explicitly receive these synthetic values;
    // There are no lexical bindings for them, but they are valid in the generated closure.
    if (!binding && (name === '__hsScope' || name === 'arguments')) {
      capturedNames.push(name);
      continue;
    }

    // Every other helper argument must resolve where the surrounding
    // ternary/nullish expression is evaluated. Deferred function parameters and
    // globals do not, and passing them would emit an undeclared BRS argument.
    if (!binding) {
      continue;
    }

    // Program-scope bindings are not closure values. Global functions already
    // emit as direct BrightScript calls, while imports/module values emit via
    // module accessors or compile-time inlining. Passing either as a bare IIFE
    // argument produces invalid BrightScript (`..., fallbackWidth, ...`) and
    // shadows a callable global with an uninitialized/non-function parameter.
    if (binding?.scope.path.isProgram()) {
      continue;
    }

    const liveBinding = getLiveClosureBinding(binding, state);
    if (liveBinding) {
      capturedNames.push(liveBinding.localName);
      continue;
    }

    const resolvedName = resolveInlineArrayCallbackName(name, state.nodePath, state);
    const isInlineRenamed = resolvedName !== name;
    const emittedName = isInlineRenamed ? resolvedName : getEmittedLocalName(binding, state);
    if (!isInlineRenamed && binding?.kind !== 'module' && identifier && isRoLongInteger(identifier as any, state)) {
      capturedNames.push(`${emittedName}&`);
    } else {
      capturedNames.push(emittedName);
    }

  }
  return capturedNames;
}



// Compound operators that BrightScript supports natively on a plain variable
// target. Anything else (%=, **=, bitwise, and especially the short-circuiting
// ??=/||=/&&=) must go through handleAssignmentExpression's dedicated lowering.
const OPTIMIZED_ASSIGNMENT_OPERATORS = new Set(['=', '+=', '-=', '*=', '/=']);

/**
 * Finds the assignment context (VariableDeclarator or statement-level
 * AssignmentExpression) that a conditional expression can be lifted into as an
 * if/else statement, applying every safety gate. Returns undefined when the
 * pass must bail to the expression forms (hs_coalesce/hs_ternary/IIFE), which
 * are correct in any position.
 */
export function getLiftableAssignmentContext(state: TranspileState) {
  // Shared switch for ??, ternary and simple local || defaults.
  if (state.config.transpileOptions.optimizeConditionalAssignments === false) return undefined;

  let currentPath: NodePath | null = state.nodePath;
  let parentPath = currentPath.parentPath;

  // Walk out of type-cast/paren wrappers, e.g. `x = (a ?? b) as string`
  while (currentPath && parentPath) {
    const parent = parentPath.node as any;
    if (OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(parent.type) && parent.expression === currentPath.node) {
      currentPath = parentPath;
      parentPath = currentPath.parentPath;
      continue;
    }
    break;
  }

  const assignmentNode = parentPath?.node as any;
  if (!assignmentNode || !currentPath || !parentPath) return undefined;

  let targetNode: Identifier | undefined;
  let assignmentOperator = '=';

  if (assignmentNode.type === 'VariableDeclarator' && assignmentNode.init === currentPath.node && assignmentNode.id.type === 'Identifier') {
    // Module-scope declarators render inside __hsModuleInit as
    // `m["x"] = <init chunks>`; a lifted if/else statement cannot go there.
    if (!parentPath.getFunctionParent()) return undefined;
    // Boolean-annotated declarators coerce a non-boolean init through
    // hs_truthy in handleVariableDeclarator; lifting would skip the coercion.
    if (isBooleanCoercedDeclarator(assignmentNode, state)) return undefined;
    // Boxed live bindings must initialize their `{ v: ... }` cell via handleVariableDeclarator.
    const declBinding = parentPath.scope.getBinding(assignmentNode.id.name);
    if (getLiveClosureBinding(declBinding, state)) return undefined;
    targetNode = assignmentNode.id;
  } else if (assignmentNode.type === 'AssignmentExpression' && assignmentNode.right === currentPath.node && assignmentNode.left.type === 'Identifier') {
    // Only a statement-level assignment can be replaced by an if/else
    // statement. In any other position (call argument, chained assignment,
    // return value, arrow expression body, for-init/update, ...) the
    // assignment's value is consumed by the surrounding expression.
    if (!parentPath.parentPath?.isExpressionStatement()) return undefined;
    if (!OPTIMIZED_ASSIGNMENT_OPERATORS.has(assignmentNode.operator)) return undefined;
    // Writes to module-scope variables must go through the __hs_m_<module>()
    // accessor, and writes from a closure to an outer function's local are
    // unsupported and diagnosed — both are handled (or diagnosed) by
    // handleAssignmentExpression, so the lift must not swallow them.
    const binding = parentPath.scope.getBinding(assignmentNode.left.name);
    const bindingFunction = binding?.scope.getFunctionParent();
    const currentFunction = parentPath.scope.getFunctionParent();
    if (!binding || !bindingFunction || !currentFunction || bindingFunction !== currentFunction) return undefined;
    const liveBinding = getLiveClosureBinding(binding, state);
    if (liveBinding && (assignmentNode.operator !== '=' || liveBinding.isRoLongInteger)) return undefined;
    targetNode = assignmentNode.left;
    assignmentOperator = assignmentNode.operator;
  }

  if (!targetNode) return undefined;

  return {
    assignmentNode,
    assignmentOperator,
    target: chunks(targetNode)
  };
}

function isBooleanCoercedDeclarator(declarator: any, state: TranspileState): boolean {
  const annotatedType = declarator.id.typeAnnotation?.typeAnnotation?.type;
  if (annotatedType !== 'TSBooleanKeyword' && annotatedType !== 'TSBooleanLiteralTypeAnnotation') {
    return false;
  }
  const initType = getCachedType(state.file.typeChecker, declarator.init?.tsNode);
  return !isTsTypeBooleanLikeType(initType);
}

function processOptimizedNullishCoalescingExpression(node: LogicalExpression, state: TranspileState) {
  const assignmentContext = getLiftableAssignmentContext(state);
  if (!assignmentContext) return false;

  // This is an optimizable nullish coalescing used in assignment — build if/else assignment
  const { assignmentNode, assignmentOperator, target } = assignmentContext;

  const tmpVarName = getTempVariableName();
  const optimizedIfElse = createSourceNode(node, [
    `${tmpVarName} = `,
    ...chunks(node.left),
    '\n',
    indentNode(assignmentNode, `if ${tmpVarName} <> invalid`),
    '\n',
    HsIndent,
    indentNode(node.left, [target, ` ${assignmentOperator} ${tmpVarName}\n`]),
    HsOutdent,
    indentNode(assignmentNode, `else\n`),
    HsIndent,
    indentNode(node.right, [target, ` ${assignmentOperator} `]), ...chunks(node.right), `\n`,
    HsOutdent,
    indentNode(assignmentNode, `end if\n`)
  ]);

  // Mark node so VariableDeclarator/AssignmentExpression can pick this up
  assignmentNode['alternateStatement'] = optimizedIfElse;

  return true;
}

function processOptimizedConditionalExpression(node: ConditionalExpression, state: TranspileState) {
  const assignmentContext = getLiftableAssignmentContext(state);

  if (assignmentContext) {
    // This is an optimizable ternary used in assignment — build if/else assignment

    const optimizedIfElse = createSourceNode(node, [
      `if `, ...getNullSafeTrueValueChunks(node.test as any, state), ` then\n`,
      HsIndent,
      indentNode(node.consequent, [assignmentContext.target, ` ${assignmentContext.assignmentOperator} `]), ...chunks(node.consequent), `\n`,
      HsOutdent,
      indentNode(assignmentContext.assignmentNode as any, `else\n`),
      HsIndent,
      indentNode(node.alternate, [assignmentContext.target, ` ${assignmentContext.assignmentOperator} `]), ...chunks(node.alternate), `\n`,
      HsOutdent,
      indentNode(assignmentContext.assignmentNode as any, `end if\n`)
    ]);

    // Mark node so VariableDeclarator/AssignmentExpression can pick this up
    assignmentContext.assignmentNode['alternateStatement'] = optimizedIfElse;

    return true;

  }
  return false;

}
