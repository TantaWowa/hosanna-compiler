import ts, { isIdentifier } from 'typescript';
import { EmissionNode, HsTSNode, IteratorType, LogicalExpressionNodeType, ModuleItem } from './interfaces.js';
import { TranspileState } from './emitter/TranspileState';
import {
  BOOLEAN_NUMBER_BINARY_OPERATORS, EQUALITY_BINARY_OPERATORS, isBinaryExpression, isCallExpression,
  isClassDeclaration, isExportDefaultDeclaration, isExportNamedDeclaration, isLogicalExpression,
  isOptionalCallExpression, isThisExpression,
  type ClassDeclaration, type Declaration, type Expression, type Identifier, type MemberExpression, type NodePath,
} from './ir/index.js';
import { HsFile } from './HsFile.js';
import { chunks } from './emitter/EmitUtils.js';
import { isRequiredBrsNodeMethodAccess } from './emitter/brs-node-utils.js';
import { addTranspileDiagnostic } from './diagnosticUtils.js';
import { DiagnosticMessages } from './DiagnosticMessages.js';
import { shouldRenderAsEqualsTrue } from './emitter/node-rendering-utils.js';

export function isNodeArrayLike(state: TranspileState, sourceNode?: EmissionNode): boolean {
  const irNode = sourceNode || state.node;
  if (irNode.tsNode) {
    const type = getCachedType(state.file.typeChecker, irNode.tsNode);
    if (state.file.typeChecker.isArrayLikeType(type)) {
      return true;
    }
    // Explicitly check for RegExpExecArray and RegExpMatchArray - TypeScript's isArrayLikeType may not recognize them
    const typeName = type?.getSymbol()?.getName() || type?.symbol?.getName();
    if (typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray') {
      return true;
    }
  }
  return false;
}

export function getIteratorTypeForNode(state: TranspileState, fullyResolve = true, sourceNode?: EmissionNode): IteratorType {
  const irNode = sourceNode || state.node;
  const tsNode = irNode.tsNode;
  let iteratorType = IteratorType.None;

  if (!tsNode) {
    return IteratorType.None;
  }

  const nodeType = getCachedType(state.file.typeChecker, tsNode as ts.Node);
  //1. are we known array like type
  if (state.file.typeChecker.isArrayLikeType(nodeType)) {
    return IteratorType.Array;
  }

  //2. are we a call expression?
  if (isCallExpression(sourceNode)) {
    const tsCallexpression = findParentCallExpression(tsNode, state) as HsTSNode;

    if (tsCallexpression) {
      const callExpressionType = getCachedType(state.file.typeChecker, tsCallexpression);

      // Check if the node has callable signatures (e.g., it's a function or method)
      const callSignatures = callExpressionType.getCallSignatures();

      if (callSignatures.length > 0) {
        // Get the return type of the first callable signature
        const returnType = state.file.typeChecker.getReturnTypeOfSignature(callSignatures[0]);

        // console.info(">>> Return Type: " + state.file.typeChecker.typeToString(returnType));

        if (state.file.typeChecker.isArrayLikeType(returnType)) {
          return IteratorType.Array;
        }

        // If the return type is an IterableIterator, inspect the generic parameter
        const symbolName = returnType.symbol?.name;
        if (symbolName === 'IterableIterator') {
          // Get the type argument of the iterator (what is being iterated over)
          return getIteratorTypeForTypeAguments(returnType as ts.TypeReference, state)
        }
      }
    }
  }

  iteratorType = getIteratorTypeForTypeReference(nodeType as ts.TypeReference, state)
  if (iteratorType !== IteratorType.None && iteratorType !== IteratorType.OtherIterable) {
    return iteratorType;
  }

  return iteratorType
}

/** How to classify the RHS of `for...in` for diagnostics (not runtime). */
export type ForInRhsClass = 'plain' | 'sgnode' | 'unsupported';

function isSceneGraphNodeTypeLabel(name: string): boolean {
  return /ISG\w*Node|ISGN\w+|IBrsNode|ISGROSGNode|roSGNode/i.test(name);
}

export function isSceneGraphNodeType(state: TranspileState, node: EmissionNode | undefined): boolean {
  if (!node?.tsNode) {
    return false;
  }

  const checker = state.file.typeChecker;
  const type = checker.getNonNullableType(getCachedType(checker, node.tsNode));
  return isSceneGraphType(checker, state, type);
}

function isSceneGraphType(checker: ts.TypeChecker, state: TranspileState, type: ts.Type): boolean {
  if (!type || type.flags & ts.TypeFlags.Any || type.flags & ts.TypeFlags.Unknown) {
    return false;
  }

  if (type.isUnion()) {
    return type.types.some(part => isSceneGraphType(checker, state, checker.getNonNullableType(part)));
  }

  const declaration = state.tsInfo.interfaces.ISGROSGNode;
  const cached = state.sceneGraphTypes.get(type);
  if (cached && cached.declaration === declaration) return cached.matches;

  let matches = isSceneGraphNodeTypeLabel(type.getSymbol()?.name ?? '') || isSceneGraphNodeTypeLabel(checker.typeToString(type));
  if (!matches && declaration) {
    try {
      matches = checker.isTypeAssignableTo(type, getCachedType(checker, declaration));
    } catch {
      return false;
    }
  }
  state.sceneGraphTypes.set(type, { declaration, matches });
  return matches;
}

function isForInSceneGraphNode(type: ts.Type, visited?: Set<ts.Type>): boolean {
  if (type.isIntersection() && type.types.some(part => isForInSceneGraphNode(part, visited))) return true;

  if (isSceneGraphNodeTypeLabel(type.getSymbol()?.name ?? '') || isSceneGraphNodeTypeLabel(type.aliasSymbol?.name ?? '')) {
    if (type.flags & ts.TypeFlags.Object && (type as ts.ObjectType).objectFlags & ts.ObjectFlags.Mapped) return false;
    const indexedValue = type.getStringIndexType();
    return !indexedValue || typeHasAnyOrUnknown(indexedValue);
  }

  const bases = type.getBaseTypes();
  if (!bases?.length || visited?.has(type)) return false;
  visited ??= new Set();
  visited.add(type);
  return bases.some(base => base.getSymbol()?.name !== 'IBrsNode' && isForInSceneGraphNode(base, visited));
}

function classifyForInRhsType(type: ts.Type): ForInRhsClass {
  if (type.flags & ts.TypeFlags.Any || type.flags & ts.TypeFlags.Unknown) {
    return 'unsupported';
  }

  if (type.isUnion()) {
    const ut = type as ts.UnionType;
    const nonNullish = ut.types.filter(
      t => (t.flags & ts.TypeFlags.Undefined) === 0 && (t.flags & ts.TypeFlags.Null) === 0
    );
    if (nonNullish.length === 0) {
      return 'unsupported';
    }
    const parts = nonNullish.map(classifyForInRhsType);
    if (parts.some(p => p === 'unsupported')) {
      return 'unsupported';
    }
    if (parts.some(p => p === 'sgnode')) {
      return 'sgnode';
    }
    return 'plain';
  }

  if (isStrictBooleanType(type)) {
    return 'unsupported';
  }
  if (type.flags & ts.TypeFlags.NumberLike || type.flags & ts.TypeFlags.BigIntLike) {
    return 'unsupported';
  }
  if (type.flags & ts.TypeFlags.ESSymbolLike) {
    return 'unsupported';
  }

  if (type.flags & ts.TypeFlags.StringLike) {
    return 'plain';
  }

  if (isForInSceneGraphNode(type)) {
    return 'sgnode';
  }

  if (type.flags & ts.TypeFlags.Object || (type.isIntersection() && type.getStringIndexType())) {
    return 'plain';
  }

  return 'unsupported';
}

/**
 * Classifies the RHS expression of `for...in` for transpiler warnings.
 * Map/Set kinds from getIteratorTypeForNode are always unsupported for JS-like for-in.
 * SceneGraph node interfaces may be classified as OtherIterable; detect them before
 * treating OtherIterable as unsupported.
 */
export function classifyForInRhs(state: TranspileState, right: EmissionNode, iteratorType: IteratorType): ForInRhsClass {
  const tsNode = right.tsNode;
  if (!tsNode) {
    return 'unsupported';
  }
  const checker = state.file.typeChecker;
  const type = getCachedType(checker, tsNode);
  if (!type) {
    return 'unsupported';
  }
  const nonNull = checker.getNonNullableType(type);

  if (iteratorType === IteratorType.Map || iteratorType === IteratorType.Set) {
    return 'unsupported';
  }

  const detailed = classifyForInRhsType(nonNull);
  if (detailed === 'sgnode') {
    return 'sgnode';
  }

  if (iteratorType === IteratorType.OtherIterable) {
    if (detailed === 'plain') {
      return 'plain';
    }
    return 'unsupported';
  }

  return detailed;
}


