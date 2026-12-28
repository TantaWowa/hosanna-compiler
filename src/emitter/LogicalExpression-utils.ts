import { isIdentifier, type Expression, type Identifier, type LogicalExpression } from '../ir/index.js';
import { EmissionNode, LogicalChainMetadata, LogicalExpressionNodeType } from '../interfaces.js';
import { hasOnlyComparisons, findMeaningfulParentForType, getCachedType, getParentReceiverType, isOptionalChained, isStrictBooleanType, isTsTypeBooleanLikeType } from '../TypeUtils.js';
import { HsIndent, HsOutdent, chunks, createSourceNode } from './EmitUtils.js';
import { TranspileState } from './TranspileState.js';
import { createNullishCoalescingExpression, getLiftableAssignmentContext } from './NullishCoalescing-utils.js';
import { getBindingOwnerFunctionScope, getLiveClosureBinding } from './LiveClosureBindings.js';
import { isPrimitiveOrNullishOnlyType } from './BinaryExpression-utils.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { renderLogicalExpressionNode, shouldRenderAsEqualsTrue, wrapWithParensIfNeeded } from './node-rendering-utils.js';
import ts from 'typescript';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { estimateLogicalExpressionComplexity, isRecursionPossibleForLogicalExpression, LOGICAL_EXPRESSION_COMPLEXITY_LIMIT } from './validation-utils.js';

export function onLogicalExpression(
  node: LogicalExpression & EmissionNode,
  state: TranspileState,
  operator: string
) {
  const leftTsNode = (node.left as any).tsNode;
  const rightTsNode = (node.right as any).tsNode;

  const leftType = getCachedType(state.file.typeChecker, leftTsNode);
  const rightType = getCachedType(state.file.typeChecker, rightTsNode);

  const leftIsBooleanLike = isTsTypeBooleanLikeType(leftType);
  const rightIsBooleanLike = isTsTypeBooleanLikeType(rightType);

  // Check if we're dealing with `&&` or `||`
  const isLogicalOperator = node.operator === '&&' || node.operator === '||';
  if (isLogicalOperator) {

    // Apply `hs_truthy` to non-boolean operands
    const leftOperand = leftIsBooleanLike ? chunks(node.left) : [`hs_truthy(`, ...chunks(node.left), `)`];
    const rightOperand = rightIsBooleanLike ? chunks(node.right) : [`hs_truthy(`, ...chunks(node.right), `)`];

    return createSourceNode(node, [
      leftOperand,
      ` ${operator} `,
      rightOperand
    ]);
  }

  return createSourceNode(node, [
    chunks(node.left),
    ` ${operator} `,
    chunks(node.right)
  ]);
}
export function handleLogicalExpression(node: LogicalExpression, state: TranspileState) {
  if (node['hsAsyncGuardSlot']) {
    return createSourceNode(node, [node['hsAsyncGuardSlot']]);
  }
  if (node.operator === "??") {
    return createNullishCoalescingExpression(state.nodePath, state, node.left, node.right);
  }

  const metadata: LogicalChainMetadata = (node as any).logicalChainMetadata;
  const operator = node.operator === "||" ? "or" : "and";

  if (metadata.isLogicalChain) {
    const leftChunks = renderLogicalExpressionNode(node, node.left, state);
    const rightChunks = renderLogicalExpressionNode(node, node.right, state);
    const baseExpression = [...leftChunks, ` ${operator} `, ...rightChunks];

    if (metadata.isChainRoot && metadata.rootNode === node) {
      state.logicalChains.pop();
      if (tryLiftLocalDefault(node, state)) return undefined;

      // A literal zero needs no lazy evaluation or shared chain storage.
      // Keep longer chains intact so their remaining operands stay lazy.
      if (node.operator === '||' && node.left.type !== 'LogicalExpression' &&
          node.right.type === 'NumericLiteral' && node.right.value === 0 &&
          state.config.transpileOptions.optimizeConditionalAssignments !== false &&
          !state.nodePath.getFunctionParent()?.getData('unsafeOrZeroCall')) {
        return createSourceNode(node, ['hs_or_zero(', ...chunks(node.left), ')']);
      }

      return createSourceNode(node, [
        `hs_logical_chain("${metadata.chainKey}", `,
        ...wrapWithParensIfNeeded(node, baseExpression),
        `)`
      ]);
    }

    return createSourceNode(node, wrapWithParensIfNeeded(node, baseExpression));
  } else {
    const leftChunks = renderLogicalExpressionNode(node, node.left, state);
    const rightChunks = renderLogicalExpressionNode(node, node.right, state);
    return createSourceNode(node, wrapWithParensIfNeeded(node, [...leftChunks, ` ${operator} `, ...rightChunks]));
  }
}

