import {
  isArrayPattern, isAssignmentPattern, isCallExpression, isIdentifier, isRestElement, isTSParameterProperty,
  type BlockStatement, type ClassDeclaration, type ClassMethod, type Identifier, type Pattern, type RestElement,
  type TSParameterProperty,
} from '../ir/index.js';
import { HsIndent, HsOutdent, addIndentationToStatements, childChunks, joinSourceNodes, chunks, createSourceNode, Chunks, getSourceNodeAtEndOfBlockStatement, getDestructuringInitializers } from './EmitUtils.js';
import { HsSourceNode } from './HsSourceNode.js';
import { isStateBackedField } from './ClassManager.js';
import { FieldType } from '../interfaces.js';
import { TranspileState } from './TranspileState.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { optionalReceiverEntry, receiverAlias, receiverClassId, receiverField, receiverMethod, receiverReferences } from './receiver-methods.js';
import { getDefaultParamInvalidChecks } from './FunctionDeclaration-utils.js';
import { renderAsyncFastPathBody } from './AsyncFunction-utils.js';
import { getBlockLivePreInitVars, getFunctionBoxedParams } from './LiveClosureBindings.js';
import { getEmittedLocalNameForNode } from './LocalIdentifierBindings.js';

/** `, __hsArityPad1 = invalid, ...` for the emitted signature (empty when no
 * padding). Set by computeMethodArityPadding at ClassMethod exit for methods
 * that declare fewer params than an implemented/overridden signature. */
function getArityPaddingText(member: ClassMethod): string {
  const pad = (member as any)['hsArityPad'] ?? 0;
  if (pad <= 0) {
    return '';
  }
  const pads = Array.from({ length: pad }, (_, i) => `__hsArityPad${i + 1} = invalid`).join(', ');
  return (member.params?.length ?? 0) > 0 ? `, ${pads}` : pads;
}



/**
 * True if the param (unwrapping TSParameterProperty and RestElement) is a bare
 * optional (`?` with no initializer). BrightScript enforces arity at runtime, so
 * these must get an explicit `= invalid` default in every generated signature.
 */
function isBareOptionalParam(param: any): boolean {
  const paramNode = isRestElement(param) ? param.argument : param;
  const unwrapped = isTSParameterProperty(paramNode) ? paramNode.parameter : paramNode;
  return unwrapped?.optional === true;
}

function receiverWrapper(member: ClassMethod, state: TranspileState, params: Chunks, build: (id: string, receiver: string) => Chunks) {
  const optional = member.params.length > 0 || !!getArityPaddingText(member);
  return receiverMethod(member, state, (id, receiver) => [
    `\nfunction ${id}(`, optional ? params : `${receiver} = invalid`, ')\n',
    optional ? `  ${optionalReceiverEntry}\n` : `  if ${receiver} <> invalid then m = hs_receiver_target(m)\n`,
    build(id, receiver),
  ], optional ? 'optional' : 'explicit');
}

/**
 * True if the AST subtree contains a ThisExpression. Used to detect default
 * param values like `layout(x = this.x)` whose transpiled form (`x = m.x`)
 * should not be evaluated in the signature - the in-body
 * `if x = invalid then x = m.x` guard applies the default instead.
 */
function containsThisExpression(node: any): boolean {
  if (!node || typeof node !== 'object') {
    return false;
  }
  if (node.type === 'ThisExpression') {
    return true;
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'bs' || key === 'leadingComments' || key === 'trailingComments' || key === 'innerComments') {
      continue;
    }
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string' && containsThisExpression(child)) {
          return true;
        }
      }
    } else if (value && typeof value.type === 'string' && containsThisExpression(value)) {
      return true;
    }
  }
  return false;
}