export function isNodeReturnArrayLike(state: TranspileState, node: EmissionNode): boolean {
  const irNode = node || state.node;
  const tsNode = irNode.tsNode;

  if (tsNode) {
    const type = getCachedType(state.file.typeChecker, tsNode);

    // Check if the node has callable signatures
    const callSignatures = type.getCallSignatures();

    if (callSignatures.length > 0) {
      // Get the return type of the first callable signature
      const returnType = state.file.typeChecker.getReturnTypeOfSignature(callSignatures[0]);

      return state.file.typeChecker.isArrayLikeType(returnType);
    }
  }

  return false;
}

export function findParentCallExpression(tsNode: ts.Node, state: TranspileState): ts.CallExpression | ts.MemberExpression | undefined {

  // Walk up the tree to find the enclosing CallExpression or MemberExpression
  while (tsNode) {
    if (ts.isCallExpression(tsNode)) {
      return tsNode;
    }
    if (ts.isPropertyAccessExpression(tsNode)) {
      // Could be part of a chain like `set.values`
      return tsNode;
    }
    tsNode = tsNode.parent;
  }
  return undefined;
}

export function isAnyType(state: TranspileState, sourceNode?: EmissionNode): boolean {
  const irNode = sourceNode || state.node;
  if (irNode.tsNode) {
    const type = getCachedType(state.file.typeChecker, irNode.tsNode);
    // Use the type flags to check if the type is 'any'
    return (type.flags & ts.TypeFlags.Any) !== 0;
  }
}

/** True when the expression is typed `unknown` (top type / needs narrowing like `any` for equality codegen). */
export function isUnknownType(state: TranspileState, sourceNode?: EmissionNode): boolean {
  const irNode = sourceNode || state.node;
  if (irNode.tsNode) {
    const type = getCachedType(state.file.typeChecker, irNode.tsNode);
    return (type.flags & ts.TypeFlags.Unknown) !== 0;
  }
  return false;
}

/**
 * True when the checker type is `any` or `unknown`, including inside unions (e.g. `string | unknown`).
 * Prefer this for binary operands using the same `getTypeAtLocation` result as the rest of the expression.
 */
export function typeHasAnyOrUnknown(type: ts.Type | undefined): boolean {
  if (!type) return false;
  if (type.flags & ts.TypeFlags.Any) return true;
  if (type.flags & ts.TypeFlags.Unknown) return true;
  if (type.isUnion()) {
    return type.types.some((t) => typeHasAnyOrUnknown(t));
  }
  return false;
}

/** Non-computed or string-literal computed member name; undefined if dynamic. */
export function getDeclaredMemberNameFromMemberExpression(member: MemberExpression): string | undefined {
  if (!member.computed && member.property.type === 'Identifier') {
    return (member.property as Identifier).name;
  }
  if (member.computed && member.property.type === 'StringLiteral') {
    return (member.property as { value: string }).value;
  }
  return undefined;
}

/**
 * True when writing to a member that is not declared on the type and the object is a callable
 * reference that cannot hold dynamic properties on Roku (function pointer or non-class constructor type).
 */
