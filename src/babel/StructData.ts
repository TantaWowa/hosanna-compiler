import * as ts from 'typescript';
import { NodePath } from '@babel/traverse';
import { CallExpression, Identifier, isArrayExpression, isCallExpression, isIdentifier, isMemberExpression, isObjectExpression, isObjectProperty, MemberExpression, OptionalCallExpression } from '@babel/types';
import { indentNode } from '../lib/SourceIndentationUtil';
import { childChunks, chunks, createSourceNode, getInvokedFunctionNode, HsIndent, HsOutdent } from './BabelUtils';
import { HsSourceNode } from './HsSourceNode';
import { TranspileState } from './TranspileState';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { getCachedType, getCachedTypeSymbol, isAnnotatedWith } from '../TypeUtils';

const potentialStructCalls: (OptionalCallExpression | CallExpression)[] = [];
const skipStructFuncs: Record<string, boolean> = {
  'onWillRelease': true,
  'constructor': true,
  'getView': true,
  'setState': true,
  // 'hidden': true, //special value

}

const viewClassDefaultsByClassName: Record<string, Record<string, any>> = {};

export type StructInfo = {
  isStruct: boolean;
  classDeclaration?: ts.ClassDeclaration;
  isGroup?: boolean;
  className?: string
  callType?: 'declaration' | 'reference';
};

const eventHandlerKeys: Record<string, boolean> = {
  'onFocus': true,
  'onBlur': true,
  'onFindNextFocusable': true,
  'onRestoreFocus': true,
  'onKeyEvent': true,
  'onFocusedChildChange': true,
  'onResize': true,
};

export class StructData {
  classDeclaration!: ts.ClassDeclaration;
  callExpression!: CallExpression;
  values: Record<string, any> = {};
  children: StructData[] = [];
  cachedSourceNodeResult?: HsSourceNode;
  state: TranspileState;

  constructor(classDeclaration: ts.ClassDeclaration, callExpression: CallExpression, state: TranspileState) {
    this.classDeclaration = classDeclaration;
    this.state = state;
    this.callExpression = callExpression;
    this.callExpression['struct_structData'] = this;
    this.chainedCallExpressions = this.gatherChainedCalls(callExpression, state);
  }

  mergeArgs() {
    //when we are exiting our call expression, we check our args param and merge it in with our vlaus
    //case 1 - we are a group view, we need to merge our children
    //case 2 - they are fields
    const args = this.callExpression.arguments[0];
    // if (this.callExpression['struct_isGroup']) {
    //   //Add each child to our children
    //   //This should already habe been handled by the stack
    // } else {
    if (this.callExpression.arguments.length === 0) {
      // console.warn(`struct function call has no args. ${(this.classDeclaration as any).name?.text}\n code: ${(this.callExpression as any)?.tsNode?.getText?.()}`);
      //this is fine
    } else if (isObjectExpression(args)) {
      for (const property of args.properties) {
        if (isObjectProperty(property)) {
          const key = property.key as Identifier;
          const value = property.value;
          this.values[key.name] = value;
        }
      }
    } else if (isArrayExpression(args)) {
      //TODO - Handled by child nodes
    } else if (isCallExpression(args)) {
      //The type checker should have prevented any weirdness already
    } else {

      console.warn(`unexpected arg type for struct function ${(this.classDeclaration as any).name?.text}
      at: ${(args.loc as any).filename}(${args.loc.start.line}:${args.loc.start.column})
      code: ${(args as any)?.tsNode?.getText?.()}`);
    }
    // }
  }

  private chainedCallExpressions: CallExpression[] = [];

  addChainedFunctionToStruct(callExpression: CallExpression, state: TranspileState) {
    // this.chainedCallExpressions.push(callExpression);
    callExpression['struct_structData'] = this;
  }

  findRootCallExpression(nodePath: NodePath<CallExpression>): NodePath<CallExpression> {
    let currentNodePath: NodePath<CallExpression> | undefined = nodePath;

    while (currentNodePath && currentNodePath.isCallExpression()) {
      const parentPath = currentNodePath.parentPath;
      if (parentPath && parentPath.isMemberExpression() && parentPath.parentPath && parentPath.parentPath.isCallExpression()) {
        currentNodePath = parentPath.parentPath as NodePath<CallExpression>;
      } else {
        break;
      }
    }

    return currentNodePath;
  }

