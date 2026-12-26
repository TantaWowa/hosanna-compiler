import {
  isArrayExpression, isCallExpression, isObjectExpression,
  type ArrayExpression, type ObjectExpression, type ObjectProperty, type SpreadElement,
} from '../ir/index.js';
import { TranspilerOpCodes, TranspileState } from './TranspileState.js';
import { chunks, createSourceNode, childChunks, HsIndent, HsOutdent, joinSourceNodes, getInvokedFunctionNode, getVariadicIndex } from './EmitUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { LiteralList } from '../lib/LiteralLayout.js';
import { HsSourceNode } from './HsSourceNode.js';
import { isAsyncAwaitEnabled } from './AsyncFunction-utils.js';
import { renderObjectPropertyKeyAndValueChunks, shouldUseCaseSensitiveObject } from './Object-utils.js';
import { isPlainDataObjectType } from './MemberExpression-utils.js';
import { getCachedType, isSceneGraphNodeType } from '../TypeUtils.js';
import { EmissionNode } from '../interfaces.js';
import ts from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';

/** Render an already-composed chunk (string | HsSourceNode | array) to plain text. */
function chunksToText(chunk: any): string {
  if (chunk === undefined || chunk === null) {
    return '';
  }
  if (typeof chunk === 'string') {
    return chunk;
  }
  if (Array.isArray(chunk)) {
    return chunk.map(chunksToText).join('');
  }
  if (chunk instanceof HsSourceNode || typeof chunk.getText === 'function') {
    return chunk.getText();
  }
  return '';
}


