import type { Expression, ExportDeclaration, FunctionNode, Node, NodeByKind, Statement } from './nodes.js';

export const EQUALITY_BINARY_OPERATORS = ['==', '!=', '===', '!=='];
export const BOOLEAN_NUMBER_BINARY_OPERATORS = ['<', '<=', '>', '>='];

type ChildField<T> = { [P in keyof T]-?: T[P] extends Node | readonly Node[] ? P : never }[keyof T];
type VisitorKeys = { [K in keyof NodeByKind]?: readonly ChildField<NodeByKind[K]>[] };

export const VISITOR_KEYS: VisitorKeys = {
  File: ['program'],
  Program: ['directives', 'body'],
  Directive: ['value'],
  Decorator: ['expression'],
  ImportDeclaration: ['specifiers', 'source'],
  ImportSpecifier: ['imported', 'local'],
  ImportDefaultSpecifier: ['local'],
  ImportNamespaceSpecifier: ['local'],
  ExportNamedDeclaration: ['declaration', 'specifiers', 'source'],
  ExportDefaultDeclaration: ['declaration'],
  ExportAllDeclaration: ['source'],
  ExportSpecifier: ['local', 'exported'],
  Identifier: ['typeAnnotation', 'decorators'],
  PrivateName: ['id'],
  VariableDeclaration: ['declarations'],
  VariableDeclarator: ['id', 'init'],
  ClassDeclaration: ['decorators', 'id', 'typeParameters', 'superClass', 'superTypeParameters', 'implements', 'body'],
  ClassExpression: ['decorators', 'id', 'typeParameters', 'superClass', 'superTypeParameters', 'implements', 'body'],
  ClassBody: ['body'],
  StaticBlock: ['body'],
  ClassProperty: ['decorators', 'key', 'typeAnnotation', 'value'],
  ClassPrivateProperty: ['decorators', 'key', 'typeAnnotation', 'value'],
  ClassMethod: ['decorators', 'key', 'typeParameters', 'params', 'returnType', 'body'],
  ClassPrivateMethod: ['decorators', 'key', 'typeParameters', 'params', 'returnType', 'body'],
  FunctionDeclaration: ['id', 'typeParameters', 'params', 'returnType', 'body'],
  FunctionExpression: ['id', 'typeParameters', 'params', 'returnType', 'body'],
  ArrowFunctionExpression: ['typeParameters', 'params', 'returnType', 'body'],
  ObjectMethod: ['key', 'typeParameters', 'params', 'returnType', 'body'],
  BlockStatement: ['directives', 'body'],
  ExpressionStatement: ['expression'],
  ReturnStatement: ['argument'],
  ThrowStatement: ['argument'],
  IfStatement: ['test', 'consequent', 'alternate'],
  ForStatement: ['init', 'test', 'update', 'body'],
  ForInStatement: ['left', 'right', 'body'],
  ForOfStatement: ['left', 'right', 'body'],
  DoWhileStatement: ['body', 'test'],
  WhileStatement: ['test', 'body'],
  SwitchStatement: ['discriminant', 'cases'],
  SwitchCase: ['test', 'consequent'],
  BreakStatement: ['label'],
  ContinueStatement: ['label'],
  LabeledStatement: ['label', 'body'],
  TryStatement: ['block', 'handler', 'finalizer'],
  CatchClause: ['param', 'body'],
  CallExpression: ['callee', 'typeParameters', 'arguments'],
  OptionalCallExpression: ['callee', 'typeParameters', 'arguments'],
  NewExpression: ['callee', 'typeParameters', 'arguments'],
  MemberExpression: ['object', 'property'],
  OptionalMemberExpression: ['object', 'property'],
  ObjectExpression: ['properties'],
  ObjectProperty: ['key', 'value'],
  ArrayExpression: ['elements'],
  ObjectPattern: ['decorators', 'properties', 'typeAnnotation'],
  ArrayPattern: ['decorators', 'elements', 'typeAnnotation'],
  AssignmentPattern: ['left', 'right', 'decorators'],
  RestElement: ['decorators', 'argument', 'typeAnnotation'],
  SpreadElement: ['argument'],
  TemplateLiteral: ['quasis', 'expressions'],
  TaggedTemplateExpression: ['tag', 'quasi'],
  LogicalExpression: ['left', 'right'],
  BinaryExpression: ['left', 'right'],
  AssignmentExpression: ['left', 'right'],
  UnaryExpression: ['argument'],
  UpdateExpression: ['argument'],
  AwaitExpression: ['argument'],
  YieldExpression: ['argument'],
  ConditionalExpression: ['test', 'consequent', 'alternate'],
  SequenceExpression: ['expressions'],
  ParenthesizedExpression: ['expression'],
  MetaProperty: ['meta', 'property'],
  TSAsExpression: ['expression', 'typeAnnotation'],
  TSNonNullExpression: ['expression'],
  TSSatisfiesExpression: ['expression', 'typeAnnotation'],
  TSTypeAssertion: ['typeAnnotation', 'expression'],
  TSInstantiationExpression: ['expression', 'typeParameters'],
  TSParameterProperty: ['decorators', 'parameter'],
  TSTypeAnnotation: ['typeAnnotation'],
  TSTypeReference: ['typeName', 'typeParameters'],
  TSFunctionType: ['children'],
  TSConstructorType: ['children'],
  TSImportType: ['children'],
  TSTupleType: ['children'],
  TSTypeQuery: ['children'],
  ErasedType: ['children'],
  TSQualifiedName: ['left', 'right'],
  TSInterfaceDeclaration: ['id', 'typeParameters', 'extends', 'body'],
  TSInterfaceBody: ['body'],
  TSTypeLiteral: ['members'],
  TSPropertySignature: ['key', 'typeAnnotation'],
  TSMethodSignature: ['key', 'typeParameters', 'parameters', 'typeAnnotation'],
  TSIndexSignature: ['typeParameters', 'parameters', 'typeAnnotation'],
  TSCallSignatureDeclaration: ['typeParameters', 'parameters', 'typeAnnotation'],
  TSConstructSignatureDeclaration: ['typeParameters', 'parameters', 'typeAnnotation'],
  TSTypeAliasDeclaration: ['id', 'typeParameters', 'typeAnnotation'],
  TSArrayType: ['elementType'],
  TSLiteralType: ['literal'],
  TSTypeParameterDeclaration: ['params'],
  TSTypeParameterInstantiation: ['params'],
  TSExpressionWithTypeArguments: ['expression', 'typeParameters'],
  TSUnionType: ['types'],
  TSIntersectionType: ['types'],
  TSEnumDeclaration: ['id', 'members'],
  TSEnumMember: ['id', 'initializer'],
  TSDeclareFunction: ['id', 'typeParameters', 'params', 'returnType'],
  TSDeclareMethod: ['decorators', 'key', 'typeParameters', 'params', 'returnType'],
  TSModuleDeclaration: ['id', 'body'],
  TSModuleBlock: ['body'],
  TSExportAssignment: ['expression'],
  TSImportEqualsDeclaration: ['id'],
};