export function shouldDiagnoseUndeclaredMemberWriteOnCallableReference(
  checker: ts.TypeChecker,
  objectExprTsNode: ts.Node | undefined,
  member: MemberExpression
): boolean {
  if (!objectExprTsNode) return false;
  const objType = getCachedType(checker, objectExprTsNode);
  if (objType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
  const apparent = checker.getApparentType(objType);
  const propName = getDeclaredMemberNameFromMemberExpression(member);
  if (propName !== undefined && apparent.getProperty(propName)) return false;

  const callSigs = apparent.getCallSignatures();
  const constructSigs = apparent.getConstructSignatures();

  // Pure constructor reference (e.g. `new () => T` without a class constructor symbol)
  if (constructSigs.length > 0 && callSigs.length === 0) {
    const sym = apparent.getSymbol();
    if (sym && sym.flags & ts.SymbolFlags.Class) {
      return false;
    }
    return true;
  }

  // Function pointer / callable value: has call signatures but is not a class constructor
  // (TS may not always set TypeFlags.Function / ObjectFlags.Function for all function types.)
  if (callSigs.length > 0 && constructSigs.length === 0) {
    const sym = apparent.getSymbol();
    if (sym && sym.flags & ts.SymbolFlags.Class) {
      return false;
    }
    return true;
  }

  return false;
}

export function isNodeAnyType(node: ts.Node, typeChcker: ts.TypeChecker): boolean {
  const type = typeChcker.getTypeAtLocation(node);
  return (type.flags & ts.TypeFlags.Any) !== 0;
}

export function isNodeOrReturnArrayLike(node: EmissionNode, state: TranspileState): boolean {
  return checkIfArrayLike((node as any).tsNode, state.file.typeChecker) || isNodeReturnArrayLike(state, node as EmissionNode)
}

function getIteratorTypeForTypeReference(typeReference: ts.TypeReference, state: TranspileState): IteratorType {
  const iterableTypeSymbolName = typeReference.symbol?.name;
  return getIteratorTypeForSymbolName(iterableTypeSymbolName, typeReference, state);
}

function getIteratorTypeForTypeAguments(typeReference: ts.TypeReference, state: TranspileState): IteratorType {
  const typeArguments = (typeReference as ts.TypeReference).typeArguments;
  if (typeArguments && typeArguments.length > 0) {
    const iterableType = typeArguments[0]; // First type argument is what is being iterated over
    // Check if the type argument is Set, Map, or some other iterable structure
    const iterableTypeSymbolName = iterableType.symbol?.name;
    return iterableTypeSymbolName ? getIteratorTypeForSymbolName(iterableTypeSymbolName, iterableType, state) : IteratorType.OtherIterable;
  }
  return IteratorType.None;
}

function getIteratorTypeForSymbolName(symbolName: string | undefined, iterableType: ts.Type, state: TranspileState): IteratorType {
  if (symbolName === 'Set') {
    return IteratorType.Set;
  } else if (symbolName === 'Map') {
    return IteratorType.Map;
  } else if (state.file.typeChecker.isArrayLikeType(iterableType)) {
    return IteratorType.Array;
  } else if (symbolName) {
    // Some other iterable type
    return IteratorType.OtherIterable;
  } else {
    return IteratorType.None;
  }
}

export function checkIfstaticMember(node: MemberExpression & EmissionNode, state: TranspileState): boolean {
  const tsNode = node.tsNode;

  if (!tsNode) {
    return false;
  }

  const typeChecker = state.file.typeChecker;
  const tsSymbol = getCachedTypeSymbol(typeChecker, tsNode);

  if (!tsSymbol) {
    return false;
  }

  // Check if the symbol is a class member
  if (tsSymbol.valueDeclaration && ts.isClassElement(tsSymbol.valueDeclaration)) {
    const modifiers = (tsSymbol.valueDeclaration as any).modifiers;
    if (modifiers && modifiers.some(mod => mod.kind === ts.SyntaxKind.StaticKeyword)) {
      return true;  // It's a static class field
    }
  }

  return false;
}

export function getHsModuleItemForStaticClassAccess(object: Identifier & EmissionNode, property: Identifier, state: TranspileState): undefined | ModuleItem {

  const tsNode = object.tsNode;

  if (!tsNode) return undefined;

  // 1. Check if we're a THIS expression in a static method
  if (isThisExpression(object)) {
    // Traverse up the AST to find the enclosing method or function
    const enclosingFunction = findEnclosingFunctionOrMethod(tsNode, state);
    if (!(enclosingFunction?.irNode as any)?.static) {
      return undefined;
    }
    const parentIR = (enclosingFunction?.parent as any)?.irNode;
    const classNode = (isClassDeclaration(parentIR)
      ? parentIR
      : (isExportNamedDeclaration(parentIR) || isExportDefaultDeclaration(parentIR))
        ? (parentIR as any).declaration
        : undefined) as (EmissionNode & ClassDeclaration) | undefined;

    if (classNode) {
      const className = classNode.id?.name;
      if (className) {
        const moduleItem = classNode.hsImportItem ?? state.file.moduleItems.get(className);
        if (moduleItem) return moduleItem as ModuleItem;
      }
    }
    addTranspileDiagnostic(DiagnosticMessages.staticMemberAccessWithThisNotSupported(), state);
  }

  //if we are pointing to a class, we will have the declaration
  // 2. are we a class reference, inside of the same?
  const classNode = object?.hsImportItem?.nodePath?.node as EmissionNode;
  if (isClassDeclaration(classNode)) {
    return classNode.hsImportItem as ModuleItem;
  }

  //the only other possibliity is that we imported this class.. let's see if we can resolve it
  if (object.hsImportItem) {

    const classReference = state.moduleManager.getClassDeclarationForReferenceText(object.hsImportItem.moduleName, object.hsImportItem.name);
    return classReference?.hsImportItem as ModuleItem;

  }
}

function findEnclosingFunctionOrMethod(tsNode: ts.Node, state: TranspileState): ts.FunctionLikeDeclaration | null {
  let current: ts.Node | undefined = tsNode;

  while (current) {
    if (ts.isFunctionLike(current)) {
      return current as any;  // Found the enclosing function or method
    }
    current = current.parent;  // Move up the AST
  }

  return null;  // No enclosing function or method found
}


/**
 * Retrieves the `ClassDeclaration` node associated with a given `ts.Identifier`.
 *
 * This function attempts to resolve the class declaration for a given identifier
 * by analyzing its symbol, declarations, and related constructs. It also handles
 * cases where the identifier is part of a variable declaration, a `new` expression,
 * or a property access expression.
 *
 * @param identifier - The TypeScript `Identifier` node for which the class declaration is to be retrieved.
 * @param state - The current transpilation state, which includes utilities and the TypeScript type checker.
 * @returns The `ClassDeclaration` node if found, or `undefined` if no class declaration could be resolved.
 */
export function getClassDeclarationFromIdentifier(identifier: ts.Node | undefined, state: TranspileState, isRecursing: boolean = false): ts.ClassDeclaration | undefined {
  if (!identifier) {
    return undefined;
  }
  const typeChecker = state.file.typeChecker;

  if (!ts.isIdentifier(identifier) && !ts.isPropertyAccessExpression(identifier)) {
    const type = getCachedType(typeChecker, identifier);
    const classDecl = type ? resolveTypeToClassDeclaration(type, state) : undefined;
    if (!classDecl) {
      console.debug("No ClassDeclaration found for expression:", identifier.getText(), "in file:", state.file.srcPath);
    }
    return classDecl;
  }

  // Get the symbol associated with the identifier
  const symbol = getCachedTypeSymbol(typeChecker, identifier);
  if (!symbol) {
    console.debug("No symbol found for identifier:", identifier.getText(), "in file:", state.file.srcPath);
    // Fallback: Try to get the type of the identifier directly
    const type = getCachedType(typeChecker, identifier);
    const classDecl = type ? resolveTypeToClassDeclaration(type, state) : undefined;
    if (classDecl) {
      return classDecl;
    }
    console.debug("Fallback type resolution failed for identifier:", identifier.getText());
    return undefined;
  }

  // Get the declarations from the symbol
  const declarations = symbol.getDeclarations();
  if (!declarations || declarations.length === 0) {
    console.debug("No declarations found for symbol:", symbol.getName());
    return undefined;
  }

  // Iterate through declarations to find a ClassDeclaration or resolve the type
  for (const declaration of declarations) {
    // If the declaration is a ClassDeclaration, return it directly
    if (ts.isClassDeclaration(declaration)) {
      return declaration as ts.ClassDeclaration;
    }

    if (ts.isPropertyDeclaration(declaration)) {
      return (declaration as ts.PropertyDeclaration).parent as ts.ClassDeclaration;
    }

    // Handle variable declarations with a type annotation or inferred type
    if (ts.isVariableDeclaration(declaration)) {
      const variableDecl = declaration as ts.VariableDeclaration;

      // Check if the variable has a type annotation (e.g., a: MyClass)
      if (variableDecl.type) {
        const type = typeChecker.getTypeFromTypeNode(variableDecl.type);
        const classDecl = resolveTypeToClassDeclaration(type, state);
        if (classDecl) {
          return classDecl;
        }
      }

      // If no type annotation, follow the initializer (e.g., a = classes[0])
      if (variableDecl.initializer) {
        if (ts.isNewExpression(variableDecl.initializer) && ts.isIdentifier(variableDecl.initializer.expression)) {
          return getClassDeclarationFromIdentifier(variableDecl.initializer.expression, state);
        }
        // Get the type of the initializer
        const initializerType = getCachedType(typeChecker, variableDecl.initializer);
        const classDecl = resolveTypeToClassDeclaration(initializerType, state);
        if (classDecl) {
          return classDecl;
        }
      }
    }

    // Handle type references (e.g., MyClass in a type annotation)
    if (ts.isTypeReferenceNode(declaration)) {
      const typeName = (declaration as ts.TypeReferenceNode).typeName;
      if (ts.isIdentifier(typeName)) {
        const classDeclaration = state.classUtil.knownClasses.get(typeName.text);
        if (classDeclaration) {
          return (classDeclaration as any).tsNode;
        }
      }
    }
    const initializerType = getCachedType(typeChecker, declaration);
    const classDecl = resolveTypeToClassDeclaration(initializerType, state);
    if (classDecl) {
      return classDecl;
    }

  }

  // Handle cases where the identifier is part of an ElementAccessExpression (e.g., classes[0])
  if (ts.isElementAccessExpression(identifier.parent)) {
    const elementAccess = identifier.parent;
    const baseExpression = elementAccess.expression;
    // Get the type of the element access expression (e.g., type of classes[0])
    const elementType = getCachedType(typeChecker, elementAccess);
    const classDecl = resolveTypeToClassDeclaration(elementType, state);
    if (classDecl) {
      return classDecl;
    }
    // Fallback to the base identifier (e.g., classes)
    if (ts.isIdentifier(baseExpression)) {
      return getClassDeclarationFromIdentifier(baseExpression, state);
    }
  }

  // Handle cases where the identifier is a property access expression (e.g., obj.prop)
  if (ts.isPropertyAccessExpression(identifier.parent)) {
    const propertyAccess = identifier.parent;
    if (ts.isIdentifier(propertyAccess.expression) && propertyAccess.expression !== identifier) {
      return getClassDeclarationFromIdentifier(propertyAccess.expression, state);
    }
  }
  if (ts.isPropertyAccessExpression(identifier) && !isRecursing) {
    const propertyAccess = identifier;
    // if (ts.isIdentifier(propertyAccess)) {
    return getClassDeclarationFromIdentifier(propertyAccess, state, true);
    // }
  }

  // Special case: handle `this.prop` style references
  if (ts.isPropertyAccessExpression(identifier.parent)) {
    const propertyAccess = identifier.parent;

    // Check if it's a `this.` reference
    if (propertyAccess.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return (state.currentClass as any)?.tsNode;
    }
  }


  console.debug("No ClassDeclaration found for identifier:", identifier.getText(), ' from: ', identifier.parent.getText());
  return undefined;
}

// Helper function to resolve a type to a ClassDeclaration
function resolveTypeToClassDeclaration(type: ts.Type, state: TranspileState): ts.ClassDeclaration | undefined {
  const typeChecker = state.file.typeChecker;

  // Handle array types (e.g., MyClass[])
  if (typeChecker.isArrayType(type)) {
    const elementType = (type as any).typeArguments?.[0] as ts.Type;
    if (elementType) {
      return resolveTypeToClassDeclaration(elementType, state);
    }
  }

  // Get the symbol for the type
  const symbol = type.getSymbol();
  if (!symbol) {
    console.debug("No symbol found for type:", typeChecker.typeToString(type));
    return undefined;
  }

  // Get the declarations for the type
  const declarations = symbol.getDeclarations();
  if (!declarations || declarations.length === 0) {
    console.debug("No declarations found for type symbol:", symbol.getName());
    return undefined;
  }

  // Look for a ClassDeclaration
  for (const declaration of declarations) {
    if (ts.isClassDeclaration(declaration)) {
      return declaration as ts.ClassDeclaration;
    }
  }

  // If the type is a type reference, look up the class in knownClasses
  const typeName = symbol.getName();
  const classDeclaration = state.classUtil.knownClasses.get(typeName);
  if (classDeclaration) {
    return (classDeclaration as any).tsNode;
  }

  return undefined;
}

const stringLikeTypes = new WeakMap<ts.Type, boolean>();
const numberLikeTypes = new WeakMap<ts.Type, boolean>();

export function isStringType(node: EmissionNode, file: HsFile): boolean {
  const type = getCachedType(file.typeChecker, node.tsNode);
  return (type.getFlags() & ts.TypeFlags.String) !== 0;
}

// Helper function to check if a type is number-like
export function _isTsTypeNumberLikeType(type: ts.Type, typeChecker: ts.TypeChecker) {
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) {
    return true;
  }

  const numberType = typeChecker.getNumberType();
  // Check if the type is assignable to the string type
  if (typeChecker.isTypeAssignableTo(type, numberType) && (type.flags & ts.TypeFlags.Any) === 0) {
    return true;
  }

  // Check if it's an enum with a number type
  if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
    const enumDeclaration = type.symbol.declarations[0];
    if (enumDeclaration && ts.isEnumDeclaration(enumDeclaration)) {
      for (const member of enumDeclaration.members) {
        const memberType = getCachedType(typeChecker, member);
        if ((memberType.flags & ts.TypeFlags.NumberLike) === 0) {
          return false;
        }
      }
      return true;
    }
  }


  for (const subType of (type as any).types || []) {
    if (typeChecker.isTypeAssignableTo(subType, numberType) && (subType.flags & ts.TypeFlags.Any) === 0) {
      return true;
    }
  }
  return false;
}


