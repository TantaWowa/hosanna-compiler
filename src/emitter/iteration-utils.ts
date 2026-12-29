import {
  isArrayPattern, isBlockStatement, isCallExpression, isMemberExpression, isObjectPattern, isVariableDeclaration,
  type ArrayPattern, type BreakStatement, type ContinueStatement, type DoWhileStatement, type ForInStatement,
  type ForOfStatement, type ForStatement, type Identifier, type Node, type NodePath, type ObjectPattern,
  type VariableDeclaration, type VariableDeclarator, type WhileStatement,
} from '../ir/index.js';

import { indentNode } from '../lib/SourceIndentationUtil';
import { classifyForInRhs, getCachedType, getIteratorTypeForNode, getNullSafeTrueValueChunks } from '../TypeUtils';
import { chunks, createSourceNode, getSourceNodeAtEndOfBlockStatement, getTempVariableName, HsIndent, HsOutdent } from './EmitUtils';
import { HsSourceNode } from './HsSourceNode';
import { FINALLY_JUMP_SENTINEL_KEY } from './TryCatch-utilts';
import { TranspileState } from './TranspileState';
import { EmissionNode, IteratorType } from '../interfaces';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { DiagnosticMessages } from '../DiagnosticMessages';
import ts from 'typescript';
import { getAllEnums } from './enumMap';
import { getEmittedLocalNameForNode } from './LocalIdentifierBindings';
import { getChunksText } from './brs-utils';

export enum LoopType {
  For,
  While,
  Other
}

function isArrayEntriesCall(node: EmissionNode, state: TranspileState): boolean {
  if (!isCallExpression(node) || !isMemberExpression(node.callee) || node.callee.computed) {
    return false;
  }
  if (node.callee.property.type !== 'Identifier' || node.callee.property.name !== 'entries') {
    return false;
  }
  return getIteratorTypeForNode(state, true, node.callee.object as EmissionNode) === IteratorType.Array;
}

function iterableToArray(node: EmissionNode, state: TranspileState) {
  if (isCallExpression(node) && isMemberExpression(node.callee) && !node.callee.computed &&
      state.privateMapIteration.canSnapshot(node.tsNode, state.file.typeChecker)) {
    return [chunks(node.callee.object), '.valuesArray()'];
  }
  return ['hs_iterable_toArray(', chunks(node), ')'];
}

function getEnumName(node: any, state: TranspileState): string | undefined {

  // Check if this is an identifier that matches an enum name
  if (node.type === 'Identifier') {
    const enumName = node.name;
    const allEnums = getAllEnums();
    if (allEnums[enumName]) {
      return enumName;
    }
  }

  // Fallback to type checking
  try {
    const type = getCachedType(state.file.typeChecker, node);
    if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
      return type.symbol.name;
    }
  } catch {
    // If type checking fails, fall back to undefined
  }
  return undefined;
}

export function onEnterForInStatement(node: ForInStatement, state: TranspileState) {
  const leftDeclarator = (node.left as any)?.declarations[0] as VariableDeclarator;
  if (leftDeclarator) {

    leftDeclarator.id['isLoopIndexDeclaration'] = true;
    leftDeclarator['isLoopIndexDeclaration'] = true;
    if ((leftDeclarator.id as any)?.name) {
      const binding = state.nodePath.scope.getBinding((leftDeclarator.id as any).name);
      if (binding) {
        binding.path['isLoopIndex'] = true;
        binding['isLoopIndex'] = true;
        binding['loopNode'] = node;

        //might not need to loop the binding - to save time
        const allRefs = binding.referencePaths;
        for (const ref of allRefs) {
          const refNode = ref.node;
          if (refNode.type === 'Identifier') {
            refNode['isLoopIndex'] = true;
          }
        }
      }
    }
  }
}


