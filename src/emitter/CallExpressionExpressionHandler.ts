import { stringConversion } from './string-utils.js';
import {
  isIdentifier, isImmutable, isMemberExpression, isOptionalMemberExpression, isStringLiteral, isTemplateLiteral,
  type Call, type CallExpression, type Expression, type LogicalExpression, type NodePath, type StringLiteral,
  type TemplateElement, type TemplateLiteral,
} from '../ir/index.js';
import { isWrapper, operand } from './NullishValue.js';
import { onSpreadArrayExit } from './SpreadUtils.js';
import { getChunksText } from './brs-utils.js';
import { lowerNativeReceivers } from './receiver-methods.js';
import { renderInverseTrig } from './InverseTrig.js';
import { minMaxStrategy } from './NumericMinMax.js';
import { renderObjectIs } from './ObjectIs.js';
import { getLazyExpressionCaptures } from './NullishCoalescing-utils.js';
import { ClosureInfoFlag, isGlobalObjectConstructor } from '../typescript/TSProgram.js';
import { EmissionNode } from '../interfaces.js';
import { createSourceNode, childChunks, chunks, getNodeTypeString, getIdentifierNameFromExpression, escapeString, getTempVariableName, HsIndent, HsOutdent } from './EmitUtils.js';
import { logLevelByName as logLevelByName, TranspilerOpCodes, TranspileState } from './TranspileState.js';
import { HsSourceNode } from './HsSourceNode.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { getCachedType, isArrayType as isTsCheckerArrayType, isSceneGraphNodeType, isTsTypeStringLikeType, isTsTypeNumberLikeType } from '../TypeUtils.js';
import ts from 'typescript';
import { getAllEnums } from './enumMap.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { isCalleeTypeOfInterface, receiverCallHelper } from './CallExpression-utils.js';
import { HSDATE_SUPPORTED_INSTANCE_METHODS, HSDATE_SUPPORTED_STATIC_METHODS } from './date-utils.js';
import { HSPROMISE_SUPPORTED_STATIC_METHODS } from './promise-utils.js';
import {
  OBJECT_INSTANCE_UNSUPPORTED_DETAILS,
  SUPPORTED_ARRAY_INSTANCE_METHODS,
  SUPPORTED_ARRAY_STATIC_METHODS,
  SUPPORTED_JSON_METHODS,
} from '@tantawowa/hosanna-supported-apis';
import { sanitizeDisplayPath } from '../diagnostic-path.js';
import { isAsyncAwaitEnabled } from './AsyncFunction-utils.js';
import { isPrimitiveOrNullishOnlyType } from './BinaryExpression-utils.js';
import { renderInlineArrayCall } from './InlineArrayCallbackLowering.js';

function buildArrayMethodMap(): Record<string, boolean> {
  const m: Record<string, boolean> = {};
  for (const k of SUPPORTED_ARRAY_STATIC_METHODS) m[k] = true;
  for (const k of SUPPORTED_ARRAY_INSTANCE_METHODS) m[k] = true;
  return m;
}

/**
 * Returns true if the given call expression is the left operand of a || or ??
 * operator, which provides a fallback for NaN (|| treats NaN as falsy; ?? treats
 * invalid as nullish on Roku). Suppresses the NaN diagnostic in these cases.
 */
function isInFallbackExpression(state: TranspileState): boolean {
  const parentPath = state.nodePath.parentPath;
  if (!parentPath || parentPath.node.type !== 'LogicalExpression') {
    return false;
  }
  const logExpr = parentPath.node as LogicalExpression;
  if (logExpr.operator !== '||' && logExpr.operator !== '??') {
    return false;
  }
  return logExpr.left === state.nodePath.node;
}

/**
 * Returns true if the given call expression is the argument to isNaN() or
 * Number.isNaN(), which explicitly validates for NaN. Suppresses the NaN diagnostic.
 */
function isArgumentToIsNaN(state: TranspileState): boolean {
  const parentPath = state.nodePath.parentPath;
  if (!parentPath || parentPath.node.type !== 'CallExpression') {
    return false;
  }
  const parentCall = parentPath.node as CallExpression;
  const callee = parentCall.callee;
  if (isIdentifier(callee) && callee.name === 'isNaN') {
    return parentCall.arguments.some(arg => arg === state.nodePath.node);
  }
  if (isMemberExpression(callee) && isIdentifier(callee.object) && callee.object.name === 'Number' && isIdentifier(callee.property) && callee.property.name === 'isNaN') {
    return parentCall.arguments.some(arg => arg === state.nodePath.node);
  }
  return false;
}

const arrayMethodMap: Record<string, boolean> = buildArrayMethodMap();

const arrayVariadicArgMap: Record<string, number> = {
  splice: 2,
  concat: 0,
  unshift: 0,
};

const stringVariadicArgMap: Record<string, number> = {
  concat: 0,
  push: 0,
};


const globalJsTypes = {
  'hasOwnProperty': true,
  'isPrototypeOf': true,
  'constructor': true,
}

const globalJsStaticObjectTypes = {
  'Object': true,
  'Function': true,
  'Array': true,
  'String': true,
  'Number': true,
  'Boolean': true,
  'Date': true,
  'RegExp': true,
  'Error': true,
  'Symbol': true,
  'Map': true,
  'Set': true,
  'WeakMap': true,
  'WeakSet': true,
  'Promise': true,
  'Reflect': true,
  'Proxy': true,
  'Intl': true,
  'Math': true,
  'JSON': true,
  'console': true,
  'Uint8Array': true,
}

const overlappingTypes = {
  'number': {
    'toString': true,  // numbers have toString()
    'valueOf': true    // not on your list but sometimes flagged too
  },
  'string': {
    'slice': true,     // string.slice() is valid
    'concat': true,    // string.concat() is valid
    'includes': true,  // string.includes() is valid
    'indexOf': true,   // string.indexOf() is valid
    'lastIndexOf': true, // string.lastIndexOf() is valid
    'replace': true,   // not array-like but might overlap if you check it
    'split': true,     // string.split()
    'substring': true, // similar to slice
  },
  'boolean': {
    'toString': true
  },
  'object': {
    'toString': true
  },
  'Map': {
    'keys': true,      // Map.keys() is valid
    'values': true,    // Map.values() is valid
    'entries': true,   // Map.entries() is valid
    'has': true,       // Map.has() is valid
    'get': true,       // Map.get() is valid
    'set': true,       // Map.set() is valid
    'delete': true,    // Map.delete() is valid
    'clear': true,     // Map.clear() is valid
    'forEach': true,   // Map.forEach() is valid
    'size': true       // Map.size is valid (though it's a property)
  },
  'Set': {
    'keys': true,      // Set.keys() is valid
    'values': true,    // Set.values() is valid
    'entries': true,   // Set.entries() is valid
    'has': true,       // Set.has() is valid
    'add': true,       // Set.add() is valid
    'delete': true,    // Set.delete() is valid
    'clear': true,     // Set.clear() is valid
    'forEach': true,   // Set.forEach() is valid
    'size': true       // Set.size is valid (though it's a property)
  }
}

export class CallExpressionExpressionHandler {
  private readonly arrays = new ArrayCallExpressionHandler();
  private readonly strings = new StringCallExpressionHandler();
  private readonly direct: BaseCallExpressionHandler[] = [
    this.arrays,
    this.strings,
    new NativeCodeExpressionHandler(),
    new GlobalJSExpressionHandler(),
    new SymbolCallExpressionHandler(),
  ];
  private readonly members: BaseCallExpressionHandler[] = [
    new JsonCallExpressionHandler(),
    new ConsoleCallExpressionHandler(),
    this.arrays,
    new ArrayInstanceCallExpressionHandler(),
    new Uint8ArrayCallExpressionHandler(),
    new Uint8ArrayInstanceCallExpressionHandler(),
    this.strings,
    new MathCallExpressionHandler(),
    new ObjectCallExpressionHandler(),
    new FunctionCallExpressionHandler(),
    new ObjectInstanceExpressionHandler(),
    new ConstructorExpressionHandler(),
    new SGNodeExpressionHandler(),
    new PromiseExpressionHandler(),
    new DateExpressionHandler(),
    new NumberInstanceCallExpressionHandler(),
    new NumberCallExpressionHandler(),
  ];

  handleCallExpression(node: Call & EmissionNode, state: TranspileState) {
    const member = operand(node.callee);
    if ((isMemberExpression(member) || isOptionalMemberExpression(member)) && !member.computed &&
        isIdentifier(member.property) && member.property.name === 'is' &&
        isGlobalObjectConstructor(member.object.tsNode, state.file.tsProgram)) {
      return renderObjectIs(node, state);
    }
    const calleeObject = (node.callee as { object?: { type?: string; name?: string; expression?: unknown } })?.object;
    const objectName = calleeObject ? (typeof calleeObject.name === 'string' ? calleeObject.name : getIdentifierNameFromExpression(calleeObject)) : undefined;
    let functionName = ((node.callee as any)?.property as any)?.name;
    // Handle computed properties with string literals: Date['methodName']()
    if (!functionName && isMemberExpression(node.callee) && node.callee.computed && isStringLiteral(node.callee.property)) {
      functionName = (node.callee.property as StringLiteral).value;
    }
    if (!functionName) {
      functionName = (node.callee as any)?.name;
    }

    for (const handler of calleeObject ? this.members : this.direct) {
      const result = handler.handleExpression(objectName, functionName, node, state);
      if (result) {
        return result;
      }
    }
  }

  isConsoleLogCallExpression(node: Call) {
    const propertyName = ((node.callee as any)?.property as any)?.name;
    const logFunctions = {
      log: true,
      info: true,
      warn: true,
      error: true,
      transpileError: true,
    };

    //TODO validate this
    return isMemberExpression(node.callee) &&
      (node.callee?.object as any)?.name === 'console' && logFunctions[propertyName];

  }
  isJSONCallExpression(node: Call) {
    const propertyName = ((node.callee as any)?.property as any)?.name;
    return isMemberExpression(node.callee) &&
      (node.callee?.object as any)?.name === 'JSON' && (propertyName === 'stringify' || propertyName === 'parse');

  }
}

abstract class BaseCallExpressionHandler {
  handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    return undefined;
  }

  protected isArrayType(node: EmissionNode | undefined, typeChecker: ts.TypeChecker): boolean {
    if (!node?.tsNode) return false;
    const type = getCachedType(typeChecker, node.tsNode);
    // Use checker.isArrayType (via TypeUtils) so T[], ReadonlyArray<T>, and indexed-access
    // results like callbacks[key] where values are arrays are recognized — not only the
    // global `Array` symbol name from type.getSymbol().
    return isTsCheckerArrayType(type, typeChecker);
  }

  protected isUint8ArrayType(node: EmissionNode | undefined, typeChecker: ts.TypeChecker): boolean {
    if (!node?.tsNode) return false;
    const type = getCachedType(typeChecker, node.tsNode);
    return !!(type.getSymbol() && type.getSymbol().getName() === 'Uint8Array');
  }


  protected handleArguments(
    args: Array<Expression>,
    state: TranspileState,
    functionName: string,
    variadicStartIndex: number | null = null,
    hasSpreadElements = false
  ): Array<HsSourceNode | string> {
    const chunks: Array<HsSourceNode | string> = [];

    for (let i = 0; i < args.length; i++) {
      chunks.push(', ');

      if (variadicStartIndex !== null && i === variadicStartIndex) {
        if (functionName === 'concat' && args.length === 1 && this.isArrayType(args[variadicStartIndex], state.file.typeChecker)) {
          const variadicArgs = args.slice(i);
          chunks.push(...childChunks(variadicArgs, ', ')); // Add variadic arguments
        } else {

          // Bundle all remaining arguments into an array
          const variadicArgs = args.slice(i);
          chunks.push(hasSpreadElements ? 'hs_spread_array([' : '['); // Start BrightScript array
          chunks.push(...childChunks(variadicArgs, ', ')); // Add variadic arguments
          chunks.push(hasSpreadElements ? '])' : ']'); // End BrightScript array
        }
        break; // Exit loop after bundling variadic arguments
      } else {
        // Add regular argument
        chunks.push(...childChunks([args[i]], ', '));
      }
    }

    return chunks;
  }
}

