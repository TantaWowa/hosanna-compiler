import { OptionalMemberExpression, isAssignmentExpression, isUpdateExpression, isMemberExpression, isObjectProperty, Identifier, MemberExpression, isIdentifier, isOptionalMemberExpression, isStringLiteral } from '@babel/types';
import ts from 'typescript';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { FieldType } from '../interfaces';
import { ClosureInfoFlag } from '../typescript/TSProgram';
import { getHsModuleItemForStaticClassAccess, getCachedType, getCachedTypeSymbol, isNodeAnyType, isNodeOrReturnArrayLike, isSceneGraphNodeType, isTsTypeStringLikeType } from '../TypeUtils';
import { MAX_ROKU_SAFE_INT } from '../utils';
import { chunks, markExpressionStatementAsNeedingBrsIdentifierFix, createSourceNode, getFullNameFromMemberExpression, determineFieldTypesForMemberExpression, getArrayElementType, isStructClassOrSubclass } from './BabelUtils';
import { HSDATE_SUPPORTED_STATIC_METHODS } from './date-utils.js';
import { getEnumValue } from './enumMap';
import { MemberExpressionHandler } from './MemberExpressionHandler';
import { TranspileState } from './TranspileState';
import { getRuntimeGlobalBuildFlagName } from './build-flag-runtime-lookup';
import { isRequiredBrsNodeMethodAccess } from './brs-node-utils.js';
import { OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES } from './NullishCoalescing-utils';

const memberExpressionUtil = new MemberExpressionHandler();

/**
 * Efficiently detects if a static member is a getter or setter using cached symbol lookup
 * @param property The property node from the member expression
 * @param state The transpile state
 * @returns Object with isGetter and isSetter boolean flags
 */
function detectStaticGetterSetter(property: Identifier, state: TranspileState): { isGetter: boolean; isSetter: boolean } {
  const propertyTsNode = (property as any).tsNode;
  if (!propertyTsNode) {
    return { isGetter: false, isSetter: false };
  }

  const typeChecker = state.file.typeChecker;
  const symbol = getCachedTypeSymbol(typeChecker, propertyTsNode);
  if (!symbol) {
    return { isGetter: false, isSetter: false };
  }

  let isGetter = false;
  let isSetter = false;

  for (const decl of symbol.getDeclarations() || []) {
    if (ts.isGetAccessor(decl)) {
      isGetter = true;
    } else if (ts.isSetAccessor(decl)) {
      isSetter = true;
    }
  }

  return { isGetter, isSetter };
}