export function onEnterForStatement(node: ForStatement, state: TranspileState) {
  const init = node.init;
  //this wont' catch any other types of initializers
  if (init && init.type === 'VariableDeclaration') {
    for (const declarator of init.declarations)
      if (declarator && declarator.id?.type === 'Identifier') {
        // ✅ Mark the declaration and its ID
        declarator.id['isLoopIndexDeclaration'] = true;
        declarator['isLoopIndexDeclaration'] = true;

        if (declarator.id.name) {
          const binding = state.nodePath.scope.getBinding(declarator.id.name);
          if (binding) {
            // ✅ Mark the binding path and the binding itself
            binding.path['isLoopIndex'] = true;
            binding['isLoopIndex'] = true;
            binding['loopNode'] = node;

            // ✅ Mark all reference paths
            const allRefs = binding.referencePaths;
            for (const ref of allRefs) {
              const refNode = ref.node;
              if (refNode.type === 'Identifier') {
                refNode['isLoopIndex'] = true;
              }
            }
          }
        }
      }
  }
}

export function onEnterForOfStatement(node: ForOfStatement, state: TranspileState) {
  const leftDeclarator = (node.left as any)?.declarations[0] as VariableDeclarator;
  if (leftDeclarator) {

    leftDeclarator.id['isLoopIndexDeclaration'] = true;
    leftDeclarator['isLoopIndexDeclaration'] = true;
    if ((leftDeclarator.id as any)?.name) {
      const binding = state.nodePath.scope.getBinding((leftDeclarator.id as any).name);
      if (binding) {
        binding.path['isLoopIndex'] = true;
        binding['isLoopIndex'] = true;
        binding['loopNode'] = node;

        //might not need to loop the binding - to save time
        const allRefs = binding.referencePaths;
        for (const ref of allRefs) {
          const refNode = ref.node;
          if (refNode.type === 'Identifier') {
            refNode['isLoopIndex'] = true;
          }
        }
      }
    }
  }
}


export function handleDoWhileStatement(node: DoWhileStatement, state: TranspileState) {
  if ((node as any).hsFlatten) {
    return createSourceNode(node, '');
  }
  node['transpiledLoopType'] = 'while';
  const testChunks = getNullSafeTrueValueChunks(node.test as any, state);
  updateBreakStatements(node, LoopType.While);
  updateContinueStatements(node, LoopType.While, '');
  const endWhileTarget = getSourceNodeAtEndOfBlockStatement(node.body);

  // For single-statement bodies (not BlockStatement), we need to explicitly indent
  const bodyChunks = isBlockStatement(node.body)
    ? chunks(node.body)
    : indentNode(node.body, chunks(node.body));

  return createSourceNode(node, [
    indentNode(node, 'while true\n'),
    HsIndent,
    bodyChunks,
    state.newline,
    createSourceNode(node, [
      'if not (',
      ...testChunks,
      ') then\n',
      'exit while\n',
      'end if\n',
    ]),
    HsOutdent,
    indentNode(endWhileTarget, 'end while\n')
  ]);
}

export function handleWhileStatement(node: WhileStatement, state: TranspileState) {
  if ((node as any).hsFlatten) {
    return createSourceNode(node, '');
  }
  updateBreakStatements(node, LoopType.While);
  updateContinueStatements(node, LoopType.While, '');
  const testChunks = getNullSafeTrueValueChunks(node.test as any, state);

  // For single-statement bodies (not BlockStatement), we need to explicitly indent
  const bodyChunks = isBlockStatement(node.body)
    ? chunks(node.body)
    : indentNode(node.body, chunks(node.body));

  //if this is a do while loop
  return createSourceNode(node, [
    indentNode(node, `while `),
    HsIndent,
    ...testChunks,
    state.newline,
    bodyChunks,
    state.newline,
    HsOutdent,
    indentNode(node, 'end while'),
    '\n'
  ]);
}

// Above 2^24, a Roku Float can round count - 1 back up to count.
const MAX_EXACT_FLOAT_INTEGER = 2 ** 24;
const MIN_BATCH_SIZE = 4;
const MAX_DUPLICATED_BODY_LENGTH = 256;