export function onSpreadElementExit(node: SpreadElement, state: TranspileState) {
  const parentPath = state.nodePath.parentPath;

  //There are various cases to consider here:
  // 1. Spread inside an array literal
  // 2. Spread inside a function call
  // 3. Spread where the arugment is an array literal
  // 3. Spread inside an object literal
  // 4. All other cases - unsupporeted


  if (isArrayExpression(parentPath.node)) {
    /// ---------------------------------------------
    // Case 1: Spread element inside an ArrayExpression
    //
    // In this case, we need to handle two scenarios:
    //
    // a. Spread inside a regular array (e.g., `[1, 2, ...args]`)
    // b. Spread inside a variadic function call (e.g., `myFunc(...args)`)

    // Mark the array parent as having a spread
    parentPath.node['spreadDetected'] = true;

    // Insert the spread token for arrays
    return createSourceNode(node, [
      `"${TranspilerOpCodes.NextItemNeedsSpread}"`, // Token for array spread
      ', ',
      chunks(node.argument) // Spread element
    ]);
  }

  if (isCallExpression(parentPath.node)) {
    /// ---------------------------------------------
    // Case 2: Spread element inside a CallExpression (function arguments)
    //
    // In this case, we need to handle two scenarios:
    //
    // a. Variadic function calls (e.g., `myFunc(...args)`)
    // b. Non-variadic function calls (e.g., `myFunc(args)` or `myFunc(...[args])`)
    //
    // ✅ Why This Split Matters:
    //    - Variadic functions defer bundling until call generation (to merge everything).
    //    - Non-variadic functions wrap the spread element directly here.
    //
    // Note: `isVariadicFunction` is currently set on the node (e.g., `_isVariadic`)
    // during transpilation analysis phase before this exit function is called.
    //
    // ---------------------------------------------

    const asyncAwaitEnabled = isAsyncAwaitEnabled(state);
    let signatureDeclaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined;
    if (asyncAwaitEnabled) {
      const tsCall = (parentPath.node as any).tsNode as ts.CallExpression | undefined;
      if (tsCall && ts.isCallExpression(tsCall)) {
        signatureDeclaration = state.file.typeChecker.getResolvedSignature(tsCall)?.declaration;
      }
      signatureDeclaration ??= getInvokedFunctionNode(tsCall as any, state, true) as ts.SignatureDeclaration | undefined;
    }
    const signature = signatureDeclaration && !ts.isJSDocSignature(signatureDeclaration) ? signatureDeclaration : undefined;
    const variadicIndex = signature ? getVariadicIndex(signature) : -1;
    const isVariadicFunction = parentPath.node['_isVariadic'] || variadicIndex >= 0;
    // a. Variadic Function:
    //    - For variadic functions, the spread element is NOT immediately wrapped here.
    //    - Instead, we mark the parent CallExpression with `hasSpreadElementsThatNeedBundling = true`.
    //    - This flag tells the transpiler that, when generating the `.call(...)` code later,
    //      it must MERGE all regular arguments + the spread arguments together
    //      into a single bundled array (via `hs_spread_array([...])`).
    //    - This allows proper handling of mixing fixed + spread args in variadic calls.

    if (isVariadicFunction) {
      if (!parentPath.node['_isVariadic']) {
        parentPath.node['_isVariadic'] = true;
        parentPath.node['_variadicIndex'] = variadicIndex;
      }
      parentPath.node['hasSpreadElementsThatNeedBundling'] = true;
      return createSourceNode(node, [
        `"${TranspilerOpCodes.NextItemNeedsSpread}"`, // Token for array spread
        ', ',
        chunks(node.argument) // Spread element
      ]);
    } else {
      if (!asyncAwaitEnabled) {
        // Preserve the established call-spread output exactly unless the
        // experimental async feature is explicitly enabled. The fixed-arity
        // correction below was introduced for async runtime call sites and is
        // intentionally part of that opt-in compatibility boundary.
        return createSourceNode(node, [
          'hs_spread_array(',
          '[',
          HsIndent,
          ...childChunks(node.argument as any, ', '),
          HsOutdent,
          ']',
          ')'
        ]);
      }
      // b. Non-Variadic Function: JavaScript fills the callee's parameters
      //    positionally from the spread. When the callee's arity is statically
      //    known and the spread source can be re-read without side effects
      //    (a plain identifier or an array literal), unbundle into indexed
      //    reads: `fn(...arr)` -> `fn(arr[0], arr[1], arr[2])`. Extra elements
      //    are ignored and missing ones become invalid, matching JS undefined.
      //    Everything else gets a diagnostic - the previous behavior (bundling
      //    into a single hs_spread_array argument) silently mis-called every
      //    fixed-arity function.
      const callNode: any = parentPath.node;
      const args: any[] = callNode.arguments ?? [];
      const spreadIndex = args.indexOf(node);
      const spreadCount = args.filter((a: any) => a?.type === 'SpreadElement').length;
      const paramCount = signature ? runtimeParameters(signature.parameters).length : signatureDeclaration?.parameters?.length;
      const slots = typeof paramCount === 'number' ? paramCount - spreadIndex : -1;
      let arg: any = node.argument;
      // tuple casts are common here (TS requires a tuple type for fixed-arity
      // spreads): unwrap `expr as [a, b]` / `expr!` wrappers
      while (arg && (arg.type === 'TSAsExpression' || arg.type === 'TSSatisfiesExpression' || arg.type === 'TSNonNullExpression')) {
        arg = arg.expression;
      }

      if (spreadCount === 1 && spreadIndex === args.length - 1 && slots > 0) {
        if (arg.type === 'ArrayExpression' && arg.elements.length > 0 && !arg.elements.some((e: any) => !e || e.type === 'SpreadElement')) {
          const parts: any[] = [];
          for (let i = 0; i < slots; i++) {
            if (i > 0) {
              parts.push(', ');
            }
            parts.push(i < arg.elements.length ? (chunks(arg.elements[i]) ?? 'invalid') : 'invalid');
          }
          return createSourceNode(node, parts);
        }
        if (arg.type === 'Identifier') {
          // render the (possibly rewritten: closure scope, async state, module
          // accessor) identifier once, then index it per parameter slot - a
          // pure re-read in all of those forms
          const sourceText = chunksToText(chunks(arg)) || arg.name;
          const parts: any[] = [];
          for (let i = 0; i < slots; i++) {
            if (i > 0) {
              parts.push(', ');
            }
            parts.push(`${sourceText}[${i}]`);
          }
          return createSourceNode(node, parts);
        }
      }
      addTranspileDiagnostic(DiagnosticMessages.spreadCallArgumentNotSupported(), state);
      return createSourceNode(node, []);
    }
  } else if (isArrayExpression(node.argument)) {
    // 3. Nested spread of an array inside another spread:
    //    e.g., `...([...nestedArray])`
    //    - In this case, we recursively handle the inner array expression
    //      by delegating to `onSpreadArrayExit`, which ensures correct flattening.


    return onSpreadArrayExit(node.argument as ArrayExpression, state);
  } if (isObjectExpression(parentPath.node)) {
    // 4. Spread inside an object literal:
    //    e.g., `{ a: 1, ...obj }`
    //    - We mark the parent object with `spreadDetected` and track
    //      the spread elements for correct merging at runtime.
    parentPath.node['spreadDetected'] = true;
    if (!parentPath.node['spreadElements']) {
      parentPath.node['spreadElements'] = [];
    }
    parentPath.node['spreadElements'].push(node.argument);
    return createSourceNode(node, [
      chunks(node.argument) // Spread element in object
    ]);
  } else {
    // Case 5: Unsupported spread usage
    addTranspileDiagnostic(DiagnosticMessages.unsupportedSpreadOperator(), state);
    return createSourceNode(node, []);
  }

}