export function generateClassFunction(node: ClassDeclaration, className: string, state: TranspileState): HsSourceNode {
  // const constructor = node.body.body.find((n) => n.type === 'ClassMethod' && n.kind === 'constructor') as ClassMethod;
  node['isClassProcessed'] = true;
  const constructor = node['constructorMethod'] as ClassMethod;
  constructor['isProcessed'] = true;
  const superConstructor = node['superConstructorNode'] as ClassMethod;

  //there is one, we will have to swizzle it and match the params for it, and call it via a contrived super call
  const constructorParams = constructor.params || [];


  //if the constructor is parsed, then use it's childchunks, if not, we need to make some
  // const paramChunks = (superConstructor as any).bs ? childChunks(superConstructorParams, ', ') : parseConstructorArgs(superConstructor);
  const declarationParamChunks = constructor['isWaitingForSuperConstructorParams']
    ? registerPlaceholderConstructorArgs(superConstructor, node)
    : joinSourceNodes(constructorParams.map((param: any) => {
      const paramNode = isRestElement(param) ? param.argument : param;
      const sourceNode = paramNode.bs || paramNode.name || 'unknown';
      return [sourceNode, isBareOptionalParam(param) ? ' = invalid' : ''];
    }), ', ');

  const invokeParamChunks = constructor?.['isWaitingForSuperConstructorParams'] ? registerPlaceholderConstructorArgs(superConstructor, node, false) : getParamNames(constructorParams);


  // Normal constructor flow
  const constructorReturnTarget = (constructor?.body as any)?.length > 0 ? getSourceNodeAtEndOfBlockStatement(constructor.body) : node;
  // const paramSourcenodes = getParamNodesAsSourceNodes(constructorParams);
  const emittedName = state.moduleManager.emittedClassName(className);
  const classFunction: any = [
    node['isModuleItem'] ? 'function(' : `function ${emittedName}(`,
    // joinSourceNodes(constructorParams.map((param: any) => chunks(param))),
    // ...paramSourcenodes,
    declarationParamChunks,
    `)\n`,
    HsIndent,
    indentNode(constructor, `instance = __${emittedName}_builder()\n`),
    indentNode(constructor, `instance.constructor(`),
    // constructor['isGenerated'] ? constructorParamNames.join(', ') : childChunks(constructorParams, ', '),
    invokeParamChunks,
    `)\n`,
    indentNode(constructorReturnTarget, `return instance\n`),
    HsOutdent,
    indentNode(constructorReturnTarget, `end function\n`)
  ];

  node['classFunction'] = classFunction;
  return createSourceNode(node, classFunction);
}