// Roku saves the inclusive end once and owns the increment. A live test such
// as i < items.length, a captured counter or another write must stay a while.
function planCountedLoop(node: ForStatement, state: TranspileState) {
  const { init, test, update } = node;
  if (!isVariableDeclaration(init, { kind: 'let' }) || init.declarations.length !== 1 ||
      test?.type !== 'BinaryExpression' || test.operator !== '<' ||
      update?.type !== 'UpdateExpression' || update.operator !== '++') return;

  const { id, init: start } = init.declarations[0];
  if (id.type !== 'Identifier' || start?.type !== 'NumericLiteral' || start.value !== 0 ||
      test.left.type !== 'Identifier' || test.left.name !== id.name ||
      update.argument.type !== 'Identifier' || update.argument.name !== id.name) return;

  const scope = state.nodePath.scope;
  const owner = scope.getFunctionParent();
  const index = scope.getBinding(id.name);
  if (!owner?.path.isFunction() || owner.path.node.async || index?.identifier !== id ||
      index.constantViolations.length !== 1 || index.constantViolations[0].node !== update ||
      index.referencePaths.some(ref => ref.scope.getFunctionParent() !== owner)) return;

  const counter = createSourceNode(id, [getEmittedLocalNameForNode(id, state)]);
  const bound = test.right;
  const limit = bound.type === 'Identifier' ? scope.getBinding(bound.name) : undefined;
  const local = limit?.kind === 'const' && limit.constant && limit.scope.getFunctionParent() === owner &&
    limit.path.isVariableDeclarator() && limit.path.node.id === limit.identifier ? limit.path.node.init : undefined;
  const value = local ?? bound;
  if (value.type === 'NumericLiteral' && Number.isInteger(value.value) && value.value >= 0 && value.value <= MAX_EXACT_FLOAT_INTEGER) {
    return { counter, end: createSourceNode(bound, [String(value.value - 1)]) };
  }

  if (bound.type !== 'Identifier' || !local ||
      getChunksText(chunks(bound)) !== getEmittedLocalNameForNode(bound, state)) return;
  const end = [chunks(bound), ' - 1'];
  // Reuse the length emitter's proof for a saved count. An optional read or
  // an array count can return invalid, and a live .length must be reread.
  if ((local as EmissionNode).isNativeStringLength) return { counter, end };

  // A runtime check costs more than it saves on tiny loops. Consider only
  // local batch counts with a stride of at least four, the measured crossover.
  // A large batch makes the check worthwhile even though the product can be fractional.
  if (local.type !== 'BinaryExpression' || local.operator !== '*' ||
      ![local.left, local.right].some(n => n.type === 'NumericLiteral' && Number.isInteger(n.value) && n.value >= MIN_BATCH_SIZE)) return;

  // Keep the fallback small and free of break/continue rewrites.
  const statements = isBlockStatement(node.body) ? node.body.body : [node.body];
  if (!statements.every(stmt => stmt.type === 'ExpressionStatement' ||
    (stmt.type === 'IfStatement' && !stmt.alternate && stmt.consequent.type === 'ExpressionStatement')) ||
    getChunksText(chunks(node.body)).length > MAX_DUPLICATED_BODY_LENGTH) return;

  return { counter, end, batchCount: chunks(bound) };
}

