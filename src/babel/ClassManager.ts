import * as ts from 'typescript';
import { ClassDeclaration, ClassMethod, Identifier, InterfaceDeclaration, isCallExpression, isClassMethod, isClassProperty, isIdentifier, isStringLiteral, isTSMethodSignature, isTSPropertySignature, MemberExpression } from '@babel/types';
import { TranspileState } from './TranspileState.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { FieldInfo, FieldType, HsDiagnostic, IProgram } from '../interfaces.js';
import { isMemberExpression } from './BabelUtils.js';
import { HsFile } from '../HsFile.js';
import { getEnumValue } from './enumMap.js';

export interface ClosureReuseMethodInfo {
  className: string;
  methodName: string;
  isAnnotated: boolean;
  nextSlotIndex: number;
  usesSlots: boolean;
  usesArena: boolean;
}

const DETERMINISTIC_RELEASE_METHODS = ['release', 'onWillRelease', 'destroy', 'dispose'] as const;

function isReuseClosuresDecoratorExpr(expr: any): boolean {
  return (
    (isIdentifier(expr) && expr.name === 'reuseClosures') ||
    (isCallExpression(expr) && isIdentifier(expr.callee) && expr.callee.name === 'reuseClosures')
  );
}

function isTsReuseClosuresDecorator(decorator: ts.Decorator): boolean {
  const expr = decorator.expression;
  if (ts.isIdentifier(expr)) {
    return expr.text === 'reuseClosures';
  }
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
    return expr.expression.text === 'reuseClosures';
  }
  return false;
}

const typeMap: Record<string, FieldType> = {
  state: FieldType.State,
  layoutState: FieldType.LayoutState,
  inject: FieldType.Inject,
  observable: FieldType.Observable,
  injectObservable: FieldType.InjectObservable,
  observableField: FieldType.ObservableField,
  injectFlag: FieldType.InjectFlag,
  // Add other mappings as needed
};

const fieldTypesThatAreConsideredVagueWhenFoundOnInterfaces: Record<FieldType, boolean> = {
  [FieldType.State]: true,
  [FieldType.LayoutState]: true,
  [FieldType.InjectObservable]: true,
  [FieldType.ObservableField]: true,
  [FieldType.Observable]: true,
  [FieldType.LazyInject]: true,
  [FieldType.Getter]: false,
  [FieldType.Setter]: false,
  [FieldType.GetterSetter]: false,
  [FieldType.Inject]: false,
  [FieldType.InjectFlag]: false,
};

export function isStateBackedField(kind: FieldType | undefined): boolean {
  return !!kind && kind !== FieldType.LazyInject && fieldTypesThatAreConsideredVagueWhenFoundOnInterfaces[kind];
}

function isRuntimeReadableField(kind: FieldType | undefined): boolean {
  return kind === FieldType.Getter || kind === FieldType.GetterSetter || kind === FieldType.LazyInject || isStateBackedField(kind);
}

function readerCandidateCheck(target: ts.Type, checker: ts.TypeChecker) {
  const required: string[] = [];
  const tuples = new Map<string, ts.Type>();
  for (const property of target.getProperties()) {
    const member = property.valueDeclaration;
    if (!member || !(ts.isPropertySignature(member) || ts.isMethodSignature(member)) || !ts.isIdentifier(member.name)) continue;
    if (!(property.flags & ts.SymbolFlags.Optional)) required.push(property.name);
    if (ts.isPropertySignature(member) && member.type && ts.isTupleTypeNode(member.type)) {
      const type = checker.getTypeOfSymbol(property);
      if (checker.isTupleType(checker.getNonNullableType(type))) tuples.set(property.name, type);
    }
  }
  return (source: ts.Type) => {
    if (!source.isClass() || !target.isClassOrInterface()) return true;
    for (const name of required) {
      if (!checker.getPropertyOfType(source, name)) return false;
    }
    for (const [name, tuple] of tuples) {
      const field = checker.getPropertyOfType(source, name);
      if (!field) continue;
      const type = checker.getTypeOfSymbol(field);
      if (checker.isArrayType(type) && !checker.isTypeAssignableTo(type, tuple)) return false;
    }
    return true;
  };
}

function isTsInjectDecoratorEager(decorator: ts.Decorator): boolean {
  const expr = decorator.expression;
  if (!ts.isCallExpression(expr) || expr.arguments.length === 0) {
    return false;
  }
  const optionsArg = ts.isObjectLiteralExpression(expr.arguments[0])
    ? expr.arguments[0]
    : expr.arguments[1];
  if (!optionsArg || !ts.isObjectLiteralExpression(optionsArg)) {
    return false;
  }
  let eager = false;
  for (const prop of optionsArg.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const propName = ts.isIdentifier(prop.name)
      ? prop.name.text
      : ts.isStringLiteral(prop.name)
        ? prop.name.text
        : undefined;
    if (propName === 'eager') {
      eager = prop.initializer.kind === ts.SyntaxKind.TrueKeyword;
    }
  }
  return eager;
}

export class ClassManager {


  knownClasses: Map<string, ClassDeclaration> = new Map();
  classDeclarations: any;
  interfaceToClasses: Map<string, Set<string>> = new Map(); //Maps each interface to the classes that implement it, used for determining isVague
  private fieldInfos = new Map<string, Map<string, FieldInfo>>();
  private interfaceFieldInfos = new Map<string, Map<string, FieldInfo>>();

  readonly interfaceReaderNames = new Set<string>();
  readonly structuralReads = new Set<string>();

  cachedClasses: Set<string> = new Set();
  knownInterfaces: Map<string, InterfaceDeclaration> = new Map();
  program: IProgram;

  constructor(program: IProgram) {
    this.program = program;
  }

  getFunctionInParentChain(className: string, functionName: string, accessorKind?: 'get' | 'set'): [ClassMethod | undefined, number] {
    const hierarchy = this.getClassHierarchy(className).reverse(); // Get full hierarchy
    let lastImplementingIndex: number = -1;
    let lastClassMethod: ClassMethod | undefined;

    // Traverse hierarchy from current class (index 0) to root
    for (let i = 0; i < hierarchy.length - 1; i++) {
      const currentClassName = hierarchy[i];
      const currentClass = this.knownClasses.get(currentClassName);

      if (!currentClass) continue; // Shouldn’t happen due to hierarchy construction, but safety check

      // Look for the method in this class
      const method = functionName === 'constructor'
        ? currentClass.body.body.find(member => member.type === 'ClassMethod' && member.kind === 'constructor')
        : currentClass.body.body.find(member => member.type === 'ClassMethod' && (member.key as Identifier).name === functionName && (!accessorKind || member.kind === accessorKind));

      if (method) {
        // Found the method; return it with the index of the last implementing class
        // If this is the current class (i = 0), no super reference needed, so index is 0
        // Otherwise, use the previous class’s index (i - 1)
        lastImplementingIndex = i;
        lastClassMethod = method as ClassMethod;
      }
    }

    // No implementation found in the hierarchy
    return [lastClassMethod, lastImplementingIndex];
  }