  gatherChainedCalls(rootCallExpression: CallExpression, state: TranspileState): CallExpression[] {
    let currentNodePath = this.findRootCallExpression(state.nodePath as any);
    let calls = [];
    while (currentNodePath && currentNodePath.isCallExpression()) {
      const currentNode = currentNodePath.node;

      // Check if the callee is a MemberExpression
      if (isMemberExpression(currentNode.callee)) {
        const memberExpr = currentNode.callee as MemberExpression;

        // Check if the object of the MemberExpression is a CallExpression
        if (isCallExpression(memberExpr.object)) {
          currentNodePath = (currentNodePath.get('callee') as any).get('object') as NodePath<CallExpression>;
          if (currentNodePath && currentNodePath.isCallExpression()) {
            currentNode['struct_isStructChain'] = true;
            currentNode['struct_structData'] = this;
            currentNode['struct_callType'] = 'chain';
            calls.push(currentNode);
          }

        } else {
          // End the chain if the object is not a CallExpression
          break;
        }
      } else {
        // End the chain if the callee is not a MemberExpression
        break;
      }
    }

    // Reverse the array so we get the chain in logical order
    if (calls.length > 0) {
      calls[0]['struct_isLastStructChain'] = true;
      calls = calls.reverse();
    } else {
      this.callExpression['struct_isLastStructChain'] = true;
    }
    return calls;
  }


  _getStructAAChunks(state: TranspileState) {
    let children: any = undefined;
    //firstly iterate over all of our child nodes, and replace them with the struct data
    for (const child of this.children) {
      //repalce chunks with new ones
      (child.callExpression as any).bs.sourceNode[0].chunks.splice(0, 1, child.getStructAAChunks(state));
    }
    if (this.callExpression.arguments.length > 0) {
      if (this.callExpression['struct_isGroup'] === true) {

        children = indentNode(this.callExpression, ['_children:', ...childChunks(this.callExpression.arguments, ',\n')])
      } else {
        if (!isObjectExpression(this.callExpression.arguments[0]) && !isArrayExpression(this.callExpression.arguments[0])) {
          addTranspileDiagnostic(DiagnosticMessages.structFunctionCall(), state, false);
        }
      }
    }
    const [stateValues, eventHandlerValues] = this.getStateAAs(state);

    const className = this.classDeclaration['struct_className'].replace('Struct', '');
    const constructorText = state.moduleManager.getClassConstructorFunctionText(className);

    this.cachedSourceNodeResult = createSourceNode(this.callExpression, [
      `{`,
      state.newline,
      HsIndent,
      //FIXME - put the actual class pointer here
      indentNode(this.callExpression, `__viewClass: ${constructorText},`),
      state.newline,
      indentNode(this.callExpression, `__viewClassName: "${constructorText.split('.')[1]}",`),
      state.newline,
      indentNode(this.callExpression, `_cacheKey: "viewStruct",`),
      state.newline,
      children ? indentNode(this.callExpression, children) : '',
      children ? state.newline : '',

      //state
      state.newline,
      indentNode(this.callExpression, 'state:{'),
      state.newline,
      HsIndent,
      ...stateValues,
      HsOutdent,
      state.newline,
      indentNode(this.callExpression, '}'),
      //end state

      //eventHandlers
      state.newline,
      indentNode(this.callExpression, 'eventHandlers:{'),
      state.newline,
      HsIndent,
      ...eventHandlerValues,
      HsOutdent,
      state.newline,
      indentNode(this.callExpression, '}'),
      //End event handlers

      state.newline,
      HsOutdent,
      indentNode(this.callExpression, '}'),
    ]);
    return this.cachedSourceNodeResult;
  }