class JsonCallExpressionHandler extends BaseCallExpressionHandler {
  private jsonFunctions: Record<string, boolean> = Object.fromEntries(
    [...SUPPORTED_JSON_METHODS].map((k) => [k, true]),
  );

  private isNullishArgument(arg: Expression | any): boolean {
    if (arg.type === 'SpreadElement') {
      return false;
    }
    // Check if argument is null literal
    if (arg.type === 'NullLiteral') {
      return true;
    }
    // Check if argument is undefined identifier
    if (isIdentifier(arg) && arg.name === 'undefined') {
      return true;
    }
    return false;
  }

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'JSON') {
      if (functionName in this.jsonFunctions) {
        // For JSON.stringify, validate replacer and space arguments
        if (functionName === 'stringify') {
          // Check replacer argument (index 1)
          if (node.arguments.length > 1 && !this.isNullishArgument(node.arguments[1] as Expression)) {
            addTranspileDiagnostic(DiagnosticMessages.jsonStringifyReplacerNotSupported(), state);
          }
          // Check space argument (index 2)
          if (node.arguments.length > 2 && !this.isNullishArgument(node.arguments[2] as Expression)) {
            addTranspileDiagnostic(DiagnosticMessages.jsonStringifySpaceNotSupported(), state);
          }
        }

        return createSourceNode(node, [
          `hs_JSON_${functionName}(`,
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else {
        // Only emit diagnostic for truly unsupported JSON functions
        addTranspileDiagnostic(DiagnosticMessages.jsonFunctionNotSupported(functionName), state);
      }
    }
    return undefined;
  }
}

class ConsoleCallExpressionHandler extends BaseCallExpressionHandler {
  private loggingFunctions: Record<string, boolean> = {
    log: true,
    debug: true,
    info: true,
    warn: true,
    error: true
  };

  private timeFunctions: Record<string, boolean> = {
    time: true,
    timeEnd: true,
    timeLog: true
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName !== 'console') return;
    const owner = state.nodePath.findParent(path => path.isFunction() || (path.isUnaryExpression() && path.node.operator === 'typeof'));
    if (!owner?.isUnaryExpression() || functionName === 'transpileError') {
      return this.renderStatements(objectName, functionName, node, state);
    }
    const args = node.arguments.map((arg, index) => ({ ...arg, bs: [createSourceNode(arg, `__hsArgs[${index}]`)] }));
    const statements = this.renderStatements(objectName, functionName, { ...node, arguments: args }, state);
    if (!statements) return;
    return createSourceNode(node, [
      '(function(__hsArgs)', state.newline, HsIndent, statements, state.newline,
      'return invalid', state.newline, HsOutdent, 'end function)([', ...childChunks(node.arguments, ', '), '])',
    ]);
  }

  private renderStatements(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState) {
    if (objectName === 'console') {
      if (functionName === 'transpileError') {
        const [descriptionArg, sourceCodeArg, transpiledCodeArg, workaroundArg] = node.arguments;

        const description = descriptionArg && isStringLiteral(descriptionArg) ? descriptionArg.value : isTemplateLiteral(descriptionArg) ? descriptionArg.quasis.map(quasi => quasi.value.raw).join('') : undefined;
        const sourceCode = sourceCodeArg && isStringLiteral(sourceCodeArg) ? sourceCodeArg.value : isTemplateLiteral(sourceCodeArg) ? sourceCodeArg.quasis.map(quasi => quasi.value.raw).join('') : undefined;
        const transpiledCode = transpiledCodeArg && isStringLiteral(transpiledCodeArg) ? transpiledCodeArg.value : isTemplateLiteral(transpiledCodeArg) ? transpiledCodeArg.quasis.map(quasi => quasi.value.raw).join('') : undefined;
        const workaround = workaroundArg && isStringLiteral(workaroundArg) ? workaroundArg.value : isTemplateLiteral(workaroundArg) ? workaroundArg.quasis.map(quasi => quasi.value.raw).join('') : undefined;

        const diagnostic = DiagnosticMessages.transpileError(description ?? '', node.loc);
        diagnostic.data = { sourceCode, transpiledCode, workaround };
        addTranspileDiagnostic(diagnostic, state);
        return createSourceNode(node, []);
      }

      if (functionName === 'assert') {
        removeIllegalChainMarker(state);

        const functionLogLevel = logLevelByName.assert ?? 3;
        const shouldIgnoreLog = functionLogLevel > state.activeLogLevel;
        if (shouldIgnoreLog) {
          return indentNode(node, ['\'', node.tsNode.getText().replace(/\n/g, '\n\'')]);
        }

        const conditionChunks = node.arguments.length > 0 ? childChunks([node.arguments[0]]) : ['invalid'];
        const restArgs = node.arguments.length > 1 ? node.arguments.slice(1) : [];
        return indentNode(node, [
          `hs_console_assert(`,
          ...conditionChunks,
          `, hs_new_array([`,
          ...childChunks(restArgs, ', '),
          `]))`
        ]);
      }

      if (functionName === 'clear') {
        removeIllegalChainMarker(state);
        return indentNode(node, ['hs_console_clear()']);
      }

      if (functionName === 'count' || functionName === 'countReset') {
        removeIllegalChainMarker(state);
        const labelChunks = node.arguments.length > 0 ? childChunks([node.arguments[0]]) : ['invalid'];
        return indentNode(node, [
          `hs_console_${functionName}(`,
          ...labelChunks,
          `)`
        ]);
      }

      if (functionName === 'group' || functionName === 'groupCollapsed') {
        removeIllegalChainMarker(state);
        return indentNode(node, [
          `hs_console_${functionName}(hs_new_array([`,
          ...childChunks(node.arguments, ', '),
          `]))`
        ]);
      }

      if (functionName === 'groupEnd') {
        removeIllegalChainMarker(state);
        return indentNode(node, ['hs_console_groupEnd()']);
      }

      if (functionName === 'timeStamp') {
        removeIllegalChainMarker(state);
        return indentNode(node, [
          `hs_console_timeStamp(hs_new_array([`,
          ...childChunks(node.arguments, ', '),
          `]))`
        ]);
      }

      if (functionName in this.loggingFunctions) {
        removeIllegalChainMarker(state);

        const functionLogLevel = logLevelByName[functionName] ?? 3;

        // Determine if we should comment it out (only if it's not console.info)
        const shouldIgnoreLog = !state.config.transpileOptions.remoteLog && functionLogLevel > state.activeLogLevel;

        if (shouldIgnoreLog) {
          return indentNode(node, ['\'', node.tsNode.getText().replace(/\n/g, '\n\'')]);
        }

        const remoteLogChunks: (string | HsSourceNode)[] = [
          `hs_console_remote(hs_new_array(["${functionName.toUpperCase()}"`
        ];
        if (node.arguments.length > 0) {
          remoteLogChunks.push(', ', ...childChunks(node.arguments, ', '));
        }
        remoteLogChunks.push(`]))`);

        // Route console.error to hs_console_error for variadic + error-object-aware printing
        if (functionName === 'error') {
          const errorChunks: (string | HsSourceNode)[] = [
            `hs_console_error(hs_new_array([`,
            ...childChunks(node.arguments, ', '),
            `]))`
          ];
          if (state.config.transpileOptions.remoteLog) {
            errorChunks.push(state.newline, indentNode(node, remoteLogChunks));
          }
          return indentNode(node, errorChunks);
        }

        const printChunks: (string | HsSourceNode)[] = [
          `hs_console_print("[${functionName.toUpperCase()}] ", hs_new_array([`,
          ...childChunks(node.arguments, ', '),
          `]))`,
        ];

        // Include file path if flag is enabled
        if (state.config.transpileOptions.emitConsoleFilePathPrintStatements) {
          const sourcePath = sanitizeDisplayPath(
            state.file.srcPath,
            state.config.cwd,
            state.config.emitFullPaths,
            state.config.rootDir
          );
          printChunks.push(
            state.newline,
            indentNode(node, [
              `print "                             ${sourcePath}:${node.loc.start.line}:${node.loc.start.column}" `
            ])
          );
        }

        if (state.config.transpileOptions.remoteLog) {
          printChunks.push(state.newline, indentNode(node, remoteLogChunks));
        }

        return indentNode(node, printChunks);
      } else if (functionName in this.timeFunctions) {
        if (!state.config.transpileOptions.emitLogTimings) {
          return indentNode(node, [
            `' [console.${functionName}] removed due to emitLogTimings = false`
          ]);
        }
        const baseArgs = childChunks(node.arguments, ', ');

        const callChunks: (string | HsSourceNode)[] = [
          `hs_console_${functionName}(`,
          ...baseArgs
        ];

        if (state.config.transpileOptions.emitConsoleFilePathPrintStatements) {
          if (baseArgs.length > 0) {
            callChunks.push(', ');
          }
          const sourcePath = sanitizeDisplayPath(
            state.file.srcPath,
            state.config.cwd,
            state.config.emitFullPaths,
            state.config.rootDir
          );
          const sourceInfo = `"${sourcePath}:${node.loc.start.line}:${node.loc.start.column}"`;
          callChunks.push(sourceInfo);
        }

        callChunks.push(')');

        return indentNode(node, callChunks);
      } else if (functionName === 'remote') {
        removeIllegalChainMarker(state);
        if (!state.config.transpileOptions.remoteLogging && !state.config.transpileOptions.remoteLog) {
          return indentNode(node, ['\'', node.tsNode.getText().replace(/\n/g, '\n\'')]);
        }
        return indentNode(node, [
          `hs_console_remote(hs_new_array([`,
          ...childChunks(node.arguments, ', '),
          `]))`
        ]);
      } else if (functionName === 'trace') {
        return indentNode(node, [
          `hs_console_trace(hs_new_array([`,
          ...childChunks(node.arguments, ', '),
          `]))`
        ]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.consoleFunctionNotSupported(functionName), state);
      }
    }
    return undefined;
  }
}

class NativeCodeExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    //TODO add other platforms, and do platfor check here
    if (isIdentifier(node.callee) && node.callee.name === 'hs_native_roku') {
      let nativeText = '';

      // Check if there are any arguments
      if (node.arguments.length < 1) {
        addTranspileDiagnostic(DiagnosticMessages.malformedTranspileDirective_atLeastOneArgRequired(), state);
        return undefined;
      }

      // If the first argument is a plain string (Literal)
      if (isStringLiteral(node.arguments[0])) {
        nativeText = node.arguments[0].value; // Directly set the text
      } else if (isTemplateLiteral(node.arguments[0])) {
        // If it's a TemplateLiteral, we need to resolve it
        nativeText = this.getTextFromTemplateLiteral(node.arguments[0]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.malformedTranspileDirective_firstArgMustBeStringLike(), state);
        return undefined;
      }

      const result = lowerNativeReceivers(nativeText, node, state);
      const sourceNodes = indentNode(node, [
        state.newline,
        result,
        state.newline
      ]);

      return sourceNodes;
    } else if (isIdentifier(node.callee) && node.callee.name === 'hs_native_log') {
      let logText = '';

      // Check if there are any arguments
      if (node.arguments.length < 1) {
        addTranspileDiagnostic(DiagnosticMessages.malformedTranspileDirective_atLeastOneArgRequired(), state);

        return undefined;
      }

      // If the first argument is a plain string (Literal)
      if (isStringLiteral(node.arguments[0])) {
        logText = node.arguments[0].value; // Directly set the text
      } else if (isTemplateLiteral(node.arguments[0])) {
        // If it's a TemplateLiteral, we need to resolve it
        logText = this.getTextFromTemplateLiteral(node.arguments[0]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.malformedTranspileDirective_firstArgMustBeStringLike(), state);
        return undefined;
      }

      // Create and return the source node with the transpiled log statement
      // String must be quoted for BrightScript - unquoted text is interpreted as variable names
      const sourceNodes = indentNode(node, [
        state.newline,
        `? "${escapeString(logText)}"`,
        state.newline
      ]);

      return sourceNodes;
    }
    return undefined;
  }

  // Helper function to resolve template literals
  private getTextFromTemplateLiteral(templateLiteral: TemplateLiteral): string {
    const parts: string[] = [];

    // Process each quasi (static text) and expression in the template literal
    templateLiteral.quasis.forEach((quasi: TemplateElement, i: number) => {
      // Add the static part if it's not empty
      if (quasi.value.raw !== '') {
        parts.push(quasi.value.raw);
      }
      // If there is an expression at this position, add it
      if (i < templateLiteral.expressions.length) {
        parts.push('${hs_toString(');
        parts.push(templateLiteral.expressions[i].type); // Add the expression type
        parts.push(')}');
      }
    });

    return parts.join(''); // Join all parts to form the final string
  }
}

class ArrayCallExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    // Handle Array(...) constructor call (without 'new') - equivalent to new Array(...)
    if (!objectName && functionName === 'Array') {
      return createSourceNode(node, ['hs_new_array([', ...childChunks(node.arguments, ', '), '])']);
    }

    if (objectName === 'Array') {
      if (arrayMethodMap[functionName]) {
        if (functionName === 'of') {
          // Array.of() takes variadic arguments as an array
          return createSourceNode(node, [
            `hs_staticArray_of([`,
            ...childChunks(node.arguments, ', '),
            '])'
          ]);
        } else {
          return createSourceNode(node, [
            `hs_staticArray_${functionName}(`,
            ...childChunks(node.arguments, ', '),
            ')'
          ]);
        }
      } else {
        addTranspileDiagnostic(DiagnosticMessages.arrayFunctionNotSupported(functionName), state);
      }
    }
    return undefined;
  }
}

class Uint8ArrayCallExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'Uint8Array') {
      if (functionName === 'from') {
        // JavaScript supports: Uint8Array.from(arrayLike, mapFn?)
        // For now, we only support the first argument (arrayLike)
        // mapFn would require runtime evaluation which is complex
        if (node.arguments.length > 1) {
          addTranspileDiagnostic(
            DiagnosticMessages.generalTranspilationWarning(
              'Uint8Array.from() with a mapFn (second argument) is not supported. Only the first argument (arrayLike) will be used.',
              (node as any).loc as any
            ),
            state
          );
        }
        return createSourceNode(node, [
          'hs_create_uint8array(',
          ...(node.arguments.length > 0 ? childChunks([node.arguments[0]], '') : []),
          ')'
        ]);
      } else if (functionName === 'of') {
        // Uint8Array.of() accepts multiple arguments, which we wrap in an array
        // This is correct - hs_create_uint8array accepts an array
        return createSourceNode(node, [
          'hs_create_uint8array([',
          ...childChunks(node.arguments, ', '),
          '])'
        ]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.arrayFunctionNotSupported(functionName), state);
      }
    }
    return undefined;
  }
}