export function handleMemberExpression(
  node: MemberExpression | OptionalMemberExpression,
  state: TranspileState,
  isOptional?: boolean
) {
  // Roku can invoke native object methods but may crash when the method itself
  // is read as a value (for example `screen.GetWidth ? ...`). Mark required
  // native methods so condition rendering can fold the guard to true.
  if (isRequiredBrsNodeMethodAccess(node, state)) {
    node['isRequiredBrsNodeMethodAccess'] = true;
  }

  if (node.optional || isOptionalMemberExpression(node)) {
    isOptional = true;
  }

  const runtimeBuildFlagName = getRuntimeGlobalBuildFlagName(node, state);
  if (runtimeBuildFlagName) {
    addTranspileDiagnostic(
      DiagnosticMessages.buildFlagRuntimeLookupNotSupported(runtimeBuildFlagName),
      state
    );
  }

  // DO some quick validations
  // Disallow Object.prototype and any member off it
  if (
    !node.computed &&
    (node.object as any)?.name === 'Object' &&
    (node.property as any)?.name === 'prototype'
  ) {
    addTranspileDiagnostic(DiagnosticMessages.objectPrototypeMethodNotSupported(), state);
    return undefined;
  }
  // Disallow Buffer.* and crypto.* member access
  if (!node.computed && (node.object as any)?.name === 'Buffer') {
    addTranspileDiagnostic(DiagnosticMessages.bufferApiNotSupported(), state);
    return undefined;
  }
  if (!node.computed && ((node.object as any)?.name === 'crypto' || (node.object as any)?.name === 'Crypto')) {
    const api = (node.property as any)?.name;
    addTranspileDiagnostic(DiagnosticMessages.cryptoApiNotSupported(api), state);
    return undefined;
  }

  // Handle Date static members - convert to HsDate via reflection
  // Handle both non-computed (Date.now) and computed with string literals (Date['now'])
  if ((node.object as any)?.name === 'Date') {
    let staticName: string | undefined;
    
    if (!node.computed && (node.property as any)?.name) {
      // Non-computed: Date.now
      staticName = (node.property as any).name as string;
    } else if (node.computed && isStringLiteral(node.property)) {
      // Computed with string literal: Date['now']
      staticName = (node.property as any).value as string;
    }
    
    if (staticName) {
      if (HSDATE_SUPPORTED_STATIC_METHODS.has(staticName)) {
        // Supported method - emit warning and convert to HsDate
        addTranspileDiagnostic(DiagnosticMessages.dateConvertedToHsDate(`Date.${staticName}`), state);
        return createSourceNode(node, [`hs_getStaticMemberByClassName("HsDate", "${staticName}")`]);
      } else {
        // Unsupported method - emit error
        addTranspileDiagnostic(DiagnosticMessages.dateStaticFunctionNotSupported(staticName), state);
        return undefined;
      }
    }
  }


  const object = node.object;
  const property = node.property;
  let funcOptional = '';
  let optionalOperator = '';
  if (isOptional) {
    funcOptional = '?';
    optionalOperator = '?';
  }

  if (!node.computed) {
    optionalOperator += '.';
  }

  // Frequently used locals to avoid repeated lookups
  const parent = state.nodePath.parent;
  const parentPath = state.nodePath.parentPath;
  const isAssignOrUpdate = (isAssignmentExpression(parent) && parent.left === node) || (isUpdateExpression(parent) && parent.argument === node);
  const isAssignOrUpdatePath = parentPath.isUpdateExpression() || parentPath.isAssignmentExpression();
  const superAccessor = node['superAccessor'];
  if (superAccessor) {
    if (superAccessor.getter) {
      node['getter_chunks'] = createSourceNode(node, [chunks(node.object), '.', superAccessor.getter, '()']);
    }
    if (isAssignOrUpdate && superAccessor.setter) {
      node['is_setter'] = true;
      parent['is_setter'] = true;
      return createSourceNode(node, [chunks(node.object), '.', superAccessor.setter]);
    }
    if (!isAssignOrUpdate && superAccessor.getter) {
      return node['getter_chunks'];
    }
  }
  // Type assertions/non-null wrappers disappear at runtime and must not hide a data write.
  let writePath = state.nodePath;
  const writeWrappers: Array<typeof parent> = [];
  while (writePath.parentPath && OPTIMIZED_ASSIGNMENT_WRAPPER_TYPES.has(writePath.parentPath.node.type)
    && (writePath.parentPath.node as any).expression === writePath.node) {
    writePath = writePath.parentPath;
    writeWrappers.push(writePath.node);
  }
  const writeParent = writePath.parent;
  const isDataWrite = (isAssignmentExpression(writeParent) && writeParent.left === writePath.node)
    || (isUpdateExpression(writeParent) && writeParent.argument === writePath.node);


  const isMutation = isDataWrite || (writeParent.type === 'UnaryExpression' && writeParent.operator === 'delete');

  // Set thisChunks for method pointers needing instance as thisArg
  if ((node as any).tsNode?.[ClosureInfoFlag.RequiresInstanceThisArg]) {
    (node as any).thisChunks = chunks(node.object);
  }

  const staticAccessImportItem = getHsModuleItemForStaticClassAccess(object as Identifier, property as any, state);
  if (staticAccessImportItem) {
    const resolvedReference = state.moduleManager.getModuleReferenceText(staticAccessImportItem.moduleName, staticAccessImportItem.name);
    const [resolvedModuleName, resolvedClassName] = resolvedReference.split('.');

    const fieldName = (property as any).name;
    if (resolvedModuleName && resolvedClassName) {
      markExpressionStatementAsNeedingBrsIdentifierFix(state);

      // Detect if this is a getter/setter using cached symbol lookup
      const { isGetter, isSetter } = detectStaticGetterSetter(property as Identifier, state);

      if (isAssignOrUpdate) {
        // For setters, use .set suffix in the key to avoid collisions
        const setterKeySuffix = isSetter ? '.set' : '';
        state.nodePath.parent['isStaticSetter'] = isSetter;
        state.nodePath.parent['hasStaticGetter'] = isGetter; // Pass getter info for update expressions
        state.nodePath.parent['staticModuleName'] = resolvedModuleName; // Pass module name for update expressions
        state.nodePath.parent['staticClassName'] = resolvedClassName; // Pass class name for update expressions
        state.nodePath.parent['staticFieldName'] = fieldName; // Pass field name for update expressions
        state.nodePath.parent['alternateAssignment'] = `__hs_m_${resolvedModuleName}().__hs_setStaticMember("${resolvedClassName}", "${fieldName}${setterKeySuffix}",`;

        // Set getter_chunks for compound assignments (similar to instance setters)
        // This allows compound operators (+=, -=, *=, /=) to read the current value
        if (isGetter || isSetter) {
          const getterKeySuffix = isGetter ? '.get' : '';
          const getterFlag = isGetter ? ', true' : '';
          state.nodePath.parent['getter_chunks'] = createSourceNode(node, [
            `__hs_m_${resolvedModuleName}().__hs_getStaticMember("${resolvedClassName}", "${fieldName}${getterKeySuffix}"${getterFlag})`,
          ]);
        }

        return createSourceNode(node, []);
      } else {
        // For getters, use .get suffix in the key, and pass isGetter flag
        const getterKeySuffix = isGetter ? '.get' : '';
        const getterFlag = isGetter ? ', true' : '';
        return createSourceNode(node, [
          `__hs_m_${resolvedModuleName}().__hs_getStaticMember("${resolvedClassName}", "${fieldName}${getterKeySuffix}"${getterFlag})`,
        ]);
      }
    }
    addTranspileDiagnostic(DiagnosticMessages.cannotResolveStaticField(), state);
  }

  const typeChecker = state.file.typeChecker;
  // Handle computed enum access
  if (node.computed) {
    const objectTsNode = (node.object as any).tsNode;
    if (objectTsNode) {
      const objectType = getCachedType(state.file.typeChecker, objectTsNode);
      if (objectType && objectType.symbol && (objectType.symbol.flags & ts.SymbolFlags.Enum)) {
        const enumName = objectType.symbol.name;
        const propertyTsNode = (node.property as any).tsNode;
        if (propertyTsNode && ts.isStringLiteral(propertyTsNode)) {
          const key = propertyTsNode.text;
          const fullName = `${enumName}.${key}`;
          const value = getEnumValue(fullName);
          if (value !== undefined) {
            // Inline the value
            node['is_enum_value'] = true;
            return createSourceNode(node, [value]);
          } else {
            addTranspileDiagnostic(DiagnosticMessages.enumMemberNotFound(enumName, key), state);
            return createSourceNode(node, ['invalid']);
          }
        } else {
          // Dynamic key: use runtime lookup
          return createSourceNode(node, [
            `hs_getReflectionData().enums["${enumName}"][`,
            chunks(node.property),
            ']'
          ]);
        }
      }
    }
  }

  // Handle computed properties
  if (node.computed) {
    // Check for special member expression cases first
    const result = memberExpressionUtil.handleMemberExpression(node as MemberExpression, state, isMutation);
    if (result) return result;

    const objectType = getCachedType(typeChecker, (object as any).tsNode);
    const propertyType = getCachedType(typeChecker, (property as any).tsNode);
    // A view's state lives behind getField even when 'this' is cast to a dictionary.
    // getField itself uses a raw indexed read for constructor defaults.
    let receiver = node.object;
    while (receiver.type === 'TSAsExpression' || receiver.type === 'TSTypeAssertion' ||
      receiver.type === 'TSNonNullExpression') receiver = receiver.expression;
    const readsValue = !isMutation && !((parent.type === 'CallExpression' || parent.type === 'OptionalCallExpression') && parent.callee === node);
    if (readsValue && receiver.type === 'ThisExpression' && isTsTypeStringLikeType(propertyType, typeChecker)) {
      const owner = getCachedType(typeChecker, receiver['tsNode']);
      const method = state.nodePath.findParent(path => path.isClassMethod())?.node;
      if (owner?.getProperty('decoratedObservables') && owner.getProperty('getField') &&
        !(method?.type === 'ClassMethod' && isIdentifier(method.key, { name: 'getField' }))) {
        return createSourceNode(node, ['hs_read_view_key(', chunks(receiver), ', ', chunks(property), ')']);
      }
    }
    const isObjectAny = isNodeAnyType((node.object as any).tsNode, typeChecker);
    // const isPropertyAny = isNodeAnyType((node.property as any).tsNode, typeChecker);
    const isObjectLike = isTsTypeObjectLikeType(objectType, typeChecker);
    let isArrayLike = isNodeOrReturnArrayLike(node.object, state);
    // Check if isArrayLike came from detecting a specific array type (not just any being array-like)
    // This helps distinguish between:
    // - matches[i] where matches is RegExpExecArray[] → isArrayLike=true, should enforce
    // - m.__hs_container where m is any → isArrayLike might be true (any could be array-like), but shouldn't enforce
    // Strategy: Only enforce if isArrayLike is true AND (type is not any OR we can detect a specific array type)
    let isArrayLikeFromSpecificType = false;
    if (isArrayLike) {
      if (!isObjectAny) {
        // Type is known and array-like - definitely an array
        isArrayLikeFromSpecificType = true;
      } else {
        // Type is any but isArrayLike is true - check if we can detect a specific array type
        // Check objectType first (might have type info even if inferred as any)
        const typeName = objectType?.getSymbol()?.getName() || objectType?.symbol?.getName() || '';
        if (typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray' ||
            typeName === 'Uint8Array' || typeName === 'roByteArray' ||
            (objectType && typeChecker.isArrayType(objectType))) {
          isArrayLikeFromSpecificType = true;
        } else {
          // Check the node's type directly - isNodeArrayLike might have detected RegExpExecArray
          // even when TypeScript infers the element as any
          // The key insight: isNodeArrayLike checks the type name explicitly, so if isArrayLike is true
          // and the type name is RegExpExecArray, we know it's a specific array type
          if ((node.object as any).tsNode) {
            const nodeType = getCachedType(typeChecker, (node.object as any).tsNode);
            const nodeTypeName = nodeType?.getSymbol()?.getName() || nodeType?.symbol?.getName() || '';
            // Check if isNodeArrayLike detected RegExpExecArray by name (same logic as isNodeArrayLike)
            if (nodeTypeName === 'RegExpExecArray' || nodeTypeName === 'RegExpMatchArray') {
              isArrayLikeFromSpecificType = true;
            } else if (nodeType && typeChecker.isArrayLikeType(nodeType)) {
              // Check if the type is actually any (not just inferred as any)
              const isActuallyAny = (nodeType.flags & ts.TypeFlags.Any) !== 0;
              if (!isActuallyAny) {
                // isArrayLikeType returned true for a non-any type - definitely an array
                isArrayLikeFromSpecificType = true;
              } else {
                // Type is any, but isArrayLike is true - this could be because:
                // 1. any is array-like (generic case like m.__hs_container) → don't enforce
                // 2. matches[i] where matches is RegExpExecArray[] → should enforce
                // Strategy: If the variable came from an array element access (matches[i]),
                // treat it as an array and enforce rules. Property access (m.__hs_container) should not enforce.
                const tsNode = (node.object as any).tsNode;
                if (ts.isIdentifier(tsNode)) {
                  // Check if this identifier was assigned from an array element (e.g., const matchItem = matches[i])
                  const symbol = typeChecker.getSymbolAtLocation(tsNode);
                  if (symbol) {
                    const declarations = symbol.getDeclarations();
                    if (declarations && declarations.length > 0) {
                      const decl = declarations[0];
                      if (ts.isVariableDeclaration(decl)) {
                        // If initializer is an ElementAccessExpression (matches[i]), treat as array
                        // This distinguishes array element access from property access (m.__hs_container)
                        if (decl.initializer && ts.isElementAccessExpression(decl.initializer)) {
                          // This came from an array element access - enforce array rules
                          // This distinguishes array element access (matches[i]) from property access (m.__hs_container)
                          isArrayLikeFromSpecificType = true;
                        } else {
                          // Not from array element access - check type annotation and other methods
                          // Check the variable's type annotation first (e.g., const matches: RegExpExecArray[] = [])
                          if (decl.type) {
                            const varType = typeChecker.getTypeFromTypeNode(decl.type);
                            if (varType && typeChecker.isArrayType(varType)) {
                              const elementType = getArrayElementType(varType, typeChecker);
                              const elementTypeName = elementType?.getSymbol()?.getName() || elementType?.symbol?.getName() || '';
                              if (elementTypeName === 'RegExpExecArray' || elementTypeName === 'RegExpMatchArray') {
                                isArrayLikeFromSpecificType = true;
                              }
                            }
                          }
                          // Also check the symbol's type (might have type info even without annotation)
                          const symbolType = typeChecker.getTypeOfSymbolAtLocation(symbol, decl);
                          if (symbolType && typeChecker.isArrayType(symbolType)) {
                            const elementType = getArrayElementType(symbolType, typeChecker);
                            const elementTypeName = elementType?.getSymbol()?.getName() || elementType?.symbol?.getName() || '';
                            if (elementTypeName === 'RegExpExecArray' || elementTypeName === 'RegExpMatchArray') {
                              isArrayLikeFromSpecificType = true;
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    // Only apply strict array-like checks if the object is NOT any (any could be object or array)
    if (!isObjectAny) {
      // Explicitly check for Uint8Array - it should be treated as array-like for numeric indexing
      if (!isArrayLike && objectType?.getSymbol()?.getName() === 'Uint8Array') {
        isArrayLike = true;
      }
      // Also check for roByteArray - it should be treated as array-like for numeric indexing
      if (!isArrayLike && (objectType?.getSymbol()?.getName() === 'roByteArray' || objectType?.symbol?.getName() === 'roByteArray')) {
        isArrayLike = true;
      }
      // Explicitly check for RegExpExecArray and RegExpMatchArray - they should be treated as array-like for numeric indexing
      const typeName = objectType?.getSymbol()?.getName() || objectType?.symbol?.getName();
      if (!isArrayLike && (typeName === 'RegExpExecArray' || typeName === 'RegExpMatchArray')) {
        isArrayLike = true;
      }
    }
    const isPropertyString = isTsTypeStringLikeType(propertyType, typeChecker);
    const isPropertyNumber = isTsTypeNumberLikeType(propertyType, typeChecker);
    const isPropertyLiteral = ts.isLiteralExpression((property as any).tsNode);
    // const isUnknownObject = !isArrayLike && !isObjectLike; // Neither array nor object

    if (!isObjectAny) {
      //slightly different behavior if the implementation is possibly vague
      if (isPropertyString && objectType?.symbol?.['__hasVagueFields'] === true) {
        addTranspileDiagnostic(
          DiagnosticMessages.vagueComputedAccess((objectType.symbol as any).name, (property as any).tsNode?.getText()),
          state);


        if (isAssignOrUpdate) {
          // For assignments, use hs_safe_set
          state.nodePath.parent['is_setter'] = true;
          state.nodePath.parent['is_vague_computed_access'] = true;
          node['is_setter'] = true;
          node['is_vague_computed_access'] = true;
          node['getter_chunks'] = createSourceNode(node, [
            'hs_safe_get(',
            chunks(node.object),
            ', ',
            chunks(node.property),
            ')'
          ]);
          return createSourceNode(node, [
            'hs_safe_set(',
            chunks(node.object),
            ', ',
            chunks(node.property),
            ', '
          ]);
        } else {
          // For reads, use hs_safe_get
          return createSourceNode(node, [
            'hs_safe_get(',
            chunks(node.object),
            ', ',
            chunks(node.property),
            ')'
          ]);
        }
      }


      // Known cases with specific coercion
      // isArrayLike already includes RegExpExecArray, Uint8Array, etc. via isNodeArrayLike
      if (isArrayLike && isPropertyNumber) {
        // Array with number: use directly
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          '[',
          chunks(property),
          ']'
        ]);
      } else if (isArrayLike && isPropertyString) {
        // Check if it's a numeric string literal - validate and use direct access
        if (isPropertyLiteral && ts.isStringLiteral((property as any).tsNode)) {
          const stringValue = (property as any).tsNode.text;
          // Validate it's a valid numeric string (digits only, no leading zeros unless "0")
          if (/^(0|[1-9]\d*)$/.test(stringValue)) {
            // Parse to number and validate it's within safe integer bounds
            const numericValue = parseInt(stringValue, 10);
            if (!isNaN(numericValue) && numericValue >= 0 && numericValue <= MAX_ROKU_SAFE_INT) {
              // Numeric string literal on array: convert to direct numeric access with warning
              addTranspileDiagnostic(DiagnosticMessages.SubOptimalArrayAccesss_ArrayWithStringKey(),
                state);
              node['computedKeyOverride'] = stringValue;
              return createSourceNode(node, [
                chunks(node.object),
                optionalOperator,
                '[',
                stringValue, // Direct numeric access (e.g., arr[0] instead of arr["0"])
                ']'
              ]);
            }
          } else {
            // Non-numeric string literal on array: emit error (guards against regressions)
            addTranspileDiagnostic(DiagnosticMessages.arrayAccessWithNonNumericStringLiteral(),
              state, true); // isFatal = true
            node['computedAccessKind'] = 'hs_number';
            return createSourceNode(node, [
              chunks(node.object),
              optionalOperator,
              '[hs_number(',
              chunks(property),
              ')]'
            ]);
          }
        }
        // Array with string variable: coerce to number with warning
        addTranspileDiagnostic(DiagnosticMessages.SubOptimalArrayAccesss_ArrayWithStringKey(),
          state);
        node['computedAccessKind'] = 'hs_number';
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          '[hs_number(',
          chunks(property),
          ')]'
        ]);
      } else if (isObjectLike && isPropertyString) {
        // Object with string: use directly
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          '[',
          chunks(property),
          ']'
        ]);
      } else if (isObjectLike && isPropertyNumber) {
        // Object with number: coerce to string with warning
        addTranspileDiagnostic(DiagnosticMessages.SubOptimalArrayAccesss_UncommonAccess(),
          state);
        node['computedAccessKind'] = 'hs_toString';
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          '[hs_toString(',
          chunks(property),
          ')]'
        ]);
      }
    }
    // } else if (isUnknownObject || (!isPropertyString && !isPropertyNumber)) {

    //If we are unknown, and literal - use the literal types

    // Literal properties: use as-is for efficiency
    if (isPropertyLiteral) {
      if (ts.isNumericLiteral((property as any).tsNode)) {
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          '[',
          (property as any).value.toString(),
          ']'
        ]);
      } else if (ts.isStringLiteral((property as any).tsNode)) {
        const stringValue = (property as any).tsNode.text;
        // Check if accessing array with numeric string literal (e.g., match['0'])
        // isArrayLike already includes RegExpExecArray, Uint8Array, etc. via isNodeArrayLike
        // Only enforce array rules if we're CERTAIN it's an array:
        // 1. isArrayLike is true AND NOT isObjectAny (normal case - type is known)
        // 2. OR isArrayLike is true AND isObjectAny BUT it's a known array type (e.g., matches[i] where matches is RegExpExecArray[])
        //    Note: When matches[i] is inferred as 'any', we can't get the type name, so we need to check
        //    if isArrayLikeType returned true for a non-any type. If isArrayLike is true but isObjectAny is true
        //    and we can't determine it's a known array type, we assume it could be an object and don't enforce.
        // Use isArrayLikeFromSpecificType to determine if we should enforce array rules
        // This distinguishes between:
        // - matches[i] (array element, isArrayLikeFromSpecificType = true) → enforce
        // - m.__hs_container (any property, isArrayLikeFromSpecificType = false) → don't enforce
        const shouldEnforceArrayRules = isArrayLikeFromSpecificType;
        if (shouldEnforceArrayRules) {
          if (/^(0|[1-9]\d*)$/.test(stringValue)) {
            // Parse to number and validate it's within safe integer bounds
            const numericValue = parseInt(stringValue, 10);
            if (!isNaN(numericValue) && numericValue >= 0 && numericValue <= MAX_ROKU_SAFE_INT) {
              // Numeric string literal on array: convert to direct numeric access with warning
              addTranspileDiagnostic(DiagnosticMessages.SubOptimalArrayAccesss_ArrayWithStringKey(),
                state);
              node['computedKeyOverride'] = stringValue;
              return createSourceNode(node, [
                chunks(node.object),
                optionalOperator,
                '[',
                stringValue, // Direct numeric access
                ']'
              ]);
            }
          } else {
            // Non-numeric string literal on array: emit error (guards against regressions)
            addTranspileDiagnostic(DiagnosticMessages.arrayAccessWithNonNumericStringLiteral(),
              state, true); // isFatal = true
            node['computedAccessKind'] = 'hs_number';
            return createSourceNode(node, [
              chunks(node.object),
              optionalOperator,
              '[hs_number(',
              chunks(property),
              ')]'
            ]);
          }
        }
        // Non-array-like: use as-is
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          // `["${property.extra.rawValue.trim()}"]`
          `[`,
          chunks(property),
          `]`
        ]);
      }

    }
    // Unknown object type or unknown property type: use hs_safeKey with warning
    addTranspileDiagnostic(DiagnosticMessages.SubOptimalArrayAccesss_AmbiguousAccess(),
      state);

    node['computedAccessKind'] = 'hs_safeKey';
    return createSourceNode(node, [
      chunks(node.object),
      optionalOperator,
      '[hs_safeKey(',
      chunks(property),
      ', ',
      chunks(node.object),
      ')]'
    ]);

  }

  // Handle enum values
  const fullName = getFullNameFromMemberExpression(node as MemberExpression);
  let enumValue = getEnumValue(fullName);
  if (enumValue) {
    if (parseInt(enumValue) >= 0) {
      if (isMemberExpression(state.nodePath.parent) && state.nodePath.parent.computed || isObjectProperty(state.nodePath.parent)) {
        enumValue = `"${enumValue}"`;
        (node as any)['isCastAsString'] = true;
      }
    }
    node['is_enum_value'] = true;
    return createSourceNode(node, [enumValue]);
  }

  //FIXME  SHOULD NOT NEED THIS

  // Check for common member expression use cases
  const result = memberExpressionUtil.handleMemberExpression(node as MemberExpression, state, isMutation);
  if (result) return result;


  // Check if this was a getter/setter call
  determineFieldTypesForMemberExpression(node as MemberExpression, state.file.typeChecker, state);


  if (node['structuralRead'] && !isMutation) {
    return createSourceNode(node, ['hs_read_interface_field(', chunks(object), `, "${(property as Identifier).name}"`,
      isOptional ? ', true)' : ')']);
  }

  if (node['fieldInfo']) {

    const fieldInfo = node['fieldInfo'];
    if (fieldInfo) {
      const fieldType = fieldInfo.fieldType;
      // Check for vague field usage and emit warning
      if (fieldInfo.isVague) {
        const memberName = (node.property as Identifier).name;
        // Get interface name from the field info or use a fallback
        const interfaceName = fieldInfo.declaration?.parent?.name?.text || 'interface';
        addTranspileDiagnostic(DiagnosticMessages.vagueStateFieldUsage(memberName, interfaceName, fieldInfo.vagueClassName), state);
        node['is_vague_field'] = true;
      }

      // ViewStruct getters (e.g. .id) access state - treat as vague, emit diagnostic, use hs_safe_get
      if (fieldType === FieldType.Getter) {
        const objectClassName = node['_memberExpressionClassName'] as string | undefined;
        if (objectClassName && isStructClassOrSubclass(objectClassName, state.classUtil)) {
          const memberName = (node.property as Identifier).name;
          addTranspileDiagnostic(DiagnosticMessages.vagueStructGetterAccess(memberName, objectClassName), state);
          node['is_vague_field'] = true;
          node['is_struct_getter_vague'] = true;
        }
      }

      // Handle vague field access with safe get/set
      if (node['is_vague_field']) {
        const fieldInfo = node['fieldInfo'];
        const fieldType = fieldInfo?.fieldType;

        // Use safe access for vague state-like fields and struct getters
        if (fieldType === FieldType.State || fieldType === FieldType.Observable ||
          fieldType === FieldType.InjectObservable || fieldType === FieldType.LayoutState ||
          fieldType === FieldType.ObservableField ||
          fieldType === FieldType.LazyInject ||
          (fieldType === FieldType.Getter && node['is_struct_getter_vague'])) {

          // Check if this is an assignment context
          if (isAssignOrUpdate) {
            // For assignments, use hs_safe_set
            const memberName = (node.property as Identifier).name;
            state.nodePath.parent['is_setter'] = true;
            node['is_setter'] = true;
            node['getter_chunks'] = createSourceNode(node, [
              'hs_safe_get(',
              chunks(node.object),
              ', "',
              memberName,
              '")'
            ]);
            return createSourceNode(node, [
              'hs_safe_set(',
              chunks(node.object),
              ', "',
              memberName,
              '", '
            ]);
          } else {
            // For reads, use hs_safe_get
            const memberName = (node.property as Identifier).name;
            return createSourceNode(node, [
              'hs_safe_get(',
              chunks(node.object),
              ', "',
              memberName,
              '")'
            ]);
          }
        }
      }

      if (fieldType === FieldType.State) {
        node['is_decorator_state'] = true;
      } else if (fieldType === FieldType.Observable || fieldType === FieldType.InjectObservable) {
        node['is_decorator_observable'] = true;
      } else if (fieldType === FieldType.LayoutState) {
        node['is_decorator_layoutState'] = true;
      } else if (fieldType === FieldType.Getter) {
        node['is_getter'] = true;
      } else if (fieldType === FieldType.Setter) {
        node['is_setter'] = true;
        if (isAssignOrUpdatePath) {
          state.nodePath.parent['is_setter'] = true;
        }
      } else if (fieldType === FieldType.GetterSetter || fieldType === FieldType.LazyInject) {
        node['is_getter'] = true;
        node['is_setter'] = true;
        if (isAssignOrUpdatePath) {
          state.nodePath.parent['is_setter'] = true;
        }
      } else if (fieldType === FieldType.ObservableField) {
        node['is_observable_field'] = true;
      }
    }


    // Apply the getter/setter logic
    if (isAssignOrUpdate) {

      if (node['is_decorator_state'] || node['is_observable_field']) {
        node['is_decorator_state_assignment'] = true;
        node['getter_chunks'] = createSourceNode(node, [
          chunks(node.object),
          optionalOperator, // 🔹 Apply optional chaining for `getField`
          'getField',
          funcOptional,
          '("',
          chunks(node.property),
          '")'
        ]);
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator, // 🔹 Apply optional chaining for `setField`
          'setField',
          '("',
          chunks(node.property),
          '", ',
        ]);
      } else if (node['is_decorator_observable']) {
        node['is_decorator_state_assignment'] = true;
        node['getter_chunks'] = createSourceNode(node, [
          chunks(node.object),
          optionalOperator, // 🔹 Apply optional chaining for `getField`
          'getField',
          funcOptional,
          '("',
          chunks(node.property),
          '")'
        ]);
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator, // 🔹 Apply optional chaining for `setField`
          'setObservableStateField',
          '("',
          chunks(node.property),
          '", ',
        ]);
      } else if (node['is_decorator_layoutState']) {
        node['is_decorator_layoutState_assignment'] = true;
        node['getter_chunks'] = createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'getField',
          funcOptional,
          '("',
          chunks(node.property),
          '")'
        ]);
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'setLayoutField',
          funcOptional,
          '("',
          chunks(node.property),
          '", ',
        ]);
      } else if (node['is_setter']) {
        node['getter_chunks'] = createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'get_',
          chunks(node.property),
          funcOptional,
          '()',
        ]);
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'set_',
          //FIXME - this might not be optional friendly
          chunks(node.property),
        ]);
      }
    } else {
      if (node['is_decorator_state'] || node['is_decorator_layoutState'] || node['is_observable_field'] || node['is_decorator_observable']) {
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'getField',
          funcOptional,
          '("',
          chunks(node.property),
          '")'
        ]);
      } else if (node['is_getter']) {
        return createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          'get_',
          chunks(node.property),
          funcOptional,
          '()'
        ]);
      }
    }
  }

  // Convert `$` prefixed properties to bracket notation
  if (isIdentifier(property) && (property as Identifier).name.startsWith('$')) {
    return createSourceNode(node, [
      chunks(node.object),
      optionalOperator,
      '["',
      chunks(node.property),
      '"]'
    ]);
  }

  // Enforce bracket notation for JsonData and Record<string, *> like types to preserve key casing.
  // We previously wrapped this in a broad try/catch that failed silently. Instead we now:
  //  1. Guard each potentially undefined value explicitly.
  //  2. Only perform type resolution when we have a linked tsNode.
  //  3. Log (dev mode) if something unexpected happens so issues surface during development.
  if (!node.computed && isIdentifier(property) && (property as any).name) {
    const objectTsNode = (node.object as any)?.tsNode as ts.Node | undefined;
    if (objectTsNode) {
      let objectType: ts.Type | undefined;
      try {
        objectType = getCachedType(state.file.typeChecker, objectTsNode);
      } catch (err) {
        // Narrow catch: TypeScript sometimes throws on exotic synthetic nodes; log once per file.
        (state.file as any).__loggedJsonDataBracketError ||= false;
        if (!(state.file as any).__loggedJsonDataBracketError) {
          (state.file as any).__loggedJsonDataBracketError = true;
          console.warn('[hosanna] Failed to resolve type for potential JsonData/Record bracket coercion in', state.file.srcPath, err);
        }
      }
      // Case-preserving writes (transpileOptions.preserveObjectKeyCase, opt-in): in WRITE
      // position, plain data objects (interfaces / type literals — not classes, SG nodes,
      // arrays, strings) also get bracket emission so the stored key keeps its exact spelling.
      // BRS dot-assignment stores AA keys LOWERCASED, which breaks JS parity for every consumer
      // of the key STRING — Object.keys(), hasOwnProperty/`in` checks, JSON.stringify, and
      // string-path lookups such as UI data-map bindings ("${data.progressWidth}"). Reads keep
      // the dot fast path: dot-get is case-insensitive, so they resolve either spelling.
      const jsonDataRuleMatches =
        !!objectType &&
        (shouldForceComputedForJsonDataOrRecord(objectType, state.file.typeChecker) ||
          (!isSceneGraphNodeType(state, node.object as any) &&
            hasCaseCollidingProperties(objectType, state.file.typeChecker)));
      const forceBracketToPreserveWriteKeyCase =
        !!objectType &&
        isDataWrite &&
        shouldPreserveKeyCaseForWrite(objectType, state.file.typeChecker, (property as Identifier).name, node, state);
      if (forceBracketToPreserveWriteKeyCase && !jsonDataRuleMatches) {
        node['preserveObjectKeyCase'] = true;
        // Compound (`+=`) and update (`++`) forms READ the current value before writing. That
        // read must stay dot-form: dot-get is case-insensitive, so it still finds a legacy
        // lowercased key (data written by older builds / caches), whereas an exact-case bracket
        // read would return invalid for it. Assginment-utils / UpdateExpression-utils pick this
        // up and expand to `obj["Prop"] = obj.Prop <op> ...` (bracket write, dot read).
        // JsonData / Record targets are excluded: their pre-existing rule is symmetric bracket
        // access for reads AND writes, and we keep that behavior unchanged.
        node['getter_chunks'] = createSourceNode(node, [
          chunks(node.object),
          optionalOperator,
          chunks(node.property)
        ]);
        for (const wrapper of writeWrappers) {
          wrapper['preserveObjectKeyCase'] = true;
          wrapper['getter_chunks'] = node['getter_chunks'];
        }
      }
      if (jsonDataRuleMatches || forceBracketToPreserveWriteKeyCase) {
        // Forcing bracket access for JsonData/Record requires optional indexing form '?['
        // not member-optional '?.[' which would attempt array access on invalid.
        const opt = isOptional ? '?' : '';

        // Sanitize property name: remove '&' suffix if present (only for variable names, not string keys)
        // The '&' suffix is only for BrightScript variable names (roLongInteger types),
        // not for string keys in bracket notation. If the property identifier was
        // processed elsewhere and got the '&' suffix added, we need to remove it here.
        const rawPropertyName = (property as Identifier).name;
        const propertyName = rawPropertyName.endsWith('&') ? rawPropertyName.slice(0, -1) : rawPropertyName;
        if (jsonDataRuleMatches) {
          node['usesBracketKey'] = propertyName;
        }

        return createSourceNode(node, [
          chunks(node.object),
          opt,
          '["',
          propertyName,
          '"]'
        ]);
      }
    }
  }


  // 🔹 Final fallback using optional chaining if applicable
  return createSourceNode(node, [
    chunks(node.object),
    optionalOperator,
    chunks(node.property)
  ]);
}

