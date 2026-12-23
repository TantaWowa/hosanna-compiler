/* eslint-disable unused-imports/no-unused-vars */
import * as path from 'path';
import { getLiveClosureBinding } from './LiveClosureBindings.js';
import { isLocalIdentifierPosition, resolveLocalIdentifierName } from './LocalIdentifierBindings.js';
import {
  Comment, Identifier, isArrayExpression, isArrowFunctionExpression, isCallExpression, isFunction, isFunctionExpression, isNewExpression, isProgram, MemberExpression,
  SwitchCase, Node, ArrayPattern, ClassProperty, ObjectPattern, VariableDeclarator,
  isAssignmentExpression,
  isVariableDeclarator,
  LogicalExpression,
  FunctionDeclaration,
  isOptionalCallExpression,
  ClassMethod,
  isDoWhileStatement,
  isLogicalExpression,
  isBooleanLiteral,
  isObjectExpression,
  isObjectPattern,
  isObjectProperty,
  isOptionalMemberExpression,
  isNumericLiteral,
  isStringLiteral,
  isTSAsExpression,
  isTSInterfaceDeclaration,
  isTSNonNullExpression,
  isTSPropertySignature,
  isTSTypeAnnotation,
  isTSTypeReference,
  isUnaryExpression,
  OptionalMemberExpression,
  isConditionalExpression,
  isIfStatement,
  isWhileStatement,
  CallExpression,
  Expression,
  OptionalCallExpression
} from '@babel/types'
import { Binding, NodePath, Scope } from '@babel/traverse';
import { HsSourceNode } from './HsSourceNode.js';
import ts from 'typescript';
import { HsFile } from '../HsFile.js';
import { HSBabelNode, HsTSNode, LogicalExpressionNodeType } from '../interfaces.js';
import { TranspileState } from './TranspileState.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { getCachedType, getCachedTypeOfSymbolAtLocation } from '../TypeUtils.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { ClassManager } from './ClassManager.js';
import { getBooleanRenderedChunks } from './node-rendering-utils.js';
import { resolveInlineLiteral } from './module-const-inline.js';

export const HsIndent = Symbol('HsIndent');
export const HsOutdent = Symbol('HsOutdent');

export type Chunks = Array<(string | HsSourceNode | typeof HsIndent | typeof HsOutdent)> | HsSourceNode | string | typeof HsIndent | typeof HsOutdent;

export function createSourceNode(node: Node, chunks?: Chunks) {
  const sourceChunks = [];
  if ((node as any).transpiledCodeBefore) {
    sourceChunks.push(...(node as any).transpiledCodeBefore);
  }
  if (chunks) {
    //check for any nulls/undefined
    reportEmptyChunks(chunks, node);
    sourceChunks.push(chunks);
  }
  return new HsSourceNode(node.loc.start.line, node.loc.start.column, node.loc['filename'], sourceChunks);
}

export function getSourceNodeWithComments(node: Node, sourceNode: HsSourceNode) {
  const commentFilter = (comment) => {
    if (comment['visited']) {
      return false;
    }
    comment['visited'] = true;
    return true;
  }


  const commentProcessor = (comment: Comment) => {
    //TODO comments are in wrong place
    return createSourceNode(comment as any, `' ${comment.value.replace(/\n|\\n/g, `\n'`)}\n`);
  }

  const sourceNodes = [];
  if (node.leadingComments) {
    sourceNodes.push(...node.leadingComments.filter(commentFilter).map(commentProcessor));
    node.leadingComments = [];
  }
  sourceNodes.push(sourceNode);

  if (node.innerComments) {
    sourceNodes.push(...node.innerComments.filter(commentFilter).map(commentProcessor));
    node.innerComments = [];
  }
  if (node.trailingComments) {
    sourceNodes.push(...node.trailingComments.filter(commentFilter).map(commentProcessor));
    node.trailingComments = [];
  }
  return sourceNodes;

}

export function collectUsedVariables(path: NodePath) {
  const variables = new Set<string>();

  path.traverse({
    Identifier(innerPath) {
      const binding = innerPath.scope.getBinding(innerPath.node.name);
      if (binding && (binding.kind === 'const' || binding.kind === 'let' || binding.kind === 'var')) {
        variables.add(innerPath.node.name);
      }
    }
  });

  return Array.from(variables);
}

export function joinSourceNodes(nodes: any[], separator: string = ', ') {
  //given an array of source nodes, inserts a ',' between each one
  const result = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) {
      result.push(nodes[i]);
      if (separator && i < nodes.length - 1) {
        result.push(separator);
      }
    } else {
      // console.info('skipping empty node');
    }
  }
  return result;
}

export function joinSourceNodesWithBooleanRender(
  nodes: any[],
  separator: string = ', '
): any[] {
  const result: any[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node) {
      // Check for custom_boolean_renderMode
      if (node['custom_boolean_renderMode']) {
        const renderMode = node['custom_boolean_renderMode'] as LogicalExpressionNodeType;
        result.push(getBooleanRenderedChunks(node, renderMode));
      } else {
        result.push([chunks(node)]);
      }
      // Add separator if not the last node
      if (separator && i < nodes.length - 1) {
        result.push(separator);
      }
    }
  }
  return result;
}

export function addIndentationToStatements(nodes: any[], allowStringChunkIndentation = false) {
  // given an array of source nodes, inserts a ',' between each one
  for (let i = 0; i < nodes.length; i++) {
    addIndentationToStatement(nodes[i], allowStringChunkIndentation);
  }
  return nodes;
}

export function addIndentationToStatement(node: any, allowStringChunkIndentation = false) {
  // given an array of source nodes, inserts a ',' between each one

  const sourceNode = node.bs?.sourceNode;
  if (sourceNode) {

    if (Array.isArray(sourceNode)) {
      for (let j = 0; j < sourceNode.length; j++) {
        const innerSourceNode = sourceNode[j];
        if (innerSourceNode && !innerSourceNode['isIndentedNode']) {
          if (Array.isArray(innerSourceNode.chunks) && innerSourceNode.chunks.length > 0) {
            innerSourceNode['isIndentedNode'] = true;
            if (!allowStringChunkIndentation || Array.isArray(innerSourceNode.chunks[0])) {
              innerSourceNode.chunks[0].unshift('\\INDENT\\');
            } else {
              // comment source-nodes (includeComments: true) carry a plain
              // string as chunks[0]; correctIndentation mutates chunks[0][0]
              // in place, so the placeholder must sit in a mutable array
              innerSourceNode.chunks.unshift(['\\INDENT\\']);
            }
          }
        }
      }
    } else if (!sourceNode['isIndentedNode']) {
      sourceNode['isIndentedNode'] = true;
      if (!allowStringChunkIndentation || Array.isArray(sourceNode.chunks?.[0])) {
        sourceNode.chunks[0].unshift('\\INDENT\\');
      } else if (Array.isArray(sourceNode.chunks)) {
        sourceNode.chunks.unshift(['\\INDENT\\']);
      }
      node.bs.sourceNode = indentNode(sourceNode, sourceNode.chunks);
    }
  }
  return node;
}


export function chunks(node: any) {
  return node?.bs?.sourceNode ?? '';
}

export function escapeString(str: string) {
  return str
    .replace(/"/g, '""')  // Escape double quotes
    .replace(/\r\n/g, '" + chr(13) + chr(10) + "')  // Escape carriage return + newline (must come before individual \r and \n)
    .replace(/\r/g, '" + chr(13) + "')  // Escape carriage return
    .replace(/\n|\\n/g, '" + chr(10) + "');  // Escape newlines
};

export function formatCaseTest(discriminant: Node, switchCase: SwitchCase) {
  return createSourceNode(switchCase, ['if ', discriminant['tmpDiscriminantVarName'], ' = ', chunks(switchCase.test)]);
};

export function isMemberExpression(node: any): node is MemberExpression {
  return node && node.type === 'MemberExpression';
}

export function isIdentifier(node: any): node is Identifier {
  return node && node.type === 'Identifier';
}


export function getFullNameFromMemberExpression(node: MemberExpression): string {
  const parts = [];
  let current: MemberExpression | Identifier | null = node;

  while (isMemberExpression(current)) {
    parts.unshift((current.property as Identifier).name);
    current = current.object as MemberExpression | Identifier;
  }

  if (isIdentifier(current)) {
    parts.unshift(current.name);
  }

  return parts.join('.');
}

export function childChunks(nodes: any[], separator?: any, prefix?: any, suffix?: any, indentEach?: boolean) {
  //given an array of source nodes, inserts a ',' between each one
  const result: any[] = [];
  for (let i = 0; i < nodes.length; i++) {
    // if (indentEach) {
    //   result.push(indentNode(nodes[i], ['']));
    // }
    if (prefix) {
      result.push(prefix);
    }
    result.push(chunks(nodes[i]));
    if (suffix) {
      result.push(suffix);
    }
    if (separator && i < nodes.length - 1) {
      result.push(separator);
    }
  }
  return result;
}

let tempVarCounter = 0;

export function getTempVariableCount() {
  return tempVarCounter;
}

export function advanceTempVariables(count: number) {
  tempVarCounter += count;
}

export function getTempVariableName() {
  tempVarCounter += 1;
  return `hs_tmp_${tempVarCounter}`;
}

export function addTranspiledCodeBefore(node: any, chunks: Chunks) {
  if (!node.transpiledCodeBefore) {
    node.transpiledCodeBefore = [];
  }
  node.transpiledCodeBefore.push(chunks);
}

export function copyNodeLocation(sourceNode: Node, targetNode: any) {
  targetNode.start = sourceNode.start;
  targetNode.end = sourceNode.end;
  targetNode.loc = sourceNode.loc;
  return targetNode;
}


export function isTemporaryFunction(nodePath: NodePath) {
  const parent = nodePath.parent;

  // Check if the function is an argument in a CallExpression
  if (isCallExpression(parent) || isNewExpression(parent)) {
    return parent.arguments?.includes(nodePath.node as any);
  }

  // Check if the function is an element in an array
  if (isArrayExpression(parent)) {
    return parent.elements?.includes(nodePath.node as any);
  }

  // Check other cases where the function might be considered temporary
  // (e.g., returning from another function, inline definitions)
  // Add more checks as needed

  return false;
};


export function isNodePathTopLevelFunction(nodePath: NodePath) {
  let parent = nodePath.parentPath;
  while (parent) {
    if (isProgram(parent.node)) {
      return true; // Top-level if the parent is the program node
    }
    if (isFunction(parent.node)) {
      return false; // Nested function
    }
    parent = parent.parentPath;
  }
  return false; // Default to false if no program node is found
};

export function isNodePathClassMethod(nodePath: NodePath) {
  return isClassMethod(nodePath.parent);
};

export function isNodePathFunctionExpression(nodePath: NodePath) {
  return isFunctionExpression(nodePath.node) || isArrowFunctionExpression(nodePath.node);
};

export function getFilePathWithoutExtension(filePath: string): string {
  const dirName = path.dirname(filePath);
  const baseName = path.basename(filePath, path.extname(filePath));
  return path.join(dirName, baseName);
}

export function isAssignmentOperator(operator: string): boolean {
  const assignmentOperators = ['=', '+=', '-=', '*=', '/=', '%=', '**='];
  return assignmentOperators.includes(operator);
}


export function createTempVariableSourceNode(node, chunks) {
  const tempVarName = getTempVariableName();
  const tempVarCode = [`${tempVarName} = `, ...chunks, `\n`];
  const tempSourceNode = createSourceNode(node, tempVarCode);
  return { tempSourceNode, tempVarName };
}

export function isTopLevelFunction(path: NodePath) {
  return path.scope.getBinding((path.node as any).name)?.path.isFunctionDeclaration();
};

export function isClassMethod(path) {
  return path.findParent((p) => p.isClassMethod() || p.isClassProperty());
};

export function getNodeTypeString(node: ts.Node, checker: ts.TypeChecker): string {
  const type = getCachedType(checker, node);
  return checker.typeToString(type);
}

export function isTsFunctionExpression(node: ts.Node, file: HsFile) {
  return isTsNodeDeclarationKind(node, file, ts.isFunctionExpression);
}

export function isTsArrowFunction(node: ts.Node, file: HsFile) {
  return isTsNodeDeclarationKind(node, file, ts.isArrowFunction);
}

export function isFunctionLike(node: ts.Node, file: HsFile) {
  return isTsNodeDeclarationKind(node, file, ts.isFunctionLike);
}

export function isFunctionTypeVariable(node: ts.Node, typeChecker: ts.TypeChecker, state: TranspileState): boolean {
  if (!node) {
    return false;
  }
  const nodeType = getCachedType(typeChecker, node as ts.Node);
  if (!nodeType) {
    return false;
  }
  return isFunctionTypeVariableType(node as any, nodeType, typeChecker, state);
}

export function isFunctionTypeVariableType(node: ts.Node | undefined, nodeType: ts.Type, typeChecker: ts.TypeChecker, state: TranspileState): boolean {
  if (!nodeType) {
    return false;
  }

  // Check if the type symbol is 'Function'
  const symbol = nodeType.symbol;
  if (!symbol) {
    //see if the type was any, in which case we expect this; but should warn
    if (nodeType.flags & ts.TypeFlags.Any) {
      addTranspileDiagnostic(DiagnosticMessages.foundFunctionDefinedAsAny(), state, false, node);
    } else {
      console.warn('Investigate - no symbol on function tsNode!', node?.getText());
    }
    return false;
  }
  // Check if the type has call signatures
  if (nodeType.getCallSignatures().length > 0) {
    const declarations = symbol.getDeclarations();
    if (declarations) {
      for (const declaration of declarations) {
        if (ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration) || ts.isFunctionDeclaration(declaration)) {
          // It's a member or regular function, return false
          return false;
        }
      }
    }
    return true;
  }



  if (symbol && symbol.name === 'Function') {
    return true; // Explicit `Function` type
  }

  // Retrieve the symbol of the node
  const nodeSymbol = (node as any).symbol;

  if (!nodeSymbol) {
    return false;
  }

  // Check if the type is a union or intersection type
  if (nodeType.isUnionOrIntersection()) {
    for (const subType of nodeType.types) {
      if (isFunctionTypeVariable(subType as any, typeChecker, state)) {
        return true;
      }
    }
  }

  // Check declarations to differentiate between field and method
  const declarations = nodeSymbol.declarations;

  if (!declarations || declarations.length === 0) {
    return false;
  }

  // Ensure it's a field and not a method
  return declarations.some(declaration => {
    // Match property declarations and not method declarations
    return ts.isPropertySignature(declaration) || ts.isPropertyDeclaration(declaration);
  });
}

