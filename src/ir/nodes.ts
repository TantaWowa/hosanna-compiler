import type ts from 'typescript';
import type { Binding } from './bindings.js';

export interface Position {
  line: number;
  column: number;
  index?: number;
}

export interface SourceLocation {
  start: Position;
  end: Position;
  filename?: string;
  identifierName?: string;
}

export interface Comment {
  type: 'CommentBlock' | 'CommentLine';
  value: string;
  start: number;
  end: number;
  loc: SourceLocation;
}

export interface Origin {
  start: number;
  end: number;
  loc: SourceLocation;
  tsNode?: ts.Node;
  leadingComments?: Comment[];
  trailingComments?: Comment[];
  innerComments?: Comment[];
  extra?: {
    raw?: string;
    rawValue?: string | number;
    parenthesized?: boolean;
    isRoLongInteger?: boolean;
    isAsyncFunctionPointerCast?: boolean;
  };
}

interface Named {
  optional?: boolean;
  typeAnnotation?: TSTypeAnnotation;
  decorators?: Decorator[];
}

interface Modifiers {
  accessibility?: 'public' | 'protected' | 'private';
  static?: boolean;
  readonly?: boolean;
  abstract?: boolean;
  override?: boolean;
  declare?: boolean;
  decorators?: Decorator[];
}