export function handleForStatement(node: ForStatement, state: TranspileState) {
  if ((node as any).hsFlatten) {
    return createSourceNode(node, '');
  }
  const init = chunks(node.init);
  const test = node.test ? getNullSafeTrueValueChunks(node.test as any, state) : ['true'];

  const update = chunks(node.update);
  // For single-statement bodies (not BlockStatement), we need to explicitly indent
  const bodyChunks = isBlockStatement(node.body)
    ? chunks(node.body)
    : indentNode(node.body, chunks(node.body));

  const counted = planCountedLoop(node, state);
  let nativeLoop: HsSourceNode;
  if (counted) {
    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    nativeLoop = createSourceNode(node, [
      'for ', counted.counter, ' = 0 to ', counted.end,
      state.newline,
      HsIndent,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(getSourceNodeAtEndOfBlockStatement(node.body), 'end for'),
      state.newline,
    ]);
    if (!counted.batchCount) return nativeLoop;
  }

  updateBreakStatements(node, LoopType.While);
  updateContinueStatements(node, LoopType.While, update);
  const whileLoop = [
    indentNode(node, `while `),
    test,
    state.newline,
    HsIndent,
    bodyChunks,
    state.newline,
    node.update ? indentNode(node.update, update) : '',
    state.newline,
    HsOutdent,
    indentNode(node, 'end while'),
    '\n'
  ];

  if (counted?.batchCount) {
    // A positive fractional count can leave one iteration after the inclusive
    // FOR. Resume from its final counter. Outside the exact range start the
    // original loop at zero, without converting or rounding the bound.
    return createSourceNode(node, [
      'if 0 < ', counted.batchCount, state.newline, HsIndent,
      indentNode(node.test, ['if ', counted.batchCount, ' <= ', String(MAX_EXACT_FLOAT_INTEGER)]), state.newline,
      HsIndent, indentNode(node.init, nativeLoop), HsOutdent,
      indentNode(node.test, 'else'), state.newline,
      HsIndent, indentNode(node.init, init), HsOutdent,
      indentNode(node.test, 'end if'), state.newline,
      ...whileLoop,
      HsOutdent, indentNode(node, 'end if'), state.newline,
    ]);
  }
  return createSourceNode(node, [
    init,
    // A VariableDeclaration init ends with its own newline, but an expression
    // init (e.g. `for (j = 0; ...)`) does not — without one, the init and the
    // `while` keyword land on the same line and fail to parse
    node.init && !isVariableDeclaration(node.init) ? state.newline : '',
    ...whileLoop
  ]);
}

export function handleForInStatement(node: ForInStatement, state: TranspileState) {
  const left = node.left as VariableDeclaration;
  const leftDeclarator = left.declarations[0] as VariableDeclarator;
  const leftIdentifier = leftDeclarator.id as Identifier;
  const right = node.right;

  // For single-statement bodies (not BlockStatement), we need to explicitly indent
  const bodyChunks = isBlockStatement(node.body)
    ? chunks(node.body)
    : indentNode(node.body, chunks(node.body));

  // Check if iterating over an enum
  const enumName = getEnumName(right, state);
  if (enumName) {
    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    const endForTarget = getSourceNodeAtEndOfBlockStatement(node.body);

    return indentNode(node, [
      `for each ${getEmittedLocalNameForNode(leftIdentifier, state)} in hs_getEnumKeys("${enumName}")`,
      state.newline,
      HsIndent,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(endForTarget, 'end for'),
      '\n'
    ]);
  }

  let iteratorType = getIteratorTypeForNode(state, true, right as EmissionNode);
  const rightTs = (right as EmissionNode).tsNode;
  if (iteratorType === IteratorType.Array && rightTs) {
    const nt = getCachedType(state.file.typeChecker, rightTs as ts.Node);
    if (nt && (nt.flags & ts.TypeFlags.Any) !== 0) {
      // `any` is array-like to TypeScript, but JS for-in enumerates keys on objects — use hs_for_in_rhs path.
      iteratorType = IteratorType.None;
    }
    if (nt && (nt.flags & ts.TypeFlags.Unknown) !== 0) {
      iteratorType = IteratorType.None;
    }
  }
  const endForTarget = getSourceNodeAtEndOfBlockStatement(node.body);

  if (iteratorType === IteratorType.Array) {
    // Transpile for-in on an array to a for loop with index
    addTranspileDiagnostic(DiagnosticMessages.forInOnArray(), state);
    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    const indexName = getTempVariableName();
    // This index is generated by the numeric loop, never supplied by the caller.
    const formatIndex = state.nodePath.getFunctionParent()?.getData('unsafeStringConversion') ? 'hs_toString' : 'hs_numberToString';

    return createSourceNode(node, [
      indentNode(node, `for ${indexName} = 0 to hs_loop_length(`),
      chunks(right),
      ') - 1',
      HsIndent,
      state.newline,
      indentNode(leftIdentifier, [chunks(leftIdentifier), ` = ${formatIndex}(${indexName})`]),
      state.newline,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(endForTarget, 'end for'),
      '\n'
    ]);
  } else {
    // `hs_for_in_rhs` returns plain roAssociativeArray unchanged (live iteration),
    // roSGNode -> getFields() AA, strings -> index list, invalid/other -> {}.
    const rhsClass = classifyForInRhs(state, right as EmissionNode, iteratorType);
    if (rhsClass === 'sgnode') {
      addTranspileDiagnostic(DiagnosticMessages.forInOverSceneGraphNode(), state, false, (right as EmissionNode).tsNode);
    } else if (rhsClass === 'unsupported') {
      addTranspileDiagnostic(DiagnosticMessages.forInRhsUnsupportedType(), state, false, (right as EmissionNode).tsNode);
    }
    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    return indentNode(node, [
      `for each ${getEmittedLocalNameForNode(leftIdentifier, state)} in hs_for_in_rhs(`,
      chunks(right),
      ')',
      state.newline,
      HsIndent,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(endForTarget, 'end for'),
      '\n'
    ]);
  }
}