export function isFunctionType(node: ts.Node, typeChecker: ts.TypeChecker): boolean {
  if (!node) {
    return false;
  }

  const nodeType = getCachedType(typeChecker, node);

  if (!nodeType) {
    return false;
  }

  // Check if the type is explicitly 'Function'
  if (nodeType.symbol && nodeType.symbol.name === "Function") {
    return true;
  }

  // Check if the type has a call signature (indicating it is callable)
  const callSignatures = nodeType.getCallSignatures();
  if (callSignatures && callSignatures.length > 0) {
    return true;
  }

  return false;
}

export function isTsNodeDeclarationKind(node: ts.Node, file: HsFile, matcher: (node: ts.Node) => boolean): boolean {
  try {
    const checker: ts.TypeChecker = file.typeChecker;
    const callType = checker.getTypeAtLocation(node);
    const callSignatures = (callType as any)?.callSignatures || [];

    // console.info(`Checking declaration kind of ts node: ${node.getText()}`);
    for (const sig of callSignatures) {
      if (matcher(sig.declaration)) {
        return true
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
  } catch (e) { /* empty */ }
  return false;
}

export function isTsMethodOrFunctionDeclaration(node: ts.Node, file: HsFile): boolean {
  // Check if the node is a method or function declaration
  return isTsNodeDeclarationKind(node, file, ts.isMethodDeclaration);
}

export function getReturnTypeOfProperty(node: ts.Node, file: HsFile) {
  try {
    const checker: ts.TypeChecker = file.typeChecker;
    const callType = checker.getTypeAtLocation(node);
    const callSignatures = (callType as any)?.callSignatures || [];


    // Assuming the type has call signatures
    if (callSignatures.length > 0) {
      return checker.getReturnTypeOfSignature(callSignatures[0]);
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
  } catch (e) {
    // console.warn('Error getting return type of property:', e);
  }
  return undefined;
}

export function checkIfFunctionReturn(node: ts.Node, file: HsFile): boolean {
  const checker: ts.TypeChecker = file.typeChecker;
  // Initially assume the node itself is the expression to check
  let currentNode = node;

  // Traverse up the chain as long as the current node is a call or property access
  while (currentNode && (ts.isCallExpression(currentNode) || ts.isPropertyAccessExpression(currentNode))) {
    if (ts.isCallExpression(currentNode)) {
      const returnType = getReturnTypeOfNode(currentNode, checker);
      if (returnType && returnType.getCallSignatures().length > 0) {
        // If the return type is callable, return true
        return true;
      }
      // Otherwise, set currentNode to the expression part of the call (i.e., the left side of the call)
      currentNode = currentNode.expression;
    } else if (ts.isPropertyAccessExpression(currentNode)) {
      // Move to the object of the property access
      currentNode = currentNode.expression;
    }
  }

  // If we exit the loop, check the final node's type
  const finalType = checker.getTypeAtLocation(currentNode);
  return finalType.getCallSignatures().length > 0;
}



export function getReturnTypeOfNode(node: ts.CallExpression, checker: ts.TypeChecker): ts.Type | undefined {
  const callType = checker.getTypeAtLocation(node);
  const callSignatures = callType.getCallSignatures();
  if (callSignatures.length > 0) {
    return checker.getReturnTypeOfSignature(callSignatures[0]);
  }
  return undefined;
}

export function getIdentifierBrsCode(node: HSBabelNode & Identifier, state: TranspileState): string {
  if (!node.isGlobalBrsFunc && node.isHSImport) {
    //THIS IS A MODULE LEVEL FUNCTION

    // --- module-const literal inlining (perf/inline-module-consts) ---
    // If this reference resolves to a module-scope `const` whose initializer is a
    // compile-time literal primitive, emit the VALUE directly instead of a
    // `__hs_m_X().member` accessor read (a function call + AA read). This is a pure
    // substitution and is safe in every context (init/create included) because a
    // literal has no module-init ordering dependency. Skip inside an `instanceof`
    // RHS (const literals are never class references, but keep the existing guard's
    // behavior consistent). `hsImportItem.name` is the original exported name.
    // `transpileOptions.optimizeModuleConsts: false` disables inlining entirely: skip the
    // whole block so we fall through to the normal accessor emission below. Gating here
    // (rather than inside resolveInlineLiteral) also suppresses the impure-module dependency
    // recording, fully restoring the pre-inlining accessor-read semantics.
    if (
      state.config.transpileOptions.optimizeModuleConsts !== false &&
      node.hsImportItem &&
      !(state.nodePath.parent.type === 'BinaryExpression' && (state.nodePath.parent as any).operator === 'instanceof')
    ) {
      const inlined = resolveInlineLiteral(
        state.moduleManager,
        node.hsImportItem.moduleName,
        node.hsImportItem.name
      );
      if (inlined !== null) {
        const consumerModuleName = state.file.moduleName;
        if (inlined.definingModuleName === consumerModuleName) {
          // Same-module reference: our own init always runs — nothing to preserve.
          return inlined.literal;
        }
        // Cross-module: the inlined literal removes the accessor call that used
        // to force the defining module's __hsModuleInit. If that init is PURE,
        // skipping it is unobservable — inline freely. If IMPURE, its top-level
        // side effects must still run (ES import semantics):
        //  - module consumers record the dependency; one idempotent
        //    `__hs_m_B()` call is injected at the top of their own init
        //    (ModuleManager.createModuleInitializerFunction).
        //  - no-module consumers (hs:no-module / globalModule) have no init
        //    function to inject into, so they keep the accessor read for these
        //    references — preserving the pre-inlining lazy-init semantics.
        if (state.moduleManager.isModuleInitPure(inlined.definingModuleName)) {
          return inlined.literal;
        }
        const consumerIsModule = !state.file['hs-skip-module'];
        if (consumerIsModule) {
          const fileAny = state.file as any;
          if (!fileAny.inlinedImpureModuleDeps) {
            fileAny.inlinedImpureModuleDeps = new Set<string>();
          }
          fileAny.inlinedImpureModuleDeps.add(inlined.definingModuleName);
          return inlined.literal;
        }
        // fall through to the accessor emission below
      }
    }

    if (node.isHSOwnImport) {
      //NOTE ABOUT OUR OWN IMPORTS:
      //I think we have to look up the module, even for our own items, as it goes.. as I don't think we can be safe on m, anywhere except in initializer code..
      //could be an argument here that every function block has a lexical context... somethig to think about...
      // return `m.${node.name}`;
      // return `__hs_m_${node.hsImportItem!.moduleName}().${node.hsImportItem!.name}`;
      // If we are generating inside this module's create/init function, prefer local module access to avoid recursive __hs_m calls
      const inOwnModuleCreate = (state as any).__moduleCreateContext === node.hsImportItem!.moduleName;
      const inOwnModuleInit = (state as any).__moduleInitContext === node.hsImportItem!.moduleName;
      if (inOwnModuleCreate) {
        return `module.${node.hsImportItem!.alias}`;
      }
      if (inOwnModuleInit) {
        return `m.${node.hsImportItem!.alias}`;
      }
      if (!(state.nodePath.parent.type === 'BinaryExpression' && state.nodePath.parent.operator === 'instanceof')) {
        markExpressionStatementAsNeedingBrsIdentifierFix(state);

        return `__hs_m_${node.hsImportItem!.moduleName}().${node.hsImportItem!.alias}`;
      } else {
        //do not do this if we are part of instance of
        return node.name;
      }
    } else if (node.isHSImport && node.hsImportItem) {
      // const resolvedReference = state.moduleManager.getModuleReferenceText(node.hsImportItem!.moduleName, node.hsImportItem!.alias);
      //do not do this if we are part of instance of
      if (!(state.nodePath.parent.type === 'BinaryExpression' && state.nodePath.parent.operator === 'instanceof')) {
        markExpressionStatementAsNeedingBrsIdentifierFix(state);
        const resolvedReference = state.moduleManager.getModuleReferenceText(node.hsImportItem!.moduleName, node.hsImportItem!.name);
        const [resolvedModuleName, resolvedItemName] = resolvedReference.split('.');
        return `__hs_m_${resolvedModuleName}().${resolvedItemName}`;
      } else {
        return node.name;
      }
    }
  } else {

    //is this something static?
    // if (checkIfstaticMember(node, state)) {
    //   //need to change this into the correct
    //   const resolvedReference = state.moduleManager.getModuleReferenceText(node.hsImportItem!.moduleName, node.hsImportItem!.name);
    //   // const [resolvedModuleName, resolvedItemName] = resolvedReference.split('.');
    //   // return `__hs_m_${resolvedModuleName}().${resolvedItemName}`;
    //   // console.info('static access');
    // }

    // Property names in member access (dotted get): NEVER add & suffix.
    // obj.prop and prog.endSec use the property name as the AA/object key — keys are strings.
    // Adding & would produce prog.endSec& which is invalid (no such key).
    const parent = state.nodePath.parent;
    const isMemberExpressionProperty =
      parent
      && ((parent as any).type === 'MemberExpression' || (parent as any).type === 'OptionalMemberExpression')
      && !(parent as any).computed
      && (parent as any).property === node;
    if (isMemberExpressionProperty) {
      return node.name;
    }

    const emittedName = resolveLocalIdentifierName(node, state);

    //is this a type of roLongInteger (marker interface?)
    if (isRoLongInteger(node, state)) {
      // This is a long integer, return the appropriate function
      return `${emittedName}&`;
    }
    return emittedName;
  }
}

function isBrandedRoLongIntegerType(type: ts.Type, typeChecker: ts.TypeChecker): boolean {
  if (!type.isIntersection()) return false;

  let hasNumber = false;
  let hasRoLongBrand = false;

  for (const part of type.types) {
    if ((part.flags & ts.TypeFlags.NumberLike) !== 0) {
      hasNumber = true;
      continue;
    }
    const brandProp = part.getProperty('__brand');
    if (brandProp) {
      const brandType = typeChecker.getTypeOfSymbol(brandProp);
      if (brandType?.isStringLiteral() && brandType.value === 'roLongInteger') {
        hasRoLongBrand = true;
      }
    }
  }

  return hasNumber && hasRoLongBrand;
}

export function isRoLongInteger(node: HSBabelNode & Identifier, state: TranspileState): boolean {
  if ((node as any).extra?.isRoLongInteger) return true;

  const path = state.nodePath;
  if (path?.node === node && isLocalIdentifierPosition(node, path)) {
    const binding = path.scope?.getBinding(node.name);
    const bindingId = binding?.identifier as (Identifier & { extra?: { isRoLongInteger?: boolean } }) | undefined;
    if (bindingId?.extra?.isRoLongInteger) {
      return true;
    }
  }

  const tsNode = node.tsNode;
  const typeChecker = state.file.typeChecker;

  if (!tsNode || !typeChecker) return false;

  const actualType = typeChecker.getTypeAtLocation(tsNode);
  return isTypeRoLongInteger(actualType, state);
}

/** Wrap chunks with hs_makeLong when target is roLongInteger (plain slot) */
export function wrapChunksForRoLongIntegerTarget(
  chunks: Chunks,
  isTargetRoLongInteger: boolean,
  _state: TranspileState
): Chunks {
  if (!isTargetRoLongInteger) return chunks;
  const arr = Array.isArray(chunks) ? chunks : [chunks];
  return ['hs_makeLong(', ...arr, ')'] as Chunks;
}

/** Check if a ts.Type is roLongInteger (for init/expression type checks) */
export function isTypeRoLongInteger(type: ts.Type | undefined, state: TranspileState): boolean {
  if (!type || (type.flags & ts.TypeFlags.Any) !== 0) return false;
  const typeChecker = state.file?.typeChecker;
  if (!typeChecker) return false;
  if (isBrandedRoLongIntegerType(type, typeChecker)) return true;

  const roLongDecl = state.tsInfo.types?.['roLongInteger'];
  if (!roLongDecl) return false;
  const roLongType = typeChecker.getTypeAtLocation((roLongDecl as any).name);
  if (!roLongType) return false;
  const isBranded = (type as ts.IntersectionType).types?.some(t => {
    const props = t.getProperties();
    return props.some(p => p.name === '__brand');
  });
  if (!isBranded) return false;
  return typeChecker.isTypeAssignableTo(type, roLongType);
}

function buildObjectPatternMemberAccess(prop: any, tmpVarName: string): any[] {
  if (prop.computed || isStringLiteral(prop.key)) {
    return [tmpVarName, '[', chunks(prop.key), ']'];
  }
  if (isNumericLiteral(prop.key)) {
    return [tmpVarName, `["${prop.key.value}"]`];
  }
  const key = isIdentifier(prop.key) ? prop.key.name : chunks(prop.key);
  return [tmpVarName, '.', key];
}

function buildObjectPatternAssignments(
  pattern: ObjectPattern,
  tmpVarName: string,
  state: TranspileState
): HsSourceNode[] {
  return pattern.properties.map((prop: any) => {
    if (!isObjectProperty(prop)) {
      return createSourceNode(prop, '');
    }

    let target: HsSourceNode;
    let targetId: Identifier | undefined;
    let valueExpr: any[];
    const memberAccess = buildObjectPatternMemberAccess(prop, tmpVarName);

    if (prop.value.type === 'AssignmentPattern') {
      // e.g., { country = "Unknown" } or { reload: trigger = 3 }
      target = chunks(prop.value.left);
      targetId = prop.value.left.type === 'Identifier' ? prop.value.left : undefined;
      valueExpr = [
        'hs_coalesce(',
        ...memberAccess,
        ', ',
        chunks(prop.value.right),
        ')'
      ];
    } else {
      // No default value
      target = chunks(prop.value);
      targetId = prop.value.type === 'Identifier' ? prop.value : undefined;
      valueExpr = memberAccess;
    }

    const liveBinding = targetId
      ? getLiveClosureBinding(state.nodePath.scope.getBinding(targetId.name), state)
      : undefined;
    if (liveBinding) {
      if (liveBinding.needsPreInit) {
        return indentNode(prop, [
          liveBinding.localName,
          '.v = ',
          ...valueExpr,
          state.newline,
        ]);
      }
      return indentNode(prop, [
        liveBinding.localName,
        ' = { v: ',
        ...valueExpr,
        ' }',
        state.newline,
      ]);
    }

    return indentNode(prop, [
      target,
      ' = ',
      ...valueExpr,
      state.newline,
    ]);
  });
}

export function handleObjectDestructuring(node: VariableDeclarator, state: TranspileState): HsSourceNode {
  const tmpVarName = getTempVariableName();
  const properties = buildObjectPatternAssignments(node.id as ObjectPattern, tmpVarName, state);

  // Return all the separate assignments for destructured properties
  return indentNode(node, [
    tmpVarName, ' = hs_ensure_aa(',
    chunks(node.init),
    ')',
    state.newline,
    ...properties
  ]);
}
export function handleArrayDestructuring(node: VariableDeclarator, state: TranspileState): HsSourceNode {
  const tmpVarName = getTempVariableName();
  const isModuleBinding = (state.nodePath?.parent as any)?.['isModuleItem'] === true;

  const formatBindingTarget = (targetNode: any) => {
    if (isModuleBinding && isIdentifier(targetNode)) {
      return createSourceNode(targetNode, [`m["${targetNode.name}"]`]);
    }
    return chunks(targetNode);
  };

  const elements = (node.id as ArrayPattern).elements.map((element: any, index: number) => {
    if (!element) return createSourceNode(node, '');

    if (element.type === 'RestElement') {
      const restId = element.argument?.type === 'Identifier' ? element.argument : undefined;
      const liveRest = restId
        ? getLiveClosureBinding(state.nodePath.scope.getBinding(restId.name), state)
        : undefined;
      const sliceExpr = ['hs_array_slice(', tmpVarName, ', ', `${index}`, ')'];
      if (liveRest) {
        return indentNode(element, liveRest.needsPreInit
          ? [liveRest.localName, '.v = ', ...sliceExpr, state.newline]
          : [liveRest.localName, ' = { v: ', ...sliceExpr, ' }', state.newline]);
      }
      return indentNode(element, [
        formatBindingTarget(element.argument),
        ' = ',
        ...sliceExpr,
        state.newline,
      ]);
    }

    const accessExpr = [tmpVarName, `[${index}]`];

    if (!isModuleBinding && isObjectPattern(element)) {
      const objTmpVarName = getTempVariableName();
      return indentNode(element, [
        objTmpVarName, ' = hs_ensure_aa(',
        ...accessExpr,
        ')',
        state.newline,
        ...buildObjectPatternAssignments(element, objTmpVarName, state),
      ]);
    }

    if (!isModuleBinding && element.type === 'AssignmentPattern' && isObjectPattern(element.left)) {
      const objTmpVarName = getTempVariableName();
      return indentNode(element, [
        objTmpVarName, ' = hs_ensure_aa(hs_coalesce(',
        ...accessExpr,
        ', ',
        chunks(element.right),
        '))',
        state.newline,
        ...buildObjectPatternAssignments(element.left, objTmpVarName, state),
      ]);
    }

    const target = element.type === 'AssignmentPattern'
      ? formatBindingTarget(element.left)
      : formatBindingTarget(element);
    const targetId = element.type === 'AssignmentPattern'
      ? (element.left?.type === 'Identifier' ? element.left : undefined)
      : (element.type === 'Identifier' ? element : undefined);
    const liveBinding = targetId
      ? getLiveClosureBinding(state.nodePath.scope.getBinding(targetId.name), state)
      : undefined;

    if (element.type === 'AssignmentPattern') {
      const valueExpr = ['hs_coalesce(', ...accessExpr, ', ', chunks(element.right), ')'];
      if (liveBinding) {
        return indentNode(element, liveBinding.needsPreInit
          ? [liveBinding.localName, '.v = ', ...valueExpr, state.newline]
          : [liveBinding.localName, ' = { v: ', ...valueExpr, ' }', state.newline]);
      }
      return indentNode(element, [
        target,
        ' = ',
        ...valueExpr,
        state.newline,
      ]);
    }

    if (liveBinding) {
      return indentNode(element, liveBinding.needsPreInit
        ? [liveBinding.localName, '.v = ', ...accessExpr, state.newline]
        : [liveBinding.localName, ' = { v: ', ...accessExpr, ' }', state.newline]);
    }

    return indentNode(element, [
      target,
      ' = ',
      ...accessExpr,
      state.newline,
    ]);
  });



  // Return all the separate assignments for destructured elements
  return indentNode(node, [
    tmpVarName, ' = hs_ensure_array(',
    chunks(node.init),
    ')',
    state.newline,
    ...elements
  ]);
}

/** Render a callback argument reference without turning nested-array access into Roku DIM syntax. */
export function renderFunctionObjectParameterReference(paramIndex: number | string | [number, number]): string {
  if (Array.isArray(paramIndex)) {
    const [argumentIndex, elementIndex] = paramIndex;
    return `arguments[${argumentIndex}][${elementIndex}]`;
  }

  if (typeof paramIndex === 'string' && paramIndex.includes('.')) {
    const [argumentIndex, propertyName] = paramIndex.split('.');
    return `arguments[${argumentIndex}].${propertyName}`;
  }

  return `arguments[${paramIndex}]`;
}

export function createArgumentSourceNode(node: any): any {
  if (node && node['custom_boolean_renderMode']) {
    const renderMode = node['custom_boolean_renderMode'] as LogicalExpressionNodeType;
    return getBooleanRenderedChunks(node, renderMode);
  }
  return chunks(node);
}

export function processVariadicArguments(
  node: CallExpression | OptionalCallExpression,
  state: TranspileState
): any[] {
  const variadicIndex = node['_variadicIndex'] ?? -1;

  // Helper to render a node with custom_boolean_renderMode

  const args = node.arguments;

  const isSpreading = node['hasSpreadElementsThatNeedBundling'];

  //This is the nerve center for working out how we render variadic arguments in a function call.
  // We have to consider

  // node['hasSpreadElementsThatNeedBundling'] = true;
  const nonVariadicArgs = args.slice(0, variadicIndex);
  const variadicArgs = args.slice(variadicIndex);

  // Process non-variadic arguments
  const processedArgs = nonVariadicArgs.map((arg) => createArgumentSourceNode(arg));

  // Process variadic arguments
  if (variadicArgs.length > 0) {
    // Create an array for variadic arguments
    // Map variadic args to nodes with rendered chunks
    const variadicNodes = variadicArgs.map((arg) => ({
      ...arg,
      chunks: createArgumentSourceNode(arg) // Override chunks for childChunks
    }));
    const variadicArray = createSourceNode(variadicArgs[0] as any, [
      isSpreading ? 'hs_spread_array([' : '[',
      ...childChunks(variadicNodes, ', '),
      isSpreading ? '])' : ']',
    ]);
    processedArgs.push(variadicArray);
  } else {
    // Empty variadic arguments
    processedArgs.push('[]');
  }

  return processedArgs;
}

export function getInvokedFunctionNode(calleeTsNode: ts.Node & HsTSNode, state: TranspileState, checkCallExpression = false): ts.Node | null {
  const checker = state.file.typeChecker;
  if (checkCallExpression && ts.isCallExpression(calleeTsNode)) {
    return checker.getResolvedSignature(calleeTsNode)?.declaration ?? null;
  }
  // Get the type of the node that is being called
  let calleeType = checker.getTypeAtLocation(calleeTsNode);


  // Get the signatures of the type (there can be multiple if it's overloaded)
  let signatures = calleeType.getCallSignatures();
  if (signatures.length === 0 && checkCallExpression && (isCallExpression(calleeTsNode?.babelNode) || isOptionalCallExpression)) {
    calleeType = checker.getTypeAtLocation((calleeTsNode as any).expression);

    // Get the signatures of the type (there can be multiple if it's overloaded)
    signatures = calleeType.getCallSignatures();
  }

  if (signatures.length > 0) {
    // Use the first signature for simplicity (or you can add logic to handle overloads)
    const declaration = signatures[0].declaration;

    // If we have a declaration, return it as the original function being invoked
    if (declaration) {
      return declaration;
    }
  }

  return null; // No function node found
}

export function isUserDefinedFunction(signatureDeclaration: ts.SignatureDeclaration): boolean {
  const sourceFile = signatureDeclaration.getSourceFile();

  // Typically, built-in objects are located in 'lib' files, so filter out those files
  if (sourceFile.fileName.includes('node_modules/typescript/lib')) return false;

  // Further check if the function belongs to the user's project directory
  return !sourceFile.isDeclarationFile;
}

export function getVariadicIndex(signatureDeclaration: ts.SignatureDeclaration): number {
  if (!signatureDeclaration.parameters) return -1;

  // const isUserDefined = isUserDefinedFunction(signatureDeclaration);
  // const name = signatureDeclaration.name?.getText();
  // if (
  //   !isUserDefined
  //   && !(
  //     (includeArrayFuncs && !(
  //       name === 'push'
  //       // || name === 'add'
  //       // || name === 'append'
  //       // || name === 'concat'
  //       // || name === 'insert'
  //       // || name === 'insertAt'
  //     ))
  //   )
  //   || signatureDeclaration.parameters.length === 0
  // ) {
  //   return -1; // Ignore built-in functions
  // }

  if (signatureDeclaration.parameters.length === 0) {
    return -1; // No parameters, no variadic argument
  }


  // Loop over the parameters to find a rest element (variadic argument)
  for (let i = 0; i < signatureDeclaration.parameters.length; i++) {
    const param = signatureDeclaration.parameters[i];

    // Check if the parameter is a RestElement (variadic argument)
    if (param.dotDotDotToken) {
      return i; // Return the index of the variadic parameter
    }
  }

  return -1; // No variadic parameter found
}


/**
 * returns the index of the variadic param, or -1 if there are none */
export function getVariadicFunctionParamIndex(node: CallExpression & HSBabelNode, state: TranspileState): number {
  const tsFunction = getInvokedFunctionNode(node.tsNode, state, true);
  return tsFunction ? getVariadicIndex(tsFunction as any) : -1;
}



/**
 * Checks if the given identifier is part of a problematic call chain in BrightScript.
 *
 * This function examines the parent path of the provided identifier to determine if it is
 * part of a member expression where the object is a call expression. This is used to identify non-expression null short-circuits, which are not supported in  BrightScript code that may cause issues.
 *
 * @param path - The NodePath of the identifier to check.
 * @returns `true` if the identifier is part of a problematic call chain, otherwise `false`.
 */
export function isBrsProblematicIdentifierInCallChain(path: NodePath<Identifier>): boolean {
  // Ensure the parent is a MemberExpression and the object is a CallExpression
  if (
    (path.parentPath.isMemberExpression() &&
      (path.parentPath.node.object.type === "CallExpression" || (path.parentPath.node.object as any).isHSImport))
    || (path.parentPath.isOptionalMemberExpression() && path.parentPath.parentPath.node.type === 'OptionalCallExpression')
  ) {
    return true;
  }
  return false;
}

export function markExpressionStatementAsNeedingBrsIdentifierFix(state: TranspileState) {
  const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];

  if (currentExpressionStatement && (hasIllegalChain(currentExpressionStatement) || hasIllegalChain(currentExpressionStatement.expression))) {
    currentExpressionStatement['hasIllegalChain'] = true;
  }
}

/**
 * Determines if a node contains an illegal chain, such as optional chaining.
 */
export function hasIllegalChain(node: HSBabelNode): boolean {
  if (node.type === 'OptionalMemberExpression' || node.type === 'OptionalCallExpression') {
    return true; // Directly involves optional chaining
  }

  if (node.type === 'MemberExpression' || node.type === 'CallExpression') {
    // Recursively check for illegal chains in `object` or `callee`
    return hasIllegalChain((node as any).object || (node as any).callee);
  }

  return false; // No illegal chain found
}

function parseBabelInjectDecorator(call: CallExpression, propertyName: string): { key: string; eager: boolean } {
  const args = call.arguments;
  const firstArg = args[0];
  let key = propertyName;
  let optionsArg: any;
  if (firstArg && isStringLiteral(firstArg)) {
    key = firstArg.value || propertyName;
    optionsArg = args[1];
  } else if (firstArg && isObjectExpression(firstArg)) {
    optionsArg = firstArg;
  } else {
    optionsArg = args[1];
  }
  let eager = false;
  if (optionsArg && isObjectExpression(optionsArg)) {
    for (const prop of optionsArg.properties) {
      if (!isObjectProperty(prop) || prop.computed) continue;
      const propName = isIdentifier(prop.key)
        ? prop.key.name
        : isStringLiteral(prop.key)
          ? prop.key.value
          : undefined;
      if (propName === 'eager') {
        eager = isBooleanLiteral(prop.value) && prop.value.value === true;
      }
    }
  }
  return { key, eager };
}

export function handleDecoratedField(node: ClassProperty, state: TranspileState, propertyName: string, propertyValue: any) {

  if (node.decorators?.length > 0) {

    let initializesObservableState = false;
    if (node.value && !node.static) {
      const classPath = state.nodePath.findParent(path => path.isClassDeclaration());
      let parent = classPath?.isClassDeclaration() && classPath.node.id
        ? state.classUtil.getParentClass(classPath.node.id.name)
        : undefined;
      while (parent) {
        if (parent.id.name === 'HsObservable') {
          initializesObservableState = true;
          break;
        }
        parent = state.classUtil.getParentClass(parent.id.name);
      }
    }

    const getInjectField = (node: ClassProperty, propertyName: string) => {
      //check for inject annotation
      const annotation = node.decorators?.find((d) => isCallExpression(d.expression) && isIdentifier(d.expression.callee) && (d.expression.callee.name === 'inject' || d.expression.callee.name === 'injectFlag' || d.expression.callee.name === 'injectBuildConfig'));
      if (annotation) {
        const annotationName = (annotation.expression as any).callee.name;
        if (annotationName === 'injectFlag') {
          addTranspileDiagnostic(DiagnosticMessages.deprecatedInjectFlagDecorator(), state, false, (node as any).tsNode);
        }
        if (annotationName === 'inject') {
          const { key, eager } = parseBabelInjectDecorator(annotation.expression as CallExpression, propertyName);
          if (state.config?.transpileOptions?.lazyInject === true && !eager) {
            node['isLazyInjectField'] = true;
            return createSourceNode(node, [
              indentNode(node, `instance.get_${propertyName} = function()\n`),
              HsIndent,
              indentNode(node, `if m.__hs_inj_${propertyName} = invalid\n`),
              HsIndent,
              indentNode(node, `m.__hs_inj_${propertyName} = hs_core_ioc_inject("`),
              key,
              '")\n',
              HsOutdent,
              indentNode(node, `end if\n`),
              indentNode(node, `return m.__hs_inj_${propertyName}\n`),
              HsOutdent,
              indentNode(node, `end function\n`),
              indentNode(node, `instance.set_${propertyName} = function(value)\n`),
              HsIndent,
              indentNode(node, `m.__hs_inj_${propertyName} = value\n`),
              HsOutdent,
              indentNode(node, `end function\n`)
            ]);
          }
          return createSourceNode(node, [
            indentNode(node, `instance.${propertyName} = hs_core_ioc_inject("`),
            key,
            '")\n'
          ]);
        }
        const injectFunctionName = annotationName === 'injectBuildConfig' ? 'injectBuildConfig' : annotationName;
        const key = (annotation.expression as any)?.arguments?.[0]?.value || propertyName;
        return createSourceNode(node, [
          indentNode(node, `instance.${propertyName} = hs_core_ioc_${injectFunctionName}("`),
          key,
          '")\n'
        ]);
      }
      return undefined;
    }


    const injectField = getInjectField(node, propertyName);
    if (injectField) {
      return injectField;
    }

    const getPlatformGlobalField = (node: ClassProperty, propertyName: string) => {
      //check for inject annotation
      const annotation = node.decorators?.find((d) => (isIdentifier(d.expression) && d.expression.name === 'platformGlobal') || (isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'platformGlobal'));
      if (annotation) {

        return createSourceNode(node, [
          indentNode(node, `instance.${propertyName} = GetGlobalAA()`),
          '\n'
        ]);
      }
      return undefined;
    }

    const platformGlobalField = getPlatformGlobalField(node, propertyName);
    if (platformGlobalField) {
      return platformGlobalField;
    }


    const getPlatformAppGlobalField = (node: ClassProperty, propertyName: string) => {
      //check for inject annotation
      const annotation = node.decorators?.find((d) => (isIdentifier(d.expression) && d.expression.name === 'platformAppGlobal') || (isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'platformAppGlobal'));
      if (annotation) {

        return createSourceNode(node, [
          indentNode(node, `instance.${propertyName} = GetGlobalAA().global`),
          '\n'
        ]);
      }
      return undefined;
    }

    const platformAppGlobalField = getPlatformAppGlobalField(node, propertyName);
    if (platformAppGlobalField) {
      return platformAppGlobalField;
    }

    //Check for @inject
    const getInjectStateField = (node: ClassProperty, propertyName: string) => {
      //check for inject annotation
      const annotation = node.decorators?.find((d) => isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'injectState');
      if (annotation) {
        const key = (annotation.expression as any)?.arguments?.[0]?.value || propertyName;
        return createSourceNode(node, [
          indentNode(node, `instance.${propertyName} = hs_core_ioc_inject("`),
          key,
          '")\n'
        ]);
      }
      return undefined;
    }


    const injectStateField = getInjectStateField(node, propertyName);
    if (injectStateField) {
      return injectStateField;
    }


    //check for @observable annotation
    const getObservableStateField = (node: ClassProperty, propertyName: string, propertyValue: any) => {
      const annotation = node.decorators?.find((d) => isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'observable');
      if (annotation) {
        let fields = (annotation.expression as any)?.arguments;
        if (!fields || fields.length === 0) {
          fields = ['["__internalState"]'];
        } else {
          fields = childChunks(fields, ', ');
        }
        node['isClassConstructorField'] = true;
        node['constructorInitializer'] = createSourceNode(node, [
          indentNode(node, initializesObservableState
            ? `m.setField("${propertyName}", hs_core_setObservable(`
            : `m.${propertyName} = hs_core_setObservable(`),
          'm, ',
          propertyValue ?? 'invalid',
          ', ',
          `"${propertyName}", `,
          fields,
          initializesObservableState ? '))\n' : ')\n'
        ]);
        return undefined;
      }
      return undefined;
    }

    const observableField = getObservableStateField(node, propertyName, propertyValue);
    if (observableField) {
      return observableField;
    }

    // check for @injectObservable
    const getInjectObservableStateField = (node: ClassProperty, propertyName: string, propertyValue: any) => {
      const annotation = node.decorators?.find((d) => isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'injectObservable');
      if (annotation) {
        let fields = (annotation.expression as any)?.arguments?.[1]?.value;
        if (!fields || fields.length === 0) {
          fields = createSourceNode(annotation, ['["__internalState"]']);
        }
        const key = (annotation.expression as any)?.arguments?.[0]?.value || propertyName;
        node['isClassConstructorField'] = true;
        node['constructorInitializer'] = createSourceNode(node, [
          indentNode(node, `m.${propertyName} = hs_core_ioc_injectObservable(`),
          'm, ',
          `"${key}"`,
          ', ',
          fields,
          ')\n'
        ]);
        return undefined;
      }
      return undefined;
    }

    const injectableObservableStateField = getInjectObservableStateField(node, propertyName, propertyValue);
    if (injectableObservableStateField) {
      return injectableObservableStateField;
    }

    const getObservableFieldInitializer = (node: ClassProperty, propertyName: string, _propertyValue: any) => {
      const annotation = node.decorators?.find(
        (d) => (isIdentifier(d.expression) && d.expression.name === 'observableField') ||
          (isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === 'observableField')
      );
      if (!annotation) {
        return undefined;
      }
      const args = isCallExpression(annotation.expression) ? annotation.expression.arguments : [];
      const firstArg = args[0];
      const alwaysNotify = firstArg?.type === 'BooleanLiteral' && firstArg.value === true;
      if (!alwaysNotify && !initializesObservableState) {
        return undefined;
      }
      const rawValueChunks = node.value ? chunks(node.value) : 'invalid';
      const valueChunks = (node as any)?.extra?.isRoLongInteger
        ? ['hs_makeLong(', ...(Array.isArray(rawValueChunks) ? rawValueChunks : [rawValueChunks]), ')']
        : rawValueChunks;
      node['isClassConstructorField'] = true;
      node['constructorInitializer'] = createSourceNode(node, initializesObservableState ? [
        ...(alwaysNotify ? [indentNode(node, [`m.onlyNotifyOnChangeKeys["${propertyName}"] = true`, state.newline])] : []),
        indentNode(node, [`m.setField("${propertyName}", `, ...(Array.isArray(valueChunks) ? valueChunks : [valueChunks]), ')', state.newline])
      ] : [
        indentNode(node, [`m.${propertyName} = `, ...(Array.isArray(valueChunks) ? valueChunks : [valueChunks]), state.newline]),
        indentNode(node, [`m.onlyNotifyOnChangeKeys["${propertyName}"] = true`, state.newline])
      ]);
      return undefined;
    };

    getObservableFieldInitializer(node, propertyName, propertyValue);

  }

  return undefined;
}


export function isPartOfCallExpression(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isCallExpression(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function isPartOfMemberExpression(node: ts.Node): boolean {
  return ts.isPropertyAccessExpression(node.parent) || ts.isElementAccessExpression(node.parent);
}

export function isPartOfObjectLiteral(node: ts.Node | undefined): boolean {
  return !!node && (
    ts.isShorthandPropertyAssignment(node) ||
    ts.isPropertyAssignment(node.parent) ||
    ts.isShorthandPropertyAssignment(node.parent)
  );
}

export function isRootOfComputedExpression(node: ts.Node): boolean {
  if (!ts.isIdentifier(node)) return false;

  let current = node;

  // Walk upward through PropertyAccess or ElementAccess on the left-hand side
  while (
    current.parent &&
    (ts.isPropertyAccessExpression(current.parent) ||
      ts.isElementAccessExpression(current.parent)) &&
    current.parent.expression === current
  ) {
    current = current.parent as any;
  }

  // At this point, current is the topmost expression that starts from 'node'
  const parent = current.parent;

  // If this is being used as the argument in a computed access
  return (
    parent &&
    ts.isElementAccessExpression(parent) &&
    parent.argumentExpression === current
  );
}

export function isRootOfMemberExpression(node: ts.Node): boolean {
  if (!ts.isIdentifier(node)) {
    return false;
  }

  let current = node;
  while (current.parent) {
    if (ts.isPropertyAccessExpression(current.parent) || ts.isElementAccessExpression(current.parent)) {
      if (current.parent.expression === current) {
        current = current.parent as any;
      } else {
        return false;
      }
    } else {
      break;
    }
  }

  return true;
}

export function isClosureCandidate(nodePath: NodePath): boolean {
  // Check if the function is being assigned or passed as a pointer
  const parent = nodePath.parent;
  return isVariableDeclarator(parent) || isAssignmentExpression(parent) || isCallExpression(parent);
}

export function isPartOfVariableDeclarator(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isVariableDeclaration(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function isPartOfFunctionParameter(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isParameter(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function isPartOfArgument(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isCallExpression(current) || ts.isNewExpression(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function isPartOfFunctionName(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current) || ts.isFunctionExpression(current)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function isTopLevelFunctionName(node: ts.Node): boolean {
  let current: ts.Node | undefined = node;
  while (current) {
    if (ts.isFunctionDeclaration(current) || ts.isFunctionExpression(current)) {
      return true;
    }
    if (ts.isMethodDeclaration(current) || ts.isClassDeclaration(current)) {
      return false;
    }
    current = current.parent;
  }
  return false;
}

function reportEmptyChunks(chunks: Chunks, node: any) {
  //iterate over the chunks and if nay are null, then log a warning, if they are arrays, then recurse
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      reportEmptyChunks(chunk, node);
    }
  } else {
    if (chunks === null || chunks === undefined) {
      console.warn(`Attempting to add undefined chunk to ${node.type}, ${(node.loc as any).filename} ${node.loc?.start.line}:${node.loc?.start.column} \n code: ${(node as any).tsNode?.getText()}`);
    }
  }
}

export function getSourceNodeAtEndOfBlockStatement(body: any): any {
  //create a location at the end of the body

  const node = {
    loc: {
      start: body.loc.end,
      end: body.loc.end,
      filename: (body.loc as any).filename

    }
  }
  return node;
}


export function isExpressionContext(node: LogicalExpression, state: TranspileState): boolean {
  let parent = state.nodePath.parent;

  // Check if the parent is an if-condition or while-loop (safe for `or`)
  while (parent) {
    if (
      parent.type === 'IfStatement' ||
      parent.type === 'WhileStatement' ||
      parent.type === 'LogicalExpression' ||
      parent.type === 'UnaryExpression' // e.g., `not (a || b)`
    ) {
      return false; // Keep || as a normal logical expression
    }

    // Stop if we hit an expression context
    if (
      parent.type === 'AssignmentExpression' ||
      parent.type === 'CallExpression' ||
      parent.type === 'ReturnStatement' ||
      parent.type === 'BinaryExpression' || // `x = (a || b) + 5`
      parent.type === 'ArrayExpression' || // `[a || b]`
      parent.type === 'ObjectProperty' // `{ key: a || b }`
    ) {
      return true; // Needs an expression expansion
    }

    parent = (parent as any).parent;
  }

  return true; // Default to expression expansion if unknown
}

export function isBooleanContext(node: Node, state: TranspileState): boolean {
  let parentPath = state.nodePath?.parentPath;

  while (parentPath) {
    const parent = parentPath.node;

    // If the expression is directly being called, it's NOT a boolean context
    if (parent.type === "CallExpression" && parent.callee === node) {
      return false;
    }

    if (
      parent.type === 'IfStatement' ||  // `if (expr)`
      parent.type === 'WhileStatement' ||  // `while (expr)`
      parent.type === 'DoWhileStatement' ||  // `do {} while (expr)`
      parent.type === 'ConditionalExpression' ||  // `condition ? expr1 : expr2`
      (parent.type === 'BinaryExpression' && ['===', '!==', '==', '!='].includes(parent.operator)) ||  // `expr === expr`
      (parent.type === 'LogicalExpression' && ['&&', '||'].includes(parent.operator)) || // `expr && expr`
      (parent.type === 'UnaryExpression' && parent.operator === '!') ||  // `!expr`
      (parent.type === 'ReturnStatement' && isFunctionReturningBoolean(parentPath.parent as any)) // `return expr;` in a boolean-returning function
    ) {
      return true;
    }

    parentPath = parentPath.parentPath;
  }

  return false;
}

// Helper function to check if a function returns a boolean
function isFunctionReturningBoolean(funcNode: Node): boolean {
  if (funcNode.type === 'FunctionDeclaration' || funcNode.type === 'ArrowFunctionExpression') {
    return funcNode.returnType && (funcNode.returnType as any).typeAnnotation?.type === 'BooleanTypeAnnotation';
  }
  return false;
}

export function isFunctionDeclarationValid(node: FunctionDeclaration, state: TranspileState): boolean {
  const path = state.nodePath;
  const parent = path.parentPath;

  //1. If function is at the top level (global or module scope), it's valid.
  if (parent.isProgram()) {
    return true; // Allowed as a top-level function.
  }

  //2. If it's assigned to a variable (function expression), it's valid.
  if (parent.isVariableDeclarator()) {
    return true; // Function expression assigned to a variable.
  }

  //3. If it's used inside a function argument (callback function), it's valid.
  if (parent.isCallExpression() || parent.isNewExpression()) {
    return true; // Allowed as an argument in a function call.
  }

  //4. If it's inside an object property (`const obj = { fn() {} }`), it's valid.
  if (parent.isObjectProperty()) {
    return true; // Allowed inside object properties.
  }

  // 5. If it's inside another function and NOT assigned or passed as an argument, it's INVALID.
  let ancestor = parent;
  while (ancestor) {
    if (
      ancestor.isFunctionDeclaration() ||
      ancestor.isArrowFunctionExpression() ||
      ancestor.isFunctionExpression() ||
      ancestor.isClassMethod() ||
      ancestor.isObjectMethod()
    ) {
      addTranspileDiagnostic(DiagnosticMessages.nestedLevelFunctionsNotSupported(),
        state,
      );
      return false;
    }
    ancestor = ancestor.parentPath;
  }

  //Default: If it doesn't match any invalid cases, assume it's valid.
  return true;
}


export function isVariableDeclaredInScope(varName: string, innerScope: Scope, outterScope: Scope): boolean {
  let currentScope = innerScope;

  if (currentScope === outterScope) {
    //we started with the same scope, just check if it's not in the other
    return currentScope.hasOwnBinding(varName);
  }
  while (currentScope) {
    // ✅ If the variable is declared in the function scope, it's NOT a closure
    if (currentScope === outterScope) {
      return currentScope.hasOwnBinding(varName);
    }

    // ✅ If we find the variable in a child scope, it's still local
    if (currentScope.hasOwnBinding(varName)) {
      return true;
    }

    // ⏫ Move up the scope chain
    currentScope = currentScope.parent;

    // 🔥 Stop once we reach the function's scope
    if (currentScope === outterScope) {
      break;
    }
  }

  return false; // ❌ Not declared in function scope → it must be captured
}

export function isGetterOrSetter(type: ts.Type): boolean {

  if (!type.symbol) return false;

  for (const decl of type.symbol.getDeclarations() || []) {
    if (ts.isGetAccessor(decl) || ts.isSetAccessor(decl)) {
      return true; // ✅ It's a getter/setter
    }
  }

  return false; // ❌ It's a normal property/method
}

// Interface for the result of getOriginAndTypeForExpression
export interface OriginAndType {
  origin: string | null; // Where the variable/expression was declared (e.g., "const b: IHosannaView<ViewState>")
  type: ts.Type | null; // Resolved TypeScript type (e.g., string for b.id)
}

// Helper to check if a type is an array
function isArrayType(type: ts.Type): boolean {
  return !!(type.flags & ts.TypeFlags.Object) && !!((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference);
}

// Helper to get the element type of an array type
export function getArrayElementType(type: ts.Type, typeChecker: ts.TypeChecker): ts.Type | undefined {
  if (isArrayType(type)) {
    const typeReference = type as ts.TypeReference;
    const typeArgs = typeChecker.getTypeArguments(typeReference);
    return typeArgs?.[0]; // Get the first type argument (e.g., IHosannaView<ViewState>)
  }
}

// Helper to handle generic types and resolve type parameters
function handleGenericType(type: ts.Type | undefined, typeChecker: ts.TypeChecker, state: TranspileState): ts.Type | undefined {
  if (!type || (type as any).intrinsicName === 'error') {
    return type;
  }

  // Check if this is a generic type parameter (e.g., T or R)
  if (type.flags & ts.TypeFlags.TypeParameter) {
    // console.info('Handling generic type parameter:', type.toString());
    const constraint = typeChecker.getBaseConstraintOfType(type);
    if (constraint) {
      // console.info('Resolved constraint for generic type:', constraint.toString());
      return handleGenericType(constraint, typeChecker, state); // Recursively handle constraints
    }
    // Fallback: Infer from known interfaces or classes
    const baseTypes = type.getBaseTypes?.() || [];
    for (const baseType of baseTypes) {
      const baseSymbol = baseType.getSymbol();
      const baseName = baseSymbol?.name || baseSymbol?.escapedName;
      if (baseName === 'IHosannaView') {
        const concreteClass = state.classUtil.getMostExtendedClass('IHosannaView');
        if (concreteClass) {
          const concreteTsNode = (state.classUtil.knownClasses.get(concreteClass) as any).tsNode as ts.ClassDeclaration;
          return getCachedType(typeChecker, concreteTsNode.name!);
        }
      }
      if (baseName === 'BaseView') {
        const concreteTsNode = (state.classUtil.knownClasses.get('BaseView') as any).tsNode as ts.ClassDeclaration;
        return getCachedType(typeChecker, concreteTsNode.name!);
      }
    }
    return type; // Fallback to original type if no constraint or base type found
  }

  // Check if this is a generic type reference (e.g., IHosannaView<T>)
  if (type.flags & ts.TypeFlags.Object && (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) {
    const typeReference = type as ts.TypeReference;
    const typeArgs = typeChecker.getTypeArguments(typeReference);
    if (typeArgs && typeArgs.length > 0) {
      // console.info('Handling generic type reference with arguments:', type.toString(), 'Arguments:', typeArgs.map(t => t.toString()));
      for (const arg of typeArgs) {
        const resolvedArg = handleGenericType(arg, typeChecker, state);
        if (resolvedArg && (resolvedArg as any).intrinsicName !== 'error') {
          return resolvedArg; // Return the resolved generic argument if valid
        }
      }
    }
    const symbol = typeReference.getSymbol();
    if (symbol) {
      const symbolName = symbol.name || symbol.escapedName;
      if (symbolName === 'IHosannaView') {
        return getCachedType(typeChecker, (state.classUtil.knownClasses.get(state.classUtil.getMostExtendedClass('IHosannaView') || 'BaseView') as any).tsNode.name!);
      }
      if (symbolName === 'BaseView') {
        return getCachedType(typeChecker, (state.classUtil.knownClasses.get('BaseView') as any).tsNode.name!);
      }
    }
  }

  return type;
}

// Helper to get type annotation from a Babel path
function getTypeAnnotation(path: NodePath, typeChecker: ts.TypeChecker, state: TranspileState): string {
  const tsNode = (path.node as any).tsNode as ts.Node;
  if (tsNode) {
    const type = getCachedType(typeChecker, tsNode);
    return type.toString();
  }
  return 'unknown';
}

// Helper to get type from a Babel binding
function getTypeFromBinding(binding: Binding, typeChecker: ts.TypeChecker, state: TranspileState): ts.Type | undefined {
  const tsNode = (binding.path.node as any).tsNode as ts.Node;
  if (tsNode) {
    return getCachedType(typeChecker, tsNode);
  }
  return undefined;
}

// Main function to trace origin and resolve type of an expression
export function getOriginAndTypeForExpression(
  node: HSBabelNode | ts.Node,
  typeChecker: ts.TypeChecker,
  state: TranspileState
): OriginAndType {
  // console.info('Getting origin and type for expression:', (node as any).tsNode?.getText());

  let tsNode: ts.Node;
  let babelNode: any;

  if (state.nodePath) {
    const binding = state.nodePath.scope.getBinding(tsNode.getText());
    if (binding) {
      babelNode = binding.path.node;
    }
  } else {
    console.warn('Invalid node type for getOriginAndTypeForExpression');
    return { origin: null, type: null };
  }

  // Step 1: Trace the origin using Babel scope (for identifiers or property accesses)
  let origin: string | null = null;
  if (babelNode && ts.isIdentifier(tsNode)) {
    const binding = state.nodePath.scope.getBinding(tsNode.getText());
    if (binding) {
      const declaration = binding.path.node;
      if (isVariableDeclarator(declaration)) {
        const id = declaration.id;
        if (isIdentifier(id)) {
          origin = `const ${id.name}: ${getTypeAnnotation(binding.path, typeChecker, state)}`;
          // console.info('Found origin from Babel scope:', origin);
        }
      }
    }
  } else if (ts.isPropertyAccessExpression(tsNode)) {
    // Handle property access (e.g., b.id)
    const objectNode = tsNode.expression;
    const propertyName = tsNode.name.getText();
    const objectType = getCachedType(typeChecker, objectNode);
    const resolvedObjectType = handleGenericType(objectType, typeChecker, state);

    if (resolvedObjectType && resolvedObjectType.symbol?.name === 'IHosannaView') {
      const typeArgs = typeChecker.getTypeArguments(resolvedObjectType as ts.TypeReference);
      if (typeArgs && typeArgs.length > 0) {
        const stateType = typeArgs[0]; // T in IHosannaView<T>
        if (stateType) {
          const property = stateType.getProperty(propertyName);
          if (property) {
            origin = `Property ${propertyName} from IHosannaView<${stateType.toString()}>`;
            // console.info('Found origin for property access:', origin);
          }
        }
      }
    } else if (resolvedObjectType) {
      const property = resolvedObjectType.getProperty(propertyName);
      if (property) {
        origin = `Property ${propertyName} from ${resolvedObjectType.toString()}`;
        // console.info('Found origin for property access:', origin);
      }
    }

    // Try to trace the object (e.g., 'b') via Babel scope
    if (!origin && ts.isIdentifier(objectNode)) {
      const binding = state.nodePath.scope.getBinding(objectNode.getText());
      if (binding) {
        const declaration = binding.path.node;
        if (isVariableDeclarator(declaration)) {
          const id = declaration.id;
          if (isIdentifier(id)) {
            origin = `const ${id.name}: ${getTypeAnnotation(binding.path, typeChecker, state)}`;
            // console.info('Found origin for object from Babel scope:', origin);
          }
        }
      }
    }
  }

  // Step 2: Resolve the type using TypeScript type checker
  let type: ts.Type | null = null;
  if (tsNode) {
    type = getCachedType(typeChecker, tsNode);
    type = handleGenericType(type, typeChecker, state);

    if ((type as any).intrinsicName === 'error') {
      console.warn('Type error detected, attempting to resolve via context');
      if (ts.isPropertyAccessExpression(tsNode)) {
        const objectType = getCachedType(typeChecker, tsNode.expression);
        type = handleGenericType(objectType, typeChecker, state);
        if (type && type.symbol?.name === 'IHosannaView') {
          const typeArgs = typeChecker.getTypeArguments(type as ts.TypeReference);
          if (typeArgs && typeArgs.length > 0) {
            const stateType = typeArgs[0]; // T in IHosannaView<T>
            if (stateType) {
              const propertyName = tsNode.name.getText();
              const property = stateType.getProperty(propertyName);
              if (property) {
                type = getCachedTypeOfSymbolAtLocation(typeChecker, property, tsNode);
                // console.info('Resolved property type from IHosannaView state:', type.toString());
              }
            }
          }
        } else if (type) {
          const propertyName = tsNode.name.getText();
          const property = type.getProperty(propertyName);
          if (property) {
            type = getCachedTypeOfSymbolAtLocation(typeChecker, property, tsNode);
            // console.info('Resolved property type from object:', type.toString());
          }
        }
      } else if (ts.isIdentifier(tsNode)) {
        const binding = state.nodePath.scope.getBinding(tsNode.getText());
        if (binding) {
          type = getTypeFromBinding(binding, typeChecker, state);
          // console.info('Resolved type from Babel binding:', type?.toString() || 'undefined');
        }
      }
    }
  }

  return { origin, type };
}

export function getTypeForNodePath(
  nodePath: NodePath,
  typeChecker: ts.TypeChecker,
  state: TranspileState
): { type: ts.Type | null; origin: string | null } {
  // console.info('Getting type for nodePath:', nodePath.toString());

  // Step 1: Get the binding for the current node if it's an identifier
  let binding: Binding | undefined;
  let tsNode: ts.Node | undefined;
  let origin: string | null = null;
  let type: ts.Type | null = null;

  // Handle the current node in the path
  const currentNode = nodePath.node as any; // Cast to any to access tsNode if HSBabelNode
  if (currentNode.tsNode) {
    tsNode = currentNode.tsNode;
  } else {
    console.warn('No tsNode found for nodePath:', nodePath.toString());
    return { type: null, origin: null };
  }

  if (ts.isIdentifier(tsNode)) {
    binding = nodePath.scope.getBinding(tsNode.getText());
    if (binding) {
      const declaration = binding.path.node;
      if (isVariableDeclarator(declaration)) {
        const id = declaration.id;
        if (isIdentifier(id)) {
          origin = `const ${id.name}: ${getTypeAnnotation(binding.path, typeChecker, state)}`;
          // console.info('Found origin from Babel scope:', origin);
        }
      }
    }
  } else if (ts.isPropertyAccessExpression(tsNode) || ts.isElementAccessExpression(tsNode)) {
    // Handle property access (e.g., myNode.is, myNode.children) or array access (e.g., myNode.children[0])
    const objectNode = tsNode.expression;
    const propertyName = ts.isPropertyAccessExpression(tsNode) ? tsNode.name.getText() : undefined;
    const elementIndex = ts.isElementAccessExpression(tsNode) ? tsNode.argumentExpression?.getText() : undefined;

    if (ts.isIdentifier(objectNode)) {
      // Trace the object (e.g., myNode) via Babel scope
      binding = nodePath.scope.getBinding(objectNode.getText());
      if (binding) {
        origin = `Object ${objectNode.getText()} from ${getTypeAnnotation(binding.path, typeChecker, state)}`;
        // console.info('Found origin for object from Babel scope:', origin);
      }

      // Resolve the type of the object
      const objectType = getCachedType(typeChecker, objectNode);
      type = handleGenericType(objectType, typeChecker, state);

      if (type && (type as any).intrinsicName === 'error') {
        console.warn('Type error for object, attempting to resolve via binding');
        type = getTypeFromBinding(binding, typeChecker, state);
      }

      if (type) {
        if (propertyName) {
          // Resolve property type (e.g., myNode.is, myNode.children)
          const property = type.getProperty(propertyName);
          if (property) {
            type = getCachedTypeOfSymbolAtLocation(typeChecker, property, tsNode);
            origin = `Property ${propertyName} from ${type.toString()}`;
            // console.info('Resolved property type:', type.toString());
          } else if (type.symbol?.name === 'IHosannaView') {
            // Handle IHosannaView<T> (e.g., myNode.children)
            const typeArgs = typeChecker.getTypeArguments(type as ts.TypeReference);
            if (typeArgs && typeArgs.length > 0) {
              const stateType = typeArgs[0]; // T in IHosannaView<T>
              if (stateType) {
                const stateProperty = stateType.getProperty('state');
                if (stateProperty) {
                  const statePropType = getCachedTypeOfSymbolAtLocation(typeChecker, stateProperty, tsNode);
                  const prop = statePropType.getProperty(propertyName);
                  if (prop) {
                    type = getCachedTypeOfSymbolAtLocation(typeChecker, prop, tsNode);
                    origin = `Property ${propertyName} from IHosannaView<${stateType.toString()}>`;
                    // console.info('Resolved IHosannaView state property type:', type.toString());
                  }
                }
              }
            }
          }
        } else if (elementIndex) {
          // Handle array access (e.g., myNode.children[0])
          if (isArrayType(type)) {
            const elementType = getArrayElementType(type, typeChecker);
            if (elementType) {
              type = elementType;
              origin = `Element ${elementIndex} from array ${type.toString()}`;
              // console.info('Resolved array element type:', type.toString());
            }
          }
        }
      }
    }
  }

  // Step 2: Resolve the type if not already determined
  if (!type && tsNode) {
    type = getCachedType(typeChecker, tsNode);
    type = handleGenericType(type, typeChecker, state);

    if ((type as any).intrinsicName === 'error') {
      console.warn('Type error detected, attempting to resolve via parent or binding');
      if (binding) {
        type = getTypeFromBinding(binding, typeChecker, state);
      } else if (tsNode.parent) {
        type = getCachedType(typeChecker, tsNode.parent);
        type = handleGenericType(type, typeChecker, state);
      }
    }
  }

  // Fallback: If type is still unresolved, try to infer from ClassUtil
  if (!type) {
    console.warn('Could not resolve type, attempting to infer from ClassUtil');
    const potentialClasses = ['BaseView', 'IHosannaView'];
    for (const className of potentialClasses) {
      if (state.classUtil.knownClasses.has(className) || state.classUtil.getImplementingClasses(className).length > 0) {
        const concreteClass = state.classUtil.knownClasses.get(className);
        if (concreteClass) {
          const concreteTsNode = (concreteClass as any).tsNode as ts.ClassDeclaration;
          type = getCachedType(typeChecker, concreteTsNode.name!);
          origin = `Inferred from ${className}`;
          // console.info('Inferred type from ClassUtil:', type.toString());
          break;
        }
      }
    }
  }

  return { type, origin };
}

export function determineFieldTypesForMemberExpression(
  node: MemberExpression,
  typeChecker: ts.TypeChecker,
  state: TranspileState
) {
  // console.info('checking file', state.file.srcPath);

  if (node['fieldInfo']) {
    // console.info('Already have field info for', node['fieldInfo'], (node as any).tsNode.getText());
    return node['fieldInfo'];
  }
  // Cast the object node and validate its tsNode
  const objectNode = node.object as HSBabelNode;
  if (!objectNode.tsNode) {
    console.warn(`No tsNode for ${objectNode.tsNode.getText()}`);
    return;
  }

  // Extract the member name from the property
  const memberName = (node.property as Identifier).name as any;
  // Use getClassOrInterfaceInfosFromMemberExpressionObject to get class/interface info(s),
  // supporting nullable types (Class | undefined) and unions of classes (SubA | SubB).
  const infos = getClassOrInterfaceInfosFromMemberExpressionObject(
    objectNode.tsNode as ts.MemberExpression,
    typeChecker
  );

  if (infos.length === 0) {
    return undefined;
  }

  const resolveInfo = (info: ClassOrInterfaceInfo) => {
    const { declaration } = info;
    let className = info.name;
    if (
      className === 'IHosannaView' ||
      state.classUtil.getImplementingClasses('IHosannaView').includes(className)
    ) {
      className = state.classUtil.getMostExtendedClass('IHosannaView') || 'BaseView';
    }
    if (state.classUtil.knownClasses.has(className)) {
      return { className, fieldInfo: state.classUtil.getFieldInfo(className, memberName), structuralRead: false };
    }
    if (ts.isInterfaceDeclaration(declaration) && state.classUtil.knownInterfaces.has(className)) {
      const fieldInfo = state.classUtil.getInterfaceFieldInfo(className, memberName);
      return { className, fieldInfo, structuralRead: !!fieldInfo?.structuralRead };
    }
    return { className, fieldInfo: undefined, structuralRead: false };
  };

  if (infos.length === 1) {
    const resolved = resolveInfo(infos[0]);
    if (resolved.structuralRead) node['structuralRead'] = true;
    if (resolved.fieldInfo?.fieldType) {
      node['fieldInfo'] = resolved.fieldInfo;
      if (state.classUtil.knownClasses.has(resolved.className)) {
        node['_memberExpressionClassName'] = resolved.className;
      }
    }
    return;
  }

  const resolvedAll = infos.map(resolveInfo);
  if (resolvedAll.some(r => r.structuralRead)) {
    node['structuralRead'] = true;
    return;
  }
  const firstType = resolvedAll[0].fieldInfo?.fieldType;
  if (firstType && resolvedAll.every(r => r.fieldInfo?.fieldType === firstType)) {
    node['fieldInfo'] = resolvedAll[0].fieldInfo;
    if (state.classUtil.knownClasses.has(resolvedAll[0].className)) {
      node['_memberExpressionClassName'] = resolvedAll[0].className;
    }
    return;
  }
  if (resolvedAll.some(r => r.fieldInfo?.fieldType)) {
    node['structuralRead'] = true;
  }
}

/**
 * Returns true if the class or any of its parent classes has the @hs_struct decorator.
 * Used to detect ViewStruct and subclasses (e.g. _Button) for getter access handling.
 */
export function isStructClassOrSubclass(className: string, classUtil: ClassManager): boolean {
  let currentClass = classUtil.knownClasses.get(className);
  while (currentClass) {
    const decorators = (currentClass as any).decorators || [];
    const hasStruct = decorators.some((d: any) =>
      isCallExpression(d.expression) &&
      (d.expression.callee as Identifier)?.name === 'hs_struct'
    );
    if (hasStruct) return true;
    const superClass = (currentClass.superClass as Identifier)?.name;
    currentClass = superClass ? classUtil.knownClasses.get(superClass) : undefined;
  }
  return false;
}

/**
 * Interface to hold the declaration and name of a class or interface.
 */
interface ClassOrInterfaceInfo {
  declaration: ts.Declaration;
  name: string;
}

function extractClassOrInterfaceInfo(type: ts.Type): ClassOrInterfaceInfo | undefined {
  const symbol = type.getSymbol();
  if (symbol) {
    const declarations = symbol.getDeclarations();
    if (declarations && declarations.length > 0) {
      const declaration = declarations[0];
      if (ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration)) {
        return { declaration, name: symbol.getName() };
      }
    }
  }
  return undefined;
}

function getClassOrInterfaceInfosFromMemberExpressionObject(
  node: ts.Node,
  typeChecker: ts.TypeChecker
): ClassOrInterfaceInfo[] {
  let type: ts.Type;

  if (ts.isElementAccessExpression(node)) {
    // Get the type of the array (e.g., view.children)
    const arrayType = getCachedType(typeChecker, node.expression);
    const elementType = getArrayElementType(arrayType, typeChecker);
    if (elementType) {
      type = elementType; // Use the element type (e.g., IHosannaView<ViewState>)
    } else {
      type = getCachedType(typeChecker, node); // Fallback
    }
  } else {
    type = getCachedType(typeChecker, node);
  }

  const nonNullable = typeChecker.getNonNullableType(type);
  if (nonNullable.isUnion()) {
    const infos: ClassOrInterfaceInfo[] = [];
    for (const part of nonNullable.types) {
      if ((part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0) continue;
      const info = extractClassOrInterfaceInfo(part);
      if (!info) return [];
      infos.push(info);
    }
    return infos;
  }

  const single = extractClassOrInterfaceInfo(nonNullable);
  return single ? [single] : [];
}


export function getDestructuringInitializers(node: FunctionDeclaration | ClassMethod, state: TranspileState) {
  return node.params.reduce((accum, param) => {
    if (param['objectPatternInitializers']) {
      accum.push(...param['objectPatternInitializers']);
    }
    if (param['arrayPatternInitializers']) {
      accum.push(...param['arrayPatternInitializers']);
    }
    return accum;
  }, []);
}

/**
 * Climb up the Babel NodePath chain until we find a meaningful parent
 * like VariableDeclarator, AssignmentExpression, CallExpression, etc.
 */
/**
 * Returns true if the current node (NumericLiteral) is inside an `as roLongInteger` cast.
 * Used to suppress HS-1075 when literals like 4294967296 are explicitly cast.
 */
export function isNumericLiteralInRoLongIntegerCast(state: TranspileState): boolean {
  let current: NodePath | null = state.nodePath;
  while (current) {
    const node = current.node as any;
    if (node.type === 'TSAsExpression') {
      const ta = node.typeAnnotation;
      if (ta?.type === 'TSTypeReference' && ta.typeName?.type === 'Identifier' && ta.typeName.name === 'roLongInteger') {
        return true;
      }
    }
    current = current.parentPath;
  }
  return false;
}

export function findMeaningfulParentForTypeBabel(path: NodePath): NodePath | undefined {
  let current: NodePath | null = path;

  while (current) {
    if (current.isTSAsExpression() || current.isParenthesizedExpression()) {
      // climb up past "as" and parentheses
      current = current.parentPath;
      continue;
    }

    if (
      current.isVariableDeclarator() ||
      current.isAssignmentExpression() ||
      current.isObjectProperty() ||
      current.isCallExpression() ||
      current.isArrayExpression()
    ) {
      // STOP when we reach something meaningful
      return current;
    }

    current = current.parentPath; // climb anyway
  }

  return undefined; // not found
}

export function isIIFE(node: ts.CallExpression): boolean {
  let expr: any = node.expression;
  while (ts.isParenthesizedExpression(expr)) {
    expr = expr.expression;
  }

  const isFunc = ts.isFunctionExpression(expr) || ts.isArrowFunction(expr);

  // Optionally ensure it's directly inside a variable init or expression statement
  if (isFunc && node.parent) {
    return ts.isVariableDeclaration(node.parent) ||
      ts.isExpressionStatement(node.parent);
  }

  return isFunc;
}

export function isRootMemberExpression(nodePath: NodePath<MemberExpression> | NodePath<OptionalMemberExpression>): boolean {
  const parent = nodePath.parentPath.node;

  // Not part of a longer chain
  if (
    parent?.type === "MemberExpression" && parent.object === nodePath.node ||
    parent?.type === "OptionalMemberExpression" && parent.object === nodePath.node
  ) {
    return false;
  }

  return true;
}

/** Wrapper node types that may wrap an Identifier (e.g. (Promise).resolve() or (Date as any).now()) */
const EXPRESSION_WRAPPER_TYPES = new Set([
  'ParenthesizedExpression',
  'TSNonNullExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TypeCastExpression'
]);

/**
 * Returns true if the identifier is in a type-only position (e.g. return type, variable annotation).
 * In type positions, the identifier is not emitted as runtime code, so we should not emit
 * value-level diagnostics like PromiseNotSupported or dateNotSupported.
 */
export function isIdentifierInTypePosition(path: NodePath): boolean {
  const parent = path.parent;
  return !!(
    isTSTypeReference(parent) ||
    isTSTypeAnnotation(parent) ||
    isTSInterfaceDeclaration(parent) ||
    isTSPropertySignature(parent) ||
    (parent && typeof (parent as { type?: string }).type === 'string' && (parent as { type: string }).type === 'TSQualifiedName')
  );
}

/**
 * Returns true if the given identifier is the object of a MemberExpression or OptionalMemberExpression,
 * possibly through wrapper nodes like ParenthesizedExpression, TSNonNullExpression, TSAsExpression.
 * Used to avoid emitting "not supported" errors for Date.now(), Promise.resolve(), (Date).now(), Promise?.resolve(), etc.
 */
export function isObjectOfMemberOrOptionalMemberExpression(path: NodePath): boolean {
  let currentPath: NodePath | null = path;

  while (currentPath) {
    const parent = currentPath.parentPath?.node;
    if (!parent) return false;

    if (
      (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') &&
      (parent as { object: unknown }).object === currentPath.node
    ) {
      return true;
    }

    // If we're inside a wrapper (e.g. (Promise) where we're Promise), walk up to the wrapper and re-check
    if (EXPRESSION_WRAPPER_TYPES.has(parent.type) && (parent as { expression: unknown }).expression === currentPath.node) {
      currentPath = currentPath.parentPath;
      continue;
    }

    return false;
  }
  return false;
}

/**
 * Unwraps expression wrappers (ParenthesizedExpression, TSNonNullExpression, TSAsExpression, TSSatisfiesExpression, TypeCastExpression)
 * and returns the inner Identifier's name, or undefined if not found.
 * Used when extracting objectName from CallExpression callee.object for (Promise).resolve(), (Date as any).now(), etc.
 */
export function getIdentifierNameFromExpression(expr: { type?: string; name?: string; expression?: unknown } | null | undefined): string | undefined {
  let current = expr;
  while (current && typeof current === 'object') {
    if (current.type === 'Identifier' && typeof current.name === 'string') return current.name;
    if (EXPRESSION_WRAPPER_TYPES.has(current.type) && (current as { expression?: unknown }).expression) {
      current = (current as { expression: typeof current }).expression as typeof current;
      continue;
    }
    return undefined;
  }
  return undefined;
}

export function isValidBooleanEvaluationContext(path: NodePath): boolean {
  const parent = path.parent;
  const key = path.key;

  // Exclude left-hand side of assignments
  if (
    isAssignmentExpression(parent) &&
    key === 'left'
  ) {
    return false;
  }

  // Exclude the object in member or optional member expressions
  if (
    (isMemberExpression(parent) || isOptionalMemberExpression(parent)) &&
    key === 'object'
  ) {
    return false;
  }

  // Exclude callee in function calls
  if (
    (isCallExpression(parent) || isOptionalCallExpression(parent)) &&
    key === 'callee'
  ) {
    return false;
  }

  // Exclude object property keys if not computed
  if (
    isObjectProperty(parent) &&
    key === 'key' &&
    !parent.computed
  ) {
    return false;
  }

  // Exclude various type-related positions
  if (
    isTSTypeAnnotation(parent) ||
    isTSTypeReference(parent) ||
    isTSInterfaceDeclaration(parent) ||
    isTSPropertySignature(parent) ||
    isTSAsExpression(parent) ||
    isTSNonNullExpression(parent)
  ) {
    return false;
  }

  // Allow boolean-like evaluation contexts
  if (
    isLogicalExpression(parent) ||
    isConditionalExpression(parent) ||
    isIfStatement(parent) ||
    isWhileStatement(parent) ||
    isDoWhileStatement(parent) ||
    (isUnaryExpression(parent) && parent.operator === '!')
  ) {
    return true;
  }

  return false;
}

export function indentStatementsOverMultipleLines(elements: Node[], state: TranspileState) {
  let isFirst = false;
  const indentedElements = [];
  for (const element of elements) {
    if (!isFirst) {
      indentedElements.push(',');
    }
    // indentedElements.push(indentNode(element, element));
    indentedElements.push(element);
    if (!isFirst) {
      indentedElements.push(state.newline);
      isFirst = true;
    }
  }
  return elements;
}

export function getDefiningFunctionScope(varName: string, path: NodePath) {
  let scope = path.scope;

  while (scope) {
    // 🔥 Check if this scope has the variable as a local binding
    if (scope.hasOwnBinding(varName)) {
      return scope; // Found where it was declared
    }

    // Move up to the outer function scope
    scope = scope.parent;
  }

  return null; // Variable is global or from a module
}

export function getRootOfMemberExpression(
  expression: MemberExpression | OptionalMemberExpression
): MemberExpression | OptionalMemberExpression {
  let current: Expression = expression;

  while (true) {
    if (isMemberExpression(current) || isOptionalMemberExpression(current)) {
      // If the object is another member expression, continue traversing
      if (isMemberExpression(current.object) || isOptionalMemberExpression(current.object)) {
        current = current.object;
        continue;
      }
      // If the object is a CallExpression, traverse into its callee
      if (isCallExpression(current.object) || isOptionalCallExpression(current.object)) {
        const callee = (current.object as CallExpression | OptionalCallExpression).callee;
        if (isMemberExpression(callee) || isOptionalMemberExpression(callee)) {
          current = callee;
          continue;
        }
      }
      // If we reach here, current is the root MemberExpression or OptionalMemberExpression
      return current as MemberExpression | OptionalMemberExpression;
    }
    // If we encounter an unexpected type, return the original expression
    // This shouldn't happen given the input type constraint
    return expression;
  }
}