function isTypedArraySpread(element: SpreadElement, checker: ts.TypeChecker) {
  const source = element.argument as EmissionNode;
  const type = source.tsNode && getCachedType(checker, source.tsNode);
  return type && (checker.isArrayType(type) || checker.isTupleType(type));
}

// Four spreads add at most eight nested calls with interleaved ordinary
// elements. Leave room for the surrounding expression on Roku.
const MAX_NESTED_ARRAY_SPREADS = 4;

export function onSpreadArrayExit(node: ArrayExpression, state: TranspileState) {
  const spreads = node.elements.filter((el): el is SpreadElement => el?.type === 'SpreadElement');
  const checker = state.file.typeChecker;
  if (!spreads.length || spreads.length > MAX_NESTED_ARRAY_SPREADS || !spreads.every(el => isTypedArraySpread(el, checker))) {
    const items = node.elements.map(el => {
      if (!el) return 'invalid';
      // Keep mixed and wide literals flat. Snapshot known arrays in source
      // order, materializing holes before the generic helper appends them.
      if (el.type === 'SpreadElement' && isTypedArraySpread(el, checker)) {
        return createSourceNode(el, [`"${TranspilerOpCodes.NextItemNeedsSpread}", hs_copy_array(`, chunks(el.argument), ')']);
      }
      return chunks(el);
    });
    return createSourceNode(node, ['hs_spread_array([', HsIndent, new LiteralList(joinSourceNodes(items)), HsOutdent, '])']);
  }

  // The first group creates a fresh array. Append remaining groups from left
  // to right, finishing each copy before evaluating the next operand.
  let result: (string | HsSourceNode)[] = [];
  for (let i = 0; i < node.elements.length;) {
    const element = node.elements[i];
    if (element?.type === 'SpreadElement') {
      const source = chunks(element.argument);
      result = result.length ? ['hs_append_array(', ...result, ', ', source, ')'] : ['hs_copy_array(', source, ')'];
      i++;
      continue;
    }

    const items: (string | HsSourceNode)[] = [];
    while (i < node.elements.length && node.elements[i]?.type !== 'SpreadElement') {
      const item = node.elements[i++];
      items.push(item ? chunks(item) : 'invalid');
    }
    if (!result.length) {
      result = ['[', new LiteralList(joinSourceNodes(items)), ']'];
    } else if (items.length === 1) {
      result = ['hs_push_item(', ...result, ', ', items[0], ')'];
    } else {
      result = ['hs_append_array(', ...result, ', [', new LiteralList(joinSourceNodes(items)), '])'];
    }
  }
  return createSourceNode(node, result);
}