  addClass(className: string, declaration: ClassDeclaration | undefined) {
    if (!(declaration as any).tsNode) {
      // console.warn(`Class ${className} does not have a tsNode. Attempting to restore it from a member`);
      const classMember = (declaration.body.body as any).find((member: any) => member.tsNode);
      if (classMember) {
        //This might habe beena misguided export name declaration
        //TODO - check if we need to fix that too
        (declaration as any).tsNode = classMember.tsNode?.parent;
        (declaration as any).tsNode.babelNode = declaration;
      }
    }

    this.knownClasses.set(className, declaration);
    if (declaration) {
      this.mapInterfaces(className, declaration);
    }
  }

  addInterface(declaration: InterfaceDeclaration) {
    this.knownInterfaces.set(declaration.id.name, declaration);
  }


  private cacheFieldInfos(className: string, declaration: ClassDeclaration) {
    const tsNode = (declaration as any).tsNode as ts.ClassDeclaration;
    if (!tsNode || this.cachedClasses.has(className)) {
      this.mergeParentFields(className);
      return;
    }

    const fieldMap = this.fieldInfos.get(className) || new Map<string, FieldInfo>();
    this.fieldInfos.set(className, fieldMap);

    let hasVagueAnnotation = false;
    for (const node of tsNode.members || []) {
      let fieldName: string;
      let annotations: { annotationName: string; annotation: ts.Decorator }[] = [];
      let fieldType: FieldType | undefined;

      // Handle Property Declarations
      if (ts.isPropertyDeclaration(node)) {
        fieldName = (node.name as ts.Identifier).text;
        const decorators = ts.getDecorators(node);
        if (decorators?.length) {
          annotations = decorators.map(d => {
            let annotationName: string;

            // Handle both simple decorator (@identifier) and call expression (@identifier())
            if (ts.isCallExpression(d.expression)) {
              // For @observable() - get the identifier before the parentheses
              annotationName = ts.isIdentifier(d.expression.expression)
                ? d.expression.expression.text
                : d.expression.expression.getText(); // Fallback for complex expressions
            } else if (ts.isIdentifier(d.expression)) {
              // For @observable
              annotationName = d.expression.text;
            } else {
              // Fallback for other cases
              annotationName = d.expression.getText();
            }

            return {
              annotationName,
              annotation: d,
            };
          });
          const isStatic = Boolean(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static);
          fieldType = this.determineFieldType(annotations, isStatic);
          // If this is an @observableField, enforce owning class has @observable annotation on class or parent classes

        }
      }
      // Handle Getters and Setters
      else if (ts.isGetAccessor(node) || ts.isSetAccessor(node)) {
        fieldName = (node.name as ts.Identifier).text;
        const decorators = ts.getDecorators(node);
        if (decorators?.length) {
          annotations = decorators.map(d => ({
            annotationName: (d.expression as ts.Identifier).text,
            annotation: d,
          }));
          fieldType = this.determineFieldType(annotations);
        }

        // Determine Getter, Setter, or GetterSetter
        if (ts.isGetAccessor(node)) {
          fieldType = fieldType || FieldType.Getter; // Default to Getter if no annotation overrides
        } else if (ts.isSetAccessor(node)) {
          fieldType = fieldType || FieldType.Setter; // Default to Setter if no annotation overrides
        }

        const existingEntry = fieldMap.get(fieldName);
        if (existingEntry) {
          // If the field already exists, upgrade to GetterSetter if necessary
          if (existingEntry.fieldType === FieldType.Getter || fieldType === FieldType.Setter) {
            fieldType = FieldType.GetterSetter; // Upgrade to GetterSetter if both exist
          }
        }
      } else {
        continue; // Skip non-relevant members
      }

      if (fieldName) {
        fieldMap.set(fieldName, {
          fieldName,
          declaration: node as any,
          annotations,
          fieldType,
        });
      }
    }

    // Handle inheritance
    const parentClassName = tsNode.heritageClauses
      ?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)
      ?.types[0]?.expression?.getText();
    if (parentClassName && this.knownClasses.has(parentClassName)) {
      this.cacheFieldInfos(parentClassName, this.knownClasses.get(parentClassName)!);
      this.mergeParentFields(className);
    }

    for (const info of fieldMap.values()) {
      if (info.fieldType && fieldTypesThatAreConsideredVagueWhenFoundOnInterfaces[info.fieldType]) {
        hasVagueAnnotation = true;
        break;
      }
    }

