import {
  isIdentifier, isMemberExpression,
  type ClassBody, type ClassDeclaration, type ClassMethod, type ClassProperty, type Identifier,
  type NewExpression, type Super,
} from '../ir/index.js';
import { indentNode } from '../lib/SourceIndentationUtil';
import { chunks, createSourceNode, joinSourceNodes, handleDecoratedField, childChunks } from './EmitUtils';
import { checkNameDoesNotMatchReservedWords } from './brs-utils';
import { generateClassBuilder, generateClassFunction } from './class-builder';
import { TranspileState } from './TranspileState';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { UNSUPPORTED_REGEX_FLAGS } from '@tantawowa/hosanna-supported-apis';
import ts from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';
import { getCachedType } from '../TypeUtils.js';

function inheritedTypes(node: ts.ClassLikeDeclaration, state: TranspileState) {
  const cached = state.inheritedTypes.get(node);
  if (cached) return cached;
  const pending = node.heritageClauses.flatMap(clause => [...clause.types]);
  const visited = new Set<ts.Type>();
  while (pending.length) {
    const type = getCachedType(state.file.typeChecker, pending.pop());
    if (visited.has(type)) continue;
    visited.add(type);
    for (const decl of type.getSymbol()?.declarations ?? []) {
      if (ts.isClassLike(decl) || ts.isInterfaceDeclaration(decl)) {
        for (const clause of decl.heritageClauses ?? []) pending.push(...clause.types);
      }
    }
  }
  const types = [...visited];
  state.inheritedTypes.set(node, types);
  return types;
}

/**
 * TypeScript lets an implementation declare FEWER parameters than the
 * interface/base method it satisfies (JS ignores extra call arguments), but
 * BrightScript enforces exact arity, so a call through the wider declared
 * signature crashes at runtime ("accepts at most N argument(s)").
 * Returns how many `= invalid` padding parameters the emitted method needs so
 * its arity matches the WIDEST signature it implements or overrides.
 * (e.g. ITickable declares _tick(delta) while PortPromise implements _tick()).
 */
export function computeMethodArityPadding(node: ClassMethod, state: TranspileState): number {
  if (node.kind !== 'method' || node.static || node.computed) {
    return 0;
  }
  const methodName = (node.key as Identifier)?.name;
  const checker = state.file?.typeChecker;
  if (!methodName || !checker) {
    return 0;
  }
  let tsClass: ts.ClassLikeDeclaration | undefined;
  const tsMethod = (node as any).tsNode as ts.Node | undefined;
  if (tsMethod?.parent && ts.isClassLike(tsMethod.parent)) {
    tsClass = tsMethod.parent;
  }
  if (!tsClass) {
    const classNode: any = state.nodePath.findParent((p: any) => p.isClassDeclaration?.())?.node;
    const tsC = classNode?.tsNode as ts.Node | undefined;
    if (tsC && ts.isClassLike(tsC)) {
      tsClass = tsC;
    }
  }
  if (!tsClass?.heritageClauses?.length) {
    return 0;
  }
  const ownCount = node.params.length;
  const ownRest = node.params.findIndex(p => p.type === 'RestElement');
  let widest = ownCount;
  for (const type of inheritedTypes(tsClass, state)) {
    for (const decl of type.getProperty(methodName)?.declarations ?? []) {
      const signature = ts.isPropertySignature(decl) ? decl.type : decl;
      if (!signature || !(ts.isMethodSignature(signature) || ts.isMethodDeclaration(signature) || ts.isFunctionTypeNode(signature))) continue;

      const params = runtimeParameters(signature.parameters);
      const rest = params.findIndex(p => !!p.dotDotDotToken);
      // A rest argument occupies one BrightScript slot. An override can ignore
      // that slot, but cannot read it as a positional parameter or vice versa.
      if ((ownRest >= 0 && ownRest !== rest) || (ownRest < 0 && rest >= 0 && ownCount > rest)) {
        const owner = decl.parent;
        const baseName = (ts.isClassLike(owner) || ts.isInterfaceDeclaration(owner)) && owner.name
          ? owner.name.text : checker.typeToString(type);
        addTranspileDiagnostic(DiagnosticMessages.incompatibleOverrideRest(
          baseName, tsClass.name?.text ?? '<anonymous>', methodName, params.length, rest, ownCount, ownRest
        ), state);
        return 0;
      }
      widest = Math.max(widest, params.length);
    }
  }
  return widest - ownCount;
}


