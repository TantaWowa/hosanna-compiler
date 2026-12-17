import { IfStatement } from '@babel/types';
import { indentNode } from '../lib/SourceIndentationUtil';
import { getNullSafeTrueValueChunks } from '../TypeUtils';
import { getSourceNodeAtEndOfBlockStatement, HsIndent, chunks, HsOutdent, createSourceNode } from './BabelUtils';
import { TranspileState } from './TranspileState';
import { evaluateConditionalFlagExpression, containsFlagIdentifier } from './ConditionalCompilation';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';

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

  const testChunks = getNullSafeTrueValueChunks(node.test as any, state);
  const endIfTarget = getSourceNodeAtEndOfBlockStatement(node);

  const ifChunks = [
    isElseIf ? indentNode(parent.alternate as any, 'else if ') : 'if ',
    ...testChunks,
    state.newline,
    HsIndent,
    chunks(node.consequent),
    '\n',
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

  if (!isElseIf) {
    // ifChunks.push(HsOutdent);
    ifChunks.push(indentNode(endIfTarget, 'end if'));
  }

  return createSourceNode(node, ifChunks);
}