/**
 * Case-preserving property writes (transpileOptions.preserveObjectKeyCase, opt-in).
 *
 * BrightScript dot-assignment stores AA keys LOWERCASED (`item.progressWidth = x` stores key
 * "progresswidth"), while bracket assignment preserves the exact spelling. Reads are safe either
 * way (dot-get is case-insensitive), but any consumer of the stored KEY STRING loses JS parity:
 * `Object.keys()`, `hasOwnProperty`/`in` existence checks, `JSON.stringify` output, and string-path
 * lookups (e.g. Hosanna UI data-map bindings like "${data.progressWidth}").
 *
 * So for WRITE positions only, on plain data objects, we emit bracket notation. Excluded targets
 * keep the dot fast path because key case is unobservable or handled elsewhere:
 *  - all-lowercase property names (dot-set already stores them byte-identically)
 *  - class instances (transpiled classes are case-insensitive-mode AAs; fields also flow through
 *    decorator/getter-setter emission earlier in handleMemberExpression)
 *  - SceneGraph nodes (native fields are case-insensitive)
 *  - arrays / strings / enums / callables (not key-value data)
 *  - `any`/`unknown` (could be any of the above; too vague to rewrite)
 */
function shouldPreserveKeyCaseForWrite(
  type: ts.Type,
  checker: ts.TypeChecker,
  propertyName: string,
  node: MemberExpression | OptionalMemberExpression,
  state: TranspileState
): boolean {
  if (state.config.transpileOptions.preserveObjectKeyCase !== true) return false;
  if (!propertyName || !/[A-Z]/.test(propertyName)) return false;
  if (hasKeyCaseWriteOptOut(type, checker, propertyName)) return false;
  if (!isPlainDataObjectType(checker.getNonNullableType(type), checker)) return false;
  // SceneGraph node check last — it is the most expensive (isTypeAssignableTo).
  if (isSceneGraphNodeType(state, node.object as any)) return false;
  return true;
}