export function generateClassBuilder(node: ClassDeclaration, className: string, superClassName: string | null, state: TranspileState): HsSourceNode {

  const classChunks: Chunks = [
    node['isModuleItem'] ? `function()\n` : `function __${state.moduleManager.emittedClassName(className)}_builder()\n`,
    HsIndent
  ];

  const fieldInitializers: Chunks[] = [];
  if (superClassName) {
    classChunks.push(
      indentNode(node, `instance = __${state.moduleManager.emittedClassName(superClassName)}_builder()\n`),
    );
  } else {
    classChunks.push(indentNode(node, `instance = {}\n`));
  }


  const methods: Chunks[] = [];
  const methodKinds: string[] = [];
  let methodTable: string;
  const methodStart = classChunks.length;
  //add each of the body methods
  for (const member of node.body.body) {


    if (member.type === 'ClassMethod' && !member.static) {
      //skip constructor, we handle it separately
      if (member.kind === 'constructor' || (member.key as Identifier).name === 'constructor') {
        continue;
      }

      const methodName = (member.key as Identifier).name;
      if (className === 'HsPromise' && state.config.transpileOptions?.deferPromiseCallbacks === true) {
        const runtimeMethod = { resolve: 'Resolve', reject: 'Reject', then: 'Then' }[methodName];
        if (runtimeMethod) {
          classChunks.push(indentNode(member, `instance.${methodName} = hs_async_promise${runtimeMethod}${state.newline}`));
          continue;
        }
      }
      const accessorKind = member.kind === 'get' || member.kind === 'set' ? member.kind : undefined;
      const [superMethod, parentIndex] = state.classUtil.getFunctionInParentChain(className, methodName, accessorKind);

      if (superMethod) {
        //swizzle in the previous implementing method
        const aliasedName = accessorKind ? `${accessorKind}_${methodName}` : methodName;
        classChunks.push(indentNode(member, `instance.super${parentIndex}_${aliasedName} = instance.${aliasedName} ${state.newline}`));
      }

      // async-lowered method: wrapper + class-qualified step function (staged by
      // onAsyncClassMethodExit); the step name is unique per class so subclass
      // overrides never clobber the base state machine
      const canBorrow = member.kind === 'method' &&
        member.params.every(param => isBareOptionalParam(param) || isAssignmentPattern(param));
      const asyncParts = (member as any)['asyncParts'];
      if (asyncParts) {
        if (canBorrow) {
          const name = receiverWrapper(member, state, asyncParts.params, id => [
            asyncParts.wrapperBody(`${id}_step`), state.newline,
            asyncParts.step(` ${id}_step`), state.newline,
          ]);
          classChunks.push(indentNode(member, `instance.${methodName} = ${name}\n`));
          classChunks.push(indentNode(member, `instance.${asyncParts.stepName} = ${name}_step\n`));
        } else {
          classChunks.push(indentNode(member, [`instance.${methodName} = function(`, asyncParts.params, ')\n']),
            asyncParts.wrapperBody(`m.${asyncParts.stepName}`), state.newline);
          classChunks.push(indentNode(member, `instance.${asyncParts.stepName} = `), asyncParts.step(), state.newline);
        }
        continue;
      }

      const reuseInfo = (member as any)['_hsClosureReuseInfo'];
      const usesRenderArena = Boolean(
        member.kind === 'method' &&
        reuseInfo
      );
      const autoReleaseMethods = (node as any)['_hsAutoReleaseTeardownMethods'] as Set<string> | undefined;
      const needsReleaseWrap = Boolean(autoReleaseMethods?.has(methodName) && member.kind === 'method' && !member.async);
      const needsLifecycleWrap = usesRenderArena || needsReleaseWrap;
      const implMethodName = `__hs_impl_${className}_${methodName}`;

      const params = joinSourceNodes(member.params.map((node: any) => {
        const paramNode = isRestElement(node) ? node.argument : node;
        if (isArrayPattern(node)) {
          return [(node as any).bs];
        }
        if (isAssignmentPattern(paramNode) && ((member as any)['_hsAsyncFastPath'] === true || containsThisExpression(paramNode.right))) {
          // `layout(x = this.x)` - keep `m.x` out of the signature; the body
          // guard from getDefaultParamInvalidChecks applies the default.
          return [chunks(paramNode.left), ' = invalid'];
        }
        return [paramNode.bs, isBareOptionalParam(node) ? ' = invalid' : '']
      }));
      const padding = getArityPaddingText(member);
      const body: Chunks[] = [HsIndent, state.newline];
      // Add invalid checks for parameters with default values (JS semantics)
      const defaultParamChecks = getDefaultParamInvalidChecks(member.params, state);
      const destructuringInitializers = getDestructuringInitializers(member, state);
      const isAsyncFastPath = (member as any)['_hsAsyncFastPath'] === true;
      if (!isAsyncFastPath) {
        body.push(...defaultParamChecks);
      }
      if (!isAsyncFastPath && destructuringInitializers) {
        body.push(...destructuringInitializers);
      }
      const boxedParamInits = getFunctionBoxedParams(member, state).map((param) =>
        indentNode(member, `${param.localName} = { v: ${param.isRoLongInteger ? `${param.emittedName}&` : param.emittedName} }\n`)
      );
      if (!isAsyncFastPath) {
        body.push(...boxedParamInits);
      }
      if (isAsyncFastPath) {
        // no-await async method: sync body in try/catch returning settled promises
        body.push(...renderAsyncFastPathBody(
          member as any,
          chunks(member.body),
          [...defaultParamChecks, ...(destructuringInitializers ?? []), ...boxedParamInits]
        ));
      } else {
        body.push(chunks(member.body));
      }

      const memberEndFunctionTarget = getSourceNodeAtEndOfBlockStatement(member.body);
      if (!member['hasReturn'] && !isAsyncFastPath) {
        body.push(createSourceNode(memberEndFunctionTarget, [`\n`, indentNode(memberEndFunctionTarget, `return invalid\n`)]));
        body.push(state.newline);
      }

      const optional = member.params.length > 0 || !!padding;
      const refs = canBorrow && !optional && !needsLifecycleWrap ? receiverReferences(body) : undefined;
      body.push(state.newline);
      body.push(HsOutdent);
      body.push(indentNode(memberEndFunctionTarget, `end function\n`));
      if (canBorrow && !needsLifecycleWrap && !optional) {
        methodTable ??= receiverAlias(state, '_r');
        const field = refs?.length === 1 ? receiverField(member) : undefined;
        const alias = refs?.length === 0 || field ? undefined : receiverAlias(state);
        classChunks.push(indentNode(member, `instance.${methodName} = ${methodTable}[${methods.length}]\n`));
        methods.push(createSourceNode(member, [
          indentNode(member, `function(${alias ? `${alias} = invalid` : ''})\n`),
          alias ? indentNode(member, `  if ${alias} <> invalid then m = hs_receiver_target(m)\n`) : '',
          body,
        ]));
        methodKinds.push(alias ? '0' : JSON.stringify(field ?? ''));
      } else if (canBorrow && !needsLifecycleWrap) {
        const name = receiverMethod(member, state,
          id => [`\nfunction ${id}(`, params, padding, `)\n  ${optionalReceiverEntry}\n`, body], 'optional');
        classChunks.push(indentNode(member, `instance.${methodName} = ${name}\n`));
      } else if (!canBorrow) {
        const propertyName = accessorKind ? `${accessorKind}_${methodName}` : needsLifecycleWrap ? implMethodName : methodName;
        classChunks.push(indentNode(member, `instance.${propertyName} = function(`), params, padding, `)\n`, body);
      }
      if (needsLifecycleWrap) {
        const paramCount = member.params?.length ?? 0;
        const padCount = (member as any)['hsArityPad'] ?? 0;
        const wrapperSigParams = Array.from({ length: paramCount + padCount }, (_, i) => `__hsW${i} = invalid`).join(', ');
        const forwardArgs = Array.from({ length: paramCount }, (_, i) => `__hsW${i}`).join(', ');
        const wrap = (call: string) => {
          const wrapper: Chunks[] = [];
          wrapper.push(HsIndent);
          if (usesRenderArena) {
            wrapper.push(indentNode(member, `hs_closure_arena_begin(m)\n`));
          }
          wrapper.push(indentNode(member, `try\n`));
          wrapper.push(HsIndent);
          wrapper.push(indentNode(member, `__hsWrapRes = ${call}\n`));
          wrapper.push(HsOutdent);
          wrapper.push(indentNode(member, `catch __hsWrapErr\n`));
          wrapper.push(HsIndent);
          if (usesRenderArena) {
            wrapper.push(indentNode(member, `hs_closure_arena_abort(m)\n`));
          }
          if (needsReleaseWrap) {
            wrapper.push(indentNode(member, `hs_closure_release(m)\n`));
          }
          wrapper.push(indentNode(member, `throw __hsWrapErr\n`));
          wrapper.push(HsOutdent);
          wrapper.push(indentNode(member, `end try\n`));
          if (usesRenderArena) {
            wrapper.push(indentNode(member, `hs_closure_arena_commit(m)\n`));
          }
          if (needsReleaseWrap) {
            wrapper.push(indentNode(member, `hs_closure_release(m)\n`));
          }
          wrapper.push(indentNode(member, `return __hsWrapRes\n`));
          wrapper.push(HsOutdent);
          wrapper.push(indentNode(memberEndFunctionTarget, `end function\n`));
          return wrapper;
        };
        if (canBorrow) {
          const forward = Array.from({ length: paramCount + padCount }, (_, i) => `__hsW${i}`);
          const name = receiverWrapper(member, state, wrapperSigParams, (id, receiver) => [
            wrap(`${id}_impl(${[...forward, 'm'].join(', ')})`),
            `\nfunction ${id}_impl(`, params, padding, forward.length ? ', ' : '', `${receiver} = m)\n  m = ${receiver}\n`, body,
          ]);
          classChunks.push(indentNode(member, `instance.${implMethodName} = ${name}_impl\n`));
          classChunks.push(indentNode(member, `instance.${methodName} = ${name}\n`));
        } else {
          classChunks.push(indentNode(member, `instance.${methodName} = function(${wrapperSigParams})\n`),
            wrap(`m.${implMethodName}(${forwardArgs})`));
        }
      }
      if (member.kind === 'get' && state.classUtil.interfaceReaderNames.has(methodName)) {
        // Distinguish a getter from an ordinary user method named get_<property>.
        classChunks.push(indentNode(member, `instance.__hs_read_${methodName} = instance.get_${methodName}\n`));
      } else if (member.kind === 'set' && state.classUtil.interfaceReaderNames.has(methodName)) {
        classChunks.push(indentNode(member, `instance.__hs_write_${methodName} = instance.set_${methodName}\n`));
      }
      // } else if (member.type === 'ClassProperty') {
      // classChunks.push(chunks(member));
    } else if (member.type === 'ClassProperty') {
      const key = (member.key as Identifier).name;
      const fieldKind = !member.static ? state.classUtil.getFieldInfo(className, key)?.fieldType : undefined;
      if (!member.static && state.classUtil.interfaceReaderNames.has(key) && isStateBackedField(fieldKind)) {
        classChunks.push(indentNode(member, `instance.__hs_read_${key} = true${state.newline}`));
        // These decorators use a different setter from ordinary state fields.
        if (fieldKind === FieldType.LayoutState) {
          classChunks.push(indentNode(member, `instance.__hs_write_${key} = "setLayoutField"${state.newline}`));
        } else if (fieldKind === FieldType.Observable || fieldKind === FieldType.InjectObservable) {
          classChunks.push(indentNode(member, `instance.__hs_write_${key} = "setObservableStateField"${state.newline}`));
        }
      }
      if (!member.static && member['isClassConstructorField']) {
        fieldInitializers.push(member['constructorInitializer'])
      } else if (!member.static && member.value && !member['isLazyInjectField']) {
        // Collect instance field initializers
        // Use plain property name (no &) so dotted gets obj.prop work — wrap value with hs_makeLong for roLongInteger
        const propertyName = (member.key as Identifier).name;
        const rawValueChunks = chunks(member.value);
        const valueChunks = (member as any)?.extra?.isRoLongInteger
          ? ['hs_makeLong(', ...(Array.isArray(rawValueChunks) ? rawValueChunks : [rawValueChunks]), ')']
          : rawValueChunks;
        fieldInitializers.push(indentNode(member, [`m.${propertyName} = `, ...(Array.isArray(valueChunks) ? valueChunks : [valueChunks]), state.newline]));
      } else {
        classChunks.push(chunks(member));
        if (!member.static && member['isLazyInjectField'] && member.value) {
          const propertyName = (member.key as Identifier).name;
          const rawValueChunks = chunks(member.value);
          const valueChunks = (member as any)?.extra?.isRoLongInteger
            ? ['hs_makeLong(', ...(Array.isArray(rawValueChunks) ? rawValueChunks : [rawValueChunks]), ')']
            : rawValueChunks;
          fieldInitializers.push(indentNode(member, [`m.set_${propertyName}(`, ...(Array.isArray(valueChunks) ? valueChunks : [valueChunks]), `)${state.newline}`]));
        }
        if (!member.static && state.classUtil.interfaceReaderNames.has(key) && fieldKind === FieldType.LazyInject) {
          classChunks.push(indentNode(member, `instance.__hs_read_${key} = instance.get_${key}${state.newline}`));
          classChunks.push(indentNode(member, `instance.__hs_write_${key} = instance.set_${key}${state.newline}`));
        }
      }
    }
  }

  if (methods.length) {
    const id = receiverClassId(state);
    const kinds: string[] = [];
    for (let i = 0; i < methodKinds.length; i += 24) kinds.push(methodKinds.slice(i, i + 24).join(', '));
    state.file.requiresReceiverAbi = true;
    classChunks.splice(methodStart, 0,
      indentNode(node, `${methodTable} = getGlobalAA().__hs_receiverClasses.${id}\n`),
      indentNode(node, `if ${methodTable} = invalid then ${methodTable} = hs_receiver_register("${id}", [${kinds.join(',\n')}], [\n`),
      ...methods, indentNode(node, '])\n'));
  }

  classChunks.push(indentNode(node, `instance.constructorName = "${className}"\n`));
  classChunks.push(indentNode(node, `instance._hid = hs_getNextId()`));
  classChunks.push(state.newline);

  //add the constructor body
  if (className === 'HsPromise' && state.config.transpileOptions?.deferPromiseCallbacks === true) {
    fieldInitializers.push(indentNode(node, `hs_async_initializePromise(m)${state.newline}`));
  }
  const constructorChunks = generateConstructorChunks(node, className, state, fieldInitializers);
  classChunks.push(constructorChunks as any);
  classChunks.push(state.newline);

  //Add notfification handlers
  // 5.f notificationHandlers blending
  processNotificationHandlers(node, className, state, classChunks);



  classChunks.push(indentNode(node, `return instance\n`));
  classChunks.push(HsOutdent);
  classChunks.push(indentNode(node, `end function\n`));
  node['classBuilder'] = classChunks
  node['fieldInitializers'] = fieldInitializers;

  return createSourceNode(node, classChunks);
}