export interface File extends Origin { type: 'File'; program: Program; comments: Comment[] }
export interface Program extends Origin { type: 'Program'; body: Statement[]; sourceType: 'module'; directives: Directive[] }
export interface Directive extends Origin { type: 'Directive'; value: StringLiteral }
export interface Identifier extends Origin, Named {
  type: 'Identifier';
  name: string;
  role?: 'binding' | 'read' | 'write' | 'key' | 'member' | 'type';
  binding?: Binding;
}
export interface PrivateName extends Origin { type: 'PrivateName'; id: Identifier }
export interface StringLiteral extends Origin { type: 'StringLiteral'; value: string }
export interface NumericLiteral extends Origin { type: 'NumericLiteral'; value: number }
export interface BooleanLiteral extends Origin { type: 'BooleanLiteral'; value: boolean }
export interface NullLiteral extends Origin { type: 'NullLiteral' }
export interface BigIntLiteral extends Origin { type: 'BigIntLiteral'; value: string }
export interface RegExpLiteral extends Origin { type: 'RegExpLiteral'; pattern: string; flags: string }
export interface ThisExpression extends Origin { type: 'ThisExpression' }
export interface Super extends Origin { type: 'Super' }
export interface TemplateElement extends Origin { type: 'TemplateElement'; tail: boolean; value: { raw: string; cooked: string } }
export interface TemplateLiteral extends Origin { type: 'TemplateLiteral'; quasis: TemplateElement[]; expressions: Expression[] }
export interface TaggedTemplateExpression extends Origin { type: 'TaggedTemplateExpression'; tag: Expression; quasi: TemplateLiteral }
export interface SpreadElement extends Origin { type: 'SpreadElement'; argument: Expression }
export interface RestElement extends Origin, Named { type: 'RestElement'; argument: LValue }
export interface ObjectExpression extends Origin { type: 'ObjectExpression'; properties: (ObjectProperty | ObjectMethod | SpreadElement)[] }
export interface ArrayExpression extends Origin { type: 'ArrayExpression'; elements: (Expression | SpreadElement | null)[] }
export interface ObjectPattern extends Origin, Named { type: 'ObjectPattern'; properties: (ObjectProperty | RestElement)[] }
export interface ArrayPattern extends Origin, Named { type: 'ArrayPattern'; elements: (LValue | null)[] }
export type Pattern = ArrayPattern | ObjectPattern | AssignmentPattern;
export type LValue = Identifier | Pattern | RestElement | MemberExpression | TSNonNullExpression | TSAsExpression;
export type Parameter = Identifier | Pattern | RestElement | TSParameterProperty;
export interface AssignmentPattern extends Origin, Named { type: 'AssignmentPattern'; left: LValue; right: Expression }
export interface AssignmentExpression extends Origin { type: 'AssignmentExpression'; operator: string; left: LValue; right: Expression }
export interface ObjectProperty extends Origin { type: 'ObjectProperty'; key: Expression; value: Expression | Pattern; computed: boolean; shorthand: boolean }
export interface MemberExpression extends Origin { type: 'MemberExpression'; object: Expression; property: Expression | PrivateName; computed: boolean; optional?: boolean }
export interface OptionalMemberExpression extends Origin { type: 'OptionalMemberExpression'; object: Expression; property: Expression; computed: boolean; optional: boolean }
interface Invocation extends Origin { callee: Expression; arguments: (Expression | SpreadElement)[]; typeParameters?: TypeParameters; optional?: boolean }
export interface CallExpression extends Invocation { type: 'CallExpression'; numericMinMax?: 'min' | 'max' }
export interface OptionalCallExpression extends Invocation { type: 'OptionalCallExpression'; optional: boolean }
export type Call = CallExpression | OptionalCallExpression;
export interface NewExpression extends Invocation { type: 'NewExpression' }
export interface BinaryExpression extends Origin { type: 'BinaryExpression'; operator: string; left: Expression | PrivateName; right: Expression }
export interface LogicalExpression extends Origin { type: 'LogicalExpression'; operator: '||' | '&&' | '??'; left: Expression; right: Expression }
export interface ConditionalExpression extends Origin { type: 'ConditionalExpression'; test: Expression; consequent: Expression; alternate: Expression }
export interface UnaryExpression extends Origin { type: 'UnaryExpression'; operator: string; argument: Expression; prefix: boolean }
export interface UpdateExpression extends Origin { type: 'UpdateExpression'; operator: '++' | '--'; argument: Expression; prefix: boolean }
export interface AwaitExpression extends Origin { type: 'AwaitExpression'; argument: Expression }
export interface YieldExpression extends Origin { type: 'YieldExpression'; argument?: Expression; delegate: boolean }
export interface SequenceExpression extends Origin { type: 'SequenceExpression'; expressions: Expression[] }
export interface ParenthesizedExpression extends Origin { type: 'ParenthesizedExpression'; expression: Expression }
export interface MetaProperty extends Origin { type: 'MetaProperty'; meta: Identifier; property: Identifier }
export interface Import extends Origin { type: 'Import' }
export interface ExpressionStatement extends Origin { type: 'ExpressionStatement'; expression: Expression }
export interface DebuggerStatement extends Origin { type: 'DebuggerStatement' }
export interface EmptyStatement extends Origin { type: 'EmptyStatement' }
export interface BlockStatement extends Origin { type: 'BlockStatement'; body: Statement[]; directives: Directive[] }
export interface VariableDeclaration extends Origin { type: 'VariableDeclaration'; kind: 'const' | 'let' | 'var' | 'using' | 'await using'; declarations: VariableDeclarator[]; declare?: boolean }
export interface VariableDeclarator extends Origin { type: 'VariableDeclarator'; id: Identifier | Pattern; init?: Expression; definite?: boolean }
export interface IfStatement extends Origin { type: 'IfStatement'; test: Expression; consequent: Statement; alternate?: Statement }
export interface ForStatement extends Origin { type: 'ForStatement'; init?: VariableDeclaration | Expression; test?: Expression; update?: Expression; body: Statement }
export interface ForInStatement extends Origin { type: 'ForInStatement'; left: VariableDeclaration | LValue; right: Expression; body: Statement }
export interface ForOfStatement extends Origin { type: 'ForOfStatement'; await: boolean; left: VariableDeclaration | LValue; right: Expression; body: Statement }
export interface WhileStatement extends Origin { type: 'WhileStatement'; test: Expression; body: Statement }
export interface DoWhileStatement extends Origin { type: 'DoWhileStatement'; test: Expression; body: Statement }
export type Loop = ForStatement | ForOfStatement | ForInStatement | WhileStatement | DoWhileStatement;
export interface SwitchStatement extends Origin { type: 'SwitchStatement'; discriminant: Expression; cases: SwitchCase[] }
export interface SwitchCase extends Origin { type: 'SwitchCase'; test?: Expression; consequent: Statement[] }
export interface BreakStatement extends Origin { type: 'BreakStatement'; label?: Identifier }
export interface ContinueStatement extends Origin { type: 'ContinueStatement'; label?: Identifier }
export interface LabeledStatement extends Origin { type: 'LabeledStatement'; label: Identifier; body: Statement }
export interface ReturnStatement extends Origin { type: 'ReturnStatement'; argument?: Expression }
export interface ThrowStatement extends Origin { type: 'ThrowStatement'; argument: Expression }
export interface TryStatement extends Origin { type: 'TryStatement'; block: BlockStatement; handler?: CatchClause; finalizer?: BlockStatement }
export interface CatchClause extends Origin { type: 'CatchClause'; param?: Identifier | Pattern; body: BlockStatement }
export interface Decorator extends Origin { type: 'Decorator'; expression: Expression }
interface Callable extends Origin {
  params: Parameter[];
  async: boolean;
  generator: boolean;
  typeParameters?: TypeParameters;
  returnType?: TSTypeAnnotation;
}
export interface FunctionDeclaration extends Callable { type: 'FunctionDeclaration'; id?: Identifier; body: BlockStatement; declare?: boolean }
export interface FunctionExpression extends Callable { type: 'FunctionExpression'; id?: Identifier; body: BlockStatement }
export interface ArrowFunctionExpression extends Callable { type: 'ArrowFunctionExpression'; body: BlockStatement | Expression }
export interface ObjectMethod extends Callable { type: 'ObjectMethod'; key: Expression; kind: 'get' | 'set' | 'method'; computed: boolean; body: BlockStatement }
interface ClassInfo extends Modifiers, Origin {
  id?: Identifier;
  body: ClassBody;
  superClass?: Expression;
  typeParameters?: TypeParameters;
  superTypeParameters?: TypeParameters;
  implements?: TypeSyntax[];
}
export interface ClassDeclaration extends ClassInfo { type: 'ClassDeclaration' }
export interface ClassExpression extends ClassInfo { type: 'ClassExpression' }
export interface ClassBody extends Origin { type: 'ClassBody'; body: ClassMember[] }
export type ClassMember = ClassMethod | ClassProperty | ClassPrivateMethod | ClassPrivateProperty | TSDeclareMethod | TypeMember | StaticBlock;
export interface StaticBlock extends Origin { type: 'StaticBlock'; body: Statement[] }
interface MethodInfo extends Modifiers, Callable { kind: 'get' | 'set' | 'constructor' | 'method'; computed: boolean; optional?: boolean; body: BlockStatement }
export interface ClassMethod extends MethodInfo { type: 'ClassMethod'; key: Expression }
export interface ClassPrivateMethod extends MethodInfo { type: 'ClassPrivateMethod'; key: PrivateName }
interface FieldInfo extends Origin, Modifiers { typeAnnotation?: TSTypeAnnotation; value?: Expression; computed: boolean; optional?: boolean; definite?: boolean }
export interface ClassProperty extends FieldInfo { type: 'ClassProperty'; key: Expression }
export interface ClassPrivateProperty extends FieldInfo { type: 'ClassPrivateProperty'; key: PrivateName }
export type FunctionNode = ArrowFunctionExpression | FunctionExpression | FunctionDeclaration | ObjectMethod | ClassMethod | ClassPrivateMethod;