export function isTsTypeNumberLikeType(type: ts.Type, typeChecker: ts.TypeChecker): boolean {
  const cached = numberLikeTypes.get(type);
  if (cached !== undefined) return cached;
  const result = checkNumberLikeType(type, typeChecker);
  numberLikeTypes.set(type, result);
  return result;
}

function checkNumberLikeType(type: ts.Type, typeChecker: ts.TypeChecker): boolean {
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) {
    return true;
  }

  const numberType = typeChecker.getNumberType();

  // Explicitly check for number type assignability
  if (
    typeChecker.isTypeAssignableTo(type, numberType) &&
    (type.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) === 0 && // Ensure it's not a string
    (type.flags & ts.TypeFlags.Any) === 0 // Ensure it's not any
  ) {
    return true;
  }

  // Ensure enum members are numeric
  if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
    const enumDeclaration = type.symbol.declarations[0];
    if (enumDeclaration && ts.isEnumDeclaration(enumDeclaration)) {
      for (const member of enumDeclaration.members) {
        const memberType = getCachedType(typeChecker, member);
        if ((memberType.flags & ts.TypeFlags.NumberLike) === 0) {
          return false;
        }
      }
      return true;
    }
  }

  // Handle union types properly
  if ((type as ts.UnionType).types) {
    return (type as ts.UnionType).types.every(subType =>
      isTsTypeNumberLikeType(subType, typeChecker)
    );
  }

  return false;
}

export function isTsTypeStringLikeType(type: ts.Type, typeChecker: ts.TypeChecker): boolean {
  const cached = stringLikeTypes.get(type);
  if (cached !== undefined) return cached;
  const result = checkStringLikeType(type, typeChecker);
  stringLikeTypes.set(type, result);
  return result;
}

function checkStringLikeType(type: ts.Type, typeChecker: ts.TypeChecker): boolean {
  const stringType = typeChecker.getStringType();

  // Check if the type is assignable to the string type
  if (typeChecker.isTypeAssignableTo(type, stringType) && (type.flags & ts.TypeFlags.Any) === 0) {
    return true;
  }

  for (const subType of (type as any).types || []) {
    if (typeChecker.isTypeAssignableTo(subType, stringType) && (subType.flags & ts.TypeFlags.Any) === 0) {
      return true;
    }
  }

  // // Check if the type is an enum and if its members are string-like
  // Check if it's an enum with a string type
  if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
    const enumDeclaration = type.symbol.declarations[0];
    if (enumDeclaration && ts.isEnumDeclaration(enumDeclaration)) {
      for (const member of enumDeclaration.members) {
        const memberType = getCachedType(typeChecker, member);
        if (!typeChecker.isTypeAssignableTo(memberType, stringType)) {
          return false;
        }
      }
      return true;
    }
  }

  return false;
}

// Helper function to check if a type is boolean-like
export function isTsTypeBooleanLikeType(type: ts.Type) {
  return (type.flags & ts.TypeFlags.BooleanLike) !== 0;
}

export function isAsyncFunctionPointerType(type: ts.Type | undefined, checker: ts.TypeChecker): boolean {
  if (!type) return false;
  const name = (type.aliasSymbol && type.aliasSymbol.getName()) || (type.symbol && type.symbol.getName());
  if (name === 'AsyncFunctionPointer') {
    return true;
  }
  const union = (type as ts.UnionType).types as ts.Type[] | undefined;
  if (union && union.length > 0) {
    return union.some(t => isAsyncFunctionPointerType(t, checker));
  }
  return false;
}

export function getCallSignaturesForCallExpression(sourceNode: EmissionNode, tsNode: ts.Node, state: TranspileState): readonly ts.Signature[] {
  if (isCallExpression(sourceNode)) {
    const tsCallexpression = findParentCallExpression(tsNode, state) as HsTSNode;

    if (tsCallexpression) {
      const callExpressionType = getCachedType(state.file.typeChecker, tsCallexpression);

      return callExpressionType.getCallSignatures();
    }
  }
}

export function isNullableType(type: ts.Type, typeChecker: ts.TypeChecker, declarationNode?: ts.Node): boolean {
  // Step 1: Basic check
  if (type.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) return true;
  if (type.isUnion() && type.types.some(t => t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null))) {
    return true;
  }

  // Step 2: Variable declaration fallback
  if (declarationNode && ts.isVariableDeclaration(declarationNode) && declarationNode.type) {
    const declaredType = declarationNode.type;
    if (
      ts.isUnionTypeNode(declaredType) &&
      declaredType.types.some(t => t.kind === ts.SyntaxKind.UndefinedKeyword || t.kind === ts.SyntaxKind.NullKeyword)
    ) {
      return true;
    }
  }

  // ✅ Step 3: Check if this is a property access on an optional field
  if (declarationNode && ts.isPropertyAccessExpression(declarationNode)) {
    const symbol = getCachedTypeSymbol(typeChecker, declarationNode.name);
    if (symbol?.declarations) {
      for (const decl of symbol.declarations) {
        if (
          ts.isPropertySignature(decl) &&
          (decl.questionToken || (decl.type && isNullableType(typeChecker.getTypeFromTypeNode(decl.type), typeChecker)))
        ) {
          return true;
        }
      }
    }
  }

  if ((declarationNode as any)?.questionToken) {
    return true; // This is an optional property
  }

  return false;
}

export function getDeclarationNode(node: ts.Node, checker: ts.TypeChecker): ts.Declaration | undefined {
  const symbol = getCachedTypeSymbol(checker, node);
  if (symbol?.declarations?.length) return symbol.declarations[0];
  const target = (node as ts.Node & { expression?: ts.Expression }).expression;
  return target && getCachedTypeSymbol(checker, target)?.declarations?.[0];
}

export function isStateField(node: Pick<EmissionNode, 'tsNode'>, state: TranspileState): boolean {
  if (node.tsNode) {
    const symbol = getCachedTypeSymbol(state.file.typeChecker, node.tsNode);
    const declaration = symbol?.declarations?.[0];
    return isAnnotatedWith(declaration as any, 'state') || isAnnotatedWith(declaration as any, 'layoutState')
  }
  return false;
}

// True when tsNode is a property access on an OPTIONAL property (declared with
// `?:`, including mapped-type optionality like Partial<Record<K, boolean>>).
// Optionality is checked on the SYMBOL (ts.SymbolFlags.Optional) because with
// strictNullChecks:false the checker erases `| undefined` from the TYPE, so
// type-based nullability checks miss it — but the property can still be absent
// at runtime, yielding Invalid in a BrightScript IF-clause.
export function isOptionalPropertyAccess(tsNode: ts.Node | undefined, typeChecker: ts.TypeChecker): boolean {
  if (!tsNode || !ts.isPropertyAccessExpression(tsNode)) {
    return false;
  }
  const symbol = getCachedTypeSymbol(typeChecker, tsNode.name);
  return !!(symbol && (symbol.flags & ts.SymbolFlags.Optional));
}

function unwrapTransparentExpression(tsNode: ts.Node | undefined): ts.Node | undefined {
  let current = tsNode;
  while (current) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current)
    ) {
      current = current.expression;
    } else {
      break;
    }
  }
  return current;
}

function isExplicitPlainBooleanAnnotation(typeNode: ts.TypeNode | undefined): boolean {
  return !!typeNode && typeNode.kind === ts.SyntaxKind.BooleanKeyword;
}