/**
 * if the class was not yet parsed, we put a placeholder node in place, so that we can update it later, when we parse this class
 */
function registerPlaceholderConstructorArgs(superMethod: ClassMethod, node: ClassDeclaration, includeDefaultValues = true) {
  const key = includeDefaultValues ? 'pendingConstructorArgs' : 'pendingConstructorArgsNoDefaults';
  const placeholder = createSourceNode(node, [`REPLACE ME WHEN ${node.id.name} IS PARSED`]);
  if (!superMethod[key]) {
    superMethod[key] = [];
  }
  superMethod[key].push(placeholder);
  return placeholder;
}

/**
 * This function will replace the placeholder nodes with the actual constructor arguments
 */
function processPendingConstructorArgs(method: ClassMethod) {
  if (method['pendingConstructorArgs']) {
    method['pendingConstructorArgs'].forEach((placeholder: HsSourceNode) => {
      // Use getParamNodesAsSourceNodes so bare-optional params keep their
      // `= invalid` defaults in factories generated before the super class parsed
      placeholder.chunks = getParamNodesAsSourceNodes(method.params) as any;
    });
  }
  if (method['pendingConstructorArgsNoDefaults']) {
    method['pendingConstructorArgsNoDefaults'].forEach((placeholder: HsSourceNode) => {
      //DO not inlcude default values

      placeholder.chunks = getParamNames(method.params);
    });
  }
}