export function handleForOfStatement(node: ForOfStatement, state: TranspileState) {
  const right = node.right as EmissionNode;
  if ((node as any).hsFlatten) {
    if (!node.await) {
      const iteratorType = getIteratorTypeForNode(state, true, right);
      if (iteratorType === IteratorType.None) {
        addTranspileDiagnostic(DiagnosticMessages.forOfOnNonArray(), state, false);
      }
    }
    return createSourceNode(node, '');
  }
  if (node.await) {
    return createSourceNode(node, '');
  }

  const left = node.left as VariableDeclaration;
  const leftDeclarator = left.declarations[0] as VariableDeclarator;
  const leftIdentifier = leftDeclarator.id as Identifier;

  // For single-statement bodies (not BlockStatement), we need to explicitly indent
  const bodyChunks = isBlockStatement(node.body)
    ? chunks(node.body)
    : indentNode(node.body, chunks(node.body));

  const endForTarget = getSourceNodeAtEndOfBlockStatement(node.body);
  const iteratorType = getIteratorTypeForNode(state, true, right);
  const iterableChunks = iteratorType === IteratorType.OtherIterable
    ? iterableToArray(right, state)
    : chunks(right);
  const usesSyntheticArrayEntryPairs = iteratorType === IteratorType.OtherIterable && isArrayEntriesCall(right, state);
  // console.info('>>> FOR OF DETECTED - TYPE: ' + iteratorType);

  if (iteratorType === IteratorType.Array || iteratorType === IteratorType.OtherIterable) {
    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    if (isArrayPattern(leftIdentifier)) {
      //if we are an array call, jus tpull out the items by index
      if (iteratorType === IteratorType.Array || !usesSyntheticArrayEntryPairs) {

        const tmpVarName = getTempVariableName();
        const identifierInitializerChunks = (leftIdentifier as ArrayPattern).elements.map((element, index) => [chunks(element), ` = ${tmpVarName}[${index}]`, state.newline]);
        //get chunks for pulling out the elements of the tmpVarName
        return indentNode(node, [
          `for each ${tmpVarName} in `,
          iterableChunks,
          state.newline,
          identifierInitializerChunks,
          HsIndent,
          bodyChunks,
          state.newline,
          HsOutdent,
          indentNode(endForTarget, 'end for'),
          '\n'
        ]);
      } else {
        // Setup temporary index and value variables
        const tmpIndexVarName = getTempVariableName();
        const tmpValueVarName = getTempVariableName();

        // Get destructured elements (index, value, and any extra variables)
        const variableNodes = (leftIdentifier as ArrayPattern).elements.map((el, i) =>
          el
            ? indentNode(leftIdentifier, [
              chunks(el),
              ` = ${i === 0 ? tmpIndexVarName : i === 1 ? tmpValueVarName : 'invalid'}`,
              '\n'
            ])
            : ''
        );

        return createSourceNode(node, [
          indentNode(node, `${tmpIndexVarName} = 0`), // Initialize index
          state.newline,
          indentNode(node, `for each ${tmpValueVarName} in `),
          iterableChunks, // Iterate over array entries
          state.newline,

          // Assign destructured elements (index, value, and extra variables)
          ...variableNodes,
          state.newline,

          HsIndent,
          bodyChunks, // Process loop body
          state.newline,

          indentNode(node, `${tmpIndexVarName}++`), // Increment index
          state.newline,

          HsOutdent,
          indentNode(node, 'end for'),
          '\n'
        ]);
      }
    } else if (isObjectPattern(leftIdentifier)) {
      const tmpVarName = getTempVariableName();
      const identifierInitializerChunks = (leftIdentifier as ObjectPattern).properties.map((property) => {
        const key = (property as any).key as Identifier;
        const value = (property as any).value as Identifier;
        return [chunks(value), ` = ${tmpVarName}.${key.name}`, state.newline];
      });
      return indentNode(node, [
        `for each ${tmpVarName} in `,
        iterableChunks,
        state.newline,
        identifierInitializerChunks,
        HsIndent,
        bodyChunks,
        state.newline,
        HsOutdent,
        indentNode(endForTarget, 'end for'),
        '\n'
      ]);
    } else {
      // Transpile for-of on an array to a for each loop
      return indentNode(node, [
        `for each ${getEmittedLocalNameForNode(leftIdentifier, state)} in `,
        iterableChunks,
        state.newline,
        HsIndent,
        bodyChunks,
        state.newline,
        HsOutdent,
        indentNode(endForTarget, 'end for'),
        '\n'
      ]);
    }
  } else if (iteratorType === IteratorType.Map) {
    // console.debug('Transpiling for-of on a Map');
    //in this case we need to add .items() to the map call AND assign the key and value to the
    //left side, which may include = and destructuring assignment

    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');
    const mapInitializeVariableChunks = [];

    let keyName = '';

    if (isArrayPattern(leftDeclarator.id)) {
      keyName = getTempVariableName();
      const [keyIdentifier, valueIdentifier] = (leftDeclarator.id as ArrayPattern).elements;

      if (keyIdentifier) {
        mapInitializeVariableChunks.push(...chunks(keyIdentifier));
        mapInitializeVariableChunks.push(` = ${keyName}.key`);
        mapInitializeVariableChunks.push(state.newline);
      }

      if (valueIdentifier) {
        mapInitializeVariableChunks.push(...chunks(valueIdentifier));
        mapInitializeVariableChunks.push(` = ${keyName}.value`);
        mapInitializeVariableChunks.push(state.newline);
      }
    } else {
      const leftIdentifier = leftDeclarator.id as Identifier;
      keyName = getEmittedLocalNameForNode(leftIdentifier, state);
    }

    return indentNode(node, [
      `for each ${keyName} in `,
      chunks(right),
      '.items?()',
      state.newline,
      HsIndent,
      ...mapInitializeVariableChunks,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(endForTarget, 'end for'),
      state.newline,
    ]);
  } else if (iteratorType === IteratorType.Set) {
    // console.debug('Transpiling for-of on a Set');
    //in this case, we have to add .values() to the set expression before iterating on it.

    updateBreakStatements(node, LoopType.For);
    updateContinueStatements(node, LoopType.For, '');

    return indentNode(node, [
      `for each ${getEmittedLocalNameForNode(leftIdentifier, state)} in `,
      chunks(right),
      '?.valuesArray?()',
      state.newline,
      HsIndent,
      bodyChunks,
      state.newline,
      HsOutdent,
      indentNode(endForTarget, 'end for'),
      state.newline,
    ]);
  } else {
    addTranspileDiagnostic(DiagnosticMessages.forOfOnNonArray(), state, false);
  }
}