  getStructAAChunks(state: TranspileState) {
    let children: any = undefined;
    for (const child of this.children) {
      (child.callExpression as any).bs.sourceNode[0].chunks.splice(0, 1, child.getStructAAChunks(state));
    }
    if (this.callExpression.arguments.length > 0) {
      if (this.callExpression['struct_isGroup'] === true) {
        children = indentNode(this.callExpression, ['_children:', ...childChunks(this.callExpression.arguments, ',\n')]);
      } else if (!isObjectExpression(this.callExpression.arguments[0]) && !isArrayExpression(this.callExpression.arguments[0])) {
        addTranspileDiagnostic(DiagnosticMessages.structFunctionCall(), state, false);
      }
    }

    const [stateValues, eventHandlerValues] = this.getStateAAsWithDefaults(state);

    const className = this.classDeclaration['struct_className'].replace('Struct', '');
    const constructorText = state.moduleManager.getClassConstructorFunctionText(className);

    this.cachedSourceNodeResult = createSourceNode(this.callExpression, [
      `{`,
      state.newline,
      HsIndent,
      indentNode(this.callExpression, `__isViewStruct: true,`),
      state.newline,
      indentNode(this.callExpression, `__viewClass: ${constructorText},`),
      state.newline,
      indentNode(this.callExpression, `__viewClassName: "${constructorText.split('.')[1]}",`),
      state.newline,

      indentNode(this.callExpression, `_cacheKey: "viewStruct",`),
      state.newline,
      children ? indentNode(this.callExpression, children) : '',
      children ? state.newline : '',
      state.newline,
      indentNode(this.callExpression, 'state:{'),
      state.newline,
      HsIndent,
      ...stateValues,
      HsOutdent,
      state.newline,
      indentNode(this.callExpression, '}'),
      state.newline,
      indentNode(this.callExpression, 'eventHandlers:{'),
      state.newline,
      HsIndent,
      ...eventHandlerValues,
      HsOutdent,
      state.newline,
      indentNode(this.callExpression, '}'),
      state.newline,
      HsOutdent,
      indentNode(this.callExpression, '}'),
    ]);
    return this.cachedSourceNodeResult;
  }

  getStateAAsWithDefaults(state: TranspileState): [HsSourceNode[], HsSourceNode[]] {
    const stateValues: HsSourceNode[] = [];
    const eventHandlerValues: HsSourceNode[] = [];

    // Step 1: Collect default values from class and its hierarchy
    const defaultValues = this.collectDefaultStateValues(state);

    // Step 2: Add defaults unless overridden
    for (const [key, value] of Object.entries(defaultValues)) {
      if (!(key in this.values) && !this.chainedCallExpressions.some(expr => (expr.callee as any).property.name === key)) {
        const formattedValue = this.formatValue(value);
        stateValues.push(indentNode(this.callExpression, [`"${key}": ${formattedValue}, \n`]));
      }
    }

    // Step 3: Add constructor args
    for (const key in this.values) {
      const subValues = [`"${key}": `, ...chunks(this.values[key]), `, \n`];
      if (eventHandlerKeys[key]) {
        eventHandlerValues.push(indentNode(this.callExpression, subValues));
      } else {
        stateValues.push(indentNode(this.callExpression, subValues));
      }
    }

    // Step 4: Add chained calls
    for (const callExpression of this.chainedCallExpressions) {

      const name = (callExpression.callee as any).property.name;

      let subValues;

      const allArgs = callExpression.arguments;
      if (name === 'size' && allArgs && allArgs.length === 2) {
        const [widthArg, heightArg] = allArgs;
        subValues = [
          indentNode(widthArg, [
            '"width": ',
            ...chunks(widthArg),
            ', \n',
          ]),
          indentNode(heightArg, [
            '"height": ',
            ...chunks(heightArg),
            ', \n'
          ])
        ];
        stateValues.push(subValues);
      } else if (name === 'position' && allArgs && allArgs.length === 2) {
        const [xArg, yArg] = allArgs;
        subValues = [
          '"translation": [',
          ...chunks(xArg),
          ', ',
          ...chunks(yArg),
          '], \n'
        ];
        stateValues.push(subValues);
      } else if (name === 'hidden' && allArgs.length > 0) {
        subValues = [
          indentNode(allArgs[0], [
            '"visible": not ',
            ...chunks(allArgs[0]),
            ', \n']),
          indentNode(allArgs[0], [
            '"includeInLayout": not ',
            ...chunks(allArgs[0]),
            ', \n'
          ])
        ];
        stateValues.push(subValues);
      } else {
        const args = callExpression.arguments[0];
        subValues = [`"${name}": `];
        if (args) {
          subValues.push(...chunks(args));
        } else {
          subValues.push('true');
        }
        subValues.push(', \n');
        if (eventHandlerKeys[name]) {
          eventHandlerValues.push(indentNode(callExpression, subValues));
        } else {
          stateValues.push(indentNode(callExpression, subValues));
        }
      }

    }

    return [stateValues, eventHandlerValues];
  }