function getEmittedParamIdentifierName(node: Identifier): string {
  const baseName = getEmittedLocalNameForNode(node);
  return (node as any)?.extra?.isRoLongInteger ? `${baseName}&` : baseName;
}

/**
 * This method will return the names of the parameters
 */
function getParamNames(params: (Identifier | RestElement | TSParameterProperty | Pattern)[]) {
  const paramNames = params.map((param: any) => {
    if (isIdentifier(param)) {
      return getEmittedParamIdentifierName(param);
    } else if (isTSParameterProperty(param)) {
      if (isIdentifier(param.parameter)) {
        return getEmittedParamIdentifierName(param.parameter);
      } else if (param.parameter.left && isIdentifier(param.parameter.left)) {
        return getEmittedParamIdentifierName(param.parameter.left);
      } else {
        console.warn('Could not determine name for parameter', param);
      }
      return getEmittedParamIdentifierName((param.parameter as any).left);
    } else if (isAssignmentPattern(param)) {
      return getEmittedParamIdentifierName((param as any).left);
    }
    return '';
  });
  return [paramNames.join(', ')];
}

/**
 * Find the index of the first super() call in constructor body statements.
 * Returns -1 if not found.
 */
function findSuperCallIndexInConstructorBody(statements: any[]): number {
  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i];
    if (stmt.type === 'ExpressionStatement' && isCallExpression(stmt.expression) && stmt.expression.callee?.type === 'Super') {
      return i;
    }
  }
  return -1;
}