export function handleNewExpression(node: NewExpression, state: TranspileState) {
  // Check if this is an Array constructor call - needs polyfill
  if (node.callee.type === 'Identifier' && node.callee.name === 'Array') {
    return createSourceNode(node, ['hs_new_array([', ...childChunks(node.arguments, ', '), '])']);
  }

  // Check if this is a Uint8Array constructor call
  if (node.callee.type === 'Identifier' && node.callee.name === 'Uint8Array') {
    // JavaScript supports: new Uint8Array(length), new Uint8Array(array), new Uint8Array(buffer, byteOffset?, length?)
    return createSourceNode(node, [
      'hs_create_uint8array(',
      ...(node.arguments.length > 0 ? childChunks(node.arguments, ', ') : []),
      ')'
    ]);
  }

  // Check if this is a RegExp constructor call with flags
  if (node.callee.type === 'Identifier' && node.callee.name === 'RegExp' && node.arguments.length >= 2) {
    const flagsArg = node.arguments[1];
    if (flagsArg.type === 'StringLiteral') {
      const flags = flagsArg.value;
      for (const flag of UNSUPPORTED_REGEX_FLAGS) {
        if (flags.includes(flag)) {
          addTranspileDiagnostic(DiagnosticMessages.unsupportedRegexFlag(flag), state);
        }
      }
    }
  }

  const calleeChunks = chunks(node.callee);
  const argsChunks = node.arguments.map(arg => chunks(arg));

  return createSourceNode(node, [...calleeChunks, '(', ...joinSourceNodes(argsChunks), ')']);
}

export function handleClassMethod(node: ClassMethod, state: TranspileState) {
  if (node.static) {
    return createSourceNode(node, []);
  }

  node['isGetter'] = node.kind === 'get';
  node['hasReturn'] = node.kind === 'get';
  node['isSetter'] = true;

  return createSourceNode(node, []);
}
export function handleClassProperty(node: ClassProperty, state: TranspileState) {
  const propertyName = (node.key as Identifier).name;
  const propertyValue = node.value ? chunks(node.value) : 'invalid';
  state.currentClassProperty = undefined;


  //check if class has a view annotation, which makes it a view

  //check for static properties
  if (node.static) {
    return createSourceNode(node, []);
  }

  const handledDecoratedField = handleDecoratedField(node, state, propertyName, propertyValue);
  if (handledDecoratedField) {
    return handledDecoratedField;
  }

  return createSourceNode(node, [
    indentNode(node, `instance.${propertyName} = `),
    propertyValue,
    '\n'
  ]);
}

export function handleClassDeclaration(node: ClassDeclaration, state: TranspileState) {

  //if this is not a top level declaration (i.e .nested in a function), then we need to throw a diagnostic
  const parentType = state.nodePath.parentPath.node.type;
  if (parentType !== 'Program' && parentType !== 'ExportNamedDeclaration' && parentType !== 'ExportDefaultDeclaration') {
    // Emit an error diagnostic
    addTranspileDiagnostic(
      DiagnosticMessages.inlineClassNotAllowed(),
      state
    );
    // Stop further code generation for this node
    return createSourceNode(node, []);
  }
  state.currentClass = node;

  const className = (node.id as Identifier).name;
  const superClassName = node.superClass ? (node.superClass as Identifier).name : null;

  // Classes become `function ClassName(...)` factories, so a class name that is a
  // BrightScript reserved word (e.g. Sub, Box) is a device compile error
  checkNameDoesNotMatchReservedWords(className, state);

  // Generate the builder function for this class
  const builderFunction = generateClassBuilder(node, className, superClassName, state);
  const classFunction = generateClassFunction(node, className, state);
  node['isClassDeclaration'] = true;
  node['builderFunction'] = builderFunction;
  node['classFunction'] = classFunction;


  return createSourceNode(node, [builderFunction, classFunction]);
  // return new SourceNode(null, null, null, [builderFunction, classFunction]);
}