export interface ImportDeclaration extends Origin {
  type: 'ImportDeclaration';
  source: StringLiteral;
  specifiers: (ImportSpecifier | ImportDefaultSpecifier | ImportNamespaceSpecifier)[];
  importKind?: 'type' | 'value';
}
export interface ImportSpecifier extends Origin { type: 'ImportSpecifier'; local: Identifier; imported: Identifier | StringLiteral; importKind?: 'type' | 'value' }
export interface ImportDefaultSpecifier extends Origin { type: 'ImportDefaultSpecifier'; local: Identifier }
export interface ImportNamespaceSpecifier extends Origin { type: 'ImportNamespaceSpecifier'; local: Identifier }
export interface ExportSpecifier extends Origin { type: 'ExportSpecifier'; local: Identifier; exported: Identifier | StringLiteral; exportKind?: 'type' | 'value' }
export interface ExportNamedDeclaration extends Origin { type: 'ExportNamedDeclaration'; declaration?: Declaration; specifiers: ExportSpecifier[]; source?: StringLiteral; exportKind?: 'type' | 'value' }
export interface ExportDefaultDeclaration extends Origin { type: 'ExportDefaultDeclaration'; declaration: Declaration | Expression }
export interface ExportAllDeclaration extends Origin { type: 'ExportAllDeclaration'; source: StringLiteral; exportKind?: 'type' | 'value' }
export type ExportDeclaration = ExportNamedDeclaration | ExportDefaultDeclaration | ExportAllDeclaration;