function isPlainSpread(prop: ObjectExpression['properties'][number], state: TranspileState): prop is SpreadElement {
  if (prop.type !== 'SpreadElement') return false;
  const source = prop.argument as EmissionNode;
  const checker = state.file.typeChecker;
  const type = source.tsNode && getCachedType(checker, source.tsNode);
  if (!type || !(type.flags & ts.TypeFlags.Object)) return false;
  return isPlainDataObjectType(type, checker) && !isSceneGraphNodeType(state, source);
}

function renderNamedOverrides(node: ObjectExpression, state: TranspileState) {
  const [base, second] = node.properties;
  const patch = second?.type === 'SpreadElement' ? second : undefined;
  const props = node.properties.slice(patch ? 2 : 1);
  if (props.length < 1 || props.length > 2 ||
    !props.every((prop): prop is ObjectProperty => prop.type === 'ObjectProperty' && !prop.computed &&
      (prop.key.type === 'Identifier' || prop.key.type === 'StringLiteral'))) {
    return;
  }
  if (!isPlainSpread(base, state) || (patch && !isPlainSpread(patch, state))) return;

  // Snapshot each source before the next expression can mutate it.
  let copy = createSourceNode(base, ['hs_copy_spread_object(', chunks(base.argument), ')']);
  if (patch) {
    copy = createSourceNode(patch, ['hs_shallow_merge(', copy, ', ', chunks(patch.argument), ')']);
  }
  const args = props.map(prop => {
    const { keyChunks, valueChunks } = renderObjectPropertyKeyAndValueChunks(prop, (node as EmissionNode).tsNode, state, 'plain');
    return createSourceNode(prop, [...keyChunks, ', ', ...valueChunks]);
  });
  return createSourceNode(node, ['hs_override_object(', copy, ', ', ...joinSourceNodes(args), ')']);
}

export function handleObjectSpread(node: ObjectExpression, state: TranspileState) {
  const caseSensitive = shouldUseCaseSensitiveObject(node, state);
  if (!caseSensitive) {
    const overrides = renderNamedOverrides(node, state);
    if (overrides) return overrides;
  }
  const objectExpressionTsNode = (node as any)?.tsNode;
  const mergeChunks = [];

  // Process properties in the order they appear (for correct JavaScript semantics)
  for (const prop of node.properties) {
    if (prop.type === 'SpreadElement') {
      // Spread elements are merged directly
      mergeChunks.push(chunks(prop.argument));
    } else if (prop.type === 'ObjectProperty' && prop.computed && !(prop.key as any)['is_enum_value']) {
      addTranspileDiagnostic(DiagnosticMessages.computedPropertyInObjectLiteralPerformance(), state);
      const { keyChunks, valueChunks } = renderObjectPropertyKeyAndValueChunks(prop, objectExpressionTsNode, state);
      if (caseSensitive) {
        mergeChunks.push(createSourceNode(prop, ['hs_create_record([', ...keyChunks, ', ', ...valueChunks, '])']));
      } else {
        mergeChunks.push(createSourceNode(prop, ['hs_object_from_entries([[', ...keyChunks, ', ', ...valueChunks, ']])']));
      }
    } else {
      // Regular properties create a temporary object that gets merged
      mergeChunks.push(createSourceNode(prop, ['{', chunks(prop), '}']));
    }
  }

  // Use hs_ordered_spread_object which handles order correctly and supports arrays/strings
  if (mergeChunks.length === 0) {
    return createSourceNode(node, [caseSensitive ? 'hs_create_record()' : '{}']);
  }

  const mergeArray = createSourceNode(node, ['[', HsIndent, new LiteralList(joinSourceNodes(mergeChunks)), HsOutdent, ']']);

  return createSourceNode(node, [
    'hs_ordered_spread_object(',
    mergeArray,
    caseSensitive ? ', true)' : ')'
  ]);
}