export function generateConstructorChunks(
  node: ClassDeclaration,
  className: string,
  state: TranspileState,
  fieldInitializers: Chunks[]
): Chunks[] {
  const constructorChunks: Chunks = [];

  //1. find the super constructor, if any
  const superConstructor = state.classUtil.getFunctionInParentChain(className, 'constructor')[0] as ClassMethod;
  node['superConstructorNode'] = superConstructor;

  //2. get our constructor
  let constructorMethod: ClassMethod = node.body.body.find(
    (n) =>
      n.type === 'ClassMethod' &&
      (n.kind === 'constructor' || (n.key as Identifier).name === 'constructor')
  ) as ClassMethod;


  if (!constructorMethod) {
    //2.b ensure we have a constructor if there was one missing directly above us
    constructorMethod = generateMissingConstructor(node, superConstructor);
  }
  node['constructorMethod'] = constructorMethod;
  const paramNameNodes = constructorMethod.params.map((node: any) => getParamNameAndNode(node).name);
  constructorMethod['paramNames'] = paramNameNodes;

  //2.c - if the super contructor is not ready - we need to flags this
  if (constructorMethod['isGenerated'] && superConstructor?.params.length && (superConstructor as any).bs === undefined) {
    constructorMethod['isWaitingForSuperConstructorParams'] = true;
  }


  // 3. Determine constructor parameters and body
  const constructorParams = constructorMethod.params;
  const paramInitializers = [];

  // Handle constructor parameter initializers (e.g., public/private properties)
  processPendingConstructorArgs(constructorMethod);
  const constructorInitializers = constructorParams.filter((param: any) => isTSParameterProperty(param) && param.accessibility || param.readonly);
  const constructorInitializerNames = getParamNamesAndNodes(constructorInitializers);
  for (const paramNameAndNode of constructorInitializerNames) {

    paramInitializers.push(
      indentNode(paramNameAndNode.node as any, [`m.${paramNameAndNode.name} = ${paramNameAndNode.emittedName}`, state.newline])
    );
  }


  // 4. Add superclass constructor reference if applicable
  const classDepth = state.classUtil.getClassDepth(className);
  if (classDepth > 0) { //we always have constructors
    constructorChunks.push(
      indentNode(node, `instance.super${classDepth - 1}_constructor = instance.constructor ${state.newline}`)
    );
  }

  //5. ------------put it all together
  constructorChunks.push(indentNode(node, `instance.constructor = function(`));

  //5.a params
  const paramNodes = getParamNodesAsSourceNodes(constructorParams);
  constructorChunks.push(...paramNodes as any);
  constructorChunks.push(`)\n`);
  constructorChunks.push(HsIndent);

  // Add invalid checks for parameters with default values (JS semantics)
  const defaultParamChecks = getDefaultParamInvalidChecks(constructorParams, state);
  constructorChunks.push(...defaultParamChecks);

  //5.b param initializers
  constructorChunks.push(...paramInitializers);
  const boxedConstructorParams = getFunctionBoxedParams(constructorMethod, state).map((param) =>
    indentNode(constructorMethod, `${param.localName} = { v: ${param.isRoLongInteger ? `${param.emittedName}&` : param.emittedName} }\n`)
  );
  constructorChunks.push(...boxedConstructorParams);

  //5.c Add superclass constructor call for default constructor
  if (classDepth > 0 && constructorMethod['isGenerated']) {
    //pass args straight through, because we generated this
    constructorChunks.push(
      indentNode(node, `m.super${classDepth - 1}_constructor(`)
    );
    const paramNameNodes = joinSourceNodes(constructorParams.map((node: any) => {
      const paramNode = isRestElement(node) ? node.argument : node;
      const paramInfo = getParamNameAndNode(paramNode);
      return [paramInfo.emittedName];
    }));
    constructorChunks.push(...paramNameNodes);
    constructorChunks.push(`)\n`);
  }

  //5.d fields that were declared on this class
  //5.e Add constructor body
  // For user-defined constructors that extend a base: super() must run before field initializers
  // (TS/JS semantics). Split body to emit: super call, then fields, then rest.
  const bodyStatements = constructorMethod.body.body;
  const superCallIndex = findSuperCallIndexInConstructorBody(bodyStatements);
  const hasUserDefinedSuper = classDepth > 0 && !constructorMethod['isGenerated'] && superCallIndex >= 0;

  if (hasUserDefinedSuper && fieldInitializers.length > 0) {
    const preInitVars = getBlockLivePreInitVars(constructorMethod.body, state);
    for (const varName of preInitVars) {
      constructorChunks.push(indentNode(constructorMethod, `${varName} = { v: invalid }\n`));
    }
    const hoistedFunctions = bodyStatements.filter((stmt) => Boolean((stmt as any)['_hsHoistedNestedFunction']));
    if (hoistedFunctions.length > 0) {
      addIndentationToStatements(hoistedFunctions);
      constructorChunks.push(...childChunks(hoistedFunctions, '\n'));
      constructorChunks.push(state.newline);
    }
    // Emit super() first
    const superStmt = bodyStatements[superCallIndex];
    addIndentationToStatements([superStmt]);
    constructorChunks.push(chunks(superStmt));
    constructorChunks.push(state.newline);
    // Then field initializers
    constructorChunks.push(...(fieldInitializers as any));
    // Then rest of body (excluding super and hoisted nested functions)
    const restStatements = [...bodyStatements.slice(0, superCallIndex), ...bodyStatements.slice(superCallIndex + 1)]
      .filter((stmt) => !(stmt as any)['_hsHoistedNestedFunction']);
    if (restStatements.length > 0) {
      addIndentationToStatements(restStatements);
      constructorChunks.push(...childChunks(restStatements, '\n'));
    }
  } else {
    // Original order: fields then body (for base classes or when no super, or generated constructor)
    constructorChunks.push(...(fieldInitializers as any));
    constructorChunks.push(chunks(constructorMethod.body));
  }


  //5.g Ensure return statement if needed
  const endTarget = constructorMethod.body.body.length
    ? getSourceNodeAtEndOfBlockStatement(constructorMethod.body)
    : node;
  if (!constructorMethod['hasReturn']) {
    constructorChunks.push(
      createSourceNode(endTarget, [`\n`, indentNode(endTarget, `return invalid\n`)])
    );
  }

  constructorChunks.push(state.newline);
  constructorChunks.push(HsOutdent);
  constructorChunks.push(indentNode(endTarget, `end function\n`));

  return constructorChunks;
}