function functionBodyReturnsValuePreservingLogicalResult(
  body: ts.ConciseBody,
  typeChecker: ts.TypeChecker,
  visited: Set<ts.Node>
): boolean {
  if (!ts.isBlock(body)) {
    return isValuePreservingLogicalExpressionResult(body, typeChecker, visited);
  }
  let found = false;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (ts.isFunctionLike(child)) return;
    if (ts.isReturnStatement(child)) {
      if (child.expression && isValuePreservingLogicalExpressionResult(child.expression, typeChecker, visited)) {
        found = true;
      }
      return;
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(body, visit);
  return found;
}

// True when a condition expression resolves to a value-preserving logical
// expression (`&&`, `||`, or `??`) — directly, via an unannotated variable/property
// initialized from one, or via a call to an unannotated helper returning one.
// With strictNullChecks:false, TypeScript can infer plain `boolean` for
// `const restore = saved && saved.key === key && saved.loaded === true`, even
// though the emitted `hs_logical_chain(...)` returns `invalid` (or another
// falsy operand like `0` or `""`) when `saved` is unset, causing Roku `&h18`
// when passed uncoerced into `if __hsCondition then`.
export function isValuePreservingLogicalExpressionResult(
  tsNode: ts.Node | undefined,
  typeChecker: ts.TypeChecker,
  visited: Set<ts.Node> = new Set()
): boolean {
  const unwrapped = unwrapTransparentExpression(tsNode);
  if (!unwrapped || visited.has(unwrapped)) {
    return false;
  }
  visited.add(unwrapped);

  if (ts.isBinaryExpression(unwrapped)) {
    const op = unwrapped.operatorToken.kind;
    return (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken
    );
  }

  if (ts.isConditionalExpression(unwrapped)) {
    return (
      isValuePreservingLogicalExpressionResult(unwrapped.whenTrue, typeChecker, visited) ||
      isValuePreservingLogicalExpressionResult(unwrapped.whenFalse, typeChecker, visited)
    );
  }

  if (ts.isCallExpression(unwrapped)) {
    const signature = typeChecker.getResolvedSignature(unwrapped);
    const sigDecl = signature?.declaration;
    if (
      sigDecl &&
      !visited.has(sigDecl) &&
      (ts.isFunctionDeclaration(sigDecl) ||
        ts.isFunctionExpression(sigDecl) ||
        ts.isArrowFunction(sigDecl) ||
        ts.isMethodDeclaration(sigDecl)) &&
      sigDecl.body &&
      !isExplicitPlainBooleanAnnotation(sigDecl.type)
    ) {
      visited.add(sigDecl);
      return functionBodyReturnsValuePreservingLogicalResult(sigDecl.body, typeChecker, visited);
    }
    return false;
  }

  if (ts.isIdentifier(unwrapped) || ts.isPropertyAccessExpression(unwrapped)) {
    let symbol = ts.isPropertyAccessExpression(unwrapped)
      ? getCachedTypeSymbol(typeChecker, unwrapped.name)
      : getCachedTypeSymbol(typeChecker, unwrapped);
    if (symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      symbol = typeChecker.getAliasedSymbol(symbol);
    }
    const declarations = symbol?.declarations;
    if (!declarations) {
      return false;
    }
    for (const decl of declarations) {
      if (visited.has(decl)) {
        continue;
      }
      visited.add(decl);
      if (ts.isVariableDeclaration(decl)) {
        if (!isExplicitPlainBooleanAnnotation(decl.type) && decl.initializer) {
          if (isValuePreservingLogicalExpressionResult(decl.initializer, typeChecker, visited)) {
            return true;
          }
        }
      } else if (ts.isPropertyAssignment(decl)) {
        if (isValuePreservingLogicalExpressionResult(decl.initializer, typeChecker, visited)) {
          return true;
        }
      } else if (ts.isShorthandPropertyAssignment(decl)) {
        const valueSymbol = typeChecker.getShorthandAssignmentValueSymbol(decl);
        for (const valueDecl of valueSymbol?.declarations ?? []) {
          if (
            ts.isVariableDeclaration(valueDecl) &&
            !isExplicitPlainBooleanAnnotation(valueDecl.type) &&
            valueDecl.initializer &&
            isValuePreservingLogicalExpressionResult(valueDecl.initializer, typeChecker, visited)
          ) {
            return true;
          }
        }
      } else if (ts.isPropertyDeclaration(decl)) {
        if (!isExplicitPlainBooleanAnnotation(decl.type) && decl.initializer) {
          if (isValuePreservingLogicalExpressionResult(decl.initializer, typeChecker, visited)) {
            return true;
          }
        }
      } else if (ts.isBindingElement(decl)) {
        if (decl.initializer && isValuePreservingLogicalExpressionResult(decl.initializer, typeChecker, visited)) {
          return true;
        }
      }
    }
  }

  return false;
}

// Comparisons always produce booleans. A TS boolean type alone isn't enough:
// optional access and missing array elements can still yield invalid on Roku.
export function hasOnlyComparisons(node: Expression): boolean {
  if (node.type === 'LogicalExpression') {
    return node.operator !== '??' && hasOnlyComparisons(node.left) && hasOnlyComparisons(node.right);
  }
  return node.type === 'BinaryExpression' &&
    (EQUALITY_BINARY_OPERATORS.includes(node.operator) || BOOLEAN_NUMBER_BINARY_OPERATORS.includes(node.operator));
}

function isStandardCollection(type: ts.Type): boolean {
  const owner = type.getSymbol()?.declarations?.[0];
  if (!owner || !ts.isInterfaceDeclaration(owner) || !owner.getSourceFile().hasNoDefaultLib) return false;
  const name = owner.name.text;
  return name === 'Map' || name === 'Set' || name === 'ReadonlyMap' || name === 'ReadonlySet';
}

// Non-assignability alone does not prove safety for unresolved type parameters.
// For example, an empty string satisfies { length: T } when T is number.
function excludesPrimitiveValues(type: ts.Type, checker: ts.TypeChecker): boolean {
  const string = checker.getStringType();
  const primitives = [string, checker.getNumberType(), checker.getBooleanType()];
  if (primitives.some(primitive => checker.isTypeAssignableTo(primitive, type))) return false;
  if (type.getStringIndexType()) return true;

  const required = type.getProperties().filter(property => !(property.flags & ts.SymbolFlags.Optional));
  if (primitives.every(primitive => required.some(property => !primitive.getProperty(property.name)))) {
    return true;
  }

  // Strings have a numeric index signature. Record<number, T> is only safe
  // when its elements are known to exclude strings.
  const element = type.getNumberIndexType();
  if (!element) return false;
  if (element.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike)) return true;
  return !!(element.flags & ts.TypeFlags.Object) && element.getProperties().some(property =>
    !(property.flags & ts.SymbolFlags.Optional) && !string.getProperty(property.name));
}