  //TODO probalby want some better logic here to store these in a separate, centrally keyed things we can use to reset things.
  private collectDefaultStateValues(state: TranspileState): Record<string, any> {
    return {
      includeInLayout: true
    }
    const defaults: Record<string, any> = {};
    let className = this.classDeclaration['struct_className']?.replace('Struct', '');
    console.warn('getting default state for ', className);
    if (viewClassDefaultsByClassName[className]) {
      return viewClassDefaultsByClassName[className];
    }
    const tsClass = (state.classUtil.knownClasses.get(className) as any)?.tsNode;

    if (!tsClass) {
      console.warn(`No TS node for class ${this.classDeclaration['struct_className']}`);
      return defaults;
    }

    // **Step 1: Traverse class hierarchy to collect defaults**
    let currentClass: ts.ClassDeclaration | undefined = tsClass;
    const classesToCheck: ts.ClassDeclaration[] = [];

    while (currentClass) {
      classesToCheck.push(currentClass);
      const parentClass = state.classUtil.getParentClass(className) as any;
      currentClass = parentClass?.tsNode;
      className = parentClass?.tsNode?.name?.text;
    }

    // **Step 2: Process classes in order (base → derived)**
    for (const cls of classesToCheck.reverse()) {
      for (const member of cls.members || []) {
        const key = (member as any).name?.text;

        // **Step 3: Ensure it's a `@state` property**
        const isMemberStateField = this.isStateField(member as any, state);
        // const isStateField = this.isStateField(member);
        if (!isMemberStateField) continue;

        if (!(member as any)?.initializer) {
          continue;
        }
        // **Step 4: Merge values (child class values take precedence)**
        if (!(key in defaults)) {
          const value = this.getDefaultValue(key, (member as any)?.initializer, state);
          if (value !== undefined) {
            defaults[key] = value;
          }
        }
      }
    }

    // Cache the defaults for future use
    viewClassDefaultsByClassName[className] = defaults;

    return defaults;
  }