    this.cachedClasses.add(className);
    this.knownClasses.get(className)!['__hasVagueFields'] = hasVagueAnnotation; // Store if this class has vague fields
    if (tsNode) {
      tsNode['__hasVagueFields'] = hasVagueAnnotation;
      if ((tsNode as any).symbol) {
        (tsNode as any).symbol['__hasVagueFields'] = hasVagueAnnotation;
      }
    } else {
      const node = (this.knownClasses.get(className) as any)?.id?.tsNode?.parent?.localSymbol?.declarations?.[0];
      if (node) {
        node['__hasVagueFields'] = hasVagueAnnotation;
        if ((node as any).symbol) {
          (node as any).symbol['__hasVagueFields'] = hasVagueAnnotation;
        }
      } else {
        console.warn(`Class "${className}" does not have a tsNode and no member with tsNode found. This might cause issues.`);
      }
    }
  }

  private isClassOrParentsObservable(tsNode: ts.ClassDeclaration | undefined): boolean {
    if (!tsNode) return false;
    // Check class decorators for @observable
    const classDecorators = ts.getDecorators(tsNode) || [];
    const hasObservableDecorator = classDecorators.some(d => {
      const expr = d.expression as ts.LeftHandSideExpression;
      if (ts.isCallExpression(expr)) {
        return ts.isIdentifier(expr.expression) && expr.expression.text === 'observable';
      }
      return ts.isIdentifier(expr) && expr.text === 'observable';
    });

    if (hasObservableDecorator) return true;

    // Recurse into parent class if any
    const parentClassName = tsNode.heritageClauses
      ?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)
      ?.types[0]?.expression?.getText();
    if (parentClassName && this.knownClasses.has(parentClassName)) {
      const parentDecl = this.knownClasses.get(parentClassName) as any;
      const parentTsNode = parentDecl?.tsNode as ts.ClassDeclaration | undefined;
      return this.isClassOrParentsObservable(parentTsNode);
    }
    return false;
  }

  private mergeParentFields(className: string) {
    // Retrieve the TypeScript AST node for the class
    const tsNode = (this.knownClasses.get(className) as any).tsNode as ts.ClassDeclaration;
    if (!tsNode) return;

    // Get the field map for the current class (maps field names to FieldInfo objects)
    const fieldMap = this.fieldInfos.get(className)!;

    // Find the parent class name from the "extends" clause
    const parentClassName = tsNode.heritageClauses
      ?.find(clause => clause.token === ts.SyntaxKind.ExtendsKeyword)
      ?.types[0]?.expression?.getText();

    // If the親 class exists and is cached, merge its fields
    if (parentClassName && this.cachedClasses.has(parentClassName)) {
      const parentFieldMap = this.fieldInfos.get(parentClassName);
      if (parentFieldMap) {
        // Iterate over the parent's fields (fieldName -> FieldInfo)
        for (const [fieldName, parentFieldInfo] of parentFieldMap) {
          // Only add the field if it doesn't already exist in the child class
          if (!fieldMap.has(fieldName)) {
            // Copy the FieldInfo object to the child class's field map
            fieldMap.set(fieldName, { ...parentFieldInfo });
          }
        }
      }
    }
  }

  private determineFieldType(
    annotations: { annotationName: string; annotation: ts.Decorator }[],
    isStatic = false
  ): FieldType | undefined {
    const lazyInject = this.program?.config?.transpileOptions?.lazyInject === true;
    for (const { annotationName, annotation } of annotations) {
      if (annotationName === 'inject') {
        if (lazyInject && !isStatic && !isTsInjectDecoratorEager(annotation)) {
          return FieldType.LazyInject;
        }
        return FieldType.Inject;
      }
      if (annotationName in typeMap) {
        return typeMap[annotationName];
      }
    }
    return undefined; // No specific type-defining annotation
  }

  // Get all annotated field infos for a given field name in a class
  getFieldInfos(className: string): Map<string, FieldInfo> {
    return this.fieldInfos.get(className);
  }

  // Get a specific annotated field info by annotation name
  getFieldInfoWithAnnotationType(className: string, fieldName: string, annotationName: string): FieldInfo | undefined {
    const fieldMap = this.fieldInfos.get(className);
    const fieldInfo = fieldMap?.get(fieldName);
    if (fieldInfo && fieldInfo.annotations.some(a => a.annotationName === annotationName)) {
      return fieldInfo;
    }
    return undefined;
  }

  public getFieldInfo(className: string, fieldName: string): FieldInfo | undefined {
    return this.fieldInfos.get(className)?.get(fieldName);
  }

  private mapInterfaces(className: string, declaration: ClassDeclaration) {
    const tsNode = (declaration as any).tsNode as ts.ClassDeclaration;
    if (!tsNode || !tsNode.heritageClauses) return;

    for (const heritageClause of tsNode.heritageClauses) {
      if (heritageClause.token === ts.SyntaxKind.ImplementsKeyword) {
        for (const type of heritageClause.types) {
          const interfaceName = type.expression.getText();
          if (!this.interfaceToClasses.has(interfaceName)) {
            this.interfaceToClasses.set(interfaceName, new Set());
          }
          this.interfaceToClasses.get(interfaceName)!.add(className);
        }
      }
    }
  }

  getImplementingClasses(interfaceName: string): string[] {
    return Array.from(this.interfaceToClasses.get(interfaceName) || []);
  }

  // Find the "most extended" class implementing an interface (deepest in inheritance chain)
  getMostExtendedClass(interfaceName: string): string | undefined {
    const classes = this.getImplementingClasses(interfaceName);
    if (!classes.length) return undefined;

    let deepestClass = classes[0];
    let maxDepth = this.getParentClassIndex(deepestClass);

    for (const className of classes.slice(1)) {
      const depth = this.getParentClassIndex(className);
      if (depth > maxDepth) {
        deepestClass = className;
        maxDepth = depth;
      }
    }
    return deepestClass;
  }

  getParentClass(className: string): ClassDeclaration | undefined {
    const currentClass = this.knownClasses.get(className);
    if (!currentClass) {
      return undefined;
    }
    const superClassName = currentClass.superClass ? (currentClass.superClass as Identifier).name : undefined;
    return superClassName ? this.knownClasses.get(superClassName) : undefined;
  }

  getParentClassIndex(className: string): number {
    let parentClass = this.getParentClass(className);
    let index = -1;
    while (parentClass) {
      const superClassName = parentClass.superClass ? (parentClass.superClass as Identifier).name : undefined;
      parentClass = superClassName ? this.knownClasses.get(superClassName) : undefined;
      index++;
    }
    return index === -1 ? 0 : index;
  }

  hasClassMethod(typeName: string, methodName: string, checkParents: boolean = false): boolean {
    const hierarchy = checkParents ? this.getClassHierarchy(typeName) : [typeName];

    for (const className of hierarchy) {
      const classDeclaration = this.knownClasses.get(className);
      if (!classDeclaration) continue;

      const method = classDeclaration.body.body.find(
        (member: any) =>
          member.type === 'ClassMethod' && (member.key as Identifier).name === methodName
      );
      if (method) return true;
    }

    return false;
  }

  hasSuperClassMethodWithNotificationAnnotation(
    className: string,
    methodName: string,
    notificationName: string
  ): boolean {
    let parentClass = this.getParentClass(className);
    while (parentClass) {
      if ((parentClass as any).__notificationHandlers?.[`${methodName}.${notificationName}`]) {
        return true;
      }
      const superClassName = parentClass.superClass ? (parentClass.superClass as Identifier).name : undefined;
      parentClass = superClassName ? this.knownClasses.get(superClassName) : undefined;
    }

    return false;
  }

  hasInterfaceMethod(interfaceName: string, methodName: string, checkParents: boolean = false): boolean {
    const visited = new Set<string>();
    const queue: string[] = [interfaceName];

    while (queue.length) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);

      const interfaceNode = this.knownInterfaces.get(current);
      if (!interfaceNode) continue;

      for (const member of (interfaceNode.body as any).body) {
        if (
          (member.type === 'TSMethodSignature' || member.type === 'ClassMethod') &&
          (member.key as Identifier).name === methodName
        ) {
          return true;
        }
      }

      if (checkParents) {
        const tsInterfaceNode = (interfaceNode as any).tsNode as ts.InterfaceDeclaration;
        const extendsClauses = tsInterfaceNode?.heritageClauses?.filter(
          clause => clause.token === ts.SyntaxKind.ExtendsKeyword
        );
        for (const clause of extendsClauses || []) {
          for (const type of clause.types) {
            const parentName = type.expression.getText();
            queue.push(parentName);
          }
        }
      }
    }

    return false;
  }


  hasSuperclassConstructor(className: string): boolean {
    let parentClass = this.getParentClass(className);
    while (parentClass) {
      const constructorMethod = parentClass.body.body.find(member => member.type === 'ClassMethod' && member.kind === 'constructor');
      if (constructorMethod) {
        return true;
      }
      const superClassName = parentClass.superClass ? (parentClass.superClass as Identifier).name : undefined;
      parentClass = superClassName ? this.knownClasses.get(superClassName) : undefined;
    }
    return false;
  }

  validateClass(node: ClassDeclaration, state: TranspileState) {
    if (node.decorators?.some((decorator) => isReuseClosuresDecoratorExpr(decorator.expression))) {
      (node as any).__reuseClosuresClassDecorator = { file: state.file };
    }

    // TODO check all class members to see if there are any duplicate names;
    // Map memberKey -> { member, memberName, loc } to track first occurrence
    const classMemberMap = new Map<string, { member: any; memberName: string; loc: any }>();
    for (const member of node.body.body) {
      if (isClassMethod(member)) {
        let memberKey = (member.key as any)?.name?.toLowerCase();
        // Handle getter/setter first, then add static suffix if needed
        // This ensures static getters and setters get properly prefixed
        if (member.kind === 'get') {
          memberKey = `get_${memberKey}`;
        } else if (member.kind === 'set') {
          memberKey = `set_${memberKey}`;
        }
        if (member.static) {
          memberKey += '_static';
        }

        // Extract member name for error message - handle identifier, string literal, and computed keys
        let memberName: string;
        if (isIdentifier(member.key)) {
          memberName = member.key.name;
        } else if (isStringLiteral(member.key)) {
          memberName = member.key.value;
        } else {
          memberName = (member.key as any)?.name || (member.key as any)?.value || `[computed: ${String(member.key.type || 'unknown')}]`;
        }
        // Prefer member.key.loc (points to the member name) over member.loc (might span entire method body)
        const memberLoc = (member.key as any)?.loc || (member as any)?.loc;

        if (classMemberMap.has(memberKey)) {
          // Collision detected - report using the FIRST occurrence's name and location (more accurate)
          const firstOccurrence = classMemberMap.get(memberKey)!;
          const diagnosticLoc = firstOccurrence.loc || memberLoc;
          addTranspileDiagnostic(
            DiagnosticMessages.caseInsensitiveClassCollision(firstOccurrence.memberName, diagnosticLoc),
            state,
          );
          return false;
        }
        classMemberMap.set(memberKey, { member, memberName, loc: memberLoc });
        this.processMethodAnnotations(member, node, state);
      } else if (isClassProperty(member)) {
        const memberKey = (member.key as any)?.name?.toLowerCase() + (member.static ? '_static' : '');

        // Extract member name for error message - handle identifier, string literal, and computed keys
        let memberName: string;
        if (isIdentifier(member.key)) {
          memberName = member.key.name;
        } else if (isStringLiteral(member.key)) {
          memberName = member.key.value;
        } else {
          memberName = (member.key as any)?.name || (member.key as any)?.value || `[computed: ${String(member.key.type || 'unknown')}]`;
        }
        // Prefer member.key.loc (points to the member name) over member.loc (might span entire method body)
        const memberLoc = (member.key as any)?.loc || (member as any)?.loc;

        if (classMemberMap.has(memberKey)) {
          // Collision detected - report using the FIRST occurrence's name and location (more accurate)
          const firstOccurrence = classMemberMap.get(memberKey)!;
          const diagnosticLoc = firstOccurrence.loc || memberLoc;
          addTranspileDiagnostic(
            DiagnosticMessages.caseInsensitiveClassCollision(firstOccurrence.memberName, diagnosticLoc),
            state,
          );
          return false;
        }
        classMemberMap.set(memberKey, { member, memberName, loc: memberLoc });
        if (member.decorators?.some((decorator) => isReuseClosuresDecoratorExpr(decorator.expression))) {
          const classNodeAny = node as any;
          if (!classNodeAny.__reuseClosuresInvalidProperties) {
            classNodeAny.__reuseClosuresInvalidProperties = [];
          }
          classNodeAny.__reuseClosuresInvalidProperties.push({
            member,
            memberName,
            file: state.file,
          });
        }
      }
    }
    return true;
  }

  validateAndFinishProcessingClassesAndInterfaces(state: TranspileState, cachedReads?: ReadonlySet<string>) {
    for (const [className, classNode] of this.knownClasses.entries()) {
      this.verifyInterfaceMatch(classNode, state);
      this.cacheFieldInfos(className, classNode);
    }

    this.validateAndPrepareClosureReuse(state);

    if (!this.knownInterfaces.size) return;
    const checker = state.file.typeChecker;
    const readerTypes = cachedReads ? undefined : this.getReaderTypes(checker);
    for (const [interfaceName, interfaceNode] of this.knownInterfaces.entries()) {
      this.cacheInterfaceFieldInfos(interfaceName, interfaceNode, readerTypes, checker, cachedReads);
    }
  }

  private getReaderTypes(checker: ts.TypeChecker) {
    const readerTypes = new Map<string, ts.Type[]>();
    for (const [name, fields] of this.fieldInfos) {
      const declaration = this.knownClasses.get(name)?.['tsNode'] as ts.ClassDeclaration;
      if (!declaration?.name) continue;
      const type = checker.getTypeAtLocation(declaration.name);
      for (const [key, info] of fields) {
        if (!isRuntimeReadableField(info.fieldType)) continue;
        if (ts.getCombinedModifierFlags(info.declaration) & ts.ModifierFlags.Static) continue;
        if (!readerTypes.has(key)) readerTypes.set(key, []);
        readerTypes.get(key)!.push(type);
      }
    }
    return readerTypes;
  }

  private isErrorTsType(type: ts.Type | undefined): boolean {
    if (!type) return true;
    return Boolean(type.flags & ts.TypeFlags.Any) && (type as { intrinsicName?: string }).intrinsicName === 'error';
  }

  private addClassDiagnostic(diagnostic: HsDiagnostic, state: TranspileState, targetNode: ts.Node) {
    const sourcePath = targetNode.getSourceFile().fileName;
    const owningFile =
      state.program?.getFile(sourcePath, true) ?? this.program?.getFile(sourcePath, true) ?? state.file;
    const prevFile = state.file;
    const prevNodePath = state.nodePath;
    state.file = owningFile;
    state.nodePath = undefined;
    try {
      addTranspileDiagnostic(diagnostic, state, false, targetNode, this.program);
    } finally {
      state.file = prevFile;
      state.nodePath = prevNodePath;
    }
  }

  private collectMembersFromTypeElements(
    members: ts.NodeArray<ts.TypeElement>,
    expectedProperties: Set<string>,
    expectedGetterSetters: Set<string>
  ) {
    for (const member of members) {
      const propName =
        member.name && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
          ? member.name.text
          : undefined;
      if (!propName) continue;

      if (ts.isPropertySignature(member)) {
        expectedProperties.add(propName);
      } else if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
        expectedGetterSetters.add(propName);
      }
    }
  }

  private collectExpectedImplementedMembers(
    type: ts.ExpressionWithTypeArguments,
    checker: ts.TypeChecker | undefined,
    fallbackInterfaceNode: ts.Node | undefined
  ): { expectedProperties: Set<string>; expectedGetterSetters: Set<string> } {
    const expectedProperties = new Set<string>();
    const expectedGetterSetters = new Set<string>();

    if (checker) {
      const symbol = checker.getSymbolAtLocation(type.expression);
      const resolvedSymbol =
        symbol && (symbol.flags & ts.SymbolFlags.Alias)
          ? checker.getAliasedSymbol(symbol)
          : symbol;

      for (const decl of resolvedSymbol?.declarations ?? []) {
        if (ts.isInterfaceDeclaration(decl)) {
          this.collectMembersFromTypeElements(decl.members, expectedProperties, expectedGetterSetters);
        } else if (ts.isTypeAliasDeclaration(decl) && ts.isTypeLiteralNode(decl.type)) {
          this.collectMembersFromTypeElements(decl.type.members, expectedProperties, expectedGetterSetters);
        }
      }
      return { expectedProperties, expectedGetterSetters };
    }

    for (const member of (fallbackInterfaceNode as any)?.members ?? []) {
      const babelMember = member.babelNode;
      if (babelMember && isTSPropertySignature(babelMember)) {
        const propName = (babelMember.key as any).name;
        expectedProperties.add(propName);
      }
      if (
        babelMember &&
        isTSMethodSignature(babelMember) &&
        ((babelMember as any).kind === 'get' || (babelMember as any).kind === 'set')
      ) {
        const propName = (babelMember.key as any).name;
        expectedGetterSetters.add(propName);
      }
    }

    return { expectedProperties, expectedGetterSetters };
  }

  private verifyInterfaceMatch(node: ClassDeclaration, state: TranspileState) {
    const tsNode = (node as any).tsNode as ts.ClassDeclaration;
    if (!tsNode || !tsNode.heritageClauses) return true; // No interfaces to check ✅

    const sourceFile = tsNode.getSourceFile();
    const owningFile =
      state.program?.getFile(sourceFile.fileName, true) ?? this.program?.getFile(sourceFile.fileName, true) ?? state.file;
    const checker = owningFile?.typeChecker ?? state.file?.typeChecker;
    let isValid = true;

    for (const heritageClause of tsNode.heritageClauses) {
      if (heritageClause.token !== ts.SyntaxKind.ImplementsKeyword) continue;

      for (const type of heritageClause.types) {
        const interfaceName = type.expression.getText(sourceFile); // Get implemented type name
        const checkedType = checker?.getTypeAtLocation(type);
        const resolvedType = checkedType && !this.isErrorTsType(checkedType) ? checkedType : undefined;
        const interfaceNode = checker ? undefined : state.tsInfo.interfaces[interfaceName];

        if (!resolvedType && !interfaceNode) {
          if (interfaceName === 'CancellationToken') {
            //TODO provide configuation to ignore missing interfaces
            continue;
          }

          this.addClassDiagnostic(
            DiagnosticMessages.interfaceNotFound(interfaceName),
            state,
            type.expression
          );
          isValid = false;
          continue;
        }

        const { expectedProperties, expectedGetterSetters } = this.collectExpectedImplementedMembers(
          type,
          checker,
          interfaceNode
        );

        // Compare class members against implemented type expectations
        for (const member of node.body.body) {
          const memberName = ((member as any).key as any)?.name;
          if (isClassMethod(member)) {
            // Plain interface reads can dispatch getters. Writes still need a declared setter.
            if (member.kind === 'set' && expectedProperties.has(memberName)) {
              this.addClassDiagnostic(
                DiagnosticMessages.getterSetterMismatch(),
                state,
                member['tsNode'] ?? tsNode
              );
              isValid = false;
              break;
            }
          } else if (expectedGetterSetters.has(memberName)) {
            this.addClassDiagnostic(
              DiagnosticMessages.getterSetterMismatch(),
              state,
              member['tsNode'] ?? tsNode
            );
            isValid = false;
            break;
          }
        }
      }
    }

    return isValid;
  }

  getClassDepth(className: string): number {
    let depth = 0;
    let currentClass = this.knownClasses.get(className);
    while (currentClass && currentClass.superClass) {
      depth++;
      const superClassName = (currentClass.superClass as Identifier).name;
      currentClass = this.knownClasses.get(superClassName);
    }
    return depth;
  }

  /**
   * Builds an array of class names in the inheritance hierarchy, from the current class to the root.
   * @param className - The starting class name.
   * @returns Array of class names, ordered from current class to root.
   */
  private getClassHierarchy(className: string): string[] {
    const hierarchy: string[] = [];
    let currentClass = this.knownClasses.get(className);

    while (currentClass) {
      hierarchy.push(currentClass.id.name); // Add current class to hierarchy
      const parentClassName = currentClass.superClass
        ? (currentClass.superClass as Identifier).name
        : undefined;
      if (!parentClassName) break; // No more parents
      currentClass = this.knownClasses.get(parentClassName);
      if (!currentClass) {
        if (parentClassName === 'Error') {
          hierarchy.push('Error');
          break;
        }
        console.warn(`Parent class ${parentClassName} not found in knownClasses`);
        break;
      }
    }

    return hierarchy; // E.g., ['Jaguar', 'Cheetah', 'Cat', 'Mammal']
  }


  private cacheInterfaceFieldInfos(interfaceName: string, declaration: InterfaceDeclaration,
    readerTypes: Map<string, ts.Type[]>, checker: ts.TypeChecker, cachedReads?: ReadonlySet<string>) {
    const fieldMap = new Map<string, FieldInfo>();

    const implementingClasses = this.interfaceToClasses.get(interfaceName);
    let hasVagueFields = false;
    const evaluatedFields = new Set<string>();

    for (const member of ((declaration?.body as any)?.body as any) || []) {
      if (
        member.type === 'TSMethodSignature' && (member.kind === 'get' || member.kind === 'set')
      ) {
        const fieldName = member.key.name;
        const fieldType = member.kind === 'get' ? FieldType.Getter : member.kind === 'set' ? FieldType.Setter : undefined;

        if (fieldType) {
          if (fieldMap.has(fieldName)) {
            const existingEntry = fieldMap.get(fieldName);
            if (existingEntry) {
              existingEntry.fieldType = FieldType.GetterSetter; // Upgrade to GetterSetter if both exist
            }
          } else {
            // Do not set isVague or fieldType for method signatures
            fieldMap.set(fieldName, {
              fieldName,
              declaration: member as any,
              annotations: [],
              fieldType,
              // isVague not set for method signatures
            });
          }
        }
      }
    }

    // Process TypeScript interface members for property signatures
    const tsNode = (declaration as any).tsNode as ts.InterfaceDeclaration;
    if (tsNode) {
      let interfaceType: ts.Type;
      let isCandidate: (source: ts.Type) => boolean;
      const readerAssignability = new Map<ts.Type, boolean>();
      const isAssignableReader = (type: ts.Type) => {
        const cached = readerAssignability.get(type);
        if (cached !== undefined) return cached;
        interfaceType ??= checker.getTypeAtLocation(tsNode.name);
        isCandidate ??= readerCandidateCheck(interfaceType, checker);
        const assignable = isCandidate(type) && checker.isTypeAssignableTo(type, interfaceType);
        readerAssignability.set(type, assignable);
        return assignable;
      };
      const allMembers: ts.TypeElement[] = [...tsNode.members];
      const visitedParents = new Set<string>([interfaceName]);
      const collectParentMembers = (currentTsNode: ts.InterfaceDeclaration) => {
        const heritage = currentTsNode?.heritageClauses?.filter(c => c.token === ts.SyntaxKind.ExtendsKeyword) || [];
        for (const clause of heritage) {
          for (const t of clause.types) {
            const parentName = t.expression.getText();
            if (visitedParents.has(parentName)) continue;
            visitedParents.add(parentName);
            const parentDecl = this.knownInterfaces.get(parentName);
            const parentTsNode = (parentDecl as any)?.tsNode as ts.InterfaceDeclaration | undefined;
            if (parentTsNode) {
              allMembers.push(...parentTsNode.members);
              collectParentMembers(parentTsNode);
            }
          }
        }
      };
      collectParentMembers(tsNode);

      for (const member of allMembers) {
        if (ts.isPropertySignature(member)) {
          if (ts.isComputedPropertyName(member.name)) {
            addTranspileDiagnostic(DiagnosticMessages.interfaceFieldNameIsNotAllowed(),
              undefined, true, member, this.program);
            continue; // skip adding to fieldMap
          }

          if (ts.isIdentifier(member.name)) {
            const fieldName = member.name.text;
            evaluatedFields.add(fieldName);
            const readKey = `${interfaceName}.${fieldName}`;
            let isVague = false;
            let vagueClassName = '';
            let vagueFieldType: FieldType | undefined = undefined;

            if (implementingClasses) {
              // Check if this field is implemented in any of the implementing classes
              for (const className of implementingClasses) {
                const classFieldInfo = this.getFieldInfo(className, fieldName);
                if (
                  classFieldInfo &&
                  classFieldInfo.fieldType &&
                  fieldTypesThatAreConsideredVagueWhenFoundOnInterfaces[classFieldInfo.fieldType]
                ) {
                  isVague = true;
                  vagueClassName = className;
                  vagueFieldType = classFieldInfo.fieldType;
                  break;
                }
              }
            }

            if (isVague) {
              fieldMap.set(fieldName, {
                fieldName,
                declaration: member as any,
                annotations: [],
                fieldType: vagueFieldType, // Set to whatever came back from getFieldInfo
                isVague,
                vagueClassName
              });
              hasVagueFields = true; // Mark that we have at least one vague field
            } else if (cachedReads ? cachedReads.has(readKey) : readerTypes.get(fieldName)?.some(isAssignableReader)) {
              // A structural implementation can supply a getter or a decorated field.
              this.structuralReads.add(readKey);
              this.interfaceReaderNames.add(fieldName);
              fieldMap.set(fieldName, {
                fieldName, declaration: member as FieldInfo['declaration'], annotations: [],
                fieldType: undefined, structuralRead: true,
              });
            } else {
              // Not vague, just add as a plain property (no fieldType, no isVague)
              //so no field info
            }
          }
        }
      }
    }

    // Merge extended interfaces
    const heritage = tsNode?.heritageClauses?.filter(c => c.token === ts.SyntaxKind.ExtendsKeyword) || [];
    for (const clause of heritage) {
      for (const t of clause.types) {
        const parentName = t.expression.getText();
        const parentMap = this.interfaceFieldInfos.get(parentName);
        if (parentMap) {
          for (const [key, value] of parentMap) {
            if (!fieldMap.has(key) && !evaluatedFields.has(key)) {
              fieldMap.set(key, { ...value });
            }
          }
        }
      }
    }


    this.knownInterfaces.get(interfaceName)!['__hasVagueFields'] = hasVagueFields; // Store if this interface has vague fields
    if (tsNode) {
      tsNode['__hasVagueFields'] = hasVagueFields;
      if ((tsNode as any).symbol) {
        (tsNode as any).symbol['__hasVagueFields'] = hasVagueFields;
      }
    } else {
      //try to restore it from a member;
      const node = (this.knownInterfaces.get(interfaceName) as any)?.id?.tsNode?.parent?.localSymbol?.declarations?.[0];
      if (node) {
        if ((node as any).symbol) {
          node['__hasVagueFields'] = hasVagueFields;
          (node as any).symbol['__hasVagueFields'] = hasVagueFields;
        }
      } else {
        console.warn(`Interface "${interfaceName}" does not have a tsNode and it could not be ascertained. This might cause issues when using vague fields.`);

      }
    }
    this.interfaceFieldInfos.set(interfaceName, fieldMap);
  }

  getInterfaceFieldInfos(interfaceName: string): Map<string, FieldInfo> {
    return this.interfaceFieldInfos.get(interfaceName) ?? new Map();
  }

  public getInterfaceFieldInfo(interfaceName: string, fieldName: string): FieldInfo | undefined {
    return this.interfaceFieldInfos.get(interfaceName)?.get(fieldName);
  }

  private processMethodAnnotations(member: ClassMethod, classNode: ClassDeclaration, state: TranspileState) {
    if (!member.decorators) return;

    for (const decorator of member.decorators) {
      const expr = decorator.expression;

      // Match @reuseClosures or @reuseClosures() decorator
      if (isReuseClosuresDecoratorExpr(expr)) {
        const classNodeAny = classNode as any;
        if (!classNodeAny.__reuseClosuresMethods) {
          classNodeAny.__reuseClosuresMethods = [];
        }
        classNodeAny.__reuseClosuresMethods.push({
          member,
          file: state.file,
        });
      }

      // Match @onNotification(...) decorator
      if (
        isCallExpression(expr) &&
        isIdentifier(expr.callee) &&
        expr.callee.name === 'onNotification' &&
        expr.arguments.length === 1
      ) {
        const arg = expr.arguments[0];
        let notificationName: string | undefined;

        if (isStringLiteral(arg)) {
          notificationName = arg.value;
        } else if (isIdentifier(arg)) {
          notificationName = arg.name;
        } else if (isMemberExpression(arg)) {
          // Build dotted property path: e.g., UserNotification.ProfilesUpdated
          const parts: string[] = [];

          let current: MemberExpression | any = arg;
          while (isMemberExpression(current)) {
            if (isIdentifier(current.property)) {
              parts.unshift(current.property.name);
            } else if (isStringLiteral(current.property)) {
              parts.unshift(current.property.value);
            }

            if (isIdentifier(current.object)) {
              parts.unshift(current.object.name);
              break;
            }
            current = current.object;
          }

          notificationName = parts.join('.');
        }

        if (notificationName && isIdentifier(member.key)) {
          const methodName = member.key.name;
          const enumValue = getEnumValue(notificationName);
          if (enumValue) {
            notificationName = enumValue.replace(/"/g, ''); // Remove quotes if it's an enum value");
          }
          const classNodeAny = classNode as any;
          if (!classNodeAny.__notificationHandlers) {
            classNodeAny.__notificationHandlers = {};
          }
          // if there it not exactly one argument, throw an error
          if (member.params.length !== 1) {
            addTranspileDiagnostic(
              DiagnosticMessages.onNotificationInvalidArgumentCount(),
              state, true, (member as any).tsNode
            );
          }

          classNodeAny.__notificationHandlers[`${methodName}.${notificationName}`] = ({
            methodName,
            notificationName,
          });
        }
      }
    }
  }

  private hasDeterministicReleaseTeardown(
    className: string,
    classNode: ClassDeclaration,
    state: TranspileState
  ): boolean {
    for (const releaseMethod of DETERMINISTIC_RELEASE_METHODS) {
      if (this.hasInstanceClassMethod(className, releaseMethod, true)) {
        return true;
      }
    }

    const tsNode = (classNode as any).tsNode as ts.ClassDeclaration | undefined;
    const checker = state.file?.typeChecker;
    if (tsNode && checker) {
      const targetNode = tsNode.name ?? tsNode;
      const classType = checker.getTypeAtLocation(targetNode);
      if (classType) {
        for (const releaseMethod of DETERMINISTIC_RELEASE_METHODS) {
          const prop = classType.getProperty(releaseMethod);
          if (!prop) continue;
          const decls = prop.getDeclarations() ?? [];
          const isSyncInstanceMethod = decls.some((decl) => {
            const flags = ts.getCombinedModifierFlags(decl);
            const isStatic = Boolean(flags & ts.ModifierFlags.Static);
            const isAsync = Boolean(flags & ts.ModifierFlags.Async);
            if (isStatic || isAsync) {
              return false;
            }
            return ts.isMethodDeclaration(decl) || ts.isMethodSignature(decl);
          });
          if (isSyncInstanceMethod) {
            return true;
          }
        }
      }
    }

    return false;
  }

  private hasInstanceClassMethod(typeName: string, methodName: string, checkParents: boolean): boolean {
    const hierarchy = checkParents ? this.getClassHierarchy(typeName) : [typeName];
    for (const className of hierarchy) {
      const classDeclaration = this.knownClasses.get(className);
      if (!classDeclaration) continue;
      const method = classDeclaration.body.body.find(
        (member: any) =>
          member.type === 'ClassMethod' &&
          !member.static &&
          !member.async &&
          member.kind === 'method' &&
          isIdentifier(member.key) &&
          member.key.name === methodName
      );
      if (method) return true;
    }
    return false;
  }

  private collectInheritedTsReuseClosures(
    classNode: ClassDeclaration,
    state: TranspileState
  ): { classOptIn: boolean; methodNames: Set<string> } {
    const methodNames = new Set<string>();
    let classOptIn = false;
    const tsNode = (classNode as any).tsNode as ts.ClassDeclaration | undefined;
    const checker = state.file?.typeChecker;
    if (!tsNode || !checker) {
      return { classOptIn, methodNames };
    }
    const visited = new Set<ts.Type>();
    const walkBaseType = (type: ts.Type | undefined) => {
      if (!type || visited.has(type)) return;
      visited.add(type);
      const decls = type.getSymbol()?.getDeclarations() ?? [];
      for (const decl of decls) {
        if (!ts.isClassDeclaration(decl)) continue;
        const classDecorators = ts.canHaveDecorators(decl) ? (ts.getDecorators(decl) ?? []) : [];
        if (classDecorators.some(isTsReuseClosuresDecorator)) {
          classOptIn = true;
        }
        for (const member of decl.members) {
          if (!ts.isMethodDeclaration(member)) continue;
          const flags = ts.getCombinedModifierFlags(member);
          if (flags & (ts.ModifierFlags.Static | ts.ModifierFlags.Async)) continue;
          const memberDecorators = ts.canHaveDecorators(member) ? (ts.getDecorators(member) ?? []) : [];
          if (memberDecorators.some(isTsReuseClosuresDecorator) && ts.isIdentifier(member.name)) {
            methodNames.add(member.name.text);
          }
        }
      }
      const baseTypes = type.getBaseTypes?.() ?? [];
      for (const base of baseTypes) {
        walkBaseType(base);
      }
    };
    const rootType = checker.getTypeAtLocation(tsNode.name ?? tsNode);
    for (const base of rootType?.getBaseTypes?.() ?? []) {
      walkBaseType(base);
    }
    return { classOptIn, methodNames };
  }

  private validateAndPrepareClosureReuse(state: TranspileState) {
    const hasReleaseByClass = new Map<string, boolean>();
    const directAnnotatedMethodNames = new Map<string, Set<string>>();
    const classesWithClassDecorator = new Set<string>();

    // Pass 1: validate direct class-level and method-level @reuseClosures annotations.
    for (const [className, classNode] of this.knownClasses.entries()) {
      const hasRelease = this.hasDeterministicReleaseTeardown(className, classNode, state);
      hasReleaseByClass.set(className, hasRelease);

      const classDecoratorEntry: { file: HsFile } | undefined = (classNode as any).__reuseClosuresClassDecorator;
      if (classDecoratorEntry) {
        classesWithClassDecorator.add(className);
        if (!hasRelease) {
          const prevFile = state.file;
          state.file = classDecoratorEntry.file;
          try {
            addTranspileDiagnostic(
              DiagnosticMessages.reuseClosuresRequiresRelease(className),
              state,
              false,
              (classNode as any).tsNode
            );
          } finally {
            state.file = prevFile;
          }
        }
      }

      const invalidPropertyEntries: Array<{ member: any; memberName: string; file: HsFile }> =
        (classNode as any).__reuseClosuresInvalidProperties ?? [];
      for (const entry of invalidPropertyEntries) {
        const prevFile = state.file;
        state.file = entry.file;
        try {
          addTranspileDiagnostic(
            DiagnosticMessages.reuseClosuresInvalidMethod(
              className,
              entry.memberName,
              'only instance methods are supported (found property)'
            ),
            state,
            true,
            entry.member.tsNode
          );
        } finally {
          state.file = prevFile;
        }
      }

      const annotatedEntries: Array<{ member: ClassMethod; file: HsFile }> =
        (classNode as any).__reuseClosuresMethods ?? [];
      const validMethodNames = new Set<string>();

      for (const entry of annotatedEntries) {
        const { member, file } = entry;
        const methodName = isIdentifier(member.key) ? member.key.name : String((member.key as any)?.name ?? 'method');
        const prevFile = state.file;
        state.file = file;
        try {
          if (member.static) {
            addTranspileDiagnostic(
              DiagnosticMessages.reuseClosuresInvalidMethod(className, methodName, 'static methods have no instance release teardown'),
              state,
              true,
              (member as any).tsNode
            );
            continue;
          }
          if (member.async) {
            addTranspileDiagnostic(
              DiagnosticMessages.reuseClosuresInvalidMethod(className, methodName, 'async methods execute across ticks and cannot use render closure arenas'),
              state,
              true,
              (member as any).tsNode
            );
            continue;
          }
          if (member.kind !== 'method') {
            addTranspileDiagnostic(
              DiagnosticMessages.reuseClosuresInvalidMethod(className, methodName, `only instance methods are supported (found ${member.kind})`),
              state,
              true,
              (member as any).tsNode
            );
            continue;
          }
          validMethodNames.add(methodName);
          if (!hasRelease && !classDecoratorEntry) {
            addTranspileDiagnostic(
              DiagnosticMessages.reuseClosuresRequiresRelease(className, methodName),
              state,
              false,
              (member as any).tsNode
            );
          }
        } finally {
          state.file = prevFile;
        }
      }

      if (validMethodNames.size > 0) {
        directAnnotatedMethodNames.set(className, validMethodNames);
      }
    }

    // Pass 2: resolve own + inherited class-level and method-level @reuseClosures onto eligible methods.
    const classesUsingClosureReuse: Array<{ className: string; classNode: ClassDeclaration }> = [];
    for (const [className, classNode] of this.knownClasses.entries()) {
      const hasRelease = hasReleaseByClass.get(className) ?? false;
      if (!hasRelease) {
        // Without deterministic synchronous release teardown, skip slot/arena lowering
        // and fall back to standard closure allocation so no self-cycles can leak.
        continue;
      }

      const hierarchy = this.getClassHierarchy(className);
      let classLevelOptIn = false;
      const optInMethodNames = new Set<string>();

      for (const ancestorName of hierarchy) {
        if (classesWithClassDecorator.has(ancestorName)) {
          classLevelOptIn = true;
        }
        const ancestorMethods = directAnnotatedMethodNames.get(ancestorName);
        if (ancestorMethods) {
          for (const methodName of ancestorMethods) {
            optInMethodNames.add(methodName);
          }
        }
      }

      const tsInherited = this.collectInheritedTsReuseClosures(classNode, state);
      if (tsInherited.classOptIn) {
        classLevelOptIn = true;
      }
      for (const methodName of tsInherited.methodNames) {
        optInMethodNames.add(methodName);
      }

      if (!classLevelOptIn && optInMethodNames.size === 0) {
        continue;
      }

      let classHasEligibleMethod = false;
      for (const member of classNode.body.body) {
        if (
          !isClassMethod(member) ||
          member.static ||
          member.async ||
          member.kind !== 'method' ||
          !isIdentifier(member.key)
        ) {
          continue;
        }
        const methodName = member.key.name;
        const isTeardownMethod = (DETERMINISTIC_RELEASE_METHODS as readonly string[]).includes(methodName);
        const optedIn = optInMethodNames.has(methodName) || (classLevelOptIn && !isTeardownMethod);
        if (!optedIn) {
          continue;
        }
        const reuseInfo: ClosureReuseMethodInfo = {
          className,
          methodName,
          isAnnotated: true,
          nextSlotIndex: 0,
          usesSlots: false,
          usesArena: false,
        };
        (member as any)._hsClosureReuseInfo = reuseInfo;
        classHasEligibleMethod = true;
      }

      if (classHasEligibleMethod) {
        classesUsingClosureReuse.push({ className, classNode });
      }
    }

    // Pass 3: hook deterministic teardown methods on ancestors and subclasses of every
    // closure-reuse class. hs_closure_release(m) is idempotent, so classes that also call
    // hs_closure_release(m) manually (e.g. inside clearReleasedReferences) incur a no-op.
    const closureReuseClassNames = new Set(classesUsingClosureReuse.map((entry) => entry.className));
    const classesToHook = new Set<string>();
    for (const { className } of classesUsingClosureReuse) {
      for (const ancestorName of this.getClassHierarchy(className)) {
        classesToHook.add(ancestorName);
      }
    }
    for (const [candidateName] of this.knownClasses.entries()) {
      const hierarchy = this.getClassHierarchy(candidateName);
      if (hierarchy.some((name) => closureReuseClassNames.has(name))) {
        classesToHook.add(candidateName);
      }
    }
    for (const hookClassName of classesToHook) {
      const hookNode = this.knownClasses.get(hookClassName);
      if (!hookNode) continue;
      for (const member of hookNode.body.body) {
        if (
          isClassMethod(member) &&
          !member.static &&
          !member.async &&
          member.kind === 'method' &&
          isIdentifier(member.key) &&
          (DETERMINISTIC_RELEASE_METHODS as readonly string[]).includes(member.key.name)
        ) {
          const hookAny = hookNode as any;
          if (!hookAny._hsAutoReleaseTeardownMethods) {
            hookAny._hsAutoReleaseTeardownMethods = new Set<string>();
          }
          hookAny._hsAutoReleaseTeardownMethods.add(member.key.name);
        }
      }
    }
  }

  // Add cleanup method to prevent memory leaks
  cleanup() {
    this.knownClasses.clear();
    this.interfaceToClasses.clear();
    this.fieldInfos.clear();
    this.interfaceFieldInfos.clear();
    this.interfaceReaderNames.clear();
    this.structuralReads.clear();
    this.cachedClasses.clear();
    this.knownInterfaces.clear();
  }


}