// An unset local is distinct from invalid on Roku. Use the declared type, since
// control-flow narrowing can hide a primitive alternative at the condition.
export function isReferenceCondition(node: EmissionNode, state: TranspileState): boolean {
  const expr = node.tsNode;
  if (!expr || (!ts.isIdentifier(expr) && !ts.isPropertyAccessExpression(expr))) return false;

  const checker = state.file.typeChecker;
  const decl = getCachedTypeSymbol(checker, expr)?.valueDeclaration;
  if (!decl || !(ts.isPropertyDeclaration(decl) || ts.isPropertySignature(decl) ||
      ts.isParameter(decl) || (ts.isVariableDeclaration(decl) && decl.initializer))) return false;
  if (isStateField(node, state)) return false;
  if (ts.isVariableDeclaration(decl) && expr.pos < decl.end && expr.getSourceFile() === decl.getSourceFile()) {
    return false;
  }
  if (!ts.isPropertySignature(decl) && decl.initializer && decl.type) {
    const initial = getCachedType(checker, decl.initializer);
    if (initial.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
  }

  // Read inferred types at the declaration, before any narrowing at the use site.
  const declaredType = decl.type ? checker.getTypeFromTypeNode(decl.type) : getCachedType(checker, decl.name);
  const type = checker.getNonNullableType(declaredType);
  if (!(type.flags & ts.TypeFlags.Object) || isValuePreservingLogicalExpressionResult(expr, checker)) return false;
  if (isStandardCollection(type)) return true;
  if (!decl.type) return false;
  if (checker.isArrayType(type) || checker.isTupleType(type)) return true;
  if (type.getCallSignatures().length || type.getConstructSignatures().length) return false;

  const owner = type.getSymbol()?.declarations?.[0];
  if (!owner) return false;
  if (owner.getSourceFile().hasNoDefaultLib) {
    // Record is a mapped type. Its original declaration also survives a local alias.
    if (!ts.isMappedTypeNode(owner) || !ts.isTypeAliasDeclaration(owner.parent) || owner.parent.name.text !== 'Record') {
      return false;
    }
  } else {
    if (!(ts.isClassDeclaration(owner) || ts.isInterfaceDeclaration(owner) || ts.isTypeLiteralNode(owner))) return false;
    if (type.getProperties().length === 0) return false;
  }

  return excludesPrimitiveValues(type, checker);
}

// Use the operand's actual emission mode. A boolean annotation alone cannot
// rule out invalid at runtime, e.g. for a missing field or an unchecked call.
function emitsBooleanOperand(node: Expression): boolean {
  const metadata = node['logicalChainMetadata'];
  if (metadata?.isLogicalChain || node['hsAsyncGuardSlot']) return false;
  if (node.type === 'LogicalExpression') {
    return node.operator !== '??' && metadata?.isBooleanOnly === true &&
      emitsBooleanOperand(node.left) && emitsBooleanOperand(node.right);
  }
  const mode = metadata?.renderMode;
  if (mode === LogicalExpressionNodeType.Truthy || mode === LogicalExpressionNodeType.EqualsTrue) return true;
  if (mode !== LogicalExpressionNodeType.AsIs) return false;
  return node.type === 'BooleanLiteral' || hasOnlyComparisons(node) ||
    (node.type === 'UnaryExpression' && node.operator === '!' && !node['isBooleanCoalescing']);
}

export function getNullSafeTrueValueChunks(node: Node & EmissionNode, state: TranspileState) {
  // Required methods on native Roku objects are guaranteed by their interface,
  // but evaluating the method reference itself (e.g. roScreen.GetWidth) can
  // crash on physical devices.
  if (node.type === 'MemberExpression' && isRequiredBrsNodeMethodAccess(node, state)) {
    return ['true'];
  }

  // Equality comparisons (===, !==) always return boolean, never invalid.
  // Do not wrap with (true = ...) - that marshalling is for expressions that can return invalid.
  if (isBinaryExpression(node) && (node.operator === '===' || node.operator === '!==')) {
    return chunks(node);
  }

  // JS && / || yield an OPERAND VALUE (possibly invalid/undefined), and the
  // BRS lowering (hs_logical_chain) preserves that value semantics — so the
  // condition can be invalid at runtime regardless of the TS-inferred type,
  // and a raw BRS `if` rejects invalid ('roInvalid is used in IF-clause').
  // Drop only the outer coercion when every emitted operand is boolean.
  if (isLogicalExpression(node)) {
    if (node['logicalChainMetadata']?.isBooleanOnly && !node['hsAsyncGuardSlot'] && hasOnlyComparisons(node)) {
      return chunks(node);
    }
    if (emitsBooleanOperand(node)) return ['(', ...chunks(node), ')'];
    return [
      `hs_truthy(`,
      ...chunks(node),
      `)`
    ];
  }

  if (isReferenceCondition(node, state)) {
    return ['(', ...chunks(node), ' <> invalid)'];
  }

  const testType = getCachedType(state.file.typeChecker, node.tsNode);
  if (
    isStateField(node, state) ||
    !isTsTypeBooleanLikeType(testType) ||
    isValuePreservingLogicalExpressionResult(node.tsNode, state.file.typeChecker)
  ) {
    return [
      `hs_truthy(`,
      ...chunks(node),
      `)`
    ];
  } else {
    //check to ensure it's not an optional chain.. if it is, we need to wrap it in a true =
    // Element access (obj[key]) can return invalid at runtime when key doesn't exist.
    // Optional-property access (obj.maybeKey where maybeKey is `?:`) can also be
    // absent at runtime even when the checker reports plain `boolean` (e.g. with
    // strictNullChecks:false), so it needs the same (true = ...) coercion —
    // matching TS truthiness exactly for boolean|undefined|null.
    const checker = state.file.typeChecker;
    const isNullable = isNullableType(testType, checker, getDeclarationNode(node.tsNode, checker));
    if (isNullable || isOptionalPropertyAccess(node.tsNode, state.file.typeChecker) || isOptionalChained(node.tsNode) || ts.isElementAccessExpression(node.tsNode)) {
      // BRS compares left to right: group a binary operand before comparing it to true.
      const valueChunks = isBinaryExpression(node) ? ['(', ...chunks(node), ')'] : chunks(node);
      return [
        `(true = `,
        ...valueChunks,
        ')'
      ];
    } else {
      return chunks(node);
    }
  }
}

export function checkIfArrayLike(paramNode: ts.ParameterDeclaration, typeChecker: ts.TypeChecker): boolean {
  const paramType = getCachedType(typeChecker, paramNode);
  if (typeChecker.isArrayLikeType(paramType)) {
    return true;
  }
  // Explicitly check for RegExpExecArray and RegExpMatchArray - TypeScript's isArrayLikeType may not recognize them
  const typeName = paramType?.getSymbol()?.getName() || paramType?.symbol?.getName();
  if (typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray') {
    return true;
  }
  return false;
}

export function isStrictBooleanType(type: ts.Type | undefined): boolean {
  return !!type && ((type.flags & ts.TypeFlags.Boolean) !== 0 || (type.flags & ts.TypeFlags.BooleanLiteral) !== 0);
}


export function isNestedType(node: ts.Node): boolean {
  switch (node.kind) {
    case ts.SyntaxKind.ClassDeclaration:
    case ts.SyntaxKind.ClassExpression:
    case ts.SyntaxKind.InterfaceDeclaration:
    case ts.SyntaxKind.EnumDeclaration:
    case ts.SyntaxKind.ModuleDeclaration:
    case ts.SyntaxKind.TypeAliasDeclaration:
      return !ts.isSourceFile(node.parent);
    default:
      return false;
  }
}

const objectContexts = new Map<ts.ObjectLiteralExpression, ts.Type | null>();

export function getObjectContext(checker: ts.TypeChecker, node: ts.ObjectLiteralExpression): ts.Type | undefined {
  const cached = objectContexts.get(node);
  if (cached !== undefined) return cached ?? undefined;
  const type = checker.getContextualType(node);
  objectContexts.set(node, type ?? null);
  return type;
}

const typeCache = new Map<ts.Node | undefined, ts.Type>();

export function getCachedType(typeChecker: ts.TypeChecker, tsNode: ts.Node): ts.Type | undefined {
  let type = typeCache.get(tsNode);
  if (!type) {
    type = typeChecker.getTypeAtLocation(tsNode);
    typeCache.set(tsNode, type);
  }
  return type;
}

const typeSymbolCache = new Map<ts.Node, ts.Symbol | null>();

export function hasCachedClassMember(name: ts.MemberName): boolean {
  const declaration = typeSymbolCache.get(name)?.valueDeclaration;
  return !!declaration && ts.isClassLike(declaration.parent);
}

export function getCachedTypeSymbol(typeChecker: ts.TypeChecker, tsNode: ts.Node): ts.Symbol | undefined {
  if (!tsNode) return;
  const key = ts.isPropertyAccessExpression(tsNode) ? tsNode.name : tsNode;
  const cached = typeSymbolCache.get(key);
  if (cached !== undefined) return cached ?? undefined;
  const symbol = typeChecker.getSymbolAtLocation(key);
  typeSymbolCache.set(key, symbol ?? null);
  return symbol;
}

const typeSymbolAtLocationCache = new Map<ts.Node, Map<ts.Symbol, ts.Type>>();

export function getCachedTypeOfSymbolAtLocation(
  typeChecker: ts.TypeChecker,
  symbol: ts.Symbol,
  tsNode: ts.Node
): ts.Type | undefined {
  if (!symbol || !tsNode) return undefined;

  // Get or create inner Map for tsNode
  let symbolMap = typeSymbolAtLocationCache.get(tsNode);
  if (!symbolMap) {
    symbolMap = new Map<ts.Symbol, ts.Type>();
    typeSymbolAtLocationCache.set(tsNode, symbolMap);
  }

  // Check cache for symbol
  let type = symbolMap.get(symbol);
  if (!type) {
    type = typeChecker.getTypeOfSymbolAtLocation(symbol, tsNode);
    symbolMap.set(symbol, type);
  }

  return type;
}


export function isBooleanReceiver(nodePath: NodePath, state: TranspileState): boolean {
  const parent = nodePath.parent;

  const parentTsNode = (parent as any)?.tsNode;
  const rootParent = findMeaningfulParentForType((nodePath.node as any)?.tsNode);

  if (!parentTsNode) {
    console.warn("tsNode is missing for node:", nodePath.node);
  }

  let parentReceiverType = getParentReceiverType(rootParent, state, nodePath.node);
  if (!parentReceiverType) {
    parentReceiverType = getParentReceiverType(parentTsNode, state, nodePath.node);
  }

  const returnValue = isStrictBooleanType(parentReceiverType) ||
    (parentTsNode && (ts.isIfStatement(parentTsNode) || ts.isWhileStatement(parentTsNode)));
  return returnValue;
}

export function isStrictBooleanArrayType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (!isArrayType(type, checker)) return false;
  const typeArgs = (type as ts.TypeReference).typeArguments;
  return typeArgs?.[0] && isStrictBooleanType(typeArgs[0]);
}