export function traverseFast(node: Node, visit: (child: Node) => void | symbol) {
  if (!node || visit(node) === traverseFast.skip) return;
  const keys = VISITOR_KEYS[node.type];
  if (!keys) return;
  for (const key of keys) {
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) traverseFast(item, visit);
    } else if (child) traverseFast(child, visit);
  }
}

traverseFast.skip = Symbol('skip');

export function isFunction(node: Node): node is FunctionNode {
  switch (node?.type) {
    case 'FunctionDeclaration':
    case 'FunctionExpression':
    case 'ArrowFunctionExpression':
    case 'ClassMethod':
    case 'ClassPrivateMethod':
    case 'ObjectMethod':
      return true;
    default: return false;
  }
}

export function isExportDeclaration(node: Node): node is ExportDeclaration {
  return node?.type === 'ExportNamedDeclaration' || node?.type === 'ExportDefaultDeclaration' || node?.type === 'ExportAllDeclaration';
}

export function isImmutable(node: Node) {
  switch (node?.type) {
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'NullLiteral':
    case 'BooleanLiteral':
    case 'BigIntLiteral':
      return true;
    case 'Identifier': return node.name === 'undefined';
    default: return false;
  }
}

export function isStatement(node: Node): node is Statement {
  if (!node) return false;
  switch (node.type) {
    case 'TSTypeParameterDeclaration':
    case 'TSCallSignatureDeclaration':
    case 'TSConstructSignatureDeclaration':
      return false;
    case 'TSDeclareFunction':
    case 'TSExportAssignment':
      return true;
    default:
      return node.type.endsWith('Statement') || node.type.endsWith('Declaration');
  }
}