function generateMissingConstructor(
  node: ClassDeclaration,
  superConstructor: ClassMethod | undefined,
): ClassMethod & { isGenerated: boolean } {
  const params = superConstructor ? superConstructor.params : [];

  const body: BlockStatement = {
    type: 'BlockStatement',
    body: [],
    directives: [],
    leadingComments: [],
    innerComments: [],
    trailingComments: [],
    start: node.start,
    end: node.end,
    loc: node.loc
  };

  return {
    type: 'ClassMethod',
    kind: 'constructor',
    isGenerated: true,
    key: { type: 'Identifier', name: 'constructor' },
    params,
    body,
    static: false,
    computed: false,
    generator: false,
    async: false,
    accessibility: null,
    start: node.start,
    end: node.end,
    loc: node.loc
  } as ClassMethod & { isGenerated: boolean };
}

function getParamNamesAndNodes(params: (Identifier | RestElement | TSParameterProperty | Pattern)[]): { name: string, emittedName: string, node: any }[] {
  const result = [];
  for (const param of params) {
    const nameAndNode = getParamNameAndNode(param);
    if (nameAndNode) {
      result.push(nameAndNode);
    }
  }
  return result;
}

function getParamNameAndNode(param: Identifier | RestElement | TSParameterProperty | Pattern): { name: string, emittedName: string, node: any } {
  if (isIdentifier(param)) {
    return { name: param.name, emittedName: getEmittedParamIdentifierName(param), node: param };
  } else if (isTSParameterProperty(param)) {
    if (isIdentifier(param.parameter)) {
      return { name: param.parameter.name, emittedName: getEmittedParamIdentifierName(param.parameter), node: param.parameter };
    } else if (param.parameter.left && isIdentifier(param.parameter.left)) {
      return { name: param.parameter.left.name, emittedName: getEmittedParamIdentifierName(param.parameter.left), node: param.parameter.left };
    } else {
      console.warn('Could not determine name for parameter', param);
    }
  } else if (isAssignmentPattern(param)) {
    return { name: (param as any).left.name, emittedName: getEmittedParamIdentifierName((param as any).left), node: param };
  }
  return undefined;
}