class ArrayInstanceCallExpressionHandler extends BaseCallExpressionHandler {


  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    // Plain calls without a receiver (e.g. local functions named `entries` or `shift`) are not array method calls.
    if (!isMemberExpression(node.callee) && !isOptionalMemberExpression(node.callee)) {
      return undefined;
    }
    // Indexed access (arr[1](), arr[index]()) is element access, not method invocation - skip
    if (node.callee.computed) {
      return undefined;
    }
    // No method name means we're not calling a named array method (e.g. arr[1] yields undefined)
    if (!functionName) {
      return undefined;
    }
    if (functionName === 'includes') {
      const objectKeysTarget = this.getDirectObjectKeysIncludesTarget(node, state);
      if (objectKeysTarget) {
        return createSourceNode(node, [
          chunks(objectKeysTarget),
          '.doesExist(',
          chunks(node.arguments[0]),
          ')'
        ]);
      }
    }
    if (arrayMethodMap[functionName]) {
      const receiverNode = (node.callee as any).object as EmissionNode;
      const checker = state.file.typeChecker;
      const checkerKnowsArray = this.isArrayType(receiverNode, checker);
      if (checkerKnowsArray) {
        if (functionName === 'push') return this.renderPush(node, node.callee.object, state);
        if (
          (functionName === 'pop' && node.arguments.length === 0) ||
          (functionName === 'shift' && node.arguments.length === 0) ||
          functionName === 'SortBy'
        ) {
          return undefined; // use native BRS - for speed
        }
        // Unshift with spread: let fallback handle (uses hs_spread_array for correct flattening)
        if (functionName === 'unshift' && (node as any)['hasSpreadElementsThatNeedBundling']) {
          return undefined;
        }
        const inlineArrayResult = renderInlineArrayCall(node, state);
        if (inlineArrayResult) {
          return inlineArrayResult;
        }
        const helper = functionName === 'includes' && this.isPrimitiveIncludes(node, checker)
          ? 'hs_primitive_includes'
          : `hs_array_${functionName}`;
        return createSourceNode(node, [
          `${helper}(`,
          chunks((node.callee as any)?.object),
          ...this.handleArguments(
            (node as any).arguments,
            state,
            functionName,
            arrayVariadicArgMap[functionName],
            (functionName === 'splice' || isAsyncAwaitEnabled(state)) && (node as any)['hasSpreadElementsThatNeedBundling'] === true
          ),
          ')'
        ]);
      } else if (functionName === 'lastIndexOf' && this.isStringAndArrayUnion(receiverNode, checker)) {
        return createSourceNode(node, [
          'hs_lastIndexOf(',
          chunks(receiverNode),
          ...this.handleArguments((node as any).arguments, state, functionName),
          ')'
        ]);
      } else {
        if (!this.isTypeAppropriateForMethod((node.callee as any).object, functionName, state)) {
          addTranspileDiagnostic(DiagnosticMessages.possibleArrayMethodInvocationOnAmiguousType(functionName), state);
        }
      }
    } else {
      if (this.isArrayType((node.callee as any).object, state.file.typeChecker)) {
        addTranspileDiagnostic(DiagnosticMessages.arrayInstanceMethodNotSupported(functionName), state);
      }
    }
    return undefined;
  }

  private renderPush(node: Call, receiver: Expression, state: TranspileState) {
    const args = node.arguments;
    const optional = isOptionalMemberExpression(node.callee);
    if (!args.length) return createSourceNode(node, [chunks(receiver), optional ? '?.count?()' : '.count()']);

    const lazy = optional && args.some(arg => !isIdentifier(arg) && !isImmutable(arg));
    const native = args.length === 1 && args[0].type !== 'SpreadElement' && this.isDiscardedPush(state.nodePath);
    if (!lazy && (native || (args.length === 1 && node['hasSpreadElementsThatNeedBundling']))) return;

    const items = args.some(arg => arg.type === 'SpreadElement')
      ? onSpreadArrayExit({ type: 'ArrayExpression', elements: args, start: node.start, end: node.end, loc: node.loc }, state)
      : ['[', ...childChunks(args, ', '), ']'];
    if (!lazy) return createSourceNode(node, ['hs_array_push(', chunks(receiver), ', ', items, ')']);

    const value = getTempVariableName();
    const names = new Set(getChunksText(items).match(/\w+&?/g));
    const captures = getLazyExpressionCaptures(state.nodePath.get('arguments'), state).filter(name => names.has(name));
    const params = captures.length ? `, ${captures.join(', ')}` : '';
    return createSourceNode(node, [
      `(function(${value}${params})`, state.newline, HsIndent,
      `if ${value} = invalid then return invalid`, state.newline,
      native ? [`${value}.push(`, chunks(args[0]), ')'] : [`return hs_array_push(${value}, `, items, ')'],
      state.newline, HsOutdent, 'end function)(', chunks(receiver), params, ')',
    ]);
  }

  private isDiscardedPush(path: NodePath): boolean {
    while (path.parent && isWrapper(path.parent)) path = path.parentPath;
    const parent = path.parent;
    return parent?.type === 'ExpressionStatement' || (parent?.type === 'UnaryExpression' && parent.operator === 'void') ||
      (parent?.type === 'ForStatement' && (parent.init === path.node || parent.update === path.node));
  }

  private isPrimitiveIncludes(node: Call & EmissionNode, checker: ts.TypeChecker): boolean {
    const call = node.tsNode;
    if (!call || !ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression) ||
        call.arguments.length !== 1 || ts.isSpreadElement(call.arguments[0]) ||
        !checker.getResolvedSignature(call)?.declaration?.getSourceFile().hasNoDefaultLib) {
      return false;
    }
    const array = getCachedType(checker, call.expression.expression);
    const element = array && checker.getIndexTypeOfType(array, ts.IndexKind.Number);
    const value = getCachedType(checker, call.arguments[0]);
    return !!element && !!value && isPrimitiveOrNullishOnlyType(element, checker) && isPrimitiveOrNullishOnlyType(value, checker);
  }

  private getDirectObjectKeysIncludesTarget(node: Call & EmissionNode, state: TranspileState): Expression | undefined {
    if (node.arguments.length !== 1) {
      return undefined;
    }

    const includesArgument = node.arguments[0];
    if (includesArgument.type === 'SpreadElement') {
      return undefined;
    }

    if (!isMemberExpression(node.callee)) {
      return undefined;
    }

    const receiver = node.callee.object;
    if (!receiver || receiver.type !== 'CallExpression') {
      return undefined;
    }

    const objectKeysCall = receiver as CallExpression & EmissionNode;
    if (objectKeysCall.arguments.length !== 1) {
      return undefined;
    }

    const objectKeysTarget = objectKeysCall.arguments[0];
    if (!objectKeysTarget || objectKeysTarget.type === 'SpreadElement') {
      return undefined;
    }

    const objectKeysCallee = objectKeysCall.callee;
    if (!isMemberExpression(objectKeysCallee) || objectKeysCallee.computed) {
      return undefined;
    }

    if (!isIdentifier(objectKeysCallee.object) || objectKeysCallee.object.name !== 'Object') {
      return undefined;
    }

    if (!isIdentifier(objectKeysCallee.property) || objectKeysCallee.property.name !== 'keys') {
      return undefined;
    }

    if (
      !this.canUseDoesExistForObjectKeysIncludesTarget(objectKeysTarget, state) ||
      !this.isKnownStringLikeIncludesSearch(includesArgument as Expression, state)
    ) {
      return undefined;
    }

    return objectKeysTarget as Expression;
  }

  private canUseDoesExistForObjectKeysIncludesTarget(objectKeysTarget: Expression | any, state: TranspileState): boolean {
    if (isIdentifier(objectKeysTarget) && getAllEnums()[objectKeysTarget.name]) {
      return false;
    }

    if (!objectKeysTarget.tsNode) {
      return objectKeysTarget.type === 'ObjectExpression';
    }

    try {
      const checker = state.file.typeChecker;
      const targetType = getCachedType(checker, objectKeysTarget.tsNode);
      return this.isKnownAssociativeArrayType(targetType, checker);
    } catch {
      return false;
    }
  }

  private isKnownAssociativeArrayType(type: ts.Type, checker: ts.TypeChecker): boolean {
    if (!type || (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) {
      return false;
    }

    if (type.isUnion()) {
      return type.types.length > 0 && type.types.every(part => this.isKnownAssociativeArrayType(part, checker));
    }

    if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
      return false;
    }

    if (type.aliasSymbol && (type.aliasSymbol.flags & ts.SymbolFlags.Enum)) {
      return false;
    }

    if (
      isTsTypeStringLikeType(type, checker) ||
      isTsTypeNumberLikeType(type, checker) ||
      (type.flags & ts.TypeFlags.BooleanLike) !== 0
    ) {
      return false;
    }

    if ((type.flags & ts.TypeFlags.Object) === 0 || isTsCheckerArrayType(type, checker)) {
      return false;
    }

    const apparentType = checker.getApparentType(type);
    if (
      isTsCheckerArrayType(apparentType, checker) ||
      apparentType.getCallSignatures().length > 0 ||
      apparentType.getConstructSignatures().length > 0
    ) {
      return false;
    }

    const symbol = apparentType.getSymbol() ?? type.getSymbol();
    if (symbol && (symbol.flags & ts.SymbolFlags.Class)) {
      return false;
    }

    const symbolName = symbol?.getName();
    if (symbolName && ['Array', 'Boolean', 'Date', 'Function', 'Map', 'Number', 'Promise', 'RegExp', 'Set', 'String', 'WeakMap', 'WeakSet'].includes(symbolName)) {
      return false;
    }

    const hasStringIndex = !!apparentType.getStringIndexType?.();
    return hasStringIndex || apparentType.getProperties().length > 0;
  }

  private isKnownStringLikeIncludesSearch(searchValue: Expression | any, state: TranspileState): boolean {
    if (isStringLiteral(searchValue) || isTemplateLiteral(searchValue)) {
      return true;
    }

    if (!searchValue.tsNode) {
      return false;
    }

    try {
      const checker = state.file.typeChecker;
      const searchType = getCachedType(checker, searchValue.tsNode);
      return this.isAlwaysStringLikeType(searchType, checker);
    } catch {
      return false;
    }
  }

  private isAlwaysStringLikeType(type: ts.Type, checker: ts.TypeChecker): boolean {
    if (!type || (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) {
      return false;
    }

    if (type.isUnion()) {
      return type.types.length > 0 && type.types.every(part => this.isAlwaysStringLikeType(part, checker));
    }

    return isTsTypeStringLikeType(type, checker);
  }

  private isStringAndArrayUnion(node: EmissionNode | undefined, checker: ts.TypeChecker): boolean {
    if (!node?.tsNode) {
      return false;
    }
    const type = getCachedType(checker, node.tsNode);
    const kinds = this.collectStringArrayUnionKinds(type, checker, new Set());
    return kinds.hasString && kinds.hasArray && !kinds.hasOther;
  }

  private collectStringArrayUnionKinds(
    type: ts.Type | undefined,
    checker: ts.TypeChecker,
    seen: Set<ts.Type>
  ): { hasString: boolean; hasArray: boolean; hasOther: boolean } {
    if (!type || (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
      return { hasString: false, hasArray: false, hasOther: true };
    }
    const nonNullable = checker.getNonNullableType(type);
    if (!nonNullable || (nonNullable.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) {
      return { hasString: false, hasArray: false, hasOther: true };
    }
    if (seen.has(nonNullable)) {
      return { hasString: false, hasArray: false, hasOther: true };
    }
    if ((nonNullable.flags & ts.TypeFlags.TypeParameter) !== 0) {
      const constraint = checker.getBaseConstraintOfType(nonNullable);
      if (!constraint) {
        return { hasString: false, hasArray: false, hasOther: true };
      }
      seen.add(nonNullable);
      try {
        return this.collectStringArrayUnionKinds(constraint, checker, seen);
      } finally {
        seen.delete(nonNullable);
      }
    }
    if (nonNullable.isUnion()) {
      seen.add(nonNullable);
      try {
        let hasString = false;
        let hasArray = false;
        for (const part of nonNullable.types) {
          if ((part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) !== 0) {
            continue;
          }
          const sub = this.collectStringArrayUnionKinds(part, checker, seen);
          if (sub.hasOther) {
            return { hasString, hasArray, hasOther: true };
          }
          hasString = hasString || sub.hasString;
          hasArray = hasArray || sub.hasArray;
        }
        return { hasString, hasArray, hasOther: false };
      } finally {
        seen.delete(nonNullable);
      }
    }
    if (nonNullable.isIntersection()) {
      seen.add(nonNullable);
      try {
        let hasString = false;
        let hasArray = false;
        for (const part of nonNullable.types) {
          const sub = this.collectStringArrayUnionKinds(part, checker, seen);
          if (!sub.hasOther) {
            hasString = hasString || sub.hasString;
            hasArray = hasArray || sub.hasArray;
          }
        }
        if (hasString !== hasArray) {
          return { hasString, hasArray, hasOther: false };
        }
        return { hasString: false, hasArray: false, hasOther: true };
      } finally {
        seen.delete(nonNullable);
      }
    }
    if (isTsCheckerArrayType(nonNullable, checker)) {
      return { hasString: false, hasArray: true, hasOther: false };
    }
    if (isTsTypeStringLikeType(nonNullable, checker)) {
      return { hasString: true, hasArray: false, hasOther: false };
    }
    return { hasString: false, hasArray: false, hasOther: true };
  }

  private isTypeAppropriateForMethod(node: EmissionNode | undefined, methodName: string, state: TranspileState): boolean {
    if (!node) {
      return true;
    }

    const objectName = (node as any).name;
    if (objectName && globalJsStaticObjectTypes[objectName]) {
      // If the object is a known global JS type, we can skip the check
      return true;
    }

    const type = getCachedType(state.file.typeChecker, node.tsNode);
    let typeName = type.getSymbol()?.getName();

    if (!typeName && 'intrinsicName' in type) {
      typeName = (type as any).intrinsicName;
    }

    // Check if this is a Uint8Array - it should be handled by Uint8ArrayInstanceCallExpressionHandler
    if (typeName === 'Uint8Array') {
      return true; // Uint8Array has its own handler, so this is appropriate
    }

    if (!typeName) {
      //for now - if we don't know the type - we'll assume ts got it right
      return true;
    }

    if (!overlappingTypes[typeName]?.[methodName] && !globalJsTypes[methodName]) {
      //if this custom type legit has the filed, ignore it
      //we can look it up on the field info map
      if (!state.classUtil.hasClassMethod(typeName, methodName, true) && !state.classUtil.hasInterfaceMethod(typeName, methodName, true)) {
        return false
      }
    }
    return true;

  }


}

class Uint8ArrayInstanceCallExpressionHandler extends BaseCallExpressionHandler {
  private uint8ArrayMethodMap: Record<string, boolean> = {
    set: true,
    subarray: true,
    slice: true,
    fill: true,
    // Add more as needed
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (!isMemberExpression(node.callee) && !isOptionalMemberExpression(node.callee)) {
      return undefined;
    }
    if (node.callee.computed) {
      return undefined;
    }
    if (this.uint8ArrayMethodMap[functionName]) {
      if (this.isUint8ArrayType(node.callee.object as EmissionNode, state.file.typeChecker)) {
        if (functionName === 'subarray') {
          // Map to helper function (returns a view)
          return createSourceNode(node, [
            'hs_uint8array_subarray(',
            chunks((node.callee as any)?.object),
            ...(node.arguments.length > 0 ? [', ', ...childChunks(node.arguments, ', ')] : []),
            ')'
          ]);
        } else if (functionName === 'slice') {
          // Map to helper function (returns a copy)
          return createSourceNode(node, [
            'hs_uint8array_slice(',
            chunks((node.callee as any)?.object),
            ...(node.arguments.length > 0 ? [', ', ...childChunks(node.arguments, ', ')] : []),
            ')'
          ]);
        } else if (functionName === 'set') {
          // Transpile to helper function or inline loop
          return createSourceNode(node, [
            'hs_uint8array_set(',
            chunks((node.callee as any)?.object),
            ...(node.arguments.length > 0 ? [', ', ...childChunks(node.arguments, ', ')] : []),
            ')'
          ]);
        } else if (functionName === 'fill') {
          return createSourceNode(node, [
            'hs_uint8array_fill(',
            chunks((node.callee as any)?.object),
            ...(node.arguments.length > 0 ? [', ', ...childChunks(node.arguments, ', ')] : []),
            ')'
          ]);
        }
      }
    }
    return undefined;
  }
}

class MathCallExpressionHandler extends BaseCallExpressionHandler {
  private brsFunctionMap: Record<string, string> = {
    abs: "Abs",
    atan: "Atn",
    sin: "Sin",
    cos: "Cos",
    tan: "Tan",
    exp: "Exp",
    sqrt: "Sqr",
    log: "Log",
    random: "Rnd",
    sign: "Sgn",

    // Custom implementations
    min: "hs_Math_min",
    max: "hs_Math_max",
    pow: "hs_Math_pow",
    round: "hs_Math_round",
    ceil: "hs_Math_ceil",
    floor: "hs_Math_floor",
    atan2: "hs_Math_atan2",
    cbrt: "hs_Math_cbrt",
    trunc: "hs_Math_trunc",
    fround: "hs_Math_fround",
    imul: "hs_Math_imul",
    hypot: "hs_Math_hypot",
    log10: "hs_Math_log10",
    log2: "hs_Math_log2",
    expm1: "hs_Math_expm1",
    log1p: "hs_Math_log1p",
    clz32: "hs_Math_clz32",
    sinh: "hs_Math_sinh",
    cosh: "hs_Math_cosh",
    tanh: "hs_Math_tanh",
    asinh: "hs_Math_asinh",
    acosh: "hs_Math_acosh",
    atanh: "hs_Math_atanh"
  };

  private brsVariadicFunctionMap: Record<string, string> = {
    max: "hs_Math_max",
    min: "hs_Math_min",
    hypot: "hs_Math_hypot"
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'Math') {
      const isMinMax = functionName === 'min' || functionName === 'max';
      const isInverseTrig = functionName === 'asin' || functionName === 'acos';
      if ((isMinMax || isInverseTrig) && state.nodePath.scope.getBinding('Math')) {
        return undefined;
      }
      if (isInverseTrig) return renderInverseTrig(node, state, functionName);

      const isVariadic = this.brsVariadicFunctionMap[functionName];
      const brsFunctionName = this.brsFunctionMap[functionName];

      if (brsFunctionName) {
        const args = brsFunctionName === 'Rnd' && node.arguments.length === 0 ? ['0'] : childChunks(node.arguments, ', ');
        if (isMinMax) {
          const strategy = minMaxStrategy(node, state.file.typeChecker);
          if (strategy === 'pair') {
            if (node.type === 'CallExpression' && !node.optional) node.numericMinMax = functionName;
            return createSourceNode(node, [`${brsFunctionName}2(`, ...args, ')']);
          }
          if (strategy === 'array') return createSourceNode(node, [`${brsFunctionName}([`, ...args, '])']);
        }
        return createSourceNode(node, [
          `${brsFunctionName}(`,
          isVariadic ? 'hs_spread_array([' : '',
          ...args,
          isVariadic ? '])' : '',
          ')'
        ]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.mathFunctionNotSupported(functionName), state);
      }
    }
    return undefined;
  }
}

class StringCallExpressionHandler extends BaseCallExpressionHandler {
  private brsGlobalFunctionMap: Record<string, string> = {
    toUpperCase: "UCase", //tested
    toLowerCase: "LCase", //tested
    toLocaleLowerCase: "LCase",  //tested
    toLocaleUpperCase: "UCase", //tested
  };
  private inlineMap: Record<string, string[]> = {
    charAt: ['Mid(', '__OBJ__', ', ', '__0__', ' +1, 1)'], //tesetd
    charCodeAt: ['Asc(Mid(', '__OBJ__', ', ', '__0__', ' +1, 1))'] //tested
  }

  private brsStaticFunctionMap: Record<string, string> = {
    fromCharCode: "Chr", //tested
    charCodeAt: "Asc", //tested
  };

  private brsInstanceFunctionMap: Record<string, string> = {
    // substring: "Mid", //tested
    // slice: "Mid", //tested
    split: "Split", //teseted
    trim: "Trim", //tested
  };

  private customFunctionMap: Record<string, string> = {
    padStart: "hs_string_padStart", //tested
    padEnd: "hs_string_padEnd", //tested
    repeat: "hs_string_repeat", //tested
    includes: "hs_string_includes", //tested
    startsWith: "hs_string_startsWith", //tested
    endsWith: "hs_string_endsWith", //tested
    indexOf: "hs_string_indexOf",
    lastIndexOf: "hs_string_lastIndexOf", // tested
    trimStart: "hs_string_trimStart", //tested
    trimEnd: "hs_string_trimEnd", //tested
    substring: "hs_string_substring", //tested
    slice: "hs_string_slice", //tested
    concat: "hs_string_concat", //tested

    //not implemented
    // codePointAt: "hs_string_codePointAt",
    // normalize: "hs_string_normalize",
    // search: "hs_string_search",

    //NEED REGEX
    // NEED TO EVALUATE THSE
    match: "hs_string_match",
    matchAll: "hs_string_matchAll",
    replace: "hs_string_Replace",
    replaceAll: "hs_string_replaceAll",
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    const isOptional = node.callee.type === "OptionalMemberExpression";

    if (functionName === 'String' && !objectName) {
      if (node.type === 'CallExpression' && !node.optional && node.arguments.length === 1) {
        return createSourceNode(node, stringConversion(node.arguments[0], state));
      }
      return createSourceNode(node, [
        'hs_toString(',
        chunks(node.arguments[0]),
        ')'
      ]);

    }
    if (functionName === 'Boolean' && !objectName) {
      // Boolean(value) -> hs_truthy(value); Boolean() -> hs_truthy(invalid) -> false
      const arg = node.arguments.length > 0 ? chunks(node.arguments[0]) : 'invalid';
      return createSourceNode(node, [
        'hs_truthy(',
        arg,
        ')'
      ]);
    }
    const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

    if (objectName === 'String') {
      // Emit diagnostic for all String static function usage as a caution
      addTranspileDiagnostic(DiagnosticMessages.stringStaticFunctionNotSupported(functionName), state);

      // Check if the function exists in our map, otherwise return undefined
      const funcName = hasOwn(this.brsStaticFunctionMap, functionName) ? this.brsStaticFunctionMap[functionName] : undefined;
      if (funcName) {
        return createSourceNode(node, [
          `${funcName}(`,
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.stringStaticFunctionNotSupported(functionName), state);
        return undefined;
      }
    }

    if (!isMemberExpression(node.callee) && !isOptionalMemberExpression(node.callee)) {
      return undefined;
    }
    if (node.callee.computed) {
      return undefined;
    }
    const receiverNode = node.callee.object as EmissionNode | undefined;
    if (!receiverNode) {
      return undefined;
    }

    const nodeType = getCachedType(state.file.typeChecker, receiverNode.tsNode);
    const isStringLike = nodeType && isTsTypeStringLikeType(nodeType, state.file.typeChecker);
    const isKnownStringMethod =
      hasOwn(this.brsGlobalFunctionMap, functionName) ||
      hasOwn(this.inlineMap, functionName) ||
      hasOwn(this.brsInstanceFunctionMap, functionName) ||
      hasOwn(this.customFunctionMap, functionName) ||
      functionName === 'toString';

    if (!isStringLike && isKnownStringMethod) {
      // If the receiver type defines this method (e.g. class method this.repeat()),
      // let other handlers emit the normal member call instead of treating it as a string method.
      if (nodeType?.getProperty?.(functionName)) {
        return undefined;
      }
      const isAnyOrUnknown = !nodeType || (nodeType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
      // toString() exists on all concrete types (number, boolean, object, array).
      // Only warn for any/unknown where the type is truly ambiguous.
      if (functionName === 'toString' ? isAnyOrUnknown : true) {
        addTranspileDiagnostic(DiagnosticMessages.stringMethodOnNonStringType(functionName), state);
      }
      // Emit using hs_toString wrapper to handle non-string types at runtime
      const obj = (node.callee as any)?.object;
      const safeObjChunks = ['hs_toString(', chunks(obj), ')'];
      if (functionName === 'toString') {
        if (!isOptional && !node.optional && node.arguments.length === 0) {
          return createSourceNode(node, stringConversion(obj, state));
        }
        const toStringFunc = isOptional ? 'hs_string_toString' : 'hs_toString';
        return createSourceNode(node, [toStringFunc, '(', chunks(obj), node.arguments.length > 0 ? ', ' : '', ...childChunks(node.arguments, ', '), ')']);
      }
      const brsGlobal = hasOwn(this.brsGlobalFunctionMap, functionName) ? this.brsGlobalFunctionMap[functionName] : undefined;
      if (brsGlobal) {
        return createSourceNode(node, [brsGlobal, '(', ...safeObjChunks, node.arguments.length > 0 ? ', ' : '', ...childChunks(node.arguments, ', '), ')']);
      }
      const customFunc = hasOwn(this.customFunctionMap, functionName) ? this.customFunctionMap[functionName] : undefined;
      if (customFunc) {
        return createSourceNode(node, [customFunc, '(', ...safeObjChunks, ...this.handleArguments((node as any).arguments, state, functionName, stringVariadicArgMap[functionName]), ')']);
      }
      const inline = hasOwn(this.inlineMap, functionName) ? this.inlineMap[functionName] : undefined;
      if (inline) {
        const returnChunks: (string | HsSourceNode)[] = [];
        const arg = node.arguments[0];
        const argChunks = chunks(arg);
        for (const part of inline) {
          if (part === '__OBJ__') returnChunks.push(...safeObjChunks);
          else if (part === '__0__') returnChunks.push(argChunks);
          else returnChunks.push(part);
        }
        return createSourceNode(node, returnChunks);
      }
      const brsInstance = hasOwn(this.brsInstanceFunctionMap, functionName) ? this.brsInstanceFunctionMap[functionName] : undefined;
      if (brsInstance) {
        return createSourceNode(node, [...safeObjChunks, `.${brsInstance}(`, ...childChunks(node.arguments, ', '), ')']);
      }
      return undefined;
    }

    if (!isStringLike) {
      return undefined;
    }

    if (functionName === 'valueOf') {
      return createSourceNode(node, [chunks(receiverNode)]);
    }

    if (isOptional && functionName === 'split') {
      const receiver = (node.callee as { object: Expression }).object;
      const args = childChunks(node.arguments, ', ');
      // Roku evaluates native method arguments eagerly, even with optional chaining.
      const value = getTempVariableName();
      const captures = getLazyExpressionCaptures(state.nodePath.get('arguments') as NodePath[], state);
      return createSourceNode(node, [
        `(function(${[value, ...captures].join(', ')})`, state.newline, HsIndent,
        `if ${value} = invalid then return invalid`, state.newline,
        `return ${value}.Split(`, ...args, ')', state.newline,
        HsOutdent, 'end function)(', chunks(receiver), `, ${captures.join(', ')})`,
      ]);
    }
    if (isOptional) {
      // For optional calls, use a safe wrapper
      const safeFunc = `hs_string_${functionName}`;
      return createSourceNode(node, [
        `${safeFunc}(`,
        chunks((node.callee as any)?.object),
        node.arguments.length > 0 ? ',' : '',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }

    if (functionName === 'toString') {
      if (!node.optional && node.arguments.length === 0) {
        return createSourceNode(node, stringConversion(node.callee.object, state));
      }
      return createSourceNode(node, [
        `hs_toString(`,
        chunks((node.callee as any)?.object),
        node.arguments.length > 0 ? ',' : '',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }
    // Check if the function exists in our map, otherwise return undefined
    let funcName = hasOwn(this.brsGlobalFunctionMap, functionName) ? this.brsGlobalFunctionMap[functionName] : undefined;
    if (funcName) {
      return createSourceNode(node, [
        `${funcName}(`,
        chunks((node.callee as any)?.object),
        node.arguments.length > 0 ? ',' : '',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }

    const inlineMap = hasOwn(this.inlineMap, functionName) ? this.inlineMap[functionName] : undefined;
    if (inlineMap) {
      const returnChunks = [];
      const arg = node.arguments[0];
      const object = (node.callee as any)?.object;
      const argChunks = chunks(arg);
      for (const inline of inlineMap) {
        if (inline === '__OBJ__') {
          returnChunks.push(chunks(object));
        } else if (inline === '__0__') {
          returnChunks.push(argChunks);
        } else {
          returnChunks.push(inline);
        }
      }
      return createSourceNode(node, [
        ...returnChunks
      ]);
    }

    funcName = hasOwn(this.brsInstanceFunctionMap, functionName) ? this.brsInstanceFunctionMap[functionName] : undefined;
    if (funcName) {
      return createSourceNode(node, [
        chunks((node.callee as any)?.object),
        `.${funcName}(`,
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }

    funcName = hasOwn(this.customFunctionMap, functionName) ? this.customFunctionMap[functionName] : undefined;
    if (funcName) {
      return createSourceNode(node, [
        `${funcName}(`,
        chunks((node.callee as any)?.object),
        // ...childChunks(node.arguments, ', '),
        ...this.handleArguments((node as any).arguments, state, functionName, stringVariadicArgMap[functionName]),
        ')'
      ]);
    }

    addTranspileDiagnostic(DiagnosticMessages.stringInstanceMethodNotSupported(functionName), state);
    return undefined;
  }
}

class ObjectInstanceExpressionHandler extends BaseCallExpressionHandler {

  private unsupportedObjectInstanceMethods: Record<string, string> = {
    ...OBJECT_INSTANCE_UNSUPPORTED_DETAILS,
  };
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    const calleeObject = (node.callee as any).object;
    if (!calleeObject) {
      return undefined;
    }
    const isOptional = node.optional || node.callee.type === "OptionalMemberExpression";
    // Handle each instance method with bespoke logic
    if (functionName === "hasOwnProperty") {
      if (isSceneGraphNodeType(state, calleeObject)) {
        addTranspileDiagnostic(DiagnosticMessages.objectPrototypeMethodNotSupported(), state, true, (node as any).tsNode);
        return undefined;
      }
      return createSourceNode(node, [
        chunks(calleeObject),
        '.doesExist(',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    } else if (functionName === "toString") {
      if (!isOptional && node.arguments.length === 0) {
        return createSourceNode(node, stringConversion(calleeObject, state));
      }
      return createSourceNode(node, [
        isOptional ? 'hs_string_toString(' : 'hs_toString(',
        chunks(calleeObject),
        ')'
      ]);
    } else if (functionName === "isPrototypeOf") {
      if (node.arguments.length !== 1) {
        addTranspileDiagnostic(DiagnosticMessages.isPrototypeOfExpectsExactlyOneArgument(node.arguments.length), state);
        return undefined;
      }
      return createSourceNode(node, [
        'hs_isPrototypeOf(',
        chunks(calleeObject),
        ', ',
        chunks(node.arguments[0]),
        '.constructorName)'
      ]);
    } else if (functionName === "valueOf") {
      // Only treat as special for Date (or other explicitly supported types)
      const typeString = getNodeTypeString(calleeObject.tsNode, state.file.typeChecker);

      if (typeString === "Date") {
        // For Date, valueOf returns the primitive value (getTime)
        return createSourceNode(node, [
          chunks(calleeObject),
          '.valueOf()'
        ]);
      } else {
        // Simply return the object itself
        return createSourceNode(node, [
          chunks(calleeObject)
        ]);
      }


    } else {
      if (this.unsupportedObjectInstanceMethods[functionName]) {
        const nodeType = getCachedType(state.file.typeChecker, calleeObject?.tsNode);
        if (nodeType?.getProperty?.(functionName)) {
          return undefined;
        }
        const typeString = getNodeTypeString(calleeObject.tsNode, state.file.typeChecker);
        if (typeString === 'HsDate' || typeString === 'Date') {
          if (HSDATE_SUPPORTED_INSTANCE_METHODS.has(functionName)) {
            return undefined;
          }
        }
        addTranspileDiagnostic(DiagnosticMessages.objectFunctionNotSupported(functionName), state);
        return undefined;
      }
    }
  }

  isObjectType(object: any, state: TranspileState): boolean {
    if (!object) return false;

    if (object.type === 'ObjectExpression') {
      return true;
    }

    if (object.type === 'Identifier') {
      // Assuming any identifier could be an object for now
      // Add type checking with state if available
      return true;
    }

    if (object.type === 'MemberExpression') {
      return this.isObjectType(object.object, state);
    }

    return false;
  }
}
class ObjectCallExpressionHandler extends BaseCallExpressionHandler {
  private brsObjectFunctionMap: Record<string, string> = {
    keys: "hs_object_keys",
    values: "hs_object_values",
    entries: "hs_object_entries",
    fromEntries: "hs_object_from_entries",
    assign: "hs_object_assign",
    defineProperty: "hs_object_defineProperty",
    defineProperties: "hs_object_defineProperties",
    getOwnPropertyNames: "hs_object_getOwnPropertyNames",

    // create: "hs_object_create",
    // getPrototypeOf: "hs_object_getPrototypeOf",
    //best to not support these
    // freeze: "hs_object_freeze",
    // getOwnPropertyDescriptor: "hs_object_getOwnPropertyDescriptor",
    // getOwnPropertyDescriptors: "hs_object_getOwnPropertyDescriptors",
    // setPrototypeOf: "hs_object_setPrototypeOf",
    // isExtensible: "hs_object_isExtensible",
    // isFrozen: "hs_object_isFrozen",
    // isSealed: "hs_object_isSealed",
    // preventExtensions: "hs_object_preventExtensions",
    // seal: "hs_object_seal"
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'Object' && functionName !== 'is') {
      if (functionName === 'fromEntries') {
        return this.handleFromEntries(node, state);
      }

      // Check if the function exists in our object map, otherwise return undefined
      const brsObjectFunctionName = this.brsObjectFunctionMap[functionName];
      if (brsObjectFunctionName) {
        // Check if this is an enum method call
        const enumMethodMap: Record<string, string> = {
          keys: "hs_getEnumKeys",
          values: "hs_getEnumValues",
          entries: "hs_getEnumEntries"
        };

        const enumFunctionName = enumMethodMap[functionName];
        if (enumFunctionName && node.arguments.length > 0) {
          const arg = node.arguments[0];
          if (arg && arg.type !== 'SpreadElement') {
            const enumName = this.getEnumName(arg as Expression, state);
            if (enumName) {
              return createSourceNode(node, [
                `${enumFunctionName}("${enumName}")`
              ]);
            }
          }
        }

        // Fallback to regular object methods
        return createSourceNode(node, [
          `${brsObjectFunctionName}(`,
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else {
        addTranspileDiagnostic(DiagnosticMessages.objectStaticFunctionNotSupported(functionName), state);
      }

    }
    return undefined;
  }

  private handleFromEntries(node: Call & EmissionNode, state: TranspileState): HsSourceNode {
    if (node.arguments.length !== 1) {
      addTranspileDiagnostic(
        DiagnosticMessages.objectFromEntriesUnsupportedShape(
          `expects exactly 1 entries argument, got ${node.arguments.length}`
        ),
        state
      );
      return createSourceNode(node, ['invalid']);
    }

    const arg = node.arguments[0] as any;
    if (!arg || arg.type === 'SpreadElement') {
      addTranspileDiagnostic(
        DiagnosticMessages.objectFromEntriesUnsupportedShape('does not support spread or placeholder arguments'),
        state
      );
      return createSourceNode(node, ['invalid']);
    }

    const unsupportedReason = this.validateFromEntriesArgument(arg, state);
    if (unsupportedReason) {
      addTranspileDiagnostic(DiagnosticMessages.objectFromEntriesUnsupportedShape(unsupportedReason), state);
      return createSourceNode(node, ['invalid']);
    }

    return createSourceNode(node, [
      'hs_object_from_entries(',
      chunks(arg),
      ', true)'
    ]);
  }

  private unwrapExpression(expr: any): any {
    let current = expr;
    while (
      current &&
      (current.type === 'TSAsExpression' ||
        current.type === 'TSTypeAssertion' ||
        current.type === 'TSNonNullExpression' ||
        current.type === 'TSSatisfiesExpression' ||
        current.type === 'ParenthesizedExpression')
    ) {
      current = current.expression;
    }
    return current;
  }

  private isNonIterableLiteral(node: any): boolean {
    if (!node) return false;
    if (node.type === 'Identifier' && node.name === 'undefined') {
      return true;
    }
    return (
      node.type === 'StringLiteral' ||
      node.type === 'TemplateLiteral' ||
      node.type === 'NumericLiteral' ||
      node.type === 'BigIntLiteral' ||
      node.type === 'BooleanLiteral' ||
      node.type === 'NullLiteral' ||
      node.type === 'RegExpLiteral' ||
      node.type === 'ObjectExpression' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    );
  }

  private isSymbolCallExpression(node: any): boolean {
    const inner = this.unwrapExpression(node);
    if (!inner || inner.type !== 'CallExpression') return false;
    if (inner.callee?.type === 'Identifier' && inner.callee.name === 'Symbol') {
      return true;
    }
    if (
      inner.callee?.type === 'MemberExpression' &&
      !inner.callee.computed &&
      inner.callee.object?.type === 'Identifier' &&
      inner.callee.object.name === 'Symbol'
    ) {
      return true;
    }
    return false;
  }

  private isStrictSymbolType(type: ts.Type, checker: ts.TypeChecker): boolean {
    if (!type) return false;
    if (type.flags & ts.TypeFlags.TypeParameter) {
      const constraint = checker.getBaseConstraintOfType(type);
      return constraint ? this.isStrictSymbolType(constraint, checker) : false;
    }
    if (type.flags & ts.TypeFlags.ESSymbolLike) {
      return true;
    }
    if (type.isUnion()) {
      return type.types.length > 0 && type.types.every((part) => this.isStrictSymbolType(part, checker));
    }
    return false;
  }

  private isArrayEntriesCallNode(node: any, checker: ts.TypeChecker): boolean {
    if (
      !node ||
      node.type !== 'CallExpression' ||
      node.callee?.type !== 'MemberExpression' ||
      node.callee.computed ||
      node.callee.property?.type !== 'Identifier' ||
      node.callee.property.name !== 'entries'
    ) {
      return false;
    }
    const receiver = node.callee.object;
    if (!receiver?.tsNode) {
      return receiver?.type === 'ArrayExpression';
    }
    const receiverType = getCachedType(checker, receiver.tsNode);
    return isTsCheckerArrayType(receiverType, checker);
  }

  private validateFromEntriesArgument(arg: any, state: TranspileState): string | undefined {
    const checker = state.file.typeChecker;
    const inner = this.unwrapExpression(arg);

    if (this.isNonIterableLiteral(inner)) {
      if (inner.type === 'ObjectExpression') {
        return 'does not support plain object literals or custom [Symbol.iterator] objects';
      }
      if (inner.type === 'StringLiteral' || inner.type === 'TemplateLiteral') {
        return 'does not support string inputs';
      }
      return 'requires an array or Map of [key, value] pairs, not a primitive or nullish literal';
    }

    if (this.isArrayEntriesCallNode(inner, checker)) {
      return 'does not support Array.prototype.entries() on Roku; map elements into [key, value] pairs instead';
    }

    if (inner?.type === 'ArrayExpression') {
      for (const element of inner.elements ?? []) {
        if (element === null) {
          return 'does not support sparse array holes';
        }
        if (element.type === 'SpreadElement') {
          const spreadReason = this.validateFromEntriesArgument(element.argument, state);
          if (spreadReason) {
            return spreadReason;
          }
          continue;
        }
        const elemInner = this.unwrapExpression(element);
        if (elemInner?.type === 'ArrayExpression') {
          const hasSpread = (elemInner.elements ?? []).some((el: any) => el?.type === 'SpreadElement');
          if (!hasSpread) {
            if (elemInner.elements.length < 2 || elemInner.elements[0] === null || elemInner.elements[1] === null) {
              return 'requires each entry literal to be a [key, value] pair';
            }
            const keyExpr = elemInner.elements[0];
            if (this.isSymbolCallExpression(keyExpr)) {
              return 'does not support symbol keys in BrightScript associative arrays';
            }
            if (keyExpr?.tsNode && this.isStrictSymbolType(getCachedType(checker, keyExpr.tsNode), checker)) {
              return 'does not support symbol keys in BrightScript associative arrays';
            }
          }
          continue;
        }
        if (this.isNonIterableLiteral(elemInner) || elemInner?.type === 'NewExpression') {
          return 'requires [key, value] array pairs, not object or primitive entry elements';
        }
        const elemTypeNode = element.tsNode ?? elemInner?.tsNode;
        if (elemTypeNode) {
          const elemType = getCachedType(checker, elemTypeNode);
          const pairReason = this.validateEntryPairType(elemType, checker);
          if (pairReason) {
            return pairReason;
          }
        }
      }
      return undefined;
    }

    // Check static TypeScript type. If the outer expression is cast to any/unknown,
    // also inspect the unwrapped expression's type so `as any` does not mask an
    // obviously unsupported static type (such as string, plain object, or Iterable).
    const outerType = arg?.tsNode ? getCachedType(checker, arg.tsNode) : undefined;
    if (outerType) {
      const isOuterDynamic = (outerType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
      if (isOuterDynamic && inner !== arg && inner?.tsNode) {
        const innerType = getCachedType(checker, inner.tsNode);
        return this.validateEntriesIterableType(innerType, checker);
      }
      return this.validateEntriesIterableType(outerType, checker);
    }

    return undefined;
  }

  private validateEntriesIterableType(type: ts.Type, checker: ts.TypeChecker): string | undefined {
    if (!type) return undefined;
    if (type.flags & ts.TypeFlags.TypeParameter) {
      const constraint = checker.getBaseConstraintOfType(type);
      return constraint ? this.validateEntriesIterableType(constraint, checker) : undefined;
    }
    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) {
      return undefined;
    }
    if (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) {
      return 'cannot accept null or undefined';
    }
    if (type.isUnion()) {
      const nonNullish = type.types.filter(
        (part) => (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) === 0
      );
      if (nonNullish.length === 0) {
        return 'cannot accept null or undefined';
      }
      for (const part of nonNullish) {
        const reason = this.validateEntriesIterableType(part, checker);
        if (reason) return reason;
      }
      return undefined;
    }
    if (
      type.flags &
      (ts.TypeFlags.StringLike |
        ts.TypeFlags.NumberLike |
        ts.TypeFlags.BooleanLike |
        ts.TypeFlags.BigIntLike |
        ts.TypeFlags.ESSymbolLike)
    ) {
      return `does not support primitive type "${checker.typeToString(type)}"`;
    }
    if (checker.isTupleType(type)) {
      const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
      for (const elemType of typeArgs) {
        const pairReason = this.validateEntryPairType(elemType, checker);
        if (pairReason) return pairReason;
      }
      return undefined;
    }
    if (isTsCheckerArrayType(type, checker)) {
      const elemType = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
      if (!elemType || (elemType.flags & ts.TypeFlags.Never) !== 0) {
        return undefined;
      }
      return this.validateEntryPairType(elemType, checker);
    }

    const symName = type.getSymbol()?.getName() || type.symbol?.getName();
    if (symName === 'Map' || symName === 'ReadonlyMap') {
      const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
      if (typeArgs[0] && this.isStrictSymbolType(typeArgs[0], checker)) {
        return 'does not support symbol keys in BrightScript associative arrays';
      }
      return undefined;
    }
    if (symName === 'Set' || symName === 'ReadonlySet') {
      const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
      if (typeArgs[0]) {
        return this.validateEntryPairType(typeArgs[0], checker);
      }
      return undefined;
    }
    if (symName === 'IterableIterator' || symName === 'MapIterator' || symName === 'SetIterator') {
      const typeArgs = checker.getTypeArguments(type as ts.TypeReference);
      if (typeArgs[0]) {
        return this.validateEntryPairType(typeArgs[0], checker);
      }
      return undefined;
    }

    return `does not support input type "${checker.typeToString(type)}"`;
  }

  private validateEntryPairType(elemType: ts.Type, checker: ts.TypeChecker): string | undefined {
    if (!elemType) return undefined;
    if (elemType.flags & ts.TypeFlags.TypeParameter) {
      const constraint = checker.getBaseConstraintOfType(elemType);
      return constraint ? this.validateEntryPairType(constraint, checker) : undefined;
    }
    if (elemType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) {
      return undefined;
    }
    if (elemType.isUnion()) {
      for (const part of elemType.types) {
        if (part.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) {
          return 'cannot contain null or undefined entries';
        }
        const reason = this.validateEntryPairType(part, checker);
        if (reason) return reason;
      }
      return undefined;
    }
    if (checker.isTupleType(elemType)) {
      const target = (elemType as ts.TypeReference).target as ts.TupleType | undefined;
      const elementFlags = target?.elementFlags ?? [];
      const hasRest = elementFlags.some(
        (flag) => (flag & (ts.ElementFlags.Rest | ts.ElementFlags.Variadic)) !== 0
      );
      if (!hasRest && elementFlags.length < 2) {
        return `requires [key, value] pairs, not "${checker.typeToString(elemType)}"`;
      }
      const typeArgs = checker.getTypeArguments(elemType as ts.TypeReference);
      if (typeArgs[0] && this.isStrictSymbolType(typeArgs[0], checker)) {
        return 'does not support symbol keys in BrightScript associative arrays';
      }
      return undefined;
    }
    if (isTsCheckerArrayType(elemType, checker)) {
      const innerElem = checker.getIndexTypeOfType(elemType, ts.IndexKind.Number);
      if (innerElem && this.isStrictSymbolType(innerElem, checker)) {
        return 'does not support symbol keys in BrightScript associative arrays';
      }
      return undefined;
    }
    return `requires [key, value] array pairs, not entry type "${checker.typeToString(elemType)}"`;
  }

  private getEnumName(node: Expression, state: TranspileState): string | undefined {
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
      const type = getCachedType(state.file.typeChecker, node as any);
      if (type.symbol && (type.symbol.flags & ts.SymbolFlags.Enum)) {
        return type.symbol.name;
      }
    } catch {
      // If type checking fails, fall back to undefined
    }
    return undefined;
  }
}

class GlobalJSExpressionHandler extends BaseCallExpressionHandler {
  private globalJsFunctions: Record<string, number> = {
    // URI encoding/decoding functions, use the object method approach
    encodeURIComponent: 0,
    decodeURIComponent: 0,
    escape: 0,
    unescape: 0,
    encodeURI: 0,
    decodeURI: 0,

    // Math/Number functions, use the `hs_` prefix approach
    isNaN: 1,
    isFinite: 1,
    parseInt: 1,
    parseFloat: 1,
    Number: 1,
    setInterval: 1,
    setTimeout: 1,
    clearTimeout: 1,
    structuredClone: 1,
    clearInterval: 1,
    prompt: 1
  };

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (!(node.callee as any).object && Object.prototype.hasOwnProperty.call(this.globalJsFunctions, functionName)) {
      const argCount = this.globalJsFunctions[functionName];

      if (argCount === 0) {
        // Handle URI encoding/decoding functions
        const arg = node.arguments[0];
        return createSourceNode(node, [
          chunks(arg),
          `.${functionName}()`
        ]);
      } else if (argCount > 0) {
        // Handle functions that use `hs_` prefix, e.g., isNaN, parseInt
        if (functionName === 'parseInt' || functionName === 'parseFloat' || functionName === 'Number') {
          if (!isInFallbackExpression(state) && !isArgumentToIsNaN(state)) {
            addTranspileDiagnostic(DiagnosticMessages.nanReturningFunctionDangerousOnRoku(functionName), state);
          }
        }
        return createSourceNode(node, [
          `hs_${functionName}(`,
          ...childChunks(node.arguments, ','),
          ')'
        ]);
      }
    }
    return undefined;
  }
}

//TODO - test if this is going to work with thing.constructor.name - or if I need a different approach
class ConstructorExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'constructor' && functionName === 'name') {
      return createSourceNode(node, [
        objectName, '.constructorName'
      ]);
    }
    return undefined;
  }
}

class FunctionCallExpressionHandler extends BaseCallExpressionHandler {
  private isFunctionLikeType(t: ts.Type): boolean {
    if (t.getCallSignatures().length > 0) return true;
    const symName = t.symbol?.getName() ?? t.aliasSymbol?.getName();
    if (symName === 'Function' || symName === 'CallableFunction' || symName === 'NewableFunction') {
      return true;
    }
    if (t.isIntersection()) {
      return t.types.some((member) => this.isFunctionLikeType(member));
    }
    return false;
  }

  private classifySpecialCallReceiver(callee: any, state: TranspileState): 'function' | 'any' | 'other' {
    const obj = callee.object;
    if (!obj) return 'other';
    if (
      obj.isTranspiledAsClosure ||
      obj.isFreshClosureAllocation ||
      obj.tsNode?.[ClosureInfoFlag.RequiresClosureCall] ||
      obj.tsNode?.[ClosureInfoFlag.IsTranspiledAsClosure]
    ) {
      return 'function';
    }
    const checker = state.file?.typeChecker;
    const objTsNode = obj.tsNode;
    if (!checker || !objTsNode) {
      return callee.property?.tsNode?.[ClosureInfoFlag.IsSpecialBindCall] ? 'any' : 'other';
    }
    const receiverType = getCachedType(checker, objTsNode);
    if (!receiverType) return 'other';
    if ((receiverType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
      return 'any';
    }
    if (this.isFunctionLikeType(receiverType)) {
      return 'function';
    }
    if (receiverType.isUnion()) {
      const nonNullish = receiverType.types.filter(
        (t) => (t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)) === 0
      );
      if (nonNullish.length > 0 && nonNullish.every((t) => this.isFunctionLikeType(t))) {
        return 'function';
      }
      if (nonNullish.length > 0 && nonNullish.every((t) => this.isFunctionLikeType(t) || (t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0)) {
        return 'any';
      }
    }
    return 'other';
  }

  private renderArgArrayChunks(args: any[]): any[] {
    if (args.length === 0) return ['[]'];
    const hasSpread = args.some((a) => a?.type === 'SpreadElement');
    const out: any[] = [];
    for (let i = 0; i < args.length; i++) {
      if (i > 0) out.push(`, `);
      const arg = args[i];
      if (arg?.type === 'SpreadElement') {
        out.push(`"${TranspilerOpCodes.NextItemNeedsSpread}", `, ...chunks(arg.argument));
      } else {
        out.push(...chunks(arg));
      }
    }
    return hasSpread ? [`hs_spread_array([`, ...out, `])`] : [`[`, ...out, `]`];
  }

  private buildSpecialCallChunks(
    kind: 'function' | 'any',
    methodName: 'bind' | 'call' | 'apply',
    receiverExpr: any[],
    node: Call & EmissionNode,
    property: any,
    state: TranspileState
  ): any[] {
    if (methodName === 'call') {
      if (node.arguments.length === 0 && kind === 'function') {
        return ['hs_closure_call(', ...receiverExpr, ', invalid, invalid)'];
      }
      const helper = node.arguments.length ? receiverCallHelper(node, state) : 'hs_closure_call_any';
      return [`${helper}(`, ...receiverExpr, ', ', ...this.renderArgArrayChunks(node.arguments), ')'];
    }
    const firstArgIsSpread = node.arguments.length > 0 && (node.arguments[0] as any)?.type === 'SpreadElement';
    if (kind === 'any' || firstArgIsSpread) {
      if (methodName === 'bind' && node.arguments.length > 1) {
        addTranspileDiagnostic(DiagnosticMessages.argumentBindingIsNotSuported(), state);
      }
      const helperName = methodName === 'bind' ? 'hs_closure_bind_any' : 'hs_closure_apply_any';
      return [
        `${helperName}(`,
        ...receiverExpr,
        `, `,
        ...this.renderArgArrayChunks(node.arguments),
        `)`
      ];
    }
    if (methodName === 'bind') {
      if (node.arguments.length > 1) {
        //not supported
        addTranspileDiagnostic(DiagnosticMessages.argumentBindingIsNotSuported(), state);
      }
      const isArrow = Boolean(property.tsNode?.[ClosureInfoFlag.IsArrowFunction]);
      const isFresh = Boolean((node.callee as any)?.object?.isFreshClosureAllocation);
      const binding = (node.callee as any)?.object?.receiverBind;
      const thisArgChunks = node.arguments.length > 0 ? chunks(node.arguments[0]) : ['invalid'];
      if (binding) {
        return ['hs_closure_pool_acquire(', ...receiverExpr, ', ', ...thisArgChunks,
          binding.mode ? `, invalid, invalid, true, ${binding.mode})` : `, invalid, "${binding.name}", true, 9)`];
      }
      const helperName = (!isArrow && isFresh) ? 'hs_closure_rebind' : 'hs_closure_bind';
      return [
        `${helperName}(`,
        ...receiverExpr,
        `, `,
        ...thisArgChunks,
        `)`
      ];
    }
    const thisArgChunks = node.arguments.length > 0 ? chunks(node.arguments[0]) : ['invalid'];
    const argsChunks = node.arguments.length > 1 ? chunks(node.arguments[1]) : ['invalid'];
    return ['hs_closure_apply(', ...receiverExpr, ', ', ...thisArgChunks, ', ', ...argsChunks, ')'];
  }

  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (isMemberExpression(node.callee) || isOptionalMemberExpression(node.callee)) {
      const property = node.callee.property;

      if (!node.callee.computed && isIdentifier(property) && ['bind', 'call', 'apply'].includes(property.name)) {
        const kind = this.classifySpecialCallReceiver(node.callee, state);
        if (kind === 'other') {
          return undefined;
        }
        const currentExpressionStatement = state.expressionStack[state.expressionStack.length - 1];
        if (
          currentExpressionStatement &&
          (state.nodePath.parentPath?.isMemberExpression() || state.nodePath.parentPath?.isOptionalMemberExpression())
        ) {
          currentExpressionStatement['hasIllegalChain'] = true;
        }
        const receiverChunks = chunks(node.callee.object);
        const methodName = property.name as 'bind' | 'call' | 'apply';
        const isOptional = isOptionalMemberExpression(node.callee) || (node as any).type === 'OptionalCallExpression';
        const bindsCapturedMethod = methodName === 'bind' && node.callee.object['receiverBind'];
        if (isOptional && (bindsCapturedMethod || node.arguments.some((arg) => !isIdentifier(arg) && !isImmutable(arg)))) {
          const fnTemp = getTempVariableName();
          const captures = getLazyExpressionCaptures(state.nodePath.get('arguments') as NodePath[], state);
          const captureParams = captures.length > 0 ? `, ${captures.join(', ')}` : '';
          return createSourceNode(node, [
            `(function(${fnTemp}${captureParams})`, state.newline, HsIndent,
            `if ${fnTemp} = invalid then return invalid`, state.newline,
            `return `, ...this.buildSpecialCallChunks(kind, methodName, [fnTemp], node, property, state), state.newline,
            HsOutdent, `end function)(`, ...receiverChunks, captureParams, `)`
          ]);
        }
        return createSourceNode(node, this.buildSpecialCallChunks(kind, methodName, receiverChunks, node, property, state));
      }
    }
    return undefined;
  }
}

function removeIllegalChainMarker(state: TranspileState) {
  //the top of the expression statck might have been marked as an illegal chain; but this means we dont' nee do worry about it
  const parentExpression = state.expressionStack[state.expressionStack.length - 1];
  if (parentExpression) {
    parentExpression['hasIllegalChain'] = false;
  }
}

class PromiseExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'Promise') {
      if (functionName && HSPROMISE_SUPPORTED_STATIC_METHODS.has(functionName)) {
        addTranspileDiagnostic(DiagnosticMessages.promiseConvertedToHsPromise(`Promise.${functionName}()`), state);
        return createSourceNode(node, [
          `hs_getStaticMemberByClassName("HsPromise", "${functionName}")`,
          '(',
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else if (functionName) {
        addTranspileDiagnostic(DiagnosticMessages.promiseStaticMethodNotSupported(functionName), state);
        return undefined;
      }
    }
    return undefined;
  }
}

class DateExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (objectName === 'Date') {
      if (HSDATE_SUPPORTED_STATIC_METHODS.has(functionName)) {
        // Supported method - emit warning and convert to HsDate via reflection
        addTranspileDiagnostic(DiagnosticMessages.dateConvertedToHsDate(`Date.${functionName}()`), state);
        return createSourceNode(node, [
          `hs_getStaticMemberByClassName("HsDate", "${functionName}")`,
          '(',
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else {
        // Unsupported method - emit error
        addTranspileDiagnostic(DiagnosticMessages.dateFunctionNotSupported(functionName), state);
        return undefined;
      }
    }
    return undefined;
  }
}

class SGNodeExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(objectName: string, functionName: string, node: Call & EmissionNode, state: TranspileState): HsSourceNode | undefined {
    if (!isMemberExpression(node.callee)) {
      return undefined;
    }
    functionName = (node.callee as any).property.name;
    if (!(functionName === 'observeField' || functionName === 'observeFieldScoped' || functionName === 'observeFieldScopedEx' || functionName === 'unobserveField' || functionName === 'unobserveFieldScoped')) {
      return undefined;
    }
    const object = (node.callee as any).object;
    if (!isCalleeTypeOfInterface(object, 'ISGISGNodeField', state)) {
      return undefined;
    }
    if (functionName === 'observeFieldScoped' || functionName === 'observeField' || functionName === 'observeFieldScopedEx') {
      const fieldArg = node.arguments[0];

      const callbackArg = node.arguments[1];
      const isScopedEx = functionName === 'observeFieldScopedEx';
      const infoFieldsArg = node.arguments[2];

      return createSourceNode(node, [
        'hs_core_sgnode_observeField(',
        chunks(object),
        ', ',
        chunks(fieldArg),
        ', ',
        chunks(callbackArg),
        ...(isScopedEx ? [', ', infoFieldsArg ? chunks(infoFieldsArg) : 'invalid', ', true'] : []),
        ')',
      ]);
    } else if (functionName === 'unobserveField' || functionName === 'unobserveFieldScoped') {

      const fieldArg = node.arguments[0];
      const callbackArg = node.arguments[1];

      return createSourceNode(node, [
        'hs_core_sgnode_unobserveField(',
        chunks(object),
        ', ',
        chunks(fieldArg),
        callbackArg ? ', ' : '',
        callbackArg ? chunks(callbackArg) : '',
        ')',
      ]);
    }
  }
}

class SymbolCallExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(
    objectName: string,
    functionName: string,
    node: Call & EmissionNode,
    state: TranspileState
  ): HsSourceNode | undefined {
    if (objectName || functionName !== 'Symbol') {
      return undefined;
    }
    if (!isIdentifier(node.callee) || node.callee.name !== 'Symbol') {
      return undefined;
    }
    addTranspileDiagnostic(DiagnosticMessages.symbolBasicSupportOnRoku(), state);
    const firstArg = node.arguments[0];
    if (firstArg === undefined) {
      return createSourceNode(node, ['hs_symbol()']);
    }
    return createSourceNode(node, ['hs_symbol(', ...childChunks([firstArg], ''), ')']);
  }
}

class NumberCallExpressionHandler extends BaseCallExpressionHandler {
  private brsFunctionMap: Record<string, string> = {
    isFinite: 'hs_number_isFinite',
    isInteger: 'hs_isInteger',
    isNaN: 'hs_number_isNaN',
    isSafeInteger: 'hs_number_isSafeInteger',
    parseFloat: 'hs_parseFloat',
    parseInt: 'hs_parseInt',
    toString: 'hs_toString'
  };

  override handleExpression(
    objectName: string,
    functionName: string,
    node: Call & EmissionNode,
    state: TranspileState
  ): HsSourceNode | undefined {
    if (objectName === 'Number') {
      const brsFunctionName = this.brsFunctionMap[functionName];
      if (brsFunctionName) {
        if (functionName === 'parseInt' || functionName === 'parseFloat') {
          if (!isInFallbackExpression(state) && !isArgumentToIsNaN(state)) {
            addTranspileDiagnostic(DiagnosticMessages.nanReturningFunctionDangerousOnRoku(`Number.${functionName}`), state);
          }
        }
        return createSourceNode(node, [
          `${brsFunctionName}(`,
          ...childChunks(node.arguments, ', '),
          ')'
        ]);
      } else {
        addTranspileDiagnostic(
          DiagnosticMessages.numberStaticFunctionNotSupported(functionName),
          state
        );
      }
    }
    return undefined;
  }
}


const numberInstanceMethodMap: Record<string, string> = {
  toFixed: 'hs_number_toFixed',
};

class NumberInstanceCallExpressionHandler extends BaseCallExpressionHandler {
  override handleExpression(
    objectName: string,
    functionName: string,
    node: Call & EmissionNode,
    state: TranspileState
  ): HsSourceNode | undefined {
    if (!Object.prototype.hasOwnProperty.call(numberInstanceMethodMap, functionName)) return;
    const object = (node.callee as any)?.object;
    if (!object) return;
    const nodeType = getCachedType(state.file.typeChecker, object.tsNode);
    if (!nodeType || !isTsTypeNumberLikeType(nodeType, state.file.typeChecker)) {
      addTranspileDiagnostic(DiagnosticMessages.numberMethodOnNonNumberType(functionName), state);
      const brsFunc = numberInstanceMethodMap[functionName];
      return createSourceNode(node, [
        `${brsFunc}(`,
        chunks(object),
        node.arguments.length > 0 ? ', ' : '',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }


    if (functionName === 'toFixed') {
      if (!isInFallbackExpression(state) && !isArgumentToIsNaN(state)) {
        addTranspileDiagnostic(DiagnosticMessages.nanReturningFunctionDangerousOnRoku('toFixed'), state);
      }
      return createSourceNode(node, [
        'hs_number_toFixed(',
        chunks(object),
        node.arguments.length > 0 ? ', ' : '',
        ...childChunks(node.arguments, ', '),
        ')'
      ]);
    }

    return undefined;
  }
}