export function updateBreakStatements(node: Node, loopType: LoopType) {
  for (const sourceNode of node['breakStatements'] ?? []) {
    //FIXME - this is actually really hard to fix indentation for!
    sourceNode.chunks = [loopType === LoopType.For ? 'exit for' : 'exit while'];
  }
}

export function updateContinueStatements(node: Node, loopType: LoopType, incrementorChunks: any) {
  for (const sourceNode of node['continueStatements'] ?? []) {
    sourceNode.chunks = ['\n', indentNode(node, [incrementorChunks ? [incrementorChunks, '\n'] : '', indentNode(node, [loopType === LoopType.For ? 'continue for' : 'continue while'])])];
  }
}

export function isNodeLoopStatement(node: Node) {
  return node.type === 'ForStatement' || node.type === 'WhileStatement' || node.type === 'DoWhileStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement';
}

function findOutermostFinallyBetween(startPath: NodePath, ancestorPath: NodePath): NodePath | undefined {
  let cur = startPath;
  let outermost: NodePath | undefined;
  while (cur && cur !== ancestorPath && cur.parentPath) {
    const parent = cur.parentPath;
    if (parent.node.type === 'TryStatement') {
      const tryNode = parent.node as any;
      if (tryNode.finalizer && (cur.node === tryNode.block || cur.node === tryNode.handler)) {
        outermost = parent;
      }
    }
    if (
      parent.node.type === 'ForOfStatement'
      && (parent.node as any).await
      && (parent.node as any).hsFlatten
      && cur.node === (parent.node as any).body
    ) {
      outermost = parent;
    }
    cur = parent;
  }
  return outermost;
}