export function isAnyArrayType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (!isArrayType(type, checker)) return false;
  const typeArgs = (type as ts.TypeReference).typeArguments;
  return typeArgs?.[0] && (typeArgs[0].flags & ts.TypeFlags.Any) !== 0;
}

export function isArrayType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (!type) {
    return false;
  }
  const nonNullable = checker.getNonNullableType(type);
  if (nonNullable.flags & ts.TypeFlags.Never) {
    return false;
  }
  if (nonNullable.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(nonNullable);
    return constraint ? isArrayType(constraint, checker) : false;
  }
  if (nonNullable.isUnion()) {
    return nonNullable.types.length > 0 && nonNullable.types.every(part => isArrayType(part, checker));
  }
  if (checker.isArrayType(nonNullable) || checker.isTupleType(nonNullable)) {
    return true;
  }
  const typeName = nonNullable.getSymbol()?.getName() || nonNullable.symbol?.getName();
  return typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray';
}

// Add cleanup functions to prevent memory leaks
export function clearTypeCaches() {
  objectContexts.clear();
  typeCache.clear();
  typeSymbolCache.clear();
  typeSymbolAtLocationCache.clear();
}


function isTransparentReceiverWrapper(node: ts.Node): boolean {
  return (
    ts.isAsExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node)
  );
}

function isLogicalReceiverWrapper(node: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
  );
}