/** A local escape hatch in a project that opted in to case-preserving writes. */
function hasKeyCaseWriteOptOut(
  type: ts.Type,
  checker: ts.TypeChecker,
  propertyName: string,
  visited = new Set<ts.Type>()
): boolean {
  if (visited.has(type)) return false;
  visited.add(type);
  const hasTag = (symbol: ts.Symbol | undefined) => symbol?.declarations?.some(declaration =>
    ts.getJSDocTags(declaration).some(tag =>
      tag.tagName.text === 'preserveKeyCase' && ts.getTextOfJSDocComment(tag.comment)?.trim() === 'false'
    )
  ) ?? false;
  if (hasTag(type.aliasSymbol) || hasTag(type.getSymbol()) || hasTag(checker.getPropertyOfType(type, propertyName))) {
    return true;
  }
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return !!constraint && hasKeyCaseWriteOptOut(constraint, checker, propertyName, visited);
  }
  if (type.isUnionOrIntersection()) {
    return type.types.some(part => hasKeyCaseWriteOptOut(part, checker, propertyName, visited));
  }
  const nonNullable = checker.getNonNullableType(type);
  if (nonNullable !== type && hasKeyCaseWriteOptOut(nonNullable, checker, propertyName, visited)) return true;
  if (type.isClassOrInterface()) {
    return (type.getBaseTypes() ?? []).some(base => hasKeyCaseWriteOptOut(base, checker, propertyName, visited));
  }
  return false;
}

