import { NodePath } from '@babel/traverse';
import { CatchClause, Node, ReturnStatement, TryStatement, VISITOR_KEYS } from '@babel/types';
import { indentNode } from '../lib/SourceIndentationUtil';
import { chunks, createSourceNode, HsIndent, HsOutdent, getTempVariableName } from './BabelUtils';
import { HsSourceNode } from './HsSourceNode';
import { TranspileState } from './TranspileState';

export const FINALLY_RETURN_SENTINEL_KEY = '__hsFinallyReturn';
export const FINALLY_JUMP_SENTINEL_KEY = '__hsFinallyJump';
const ASYNC_STATE_NAME = '__hsAsyncState';

const FUNCTION_BOUNDARY_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ClassMethod',
  'ObjectMethod',
]);

function isFunctionBoundary(node: Node | null | undefined): boolean {
  return !!node && FUNCTION_BOUNDARY_TYPES.has(node.type);
}

/**
 * Returns true when `path` is inside the `try` block or `catch` handler of an
 * enclosing `TryStatement` with a `finalizer` in the same function.
 * Statements inside a `finalizer` are not protected by that same `TryStatement`,
 * though they may still be protected by an outer `TryStatement`.
 */
export function isInsideEnclosingFinallyProtectedRegion(path: NodePath | null | undefined): boolean {
  let cur = path;
  while (cur && cur.parentPath) {
    const parent = cur.parentPath;
    if (isFunctionBoundary(parent.node)) {
      return false;
    }
    if (parent.node.type === 'TryStatement') {
      const tryNode = parent.node as TryStatement;
      if (tryNode.finalizer && (cur.node === tryNode.block || cur.node === tryNode.handler)) {
        return true;
      }
    }
    if (
      parent.node.type === 'ForOfStatement'
      && (parent.node as any).await
      && (parent.node as any).hsFlatten
      && cur.node === (parent.node as any).body
    ) {
      return true;
    }
    cur = parent;
  }
  return false;
}

/**
 * Returns true if `node` contains a `ReturnStatement` belonging to the same
 * enclosing function without crossing nested function boundaries.
 */
export function containsSameFunctionReturn(node: Node | null | undefined): boolean {
  if (!node) {
    return false;
  }
  if (node.type === 'ReturnStatement') {
    return true;
  }
  if (isFunctionBoundary(node)) {
    return false;
  }
  const keys = VISITOR_KEYS[node.type];
  if (!keys) {
    return false;
  }
  for (const key of keys) {
    const child = (node as any)[key];
    if (!child) {
      continue;
    }
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === 'string' && containsSameFunctionReturn(item)) {
          return true;
        }
      }
    } else if (typeof child.type === 'string' && containsSameFunctionReturn(child)) {
      return true;
    }
  }
  return false;
}

export function handleFinallyProtectedReturnStatement(node: ReturnStatement) {
  if (!node.argument) {
    return indentNode(node, `throw { ${FINALLY_RETURN_SENTINEL_KEY}: true, value: invalid }\n`);
  }
  const tmpRetVar = getTempVariableName();
  // Use a location-only clone so transpiledCodeBefore on `node` is emitted once
  // before evaluating the return expression and not duplicated on the throw line.
  const throwNode = {
    type: node.type,
    loc: node.loc,
    start: node.start,
    end: node.end,
  } as unknown as ReturnStatement;
  return indentNode(node, [
    tmpRetVar,
    ' = ',
    chunks(node.argument),
    '\n',
    indentNode(throwNode, `throw { ${FINALLY_RETURN_SENTINEL_KEY}: true, value: ${tmpRetVar} }\n`),
  ]);
}

function buildUnwrapReturnChunks(node: TryStatement, errVar: string, state: TranspileState): any[] {
  const owningFunction = state.nodePath?.findParent((path) => isFunctionBoundary(path.node));
  const fnNode = owningFunction?.node as any;
  if (fnNode?._hsAsyncFastPath) {
    return [indentNode(node, `return hs_async_resolved(${errVar}.value)\n`)];
  }
  if (fnNode?.isAsyncLowered && fnNode?.asyncInfo?.valid) {
    return [
      indentNode(node, `${ASYNC_STATE_NAME}.__hsResult = ${errVar}.value\n`),
      indentNode(node, 'return 0\n'),
    ];
  }
  return [indentNode(node, `return ${errVar}.value\n`)];
}

function containsSameFunctionLoopExit(node: Node | null | undefined): boolean {
  if (!node) {
    return false;
  }
  if (node.type === 'BreakStatement' || node.type === 'ContinueStatement') {
    return true;
  }
  if (isFunctionBoundary(node)) {
    return false;
  }
  const keys = VISITOR_KEYS[node.type];
  if (!keys) {
    return false;
  }
  for (const key of keys) {
    const child = (node as any)[key];
    if (!child) {
      continue;
    }
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item.type === 'string' && containsSameFunctionLoopExit(item)) {
          return true;
        }
      }
    } else if (typeof child.type === 'string' && containsSameFunctionLoopExit(child)) {
      return true;
    }
  }
  return false;
}