// A fresh local can hold the selected value directly, provided no operand or
// closure can observe it before the initializer finishes.
function tryLiftLocalDefault(node: LogicalExpression, state: TranspileState): boolean {
  const path = state.nodePath;
  const decl = path.parentPath;
  if (node.operator !== '||' || !decl?.isVariableDeclarator() || !isIdentifier(decl.node.id) ||
      decl.node.id.typeAnnotation || !decl.parentPath.isVariableDeclaration() ||
      !decl.parentPath.parentPath?.isBlockStatement()) return false;
  const context = getLiftableAssignmentContext(state);
  const owner = path.getFunctionParent();
  if (!context || !(owner?.isFunctionDeclaration() || owner?.isClassMethod()) ||
      owner.node.async || owner.node.generator || owner.getFunctionParent() || owner.getData('unsafeTruthyCall')) return false;

  const target = decl.node.id;
  const checker = state.file.typeChecker;
  const typeOf = (value: EmissionNode) => value.tsNode && getCachedType(checker, value.tsNode);
  const isPrimitive = (value: EmissionNode) => {
    const type = typeOf(value);
    return !!type && isPrimitiveOrNullishOnlyType(type, checker);
  };
  const isPlainLocal = (value: Identifier) => {
    const binding = path.scope.getBinding(value.name);
    const rendered = chunks(value);
    if (!binding || !['const', 'let', 'param'].includes(binding.kind) ||
        getBindingOwnerFunctionScope(binding) !== owner.scope || getLiveClosureBinding(binding, state) ||
        binding.referencePaths.some(ref => ref.scope.getFunctionParent() !== owner.scope) ||
        binding.constantViolations.some(write => write.scope.getFunctionParent() !== owner.scope)) return false;
    // Rewritten identifiers may read through a receiver or require a type suffix.
    if (rendered.length !== 1 || rendered[0].getText?.() !== value.name) return false;
    return value === target ? binding.identifier === target : value.name.toLowerCase() !== target.name.toLowerCase();
  };
  if (!isPlainLocal(target)) return false;

  const fallbacks: Expression[] = [];
  let first: Expression = node;
  while (first.type === 'LogicalExpression' && first.operator === '||') {
    const rhs = first.right;
    if (isIdentifier(rhs)) {
      if (!isPlainLocal(rhs) || !isPrimitive(rhs)) return false;
    } else if (rhs.type !== 'StringLiteral' && rhs.type !== 'NumericLiteral' && rhs.type !== 'BooleanLiteral') {
      return false;
    }
    if (chunks(rhs).length !== 1) return false;
    fallbacks.push(rhs);
    first = first.left;
  }
  if (first.type === 'MemberExpression' && first.computed) {
    const { object, property } = first;
    if (!isIdentifier(object) || !isPlainLocal(object)) return false;
    const arrayType = typeOf(object);
    if (!arrayType || !checker.isArrayType(arrayType)) return false;
    if (property.type !== 'NumericLiteral' &&
        !(isIdentifier(property) && isPlainLocal(property) && (typeOf(property)?.flags & ts.TypeFlags.NumberLike))) return false;
  } else if (!isIdentifier(first) || !isPlainLocal(first)) return false;
  if (!isPrimitive(first)) return false;

  // The rightmost fallback is collected first. Nest each earlier guard
  // around it so a hit skips all later tests, including truthiness checks.
  const guard = `if not hs_truthy(${target.name}) then`;
  const assign = (rhs: Expression) => [`${target.name} = `, chunks(rhs)];
  const [last, ...earlier] = fallbacks;
  let branch = indentNode(last, [guard, ' ', ...assign(last)]);
  for (const rhs of earlier) {
    branch = indentNode(rhs, [
      guard, state.newline, HsIndent,
      indentNode(rhs, assign(rhs)), state.newline, branch, state.newline,
      HsOutdent, indentNode(rhs, 'end if')
    ]);
  }
  context.assignmentNode['alternateStatement'] = createSourceNode(node, [
    context.target, ' = ', chunks(first), state.newline, branch
  ]);
  return true;
}