export interface TSTypeAnnotation extends Origin { type: 'TSTypeAnnotation'; typeAnnotation: TypeSyntax }
export interface TSTypeReference extends Origin { type: 'TSTypeReference'; typeName: Identifier | TSQualifiedName; typeParameters?: TypeParameters }
export interface TSQualifiedName extends Origin { type: 'TSQualifiedName'; left: Identifier | TSQualifiedName; right: Identifier }
export interface TSParameterProperty extends Origin, Modifiers { type: 'TSParameterProperty'; parameter: Identifier | AssignmentPattern }
export interface TSTypeAliasDeclaration extends Origin { type: 'TSTypeAliasDeclaration'; id: Identifier; typeAnnotation: TypeSyntax; typeParameters?: TypeParameters; declare?: boolean }
export interface TSAsExpression extends Origin { type: 'TSAsExpression'; expression: Expression; typeAnnotation: TypeSyntax }
export interface TSNonNullExpression extends Origin { type: 'TSNonNullExpression'; expression: Expression }
export interface TSSatisfiesExpression extends Origin { type: 'TSSatisfiesExpression'; expression: Expression; typeAnnotation: TypeSyntax }
export interface TSTypeAssertion extends Origin { type: 'TSTypeAssertion'; expression: Expression; typeAnnotation: TypeSyntax }
export interface TSTypeInstantiation extends Origin { type: 'TSInstantiationExpression'; expression: Expression; typeParameters: TypeParameters }
export interface TSStringKeyword extends Origin { type: 'TSStringKeyword' }
export interface TSNumberKeyword extends Origin { type: 'TSNumberKeyword' }
export interface TSBooleanKeyword extends Origin { type: 'TSBooleanKeyword' }
export interface TSAnyKeyword extends Origin { type: 'TSAnyKeyword' }
export interface TSVoidKeyword extends Origin { type: 'TSVoidKeyword' }
export interface TSArrayType extends Origin { type: 'TSArrayType'; elementType: TypeSyntax }
export interface TSLiteralType extends Origin { type: 'TSLiteralType'; literal: Expression }
export interface TypeParameters extends Origin { type: 'TSTypeParameterDeclaration' | 'TSTypeParameterInstantiation'; params: TypeSyntax[] }
export interface TSEnumDeclaration extends Origin { type: 'TSEnumDeclaration'; id: Identifier; members: TSEnumMember[]; declare?: boolean; const?: boolean }
export interface TSEnumMember extends Origin { type: 'TSEnumMember'; id: Identifier | StringLiteral; initializer?: Expression }
export interface TSInterfaceDeclaration extends Origin { type: 'TSInterfaceDeclaration'; id: Identifier; body: TSInterfaceBody; extends?: TypeSyntax[]; typeParameters?: TypeParameters; declare?: boolean }
export type InterfaceDeclaration = TSInterfaceDeclaration;
export interface TSInterfaceBody extends Origin { type: 'TSInterfaceBody'; body: TypeMember[] }
export interface TSDeclareFunction extends Callable { type: 'TSDeclareFunction'; id?: Identifier; declare?: boolean }
export interface TSDeclareMethod extends Callable, Modifiers { type: 'TSDeclareMethod'; key: Expression; kind: string; computed: boolean; optional?: boolean }
export interface TSModuleDeclaration extends Origin { type: 'TSModuleDeclaration'; id: Identifier | StringLiteral; body?: TSModuleBlock | TSModuleDeclaration; declare?: boolean }
export interface TSModuleBlock extends Origin { type: 'TSModuleBlock'; body: Statement[] }
export interface TSExportAssignment extends Origin { type: 'TSExportAssignment'; expression: Expression }
export interface TSImportEqualsDeclaration extends Origin { type: 'TSImportEqualsDeclaration'; id: Identifier }
export interface TypeMember extends Origin {
  type: 'TSPropertySignature' | 'TSMethodSignature' | 'TSIndexSignature' | 'TSCallSignatureDeclaration' | 'TSConstructSignatureDeclaration';
  key?: Expression;
  typeAnnotation?: TSTypeAnnotation;
  parameters?: Parameter[];
  typeParameters?: TypeParameters;
  optional?: boolean;
  readonly?: boolean;
  computed?: boolean;
  kind?: string;
}
export interface ErasedType extends Origin {
  type: 'TSImportType' | 'TSTypeLiteral' | 'TSExpressionWithTypeArguments' | 'TSUnionType' | 'TSIntersectionType' |
    'TSFunctionType' | 'TSConstructorType' | 'TSTupleType' | 'TSUnknownKeyword' | 'TSNeverKeyword' |
    'TSNullKeyword' | 'TSUndefinedKeyword' | 'TSThisType' | 'TSTypeQuery' | 'TSObjectKeyword' | 'ErasedType';
  members?: TypeMember[];
  children?: TypeSyntax[];
  expression?: Expression;
  types?: TypeSyntax[];
  typeParameters?: TypeParameters;
}
export type TypeSyntax = TSTypeReference | TSArrayType | TSAnyKeyword | TSStringKeyword | TSNumberKeyword | TSBooleanKeyword |
  TSVoidKeyword | TSLiteralType | ErasedType;