  isStateField(node: any, state: TranspileState): boolean {
    if (node?.symbol) {
      const declaration = node.symbol?.declarations?.[0];
      return isAnnotatedWith(declaration as any, 'state') || isAnnotatedWith(declaration as any, 'layoutState')
    }
    return false;
  }
  private getDefaultValue(key: string, initializer: ts.Expression, state: TranspileState): any {
    if (ts.isNumericLiteral(initializer)) return Number(initializer.text);
    if (ts.isStringLiteral(initializer)) return `"${initializer.text}"`;
    if (initializer.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (initializer.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (initializer.kind === ts.SyntaxKind.UndefinedKeyword) return 'invalid';
    if (ts.isArrayLiteralExpression(initializer)) {
      const elements = initializer.elements.map(el => this.getDefaultValue(key, el, state));
      return `[${elements.join(', ')}]`;
    }
    //if it's an enum value, we need to get the value of the enum
    if (ts.isPropertyAccessExpression(initializer)) {
      const symbol = getCachedTypeSymbol(state.file.typeChecker,initializer);
      if (symbol) {
        const value = state.file.typeChecker.getConstantValue(symbol as any);
        return value;
      }
    }
    console.warn(`Unsupported default value for state field: ${key} ${initializer.getText()}`);
    return undefined;
  }

  private getBaseClassDeclaration(cls: ts.ClassDeclaration, state: TranspileState): ts.ClassDeclaration | undefined {
    if (!cls.heritageClauses) return undefined;

    for (const clause of cls.heritageClauses) {
      if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
        for (const type of clause.types) {
          const symbol = getCachedTypeSymbol(state.file.typeChecker, type.expression);
          if (symbol) {
            for (const declaration of symbol.declarations) {
              if (ts.isClassDeclaration(declaration)) {
                return declaration;
              }
            }
          }
        }
      }
    }
    return undefined;
  }

  private formatValue(value: any): string {
    if (typeof value === 'string') return value; // Already quoted if needed
    if (typeof value === 'boolean') return value.toString();
    if (typeof value === 'number') return value.toString();
    if (value === 'invalid') return 'invalid';
    if (Array.isArray(value)) return `[${value.join(', ')}]`;
    return JSON.stringify(value); // Fallback
  }

  getStateAAs(state: TranspileState) {
    const stateVaues = [];
    const eventHandlerValues = [];

    for (const key in this.values) {
      const subValues = [];
      subValues.push('"');
      subValues.push(key);
      subValues.push('": ');
      subValues.push(...chunks(this.values[key]));
      subValues.push(', \n');
      if (eventHandlerKeys[key]) {
        eventHandlerValues.push(indentNode(this.callExpression, subValues));
      } else {
        stateVaues.push(indentNode(this.callExpression, subValues));
      }
    }

    //mix in values from expressions
    for (const expression in this.chainedCallExpressions) {
      const callExpression = this.chainedCallExpressions[expression];
      const args = callExpression.arguments[0];
      //key is the name of the function, the value is the chunks from the arg, or the value true if there were none
      //so it would be something like
      // onClick( () => { print("hello") } )
      // onClick: () => { print("hello") }
      // items([1,2,3])
      // items: [1,2,3]
      const name = (callExpression.callee as any).property.name;

      const subValues = [];
      subValues.push('"');
      subValues.push(name);
      subValues.push('": ');
      if (args) {
        subValues.push(...chunks(args));
      } else {
        subValues.push('true');
      }
      subValues.push(', \n');
      if (eventHandlerKeys[name]) {
        eventHandlerValues.push(indentNode(callExpression, subValues));
      } else {
        stateVaues.push(indentNode(callExpression, subValues));
      }
    }
    return [stateVaues, eventHandlerValues];
  }
}

export class StructGraph {
  structs: StructData[] = [];
  state: TranspileState;

  constructor(state: TranspileState) {
    this.state = state;
  }

  get currentStruct() {
    return this.structs[this.structs.length - 1];
  }

  addStruct(structClass: ts.ClassDeclaration, callExpression: CallExpression) {
    const struct = new StructData(structClass, callExpression, this.state);
    if (this.currentStruct) {
      this.currentStruct.children.push(struct);
    }
    callExpression['struct_isEntered'] = true;
    this.structs.push(struct);
  }

  removeStruct(): StructData | undefined {
    const struct = this.structs.pop();
    if (struct) {
      struct.mergeArgs();
    }
    return struct;
  }