export function getParamNodesAsSourceNodes(params: (Identifier | RestElement | TSParameterProperty | Pattern)[]): Chunks[] {
  return joinSourceNodes(params.map((node: any) => {
    const paramNode = isRestElement(node) ? node.argument : node;
    if (paramNode?.bs) {
      return [paramNode.bs, isBareOptionalParam(node) ? ' = invalid' : '']
    } else {
      //note - we might have generated params.
      //We are going to need to put a placeholder here, in this case, coz we don't actually know what we're getting yet
      //if it turns out we might have needed to process them or deal with variadics, we could be in trouble later.
      //TODO - check on variadics here.
      const paramInfo = getParamNameAndNode(paramNode);
      //TODO put a placeholder node here
      return [paramInfo.emittedName, isBareOptionalParam(node) ? ' = invalid' : ''];
    }
  }));
}
function processNotificationHandlers(node: ClassDeclaration, className: string, state: TranspileState, constructorChunks: Chunks[]) {
  const ownHandlersDictionary = (node as any).__notificationHandlers as Record<string, { methodName: string; notificationName: string }> ?? {};
  const ownHandlers = Object.values(ownHandlersDictionary).filter((handler) =>
    !state.classUtil.hasSuperClassMethodWithNotificationAnnotation(className, handler.methodName, handler.notificationName)
  );

  constructorChunks.push(state.newline);

  constructorChunks.push(state.newline);
  if (ownHandlers.length > 0) {
    constructorChunks.push(state.newline);
    constructorChunks.push(indentNode(node, `if instance.notificationHandlers = invalid then instance.notificationHandlers = []\n`));

    for (const { methodName, notificationName } of ownHandlers) {
      //notificationName might be an enum, so we need to get the actual name

      state.file.requiresReceiverAbi = true;
      constructorChunks.push(createSourceNode(node, [
        `notificationHandler = hs_function_create(`,
        HsIndent,
        `function(m, arguments)\n`,
        HsIndent,
        `return m.${methodName}(arguments[0])`,
        state.newline,
        HsOutdent,
        indentNode(node, `end function`),
        HsOutdent,
        `, invalid`,  // unbound until toggleNotificationSubscription binds it
        `, invalid`,  // no initial arguments
        `, false`,  // isTemporary flag
        `, invalid`,  // no closure scope needed
        `, false`,
        `, 6`,
        `)\n`,
      ]));
      constructorChunks.push(indentNode(node, `instance.notificationHandlers.push({ name: "${notificationName}", handler:notificationHandler})`));
      constructorChunks.push(`\n`);
    }
  }
}