export function isPlainDataObjectType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (!type) return false;
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false;
  // Generic type parameters (e.g. `function f<T extends IRowItem>(item: T)`) carry
  // TypeParameter flags, not Object flags — resolve to the base constraint so writes inside
  // generic helpers constrained to plain data interfaces are covered too. Unconstrained
  // type parameters have no base constraint and stay excluded.
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint ? isPlainDataObjectType(constraint, checker) : false;
  }
  // Unions/intersections qualify only when every constituent does (conservative).
  const compound = (type as ts.UnionOrIntersectionType).types;
  if (compound && Array.isArray(compound)) {
    return compound.every(t => isPlainDataObjectType(t, checker));
  }
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  if (checker.isArrayLikeType(type)) return false;
  if (type.getCallSignatures().length > 0) return false;
  const symbol = type.getSymbol() ?? (type as any).symbol;
  if (symbol) {
    const symbolFlags: number = typeof (symbol as any).getFlags === 'function' ? (symbol as any).getFlags() : (symbol as any).flags;
    if (symbolFlags & ts.SymbolFlags.Class) return false;
    if (symbolFlags & ts.SymbolFlags.Enum) return false;
  }
  return true;
}

export function shouldForceComputedForJsonDataOrRecord(
  type: ts.Type | undefined,
  checker: ts.TypeChecker,
  visited = new Set<ts.Type>()
): boolean {
  if (!type || visited.has(type)) return false;
  visited.add(type);
  // Direct name or alias named JsonData
  const name = (type.aliasSymbol && type.aliasSymbol.getName()) || (type.symbol && type.symbol.getName());
  if (name === 'JsonData') {
    return true;
  }

  // If it has a string index signature treat like Record<string, *>
  const indexInfos = checker.getIndexInfosOfType(type);
  for (const indexInfo of indexInfos) {
    if (indexInfo.keyType === checker.getStringType()) {
      return true;
    }
  }

  // For union or intersection types, if any constituent matches
  if ((type as ts.UnionType).types) {
    return (type as ts.UnionType).types.some(t => shouldForceComputedForJsonDataOrRecord(t, checker, visited));
  }
  if ((type as any).types) {
    for (const t of (type as any).types) {
      if (shouldForceComputedForJsonDataOrRecord(t, checker, visited)) return true;
    }
  }
  return false;
}