function isNearestReceiverConsumer(node: ts.Node): boolean {
  return (
    // Value-producing expression operations must consume the selected operand
    // before an enclosing Boolean condition is considered.
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node) ||
    ts.isTemplateSpan(node) ||
    ts.isTemplateExpression(node) ||
    ts.isTypeOfExpression(node) ||
    ts.isPrefixUnaryExpression(node) ||
    ts.isAwaitExpression(node) ||
    ts.isYieldExpression(node) ||
    ts.isSpreadElement(node) ||
    ts.isSpreadAssignment(node) ||
    // Typed/value destinations and call boundaries.
    ts.isReturnStatement(node) ||
    ts.isThrowStatement(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isBindingElement(node) ||
    ts.isParameter(node) ||
    ts.isBinaryExpression(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isShorthandPropertyAssignment(node) ||
    ts.isCallExpression(node) ||
    ts.isNewExpression(node) ||
    ts.isConditionalExpression(node) ||
    // Boolean control consumers and structural boundaries.
    ts.isIfStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isForStatement(node) ||
    ts.isArrayLiteralExpression(node) ||
    ts.isExpressionStatement(node) ||
    ts.isFunctionLike(node)
  );
}

export function findMeaningfulParentForType(node: ts.Node | undefined): ts.Node | undefined {
  let current = node;
  while (current?.parent) {
    const parent = current.parent;

    if (isTransparentReceiverWrapper(parent)) {
      current = parent;
      continue;
    }

    // In TS, || and && are BinaryExpressions. Climb through the complete logical
    // root, then stop at its nearest structural consumer.
    if (isLogicalReceiverWrapper(parent)) {
      current = parent;
      continue;
    }

    if (isNearestReceiverConsumer(parent)) {
      return parent;
    }

    current = parent;
  }
  return undefined;
}

function isNodeWithin(node: ts.Node | undefined, container: ts.Node | undefined): boolean {
  let current = node;
  while (current) {
    if (current === container) return true;
    current = current.parent;
  }
  return false;
}

function isVariableBindingElement(node: ts.BindingElement): boolean {
  let current: ts.Node | undefined = node.parent;
  while (current) {
    if (ts.isVariableDeclaration(current)) return true;
    if (ts.isParameter(current) || ts.isFunctionLike(current)) return false;
    current = current.parent;
  }
  return false;
}

export function getParentReceiverType(parentTsNode, state, childNode): ts.Type | undefined {
  const childTsNode = childNode?.tsNode as ts.Node | undefined;
  const tsNode = childTsNode ?? parentTsNode;
  if (!tsNode) return undefined;

  const checker = state.file.typeChecker;
  const finalConsumer = findFinalParentExpression(tsNode);
  if (!finalConsumer) return undefined;

  // 0. VariableDeclaration with explicit boolean type (e.g. const x: boolean = expr)
  if (ts.isVariableDeclaration(finalConsumer) || ts.isParameter(finalConsumer)) {
    const decl = finalConsumer;
    if (decl.type) {
      const declType = checker.getTypeFromTypeNode(decl.type);
      if (isStrictBooleanType(declType)) {
        return declType;
      }
    }
  }

  // Destructured variable defaults inherit the leaf binding type. Parameter
  // destructuring remains outside this path (and retains its existing HS-1040
  // contract).
  if (ts.isBindingElement(finalConsumer)) {
    if (!isVariableBindingElement(finalConsumer)) return undefined;
    const bindingType = checker.getTypeAtLocation(finalConsumer.name);
    return isStrictBooleanType(bindingType) ? bindingType : undefined;
  }

  // 1. Binary assignments inherit the target type. Keep the existing explicit
  // true/false comparison behavior for compatibility.
  if (ts.isBinaryExpression(finalConsumer)) {
    const operator = finalConsumer.operatorToken.kind;
    if (operator === ts.SyntaxKind.EqualsToken && isNodeWithin(tsNode, finalConsumer.right)) {
      return checker.getTypeAtLocation(finalConsumer.left);
    }

    const rightExpr = finalConsumer.right;
    if (
      (operator === ts.SyntaxKind.EqualsEqualsEqualsToken || operator === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
      (rightExpr.kind === ts.SyntaxKind.TrueKeyword || rightExpr.kind === ts.SyntaxKind.FalseKeyword)
    ) {
      // Compared to true/false -- boolean context
      return checker.getBooleanType();
    }
  }

  // 2. Conditional expressions are Boolean only for their test. Branches are
  // value consumers even when the whole ternary later appears in a condition.
  if (ts.isConditionalExpression(finalConsumer)) {
    if (isNodeWithin(tsNode, finalConsumer.condition)) {
      return checker.getBooleanType();
    }
    return undefined;
  }

  // 3. Control-flow statements are Boolean consumers only when this logical
  // root is actually inside their condition, never merely inside their body.
  if (ts.isIfStatement(finalConsumer)) {
    return isNodeWithin(tsNode, finalConsumer.expression) ? checker.getBooleanType() : undefined;
  }
  if (ts.isWhileStatement(finalConsumer) || ts.isDoStatement(finalConsumer)) {
    return isNodeWithin(tsNode, finalConsumer.expression) ? checker.getBooleanType() : undefined;
  }
  if (ts.isForStatement(finalConsumer)) {
    return finalConsumer.condition && isNodeWithin(tsNode, finalConsumer.condition)
      ? checker.getBooleanType()
      : undefined;
  }

  // Logical negation consumes truthiness. Other prefix operators (`+`, `-`,
  // `~`) consume the selected value before producing their own result.
  if (ts.isPrefixUnaryExpression(finalConsumer)) {
    return finalConsumer.operator === ts.SyntaxKind.ExclamationToken
      ? checker.getBooleanType()
      : undefined;
  }

  // Returns consume values unless their enclosing function has an explicit
  // Boolean return annotation. Do not infer this from a contextual return type:
  // unannotated string/any returns must keep JavaScript value semantics.
  if (ts.isReturnStatement(finalConsumer)) {
    const enclosingFunction = findEnclosingFunctionOrMethod(finalConsumer, state);
    if (enclosingFunction?.type) {
      const returnType = checker.getTypeFromTypeNode(enclosingFunction.type);
      if (isStrictBooleanType(returnType)) return returnType;
    }
    return undefined;
  }

  if (ts.isThrowStatement(finalConsumer)) {
    return undefined;
  }

  // A concise arrow body has no ReturnStatement node, so treat the arrow as
  // the value consumer and honor only its own explicit Boolean annotation.
  if (ts.isArrowFunction(finalConsumer)) {
    if (isNodeWithin(tsNode, finalConsumer.body) && finalConsumer.type) {
      const returnType = checker.getTypeFromTypeNode(finalConsumer.type);
      if (isStrictBooleanType(returnType)) return returnType;
    }
    return undefined;
  }

  if (ts.isPropertyAssignment(finalConsumer) || ts.isShorthandPropertyAssignment(finalConsumer)) {
    const parentObj = finalConsumer.parent; // object literal
    const parentType = checker.getContextualType(parentObj);
    if (parentType && parentType.getProperties) {
      const prop = parentType.getProperties().find(p => p.name === finalConsumer.name.getText());
      return prop ? getCachedTypeOfSymbolAtLocation(checker, prop, finalConsumer) : undefined;
    }
  }

  if (ts.isCallExpression(finalConsumer) || ts.isNewExpression(finalConsumer)) {
    const callArguments = finalConsumer.arguments ?? [];
    const paramIdx = callArguments.findIndex(argument => isNodeWithin(tsNode, argument));
    if (paramIdx < 0) return undefined;

    // Handle array.push(value) detection
    if (
      ts.isCallExpression(finalConsumer) &&
      ts.isPropertyAccessExpression(finalConsumer.expression) &&
      finalConsumer.expression.name.text === "push"
    ) {
      const arrayExpr = finalConsumer.expression.expression;
      const arrayType = checker.getTypeAtLocation(arrayExpr);
      const typeArguments = checker.getTypeArguments(arrayType as ts.TypeReference);
      if (typeArguments.length > 0) {
        return typeArguments[0]; // Return element type (e.g., boolean from boolean[])
      }
    }

    // Handle function argument resolution (e.g., myFunction(arg1, arg2)). The
    // nearest parameter wins even when the call itself is an if/loop condition.
    const signature = checker.getResolvedSignature(finalConsumer);
    if (signature) {
      const parameters = signature.getParameters();
      let paramType = parameters[paramIdx];
      if (!paramType) {
        const lastParam = parameters[parameters.length - 1];
        const declaration = lastParam?.valueDeclaration;
        if (declaration && ts.isParameter(declaration) && declaration.dotDotDotToken) {
          paramType = lastParam;
        }
      }
      if (!paramType) return undefined;

      const receiverType = getCachedTypeOfSymbolAtLocation(checker, paramType, finalConsumer);
      const declaration = paramType.valueDeclaration;
      if (declaration && ts.isParameter(declaration) && declaration.dotDotDotToken) {
        const restParameterIndex = parameters.indexOf(paramType);
        const restArgumentIndex = paramIdx - restParameterIndex;
        if (checker.isTupleType(receiverType)) {
          const tupleTypes = checker.getTypeArguments(receiverType as ts.TypeReference);
          const tupleTarget = (receiverType as ts.TupleTypeReference).target;
          const variadicElementIndex = tupleTarget.elementFlags.findIndex(
            flag => (flag & ts.ElementFlags.Variable) !== 0
          );
          if (variadicElementIndex >= 0) {
            if (restArgumentIndex < variadicElementIndex) {
              return tupleTypes[restArgumentIndex];
            }

            const suppliedRestArgumentCount = callArguments.length - restParameterIndex;
            const fixedSuffixLength = tupleTypes.length - variadicElementIndex - 1;
            const suppliedSuffixStart = suppliedRestArgumentCount - fixedSuffixLength;
            if (fixedSuffixLength > 0 && restArgumentIndex >= suppliedSuffixStart) {
              const suffixOffset = restArgumentIndex - suppliedSuffixStart;
              return tupleTypes[variadicElementIndex + 1 + suffixOffset];
            }

            return tupleTypes[variadicElementIndex];
          }
          if (restArgumentIndex >= 0 && restArgumentIndex < tupleTypes.length) {
            return tupleTypes[restArgumentIndex];
          }
        }
        return checker.getIndexTypeOfType(receiverType, ts.IndexKind.Number) ?? undefined;
      }
      return receiverType;
    }
  }

  return undefined;
}



export function findFinalParentExpression(node: ts.Node): ts.Node {
  return findMeaningfulParentForType(node) ?? node.parent;
}

export function getLogicalRootParent(node: ts.Node): ts.Node | undefined {
  let current = node.parent;

  while (current) {
    if (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)) {
      // climb up through parens and `as` expressions
      current = current.parent;
    } else {
      // Found the real parent
      return current;
    }
  }

  return undefined;
}

export function getObjectExpressionPropertyType(
  objectExpressionTsNode: ts.Node,
  propertyName: string,
  state: TranspileState
): ts.Type | undefined {
  const typeChecker = state.file.typeChecker;
  // Ensure the provided node is an ObjectExpression or similar
  if (!objectExpressionTsNode) {
    return undefined;
  }

  const contextualType = ts.isObjectLiteralExpression(objectExpressionTsNode)
    ? getObjectContext(typeChecker, objectExpressionTsNode)
    : ts.isExpression(objectExpressionTsNode) ? typeChecker.getContextualType(objectExpressionTsNode) : undefined;
  const objectType = contextualType || getCachedType(typeChecker, objectExpressionTsNode);

  if (!objectType) {
    return undefined; // Could not resolve the type
  }

  // Retrieve the property symbol from the object type
  const propertySymbol = typeChecker.getPropertyOfType(objectType, propertyName);

  if (!propertySymbol) {
    return undefined; // Property not found in the object type
  }

  // Get the type of the property
  return getCachedTypeOfSymbolAtLocation(typeChecker, propertySymbol, objectExpressionTsNode);
}


export function isAnnotatedWith(declaration: Declaration, name: string) {
  if (!declaration) {
    return false;
  }
  if (declaration['is_decorator_' + name]) return true;
  if ((declaration as any).irNode) {
    if ((declaration as any).irNode.decorators?.some((d) =>
      (isIdentifier(d.expression) && d.expression.name === name) ||
      (isCallExpression(d.expression) && isIdentifier(d.expression.callee) && d.expression.callee.name === name))) {
      declaration['is_decorator_' + name] = true;
      return true;
    }
  }
  return false;
};

export function isOptionalChained(tsNode: ts.Node): boolean {
  let current: ts.Node | undefined = tsNode;

  while (current) {
    if (
      ts.isPropertyAccessChain(current) ||
      ts.isElementAccessChain(current) ||
      (ts.isCallExpression(current) && current.questionDotToken)
      || isOptionalCallExpression(current.irNode)
    ) {
      return true; // Found optional chain in this access path
    }
    current = current.parent; // Walk up to see if any parent is an optional chain
  }

  return false; // No optional chain found in this path
}


export function getValueRenderModeForAssignment(
  targetTsNode: ts.Node,
  sourceTsNode: ts.Node,
  state: TranspileState
): LogicalExpressionNodeType {
  const typeChecker = state.file.typeChecker;

  // Get target type (e.g., b: boolean)
  const targetSymbol = typeChecker.getSymbolAtLocation(targetTsNode);
  if (!targetSymbol) return LogicalExpressionNodeType.AsIs;
  const targetType = typeChecker.getTypeOfSymbolAtLocation(targetSymbol, targetTsNode);

  // Get source type (e.g., s: any)
  if (isStrictBooleanType(targetType)) {
    const sourceType = getCachedType(typeChecker, sourceTsNode);
    if (isStrictBooleanType(sourceType)) {
      return shouldRenderAsEqualsTrue(sourceTsNode, sourceType, state)
        ? LogicalExpressionNodeType.EqualsTrue
        : LogicalExpressionNodeType.AsIs;
    }

    return LogicalExpressionNodeType.Truthy;
  }

  // Boolean array
  //not supported
  // if (isStrictBooleanArrayType(targetType, typeChecker)) {
  //   if (isStrictBooleanArrayType(sourceType, typeChecker)) {
  //     return LogicalExpressionNodeType.AsIs;
  //   }
  //   if (!hasHsIgnoreNextLine(sourceTsNode, state.sourceFile)) {
  //     warn(
  //       state,
  //       `Assigning non-boolean array to boolean[] may cause runtime errors in BrightScript. ` +
  //       `Consider mapping to booleans (e.g., source.map(x => !!x)) or add "// hs-ignore-next-line" to suppress.`,
  //       sourceTsNode
  //     );
  //   }
  //   return LogicalExpressionNodeType.TruthyArray;
  // }

  return LogicalExpressionNodeType.AsIs;
}