export function isExpression(node: Node): node is Expression {
  return !!node && node.type !== 'TSTypeLiteral' && (node.type.endsWith('Expression') || node.type.endsWith('Literal') || node.type === 'Identifier' ||
    node.type === 'Super' || node.type === 'MetaProperty' || node.type === 'TSTypeAssertion' || node.type === 'Import');
}

function kind<K extends Node['type']>(type: K) {
  return (node: unknown): node is Node & { type: K } => (node as Node)?.type === type;
}

function match<K extends Node['type'], F extends keyof (Node & { type: K })>(type: K, field: F) {
  return (input: unknown, value?: Pick<Node & { type: K }, F>): input is Node & { type: K } => {
    const node = input as Node & { type: K };
    return node?.type === type && (!value || value[field] === node[field]);
  };
}

export const isIdentifier = match('Identifier', 'name');
export const isUnaryExpression = match('UnaryExpression', 'operator');
export const isStringLiteral = match('StringLiteral', 'value');
export const isVariableDeclaration = match('VariableDeclaration', 'kind');
export const isArrayExpression = kind('ArrayExpression');
export const isArrayPattern = kind('ArrayPattern');
export const isArrowFunctionExpression = kind('ArrowFunctionExpression');
export const isAssignmentExpression = kind('AssignmentExpression');
export const isAssignmentPattern = kind('AssignmentPattern');
export const isBinaryExpression = kind('BinaryExpression');
export const isBlockStatement = kind('BlockStatement');
export const isBooleanLiteral = kind('BooleanLiteral');
export const isCallExpression = kind('CallExpression');
export const isClassDeclaration = kind('ClassDeclaration');
export const isClassMethod = kind('ClassMethod');
export const isClassProperty = kind('ClassProperty');
export const isConditionalExpression = kind('ConditionalExpression');
export const isDoWhileStatement = kind('DoWhileStatement');
export const isEmptyStatement = kind('EmptyStatement');
export const isExportAllDeclaration = kind('ExportAllDeclaration');
export const isExportDefaultDeclaration = kind('ExportDefaultDeclaration');
export const isExportNamedDeclaration = kind('ExportNamedDeclaration');
export const isExportSpecifier = kind('ExportSpecifier');
export const isExpressionStatement = kind('ExpressionStatement');
export const isForStatement = kind('ForStatement');
export const isFunctionDeclaration = kind('FunctionDeclaration');
export const isFunctionExpression = kind('FunctionExpression');
export const isIfStatement = kind('IfStatement');
export const isImportDefaultSpecifier = kind('ImportDefaultSpecifier');
export const isImportSpecifier = kind('ImportSpecifier');
export const isLogicalExpression = kind('LogicalExpression');
export const isMemberExpression = kind('MemberExpression');
export const isNewExpression = kind('NewExpression');
export const isNumericLiteral = kind('NumericLiteral');
export const isObjectExpression = kind('ObjectExpression');
export const isObjectPattern = kind('ObjectPattern');
export const isObjectProperty = kind('ObjectProperty');
export const isOptionalCallExpression = kind('OptionalCallExpression');
export const isOptionalMemberExpression = kind('OptionalMemberExpression');
export const isParenthesizedExpression = kind('ParenthesizedExpression');
export const isProgram = kind('Program');
export const isRestElement = kind('RestElement');
export const isReturnStatement = kind('ReturnStatement');
export const isTSAsExpression = kind('TSAsExpression');
export const isTSEnumDeclaration = kind('TSEnumDeclaration');
export const isTSExportAssignment = kind('TSExportAssignment');
export const isTSImportType = kind('TSImportType');
export const isTSInterfaceDeclaration = kind('TSInterfaceDeclaration');
export const isTSMethodSignature = kind('TSMethodSignature');
export const isTSNonNullExpression = kind('TSNonNullExpression');
export const isTSParameterProperty = kind('TSParameterProperty');
export const isTSPropertySignature = kind('TSPropertySignature');
export const isTSTypeAnnotation = kind('TSTypeAnnotation');
export const isTSTypeReference = kind('TSTypeReference');
export const isTemplateLiteral = kind('TemplateLiteral');
export const isThisExpression = kind('ThisExpression');
export const isUpdateExpression = kind('UpdateExpression');
export const isVariableDeclarator = kind('VariableDeclarator');
export const isWhileStatement = kind('WhileStatement');