export function hasCaseCollidingProperties(
  type: ts.Type | undefined,
  checker: ts.TypeChecker,
  visited = new Set<ts.Type>()
): boolean {
  if (!type || visited.has(type)) return false;
  visited.add(type);
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
  if (type.isUnionOrIntersection()) {
    return type.types.some(part => hasCaseCollidingProperties(part, checker, visited));
  }
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  if (checker.isArrayLikeType(type) || type.getCallSignatures().length > 0) return false;
  const symbol = type.getSymbol();
  if (symbol) {
    const symFlags = typeof (symbol as any).getFlags === 'function' ? (symbol as any).getFlags() : symbol.flags;
    if (symFlags & (ts.SymbolFlags.Class | ts.SymbolFlags.Enum)) return false;
  }
  const seen = new Set<string>();
  for (const prop of type.getProperties()) {
    const lower = prop.getName().toLowerCase();
    if (seen.has(lower)) {
      return true;
    }
    seen.add(lower);
  }
  return false;
}

export function isRecordOrCaseCollidingType(
  type: ts.Type | undefined,
  checker: ts.TypeChecker
): boolean {
  return shouldForceComputedForJsonDataOrRecord(type, checker) || hasCaseCollidingProperties(type, checker);
}

function isTsTypeObjectLikeType(type: ts.Type, checker: ts.TypeChecker): boolean {
  const unionTypes = (type as ts.UnionType).types;
  if (unionTypes) {
    // Union of object types: true only when ALL constituents are object-like AND none are array-like.
    // This preserves AmbiguousAccess for object|array (e.g. { a: string } | string[]) while fixing
    // union of keyed types (e.g. { [k: string]: X } | { [k: string]: X }).
    return (
      unionTypes.every(t => isTsTypeObjectLikeType(t, checker)) &&
      !unionTypes.some(t => checker.isArrayLikeType(t))
    );
  }
  return !!(type.getProperty && type.getProperty('__object') || (type.flags & ts.TypeFlags.Object) !== 0);
}

function isTsTypeNumberLikeType(type: ts.Type, checker: ts.TypeChecker): boolean {
  if (!type) return false;
  const flags = type.flags;
  if ((flags & ts.TypeFlags.Number) !== 0 || (flags & ts.TypeFlags.NumberLiteral) !== 0) {
    return true;
  }
  const union = (type as ts.UnionType);
  if (union && Array.isArray((union as any).types)) {
    return (union as any).types.some((t: ts.Type) => isTsTypeNumberLikeType(t, checker));
  }
  return false;
}