export type Expression = Identifier | StringLiteral | NumericLiteral | BooleanLiteral | NullLiteral | BigIntLiteral |
  RegExpLiteral | ThisExpression | Super | TemplateLiteral | TaggedTemplateExpression | ObjectExpression | ArrayExpression |
  AssignmentExpression | MemberExpression | OptionalMemberExpression | CallExpression | OptionalCallExpression |
  NewExpression | BinaryExpression | LogicalExpression | ConditionalExpression | UnaryExpression | UpdateExpression |
  AwaitExpression | YieldExpression | SequenceExpression | ParenthesizedExpression | FunctionExpression |
  ArrowFunctionExpression | ClassExpression | TSAsExpression | TSNonNullExpression | TSSatisfiesExpression |
  TSTypeAssertion | TSTypeInstantiation | MetaProperty | Import;

export type Declaration = VariableDeclaration | FunctionDeclaration | ClassDeclaration | ImportDeclaration | ExportDeclaration |
  TSEnumDeclaration | TSInterfaceDeclaration | TSTypeAliasDeclaration | TSModuleDeclaration | TSDeclareFunction | TSImportEqualsDeclaration | TSExportAssignment;
export type Statement = Declaration | ExpressionStatement | BlockStatement | EmptyStatement | DebuggerStatement | IfStatement | Loop |
  SwitchStatement | ReturnStatement | ThrowStatement | TryStatement | BreakStatement | ContinueStatement | LabeledStatement;
export type Node = File | Program | Statement | Expression | Directive | Pattern | ClassMember | ClassBody |
  PrivateName | SpreadElement | RestElement | TemplateElement | Decorator | ObjectMethod | ObjectProperty |
  VariableDeclarator | SwitchCase | CatchClause | ImportSpecifier | ImportDefaultSpecifier | ImportNamespaceSpecifier |
  ExportSpecifier | TSEnumMember | TSModuleBlock | TSInterfaceBody | TSParameterProperty | TSTypeAnnotation |
  TSQualifiedName | TypeSyntax | TypeParameters;

export type NodeByKind = { [N in Node as N['type']]: N };