export function handleLogicalExpressionEnter(node: LogicalExpression, state: TranspileState) {
  if (node.operator === "??" || node['hsAsyncGuardSlot']) {
    return;
  }

  const parent = state.nodePath.parent;

  let metadata!: LogicalChainMetadata;

  if (parent.type === 'LogicalExpression' && parent.operator !== '??' && !parent['hsAsyncGuardSlot']) {
    // Continue parent's chain (but not for ?? — it has no chain metadata)
    const parentMetadata = (parent as any).logicalChainMetadata;
    metadata = {
      ...parentMetadata,
      isChainRoot: false, // We're part of the chain
    };
  } else {
    const parentTsNode = parent.tsNode;
    const inferredBoolean = parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier' &&
      parent.init === node && hasOnlyComparisons(node);
    const isBooleanReceiver = parentTsNode?.kind === ts.SyntaxKind.IfStatement ||
      parentTsNode?.kind === ts.SyntaxKind.WhileStatement || inferredBoolean ||
      isStrictBooleanType(
        getParentReceiverType(findMeaningfulParentForType(node.tsNode), state, node) ??
        getParentReceiverType(parentTsNode, state, node)
      );
    const recursionPossible = isRecursionPossibleForLogicalExpression(node);
    if (recursionPossible) {
      addTranspileDiagnostic(DiagnosticMessages.recursionPossibleInLogicalExpression(), state);
    }

    // Start new chain
    metadata = {
      isLogicalChain: !isBooleanReceiver,
      isBooleanOnly: isBooleanReceiver,
      chainKey: !isBooleanReceiver ? `hs_tmp_c_${state.logicalChains.length}` : undefined,
      isChainRoot: true, // Root of chain
      rootNode: node,
      renderMode: isBooleanReceiver
        ? LogicalExpressionNodeType.AsIs
        : LogicalExpressionNodeType.ChainValue
    };
    // Only value chains need a key and are popped by handleLogicalExpression.
    if (metadata.isLogicalChain) state.logicalChains.push(metadata);

    const score = estimateLogicalExpressionComplexity(node, metadata.isLogicalChain);
    if (score >= LOGICAL_EXPRESSION_COMPLEXITY_LIMIT) {
      addTranspileDiagnostic(DiagnosticMessages.logicalExpressionExceedsLimit(score, LOGICAL_EXPRESSION_COMPLEXITY_LIMIT), state);
    }
  }

  // Attach metadata
  (node as any).logicalChainMetadata = metadata;

  // Set left and right operand metadata
  if (metadata.isLogicalChain) {
    // Value-producing chain
    setOperandMetadata(node.left, state, metadata, LogicalExpressionNodeType.ChainValue);
    setOperandMetadata(node.right, state, metadata, LogicalExpressionNodeType.ChainValue);
  } else {
    // Boolean-only context
    setOperandMetadata(node.left, state, metadata);
    setOperandMetadata(node.right, state, metadata);
  }
}


function setOperandMetadata(
  node: Expression,
  state: TranspileState,
  parentMetadata: LogicalChainMetadata, // pass full parent metadata
  forcedRenderMode?: LogicalExpressionNodeType // optional override
) {
  if (node.type === 'LogicalExpression' && node.operator !== '??' && !node['hsAsyncGuardSlot']) return;
  const tsNode = node.tsNode;
  let renderMode = forcedRenderMode;
  if (renderMode === undefined) {
    if (!parentMetadata.isBooleanOnly) {
      renderMode = LogicalExpressionNodeType.ChainValue;
    } else if (node.type === 'BooleanLiteral' || (node.type === 'BinaryExpression' && hasOnlyComparisons(node))) {
      renderMode = isOptionalChained(tsNode) ? LogicalExpressionNodeType.EqualsTrue : LogicalExpressionNodeType.AsIs;
    } else {
      const type = getCachedType(state.file.typeChecker, tsNode);
      if (isOptionalChained(tsNode)) {
        renderMode = isStrictBooleanType(type)
          ? LogicalExpressionNodeType.EqualsTrue
          : LogicalExpressionNodeType.Truthy;
      } else if (shouldRenderAsEqualsTrue(tsNode, type, state)) {
        renderMode = LogicalExpressionNodeType.EqualsTrue;
      } else {
        renderMode = isStrictBooleanType(type) ? LogicalExpressionNodeType.AsIs : LogicalExpressionNodeType.Truthy;
      }
    }
  }

  if (parentMetadata?.isLogicalChain) {
    (node as any).logicalChainMetadata = {
      renderMode,
      isLogicalChain: true,
      chainKey: parentMetadata.chainKey,
      rootNode: parentMetadata.rootNode
    };
  } else {
    // Not part of a chain, minimal metadata
    (node as any).logicalChainMetadata = { renderMode };
  }
}
