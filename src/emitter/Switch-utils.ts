import type { Node, SwitchCase, SwitchStatement } from '../ir/index.js';
import { childChunks, Chunks, chunks, createSourceNode, formatCaseTest, getSourceNodeAtEndOfBlockStatement, HsIndent, HsOutdent } from './EmitUtils';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { indentNode } from '../lib/SourceIndentationUtil';
import { TranspileState } from './TranspileState';

export function handleSwitchCase(node: SwitchCase, state: TranspileState) {
  const parts: Chunks = [];

  const discriminant = (state.nodePath.parent as SwitchStatement)?.discriminant as Node;
  if (!discriminant) {
    //malformed if
    addTranspileDiagnostic(DiagnosticMessages.caseFoundWihtoutSwitch(), state);
  }
  if (node.test) {
    parts.push(formatCaseTest(discriminant, node));
  } else {
    parts.push('if true');
  }

  parts.push(...['\n',
    HsIndent as any, //TODO - why?
    ...childChunks(node.consequent, '\n'),
    '\n',
    HsOutdent as any //TODO - why?
  ]);

  return createSourceNode(node, parts);
}

export function handleSwitchStatement(node: SwitchStatement, state: TranspileState) {
  const parts: Chunks = [];
  let caseCount = 0;

  // Check total switch statement count
  state.switchStatementCount++;
  if (state.switchStatementCount > 250) {
    addTranspileDiagnostic(DiagnosticMessages.tooManySwitchStatements(), state);
    return undefined;
  }

  const endSwitchTarget = getSourceNodeAtEndOfBlockStatement(node);
  const tmpDiscriminantVarName = node.discriminant['tmpDiscriminantVarName'];
  parts.push(indentNode(node, [tmpDiscriminantVarName, ' = ', chunks(node.discriminant), '\n']));

  const groupedCases: SwitchCase[][] = [];
  let pendingGroup: SwitchCase[] = [];

  for (let i = 0; i < node.cases.length; i++) {
    const switchCase = node.cases[i] as SwitchCase;
    pendingGroup.push(switchCase);

    const hasConsequent = (switchCase.consequent?.length ?? 0) > 0;
    const isDefault = switchCase.test === null;
    const shouldFlush = hasConsequent || isDefault;

    // If this case has a body (or is default), flush the accumulated group
    if (shouldFlush) {
      groupedCases.push(pendingGroup);
      pendingGroup = [];
    }
  }

  // Handle any trailing cases without an explicit body (edge case)
  if (pendingGroup.length > 0) {
    groupedCases.push(pendingGroup);
  }

  const buildGroupedCase = (cases: SwitchCase[]) => {
    const firstCase = cases[0];
    const tests: Node[] = [];
    let hasDefault = false;
    let consequent = [];

    for (let i = cases.length - 1; i >= 0; i--) {
      const c = cases[i];
      if (!consequent.length && (c.consequent?.length ?? 0) > 0) {
        consequent = c.consequent;
      }
    }

    for (const c of cases) {
      if (c.test) {
        tests.push(c.test);
      } else {
        hasDefault = true;
      }
    }

    const condParts: Chunks = [];
    if (hasDefault && tests.length === 0) {
      condParts.push('if true');
    } else if (hasDefault) {
      // default combined with other cases means it always matches
      condParts.push('if true');
    } else if (tests.length > 0) {
      condParts.push('if ', tmpDiscriminantVarName, ' = ', chunks(tests[0]));
      for (let i = 1; i < tests.length; i++) {
        condParts.push(' or ', tmpDiscriminantVarName, ' = ', chunks(tests[i]));
      }
    }

    const caseParts: Chunks = [
      createSourceNode(firstCase, condParts),
      '\n',
      HsIndent as any,
      ...childChunks(consequent, '\n'),
      '\n',
      HsOutdent as any
    ];

    return createSourceNode(firstCase, caseParts);
  };

  for (let i = 0; i < groupedCases.length; i++) {
    const group = groupedCases[i];
    if (caseCount >= 255) {
      // This is still needed - too many cases within a single switch
      addTranspileDiagnostic(DiagnosticMessages.tooManySwitchStatements(), state);
      return undefined;
    }

    if (caseCount > 0) {
      parts.push(indentNode(group[0], 'else'));
      parts.push(HsIndent);
    }
    parts.push(indentNode(group[0], buildGroupedCase(group)));
    parts.push(HsOutdent);
    caseCount++;
  }

  if (caseCount > 0) {
    parts.push(indentNode(endSwitchTarget, 'end if\n'));
  }

  return createSourceNode(node, parts);
}