export function handleClassBody(node: ClassBody, state: TranspileState) {
  // const classDeclaration = state.nodePath.findParent((path) => path.node.type === 'ClassDeclaration')?.node as ClassDeclaration;
  // const className = (classDeclaration.id as Identifier).name;
  // return generateClassBody(node, className, state.classUtil, state);
  return createSourceNode(node, []);
}
export function handleSuper(node: Super, state: TranspileState) {
  const classDeclaration = state.nodePath.findParent((path) => path.node.type === 'ClassDeclaration')?.node as ClassDeclaration;
  const className = (classDeclaration.id as Identifier).name;

  // Determine if the super call is within a method
  const methodAncestor = state.nodePath.findParent((path) => path.node.type === 'ClassMethod');
  let methodName: string | undefined;

  if (methodAncestor) {
    methodName = ((methodAncestor.node as any)?.key as Identifier).name;
    methodAncestor['hasSuperCall'] = true;
  } else {
    // If it's a constructor super call, the method name is 'constructor'
    methodName = 'constructor';
  }

  const method = methodAncestor?.node as ClassMethod | undefined;
  const member = state.nodePath.parent;
  if ((method?.kind === 'get' || method?.kind === 'set') &&
    isMemberExpression(member) && !member.computed && isIdentifier(member.property) && member.property.name === methodName) {
    const [getter, getterIndex] = state.classUtil.getFunctionInParentChain(className, methodName, 'get');
    const [setter, setterIndex] = state.classUtil.getFunctionInParentChain(className, methodName, 'set');
    if (getter || setter) {
      member['superAccessor'] = {
        getter: getter ? `super${getterIndex}_get_${methodName}` : undefined,
        setter: setter ? `super${setterIndex}_set_${methodName}` : undefined
      };
      node['isSuperCall'] = true;
      return indentNode(node, 'm');
    }
  }

  // A saved super.method reference can select a different method from
  // the one making the call. Only overridden methods have a super alias.
  if (isMemberExpression(member) && member['hsAsyncSlot'] && !member.computed && isIdentifier(member.property)) {
    methodName = member.property.name;
    if (!state.classUtil.hasClassMethod(className, methodName)) {
      node['isSuperCall'] = true;
      return createSourceNode(node, ['m']);
    }
  }

  // Get the nearest method or constructor in the parent class hierarchy
  const [parentMethod, parentClassIndex] = state.classUtil.getFunctionInParentChain(className, methodName);

  if (parentMethod) {
    // If a method/constructor was found in the parent class, create the appropriate super call
    node['isSuperCall'] = true;
    const superName = `super${parentClassIndex}_${methodName}`;

    if (methodName === 'constructor') {
      const classDepth = state.classUtil.getClassDepth(className);
      return indentNode(node, `m.super${classDepth - 1}_constructor`);

    } else {
      //FIXME - not sure if this is actually needed
      if ((state?.nodePath?.parent as any)?.property?.name) {
        (state.nodePath.parent as any).property.name = superName;
      }
      return indentNode(node, `m`);
    }
  }

  // Fallback: If no parent method/constructor was found, assume a default "new" super constructor
  node['isSuperCall'] = true;
  const classDepth = state.classUtil.getClassDepth(className);
  return indentNode(node, `m.super${classDepth - 1}_constructor`);
}