  isEmpty() {
    return this.structs.length === 0;
  }
}

export function processStructOnEnter(node: CallExpression, state: TranspileState) {
  // Check if the node represents a struct function
  const structInfo = isStruct(node, state.file.typeChecker);

  if (structInfo) {
    const callType = structInfo.callType;
    if (callType === 'declaration') {
      console.debug(
        `Detected struct: ${structInfo.className}, isGroup: ${structInfo.isGroup}`
      );

      // Initialize struct graph if necessary
      if (!state['structGraph']) {
        state['structGraph'] = new StructGraph(state);
      }

      // Add struct to the graph if it's not already processed
      if (!node['struct_isEntered'] && !node['struct_isStructChain']) {
        state['structGraph'].addStruct(structInfo.classDeclaration!, node);
      }
    } else if (callType === 'reference') {
      // not sure if we need to do anything here
    } else if (callType === 'none') {
      // node['struct_isStructVariableCall'] = true;
    } else {
      throw new Error(`Unsupported struct type`);
    }
  }
}


export function isFunctionType(type: ts.Type): boolean {
  return (type.getCallSignatures().length > 0);
}

function getCalleeBindingName(path: NodePath<CallExpression>) {
  let callee = path.node.callee;

  // If it's a member expression (obj.method()), get the object
  if (isMemberExpression(callee)) {
    callee = callee.object;
  }

  // If it's an identifier, resolve the binding
  if (isIdentifier(callee)) {
    const binding = path.scope.getBinding(callee.name);
    return binding?.identifier.name || null;
  }

  return null;
}

export function getStructDataSourceNodeOnExitCallExpression(node: CallExpression, state: TranspileState, isOptional: boolean) {
  let isStruct = node['struct_isStruct'] || node['struct_isLastStructChain'];
  if (!isStruct) {
    if ((node.callee.type === 'MemberExpression' || node.callee.type === 'OptionalMemberExpression')
      && isIdentifier(node.callee.property)) {
      const func = getInvokedFunctionNode((node.callee.property as any).tsNode, state, true) as any;
      if (func?.['struct_isStructMethod']) {
        const structInfo = (func as any)?.parent?.babelNode?.['struct_info'];
        if (structInfo) {
          isStruct = true;
          node['struct_isStruct'] = true;
          node['struct_className'] = structInfo.className;
          node['struct_isGroup'] = structInfo.isGroup;
          node['struct_callType'] = 'reference';
          node['struct_info'] = {
            ...structInfo,
            callType: 'reference',
          }
        }
      }

      //we have to try and find the class declaration
      //THIS IS A GOOD PATERN FOR GETTING THE CLASS TYPE OF A CALL EXPRESSION
      const bindingName = getCalleeBindingName(state.nodePath as any);
      if (bindingName) {
        //get source of this variable in scope
        const binding = state.nodePath.scope.getBinding(bindingName);
        if (binding) {
          const typeNode = getCachedType(state.file.typeChecker, (binding.path.node as any).tsNode);

          const classDeclaration = typeNode?.getSymbol()?.declarations?.[0]?.babelNode;
          if (classDeclaration) {
            const structInfo = classDeclaration['struct_info'];
            if (structInfo) {
              isStruct = true;
              node['struct_isStruct'] = true;
              node['struct_className'] = structInfo.className;
              node['struct_isGroup'] = structInfo.isGroup;
              node['struct_callType'] = 'reference';
              node['struct_info'] = {
                ...structInfo,
                callType: 'reference',
              }
            }
          }
        }
      }
    }
  }
  // Get the clas declaration for this code

  //TODO - struct data pasing should probably be done after checking if this is a closure
  if (isStruct) {

    const structCallType = node['struct_callType'];
    if (structCallType === 'declaration') {
      //we are existing a struct function
      const structGraph = state['structGraph']!;
      const currentStruct = structGraph.removeStruct();
      // if (structGraph.isEmpty()) {
      if (node['struct_isLastStructChain']) {
        return currentStruct.getStructAAChunks(state);
      } else {
        //we are in a nested struct
        return createSourceNode(node, '');
      }
    } else if (structCallType === 'reference') {
      // return createSourceNode(node, '');
      const callee = node.callee;
      if (isMemberExpression(callee)) {
        const objectNode = callee.object;

        // Dynamically resolve the type of the object
        const typeChecker = state.file.typeChecker;
        const objectType = getCachedType(typeChecker, (objectNode as any).tsNode);

        // Use isStruct to check if the type is a struct
        if (objectType) {
          const propertyName = (callee.property as any).name;

          if (skipStructFuncs[propertyName]) {
            return undefined;
          }
          const stateName = eventHandlerKeys[propertyName] ? 'eventHandlers' : 'state';
          // Convert the method call into a field assignment
          const args = node.arguments;
          if (args.length === 1) {
            return createSourceNode(node, [
              chunks(objectNode),
              '.',
              stateName,
              '.',
              propertyName,
              ' = ',
              chunks(args[0]),
            ]);
          }
        }
      }
    } else if (structCallType === 'none') {
      // return createSourceNode(node, 'NOTHING-NONE');
      return createSourceNode(node, 'NOTHING-NONE');
    } else if (node['struct_isLastStructChain']) {
      //got to the end of the struct tchain
      return node['struct_structData'].getStructAAChunks(state);
    } else if (structCallType === 'chain') {
      //we are in a chain
    } else {
      throw new Error(`Unsupported struct variable call`);
    }
  }

  const structData = (node as any).struct_structData as StructData;


  if (structData) {
    //do nothing - we will pass this later
    //TODO - consider other variadic arguments in
    return createSourceNode(node, '');
  }

  return undefined;
}

export function _isStruct(node: CallExpression, typeChecker: ts.TypeChecker): {
  isStruct: boolean;
  classDeclaration?: ts.ClassDeclaration;
  isGroup?: boolean;
  className?: string
  callType?: 'declaration' | 'reference';
} {
  // Resolve the type of the call expression
  const callExpressionType = getCachedType(typeChecker, (node as any).tsNode);

  if (!callExpressionType) {
    return { isStruct: false };
  }

  // Get the symbol of the return type
  const returnTypeSymbol = callExpressionType.getSymbol();

  if (!returnTypeSymbol) {
    return { isStruct: false };
  }

  // Access the class or interface declaration from the symbol
  const declaration = returnTypeSymbol.valueDeclaration as ts.ClassDeclaration;
  if (!declaration) {
    return { isStruct: false };
  }

  // Check for cached detection
  const callType = isIdentifier(node.callee) === true ? 'declaration' : 'reference';
  // const callType = isIdentifier(node.callee) === true ? 'declaration' : 'none';
  if (declaration['struct_isStruct'] !== undefined) {
    node['struct_isStruct'] = declaration['struct_isStruct'];
    node['struct_callType'] = callType;
    node['struct_isGroup'] = declaration['struct_isGroup'];
    return {
      isStruct: declaration['struct_isStruct'],
      classDeclaration: declaration,
      isGroup: declaration['struct_isGroup'],
      className: declaration['struct_className'],
      callType: callType,
    };
  }

  // Check if it's a class declaration
  if (ts.isClassDeclaration(declaration)) {
    const decorators = (declaration as any)?.babelNode?.decorators || [];
    if (!(declaration as any).babelNode) {
      console.warn(`no babel node attached to declaration: '${declaration.name.getText()}' from call expression ${(node as any).tsNode.getText()}`);
    }

    // Check for `@hs_struct`
    const structDecorator = decorators.find(decorator => {
      if (isCallExpression(decorator.expression)) {
        const decoratorName = decorator.expression.callee;
        return isIdentifier(decoratorName) && decoratorName.name === 'hs_struct';
      }
      return undefined;
    });

    if (structDecorator) {
      node['struct_isStruct'] = true;
      declaration['struct_isStruct'] = true;
      declaration['struct_className'] = structDecorator.expression.arguments[0].value;
      declaration['struct_isGroup'] = structDecorator?.expression?.arguments?.[1]?.value === true;
      // declaration['isStructFunction'] = isMemberExpression(node.callee) && !isIdentifier(node.callee.object);
      const callType = isIdentifier(node.callee) === true ? 'declaration' : 'reference';
      // const callType = isIdentifier(node.callee) === true ? 'declaration' : 'none';
      declaration['struct_callType'] = callType;
      node['struct_callType'] = callType;
      node['struct_isGroup'] = declaration['struct_isGroup'];
      return {
        isStruct: true,
        classDeclaration: declaration,
        isGroup: declaration['struct_isGroup'],
        className: declaration['struct_className'],
        callType: callType,
      };
    }
  }

  // Cache and return as not a struct
  declaration['struct_isStruct'] = false;
  return { isStruct: false };
}

//NEW VERSION
export function isStruct(node: CallExpression, typeChecker: ts.TypeChecker): StructInfo {
  return node['struct_info'];
}

export function applyStructMetaData(node: CallExpression | OptionalCallExpression, state: TranspileState) {
  const typeChecker = state.file.typeChecker;
  // Resolve the type of the call expression
  const callExpressionType = getCachedType(typeChecker, (node as any).tsNode);

  if (!callExpressionType) {
    return;
  }

  // Get the symbol of the return type
  const returnTypeSymbol = callExpressionType.getSymbol();

  if (!returnTypeSymbol) {
    return;
  }

  // Access the class or interface declaration from the symbol
  const declaration = returnTypeSymbol.valueDeclaration as ts.ClassDeclaration;
  if (!declaration) {
    return;
  }

  const callType = isIdentifier(node.callee) === true ? 'declaration' : 'reference';

  // Check for cached detection
  if (declaration['struct_isStruct'] !== undefined) {
    if (declaration['struct_isStruct'] === true) {
      node['struct_isStruct'] = declaration['struct_isStruct'];
      node['struct_className'] = declaration['struct_className'];
      node['struct_isGroup'] = declaration['struct_isGroup'];
      node['struct_callType'] = callType;
      node['struct_info'] = {
        callType: callType,
        ...declaration['struct_info'],
      };
    }
    return;
  }

  // Need to work out if we point to a struct
  if (ts.isClassDeclaration(declaration)) {
    const decorators = (declaration as any)?.babelNode?.decorators || [];
    if (!(declaration as any).babelNode) {
      console.warn(`no babel node attached to declaration: '${declaration.name.getText()}' from call expression ${(node as any).tsNode.getText()}`);
    }

    // Check for `@hs_struct`
    const structDecorator = decorators.find(decorator => {
      if (isCallExpression(decorator.expression)) {
        const decoratorName = decorator.expression.callee;
        return isIdentifier(decoratorName) && decoratorName.name === 'hs_struct';
      }
    });

    if (structDecorator) {
      //this function is a struct call
      const structInfo: StructInfo = {
        isStruct: true,
        classDeclaration: declaration,
        isGroup: structDecorator?.expression?.arguments?.[1]?.value === true,
        className: structDecorator.expression.arguments[0].value,
      };

      node['struct_isStruct'] = true;
      node['struct_className'] = structInfo.className;
      node['struct_callType'] = callType;
      node['struct_isGroup'] = structInfo.isGroup;
      node['struct_info'] = {
        ...structInfo,
        callType: callType,
      };


      declaration['struct_info'] = structInfo;
      declaration['struct_isStruct'] = true;
      declaration['struct_className'] = structInfo.className;
      declaration['struct_callType'] = callType;
      declaration['struct_isGroup'] = structInfo.isGroup;


      // set a flag on all methods, so that we know they are part of a struct
      for (const member of declaration.members) {
        if (ts.isMethodDeclaration(member)) {
          const name = (member as any)?.babelNode?.key?.name;
          if (name) {
            if (!skipStructFuncs[name]) {
              member['struct_isStructMethod'] = true;
              member['struct_structInfo'] = declaration['structInfo'];
            }
          }
        }

      }
      return;
    }
    //end is class declaration
  }
  // Cache and return as not a struct
  declaration['struct_isStruct'] = false;
}


export function registerPotentialStructCall(node: CallExpression | OptionalCallExpression) {
  potentialStructCalls.push(node);
}

export function identifyPotentialStructCalls(transpileState: TranspileState) {
  for (const node of potentialStructCalls) {
    applyStructMetaData(node, transpileState);
  }

  //add struct flags to all classes that are structs
  for (const declaration of transpileState.classUtil.knownClasses.values()) {
    const decorators = declaration.decorators || [];
    // Check for `@hs_struct`
    const structDecorator = decorators.find(decorator => {
      if (isCallExpression(decorator.expression)) {
        const decoratorName = decorator.expression.callee;
        return isIdentifier(decoratorName) && decoratorName.name === 'hs_struct';
      }
      return undefined;
    });

    if (structDecorator) {
      declaration['struct_isStruct'] = true;
      declaration['struct_className'] = (structDecorator.expression as any).arguments[0].value;
      declaration['struct_isGroup'] = (structDecorator?.expression as any)?.arguments?.[1]?.value === true;
      declaration['struct_info'] = {
        struct_isStruct: declaration['struct_isStruct'],
        struct_className: declaration['struct_className'],
        struct_isGroup: declaration['struct_isGroup'],
      }
      for (const m of declaration.body.body) {

        const member = (m as any).tsNode;
        if (ts.isMethodDeclaration(member)) {
          const name = (member as any)?.babelNode?.key?.name;
          if (name) {
            if (!skipStructFuncs[name]) {
              member['struct_isStructMethod'] = true;
              member['struct_structInfo'] = declaration['structInfo'];
            }
          }
        }
      }
    }
  }

}