function catchNeedsFinallyReturnPassthrough(state: TranspileState): boolean {
  const tryPath = state.nodePath?.parentPath;
  if (!tryPath || tryPath.node.type !== 'TryStatement') {
    return false;
  }
  const tryNode = tryPath.node as TryStatement;
  if (!containsSameFunctionReturn(tryNode.block) && !containsSameFunctionLoopExit(tryNode.block)) {
    return false;
  }
  return Boolean(tryNode.finalizer) || isInsideEnclosingFinallyProtectedRegion(tryPath);
}

export function handleTryStatement(node: TryStatement, state: TranspileState) {
  if ((node as any).hsFlatten) {
    return createSourceNode(node, '');
  }
  if (!node.finalizer) {
    const pieces: any[] = [
      indentNode(node, 'try\n'),
      HsIndent,
      chunks(node.block),
      state.newline,
      HsOutdent,
    ];
    if (node.handler) {
      pieces.push(chunks(node.handler), state.newline);
    }
    pieces.push(indentNode(node, 'end try'), state.newline, '\n');
    return createSourceNode(node, pieces);
  }

  const hasErrVar = getTempVariableName();
  const errVar = getTempVariableName();
  const caughtVar = getTempVariableName();
  const isEnclosedByOuterFinally = isInsideEnclosingFinallyProtectedRegion(state.nodePath);
  const needsReturnUnwrap = !isEnclosedByOuterFinally
    && (containsSameFunctionReturn(node.block) || containsSameFunctionReturn(node.handler));

  const innerPieces: any[] = node.handler
    ? [
        indentNode(node, 'try\n'),
        HsIndent,
        chunks(node.block),
        state.newline,
        HsOutdent,
        chunks(node.handler),
        state.newline,
        indentNode(node, 'end try'),
        state.newline,
      ]
    : [chunks(node.block), state.newline];

  const afterFinallyPieces: any[] = [
    indentNode(node, `if ${hasErrVar} then\n`),
    HsIndent,
  ];
  if (needsReturnUnwrap) {
    afterFinallyPieces.push(
      indentNode(node, `if type(${errVar}) = "roAssociativeArray" and ${errVar}.${FINALLY_RETURN_SENTINEL_KEY} = true then\n`),
      HsIndent,
      ...buildUnwrapReturnChunks(node, errVar, state),
      HsOutdent,
      indentNode(node, 'end if\n'),
    );
  }
  afterFinallyPieces.push(
    indentNode(node, `throw ${errVar}\n`),
    HsOutdent,
    indentNode(node, 'end if\n'),
  );

  const pieces: any[] = [
    `${hasErrVar} = false\n`,
    indentNode(node, `${errVar} = invalid\n`),
    indentNode(node, 'try\n'),
    HsIndent,
    ...innerPieces,
    HsOutdent,
    indentNode(node, `catch ${caughtVar}\n`),
    HsIndent,
    indentNode(node, `${hasErrVar} = true\n`),
    indentNode(node, `${errVar} = ${caughtVar}\n`),
    HsOutdent,
    indentNode(node, 'end try\n'),
    chunks(node.finalizer),
    state.newline,
    ...afterFinallyPieces,
  ];

  return indentNode(node, pieces);
}

function extractChunkText(chunk: any): string {
  if (typeof chunk === 'string') {
    return chunk;
  }
  if (chunk instanceof HsSourceNode) {
    return chunk.getText();
  }
  if (Array.isArray(chunk)) {
    return chunk.map(extractChunkText).join('');
  }
  return '';
}

function buildCatchPassthroughChunks(node: CatchClause, paramChunk: any, state: TranspileState): any[] {
  if (!catchNeedsFinallyReturnPassthrough(state)) {
    return [];
  }
  const paramName = extractChunkText(paramChunk).trim();
  if (!paramName) {
    return [];
  }
  return [
    indentNode(node, `if type(${paramName}) = "roAssociativeArray" and (${paramName}.${FINALLY_RETURN_SENTINEL_KEY} = true or ${paramName}.${FINALLY_JUMP_SENTINEL_KEY} = true) then\n`),
    HsIndent,
    indentNode(node, `throw ${paramName}\n`),
    HsOutdent,
    indentNode(node, 'end if\n'),
  ];
}

export function handleCatchStatement(node: CatchClause, state: TranspileState) {
  const paramChunk = chunks(node.param);
  return createSourceNode(node, [
    indentNode(node, 'catch '),
    paramChunk,
    state.newline,
    HsIndent,
    ...buildCatchPassthroughChunks(node, paramChunk, state),
    chunks(node.body),
    HsOutdent,
    '\n',
  ]);
}

export function handleCatchClause(node: CatchClause, state: TranspileState) {
  const paramChunk = node.param ? chunks(node.param) : getTempVariableName();
  return createSourceNode(node, [
    indentNode(node, 'catch '),
    paramChunk,
    state.newline,
    HsIndent,
    ...buildCatchPassthroughChunks(node, paramChunk, state),
    chunks(node.body),
    HsOutdent,
    '\n',
  ]);
}