function emitLoopExit(node: BreakStatement | ContinueStatement, state: TranspileState, loop: NodePath, jump: HsSourceNode) {
  const target = findOutermostFinallyBetween(state.nodePath, loop);
  if (!target) return indentNode(node, jump);
  if ((loop.node as any).hsFlatten) {
    (jump as any)._hsOutermostFinally = target.node;
    return indentNode(node, jump);
  }

  // The loop emitter fills in the actual jump (including any increment).
  // Run it only after the last finally crossed on the way to this loop.
  const action = node.type === 'BreakStatement' ? 'break' : 'continue';
  const exits: Map<string, HsSourceNode> = target.getData('finallyLoopExits', new Map());
  exits.set(action, jump);
  return indentNode(node, `throw { ${FINALLY_JUMP_SENTINEL_KEY}: true, action: "${action}" }`);
}

export function handleContinueStatement(node: ContinueStatement, state: TranspileState) {
  // Find the closest ancestor that is a loop statement
  const loopPath = state.nodePath.findParent(parentPath => isNodeLoopStatement(parentPath.node as any));

  if (loopPath) {
    const ancestorNode = loopPath.node;
    let continueStatements = ancestorNode['continueStatements'];
    if (!continueStatements) {
      continueStatements = [];
      ancestorNode['continueStatements'] = continueStatements;
    }
    // Code is provided later, based on the loop type
    const continueNode = createSourceNode(node, '');
    continueStatements.push(continueNode);
    return emitLoopExit(node, state, loopPath, continueNode);
  }

  return createSourceNode(node, '');
}
export function handleBreakStatement(node: BreakStatement, state: TranspileState) {
  // Walk up the AST to determine what this break is breaking out of
  const controlAncestor = state.nodePath.findParent(parentPath => {
    return parentPath.isLoop() || parentPath.node.type === 'SwitchStatement';
  });

  if (!controlAncestor) {
    // No enclosing loop or switch — might be invalid or top-level
    return createSourceNode(node, '');
  }

  if (controlAncestor.node.type === 'SwitchStatement') {
    // Break inside switch — emit nothing
    return createSourceNode(node, []);
  }

  // Otherwise, it breaks out of a loop — emit exit statement
  const loopPath = controlAncestor;
  const ancestorNode = loopPath.node;
  let breakStatements = ancestorNode['breakStatements'];
  if (!breakStatements) {
    breakStatements = [];
    ancestorNode['breakStatements'] = breakStatements;
  }

  const breakNode = createSourceNode(node, '');
  breakStatements.push(breakNode);
  return emitLoopExit(node, state, loopPath, breakNode);
}
