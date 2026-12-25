import { isIdentifier, type IfStatement } from '../ir/index.js';
import { indentNode } from '../lib/SourceIndentationUtil';
import { getNullSafeTrueValueChunks } from '../TypeUtils';
import { getSourceNodeAtEndOfBlockStatement, HsIndent, chunks, HsOutdent, createSourceNode } from './EmitUtils';
import { TranspileState } from './TranspileState';
import { evaluateConditionalFlagExpression, containsFlagIdentifier } from './ConditionalCompilation';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { stringTypeGuard } from './BinaryExpression-utils';
import { getBindingOwnerFunctionScope } from './LiveClosureBindings';
import { OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES } from './NullishCoalescing-utils';

// Two adjacent, opposite tests can share one runtime decision. Keep both AST
// paths intact so narrowing, diagnostics and source maps still see both arms.
function planStringGuardBranch(node: IfStatement, state: TranspileState): 'if' | 'else' | undefined {
  const path = state.nodePath;
  if (node.alternate || node.test.type !== 'BinaryExpression') return;
  const first = stringTypeGuard(node.test);
  if (!first || !isIdentifier(first.check.argument) || !path.parentPath?.isBlockStatement()) return;
  if (path.getData('stringGuardElse')) return 'else';

  const next = path.getNextSibling();
  // Treat comments as a boundary. A directive can omit the second statement.
  if (!next?.isIfStatement() || next.node.alternate || next.node.leadingComments?.length) return;
  const second = stringTypeGuard(next.node.test);
  const name = first.check.argument.name;
  if (!second || first.whenString === second.whenString || !isIdentifier(second.check.argument, { name })) return;

  const binding = path.scope.getBinding(name);
  const owner = path.scope.getFunctionParent();
  if (!binding?.constant || !['param', 'const', 'let'].includes(binding.kind) ||
      !owner?.path.isFunction() || owner.path.node.async || owner.path.node.generator ||
      getBindingOwnerFunctionScope(binding) !== owner || next.scope.getBinding(name) !== binding ||
      binding.referencePaths.some(ref => ref.scope.getFunctionParent() !== owner)) return;

  // The binding's constant flag misses writes through TS assertions and inline
  // BrightScript. A shadowing declaration can also share the same Roku local.
  let stable = true;
  path.traverse({
    Identifier(ref) {
      const shadowedOrWrapped = ref.node.name === name && (ref.scope.getBinding(name) !== binding ||
        OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(ref.parent.type) || ref.parent.type === 'TSTypeAssertion');
      if (!shadowedOrWrapped && ref.node.name !== 'hs_native_roku') return;
      stable = false;
      ref.stop();
    },
  });
  if (!stable) return;
  next.setData('stringGuardElse', true);
  return 'if';
}

export function handleIfStatement(node: IfStatement, state: TranspileState) {
  if ((node as any)['_hsSuppressDiags']) {
    state.suppressDiagnosticsDepth--;
  }
  const parent = state.nodePath.parent;
  const isElseIf = parent && parent.type === 'IfStatement' && parent.alternate === node;

  // Count if-else-if chain depth to check for too many clauses
  if (!isElseIf) {
    let ifElseChainCount = 1; // Count this if statement
    let currentAlternate = node.alternate;
    while (currentAlternate && currentAlternate.type === 'IfStatement') {
      ifElseChainCount++;
      currentAlternate = currentAlternate.alternate;
    }
    if (ifElseChainCount > 250) {
      addTranspileDiagnostic(DiagnosticMessages.tooManyIfElseClauses(), state);
    }
  }

  // Conditional compilation: statically evaluate flag-only expressions
  // Performance: fast-check whether this condition even mentions any __FLAG__ before deeper eval
  const mightBeFlagConditional = containsFlagIdentifier(node.test as any);
  const evalRes = mightBeFlagConditional
    ? evaluateConditionalFlagExpression(node.test as any, state.config)
    : { canEvaluate: false, isMixed: false, isFlagExpression: false } as any;
  if (evalRes.canEvaluate) {
    // else/else-if is not supported only when test is flag-based
    if (evalRes.isFlagExpression && node.alternate) {
      const kind = node.alternate.type === 'IfStatement' ? 'else if' : 'else';
      addTranspileDiagnostic(DiagnosticMessages.conditionalCompilationElseNotSupported(kind as any), state, true);
      return createSourceNode(node, '');
    }
    // When canEvaluate is true, value should always be a boolean
    if (typeof evalRes.value === 'boolean' && evalRes.value === true) {
      // Keep consequent, drop condition entirely (inline body)
      return createSourceNode(node, [chunks(node.consequent)]);
    }
    // Render as empty string (removed) - value is false or undefined
    return createSourceNode(node, '');
  } else if (evalRes.isMixed) {
    addTranspileDiagnostic(DiagnosticMessages.mixedConditionalCompilationFlagsWithRuntime(), state, true);
  }

  const guardBranch = planStringGuardBranch(node, state);
  const keyword = guardBranch === 'else' ? 'else' : 'if ';
  const testChunks = guardBranch === 'else' ? [] : getNullSafeTrueValueChunks(node.test as any, state);

  const ifChunks = [
    isElseIf ? indentNode(parent.alternate as any, 'else if ') : keyword,
    ...testChunks,
    state.newline,
    HsIndent,
    chunks(node.consequent),
    guardBranch === 'if' ? '' : '\n',
    HsOutdent
  ];

  if (node.alternate) {
    if (node.alternate.type === 'IfStatement') {
      // Handle else if
      ifChunks.push(chunks(node.alternate));
    } else {
      // Handle else
      ifChunks.push(indentNode(node.alternate, 'else\n'))
      ifChunks.push(HsIndent);
      ifChunks.push(indentNode(node.alternate, [chunks(node.alternate), '\n']));
      ifChunks.push(HsOutdent);
    }
  }

  if (!isElseIf && guardBranch !== 'if') {
    ifChunks.push(indentNode(getSourceNodeAtEndOfBlockStatement(node), 'end if'));
  }

  return createSourceNode(node, ifChunks);
}
