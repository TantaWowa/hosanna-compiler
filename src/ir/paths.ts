import type * as ir from './nodes.js';
import { isExpression, isExportDeclaration, isFunction, isStatement } from './tree.js';
import type { Scope } from './bindings.js';

export type Visitor = {
  [K in keyof ir.NodeByKind]?: (path: NodePath<ir.NodeByKind[K]>) => void;
} & {
  enter?(path: NodePath): void;
  exit?(path: NodePath): void;
};

export class NodePath<T extends ir.Node = ir.Node> {
  scope: Scope = undefined;
  firstChild: NodePath = undefined;
  next: NodePath = undefined;
  private data?: Map<string, unknown>;
  private skipChildren = false;
  private stopped = false;

  constructor(
    readonly node: T,
    readonly parentPath: NodePath,
    readonly key: string | number,
    readonly field: string,
  ) {}

  get parent(): ir.Node {
    return this.parentPath?.node;
  }

  find(test: (path: NodePath) => boolean): NodePath {
    if (test(this)) return this;
    for (let path = this.parentPath; path; path = path.parentPath) {
      if (test(path)) return path;
    }
  }

  findParent(test: (path: NodePath) => boolean): NodePath {
    return this.parentPath?.find(test);
  }

  getFunctionParent(): NodePath<ir.FunctionNode> {
    for (let parent = this.parentPath; parent; parent = parent.parentPath) {
      if (parent.isFunction()) return parent;
    }
  }

  getStatementParent(): NodePath<ir.Statement> {
    return this.findParent(p => isStatement(p.node)) as NodePath<ir.Statement>;
  }

  getNextSibling(): NodePath {
    if (this.next?.field === this.field) return this.next;
  }

  get(this: NodePath<ir.Program>, field: 'body'): NodePath<ir.Statement>[];
  get(field: 'arguments'): NodePath[];
  get(field: string): NodePath;
  get(field: string): NodePath | NodePath[] {
    if (field === 'arguments' || Array.isArray(this.node[field])) {
      const children: NodePath[] = [];
      for (let child = this.firstChild; child; child = child.next) {
        if (child.field === field) children[child.key as number] = child;
      }
      return children;
    }
    for (let child = this.firstChild; child; child = child.next) {
      if (child.field === field) return child;
    }
  }

  setData(name: string, value: unknown): void {
    (this.data ??= new Map()).set(name, value);
  }

  getData<V>(name: string, initial?: V): V {
    if (initial !== undefined && !this.data?.has(name)) this.setData(name, initial);
    return this.data?.get(name) as V;
  }

  skip() {
    this.skipChildren = true;
  }

  stop() {
    this.stopped = true;
  }

  walk(visitor: Required<Pick<Visitor, 'enter' | 'exit'>>): boolean {
    visitor.enter(this);
    for (let child = this.firstChild; child; child = child.next) {
      if (!child.walk(visitor)) return false;
    }
    visitor.exit(this);
    return !this.stopped;
  }

  traverse(visitor: Visitor) {
    for (let child = this.firstChild; child; child = child.next) {
      if (!child.visit(visitor)) return false;
    }
    return true;
  }

  visit(visitor: Visitor): boolean {
    visitor.enter?.(this);
    const handle = visitor[this.node.type] as (path: NodePath) => void;
    if (handle && !this.stopped && !this.skipChildren) handle(this);
    if (this.stopped || this.skipChildren) {
      const proceed = !this.stopped;
      this.stopped = this.skipChildren = false;
      return proceed;
    }
    if (!this.traverse(visitor)) return false;
    visitor.exit?.(this);
    if (!this.stopped) return true;
    this.stopped = false;
    return false;
  }

  toString() {
    return this.node.tsNode?.getSourceFile().text.slice(this.node.start, this.node.end) ?? '';
  }

  isReferencedIdentifier(): this is NodePath<ir.Identifier> {
    return this.node.type === 'Identifier' && this.node.role === 'read';
  }

  isStatement(): this is NodePath<ir.Statement> { return isStatement(this.node); }
  isNewExpression(): this is NodePath<ir.NewExpression> { return this.node.type === 'NewExpression'; }
  isTSAsExpression(): this is NodePath<ir.TSAsExpression> { return this.node.type === 'TSAsExpression'; }
  isParenthesizedExpression(): this is NodePath<ir.ParenthesizedExpression> { return this.node.type === 'ParenthesizedExpression'; }
  isExpression(): this is NodePath<ir.Expression> { return isExpression(this.node); }
  isFunction(): this is NodePath<ir.FunctionNode> { return isFunction(this.node); }
  isExportDeclaration(): this is NodePath<ir.ExportDeclaration> { return isExportDeclaration(this.node); }
  isLoop(): this is NodePath<ir.Loop> {
    return this.isWhileStatement() || this.isDoWhileStatement() ||
      this.isForStatement() || this.isForInStatement() || this.isForOfStatement();
  }

  isProgram(): this is NodePath<ir.Program> { return this.node.type === 'Program'; }
  isExpressionStatement(): this is NodePath<ir.ExpressionStatement> { return this.node.type === 'ExpressionStatement'; }
  isFunctionDeclaration(): this is NodePath<ir.FunctionDeclaration> { return this.node.type === 'FunctionDeclaration'; }
  isVariableDeclarator(): this is NodePath<ir.VariableDeclarator> { return this.node.type === 'VariableDeclarator'; }
  isMemberExpression(): this is NodePath<ir.MemberExpression> { return this.node.type === 'MemberExpression'; }
  isArrowFunctionExpression(): this is NodePath<ir.ArrowFunctionExpression> { return this.node.type === 'ArrowFunctionExpression'; }
  isClassMethod(): this is NodePath<ir.ClassMethod> { return this.node.type === 'ClassMethod'; }
  isOptionalMemberExpression(): this is NodePath<ir.OptionalMemberExpression> { return this.node.type === 'OptionalMemberExpression'; }
  isCallExpression(): this is NodePath<ir.CallExpression> { return this.node.type === 'CallExpression'; }
  isVariableDeclaration(): this is NodePath<ir.VariableDeclaration> { return this.node.type === 'VariableDeclaration'; }
  isForStatement(): this is NodePath<ir.ForStatement> { return this.node.type === 'ForStatement'; }
  isFunctionExpression(): this is NodePath<ir.FunctionExpression> { return this.node.type === 'FunctionExpression'; }
  isAssignmentExpression(): this is NodePath<ir.AssignmentExpression> { return this.node.type === 'AssignmentExpression'; }
  isForInStatement(): this is NodePath<ir.ForInStatement> { return this.node.type === 'ForInStatement'; }
  isForOfStatement(): this is NodePath<ir.ForOfStatement> { return this.node.type === 'ForOfStatement'; }
  isBlockStatement(): this is NodePath<ir.BlockStatement> { return this.node.type === 'BlockStatement'; }
  isClassDeclaration(): this is NodePath<ir.ClassDeclaration> { return this.node.type === 'ClassDeclaration'; }
  isObjectProperty(): this is NodePath<ir.ObjectProperty> { return this.node.type === 'ObjectProperty'; }
  isWhileStatement(): this is NodePath<ir.WhileStatement> { return this.node.type === 'WhileStatement'; }
  isDoWhileStatement(): this is NodePath<ir.DoWhileStatement> { return this.node.type === 'DoWhileStatement'; }
  isClassProperty(): this is NodePath<ir.ClassProperty> { return this.node.type === 'ClassProperty'; }
  isIfStatement(): this is NodePath<ir.IfStatement> { return this.node.type === 'IfStatement'; }
  isUpdateExpression(): this is NodePath<ir.UpdateExpression> { return this.node.type === 'UpdateExpression'; }
  isExportNamedDeclaration(): this is NodePath<ir.ExportNamedDeclaration> { return this.node.type === 'ExportNamedDeclaration'; }
  isExportSpecifier(): this is NodePath<ir.ExportSpecifier> { return this.node.type === 'ExportSpecifier'; }
  isThisExpression(): this is NodePath<ir.ThisExpression> { return this.node.type === 'ThisExpression'; }
  isAssignmentPattern(): this is NodePath<ir.AssignmentPattern> { return this.node.type === 'AssignmentPattern'; }
  isArrayPattern(): this is NodePath<ir.ArrayPattern> { return this.node.type === 'ArrayPattern'; }
  isUnaryExpression(): this is NodePath<ir.UnaryExpression> { return this.node.type === 'UnaryExpression'; }
  isObjectMethod(): this is NodePath<ir.ObjectMethod> { return this.node.type === 'ObjectMethod'; }
  isArrayExpression(): this is NodePath<ir.ArrayExpression> { return this.node.type === 'ArrayExpression'; }
  isConditionalExpression(): this is NodePath<ir.ConditionalExpression> { return this.node.type === 'ConditionalExpression'; }
  isLogicalExpression(): this is NodePath<ir.LogicalExpression> { return this.node.type === 'LogicalExpression'; }
  isSwitchCase(): this is NodePath<ir.SwitchCase> { return this.node.type === 'SwitchCase'; }
  isCatchClause(): this is NodePath<ir.CatchClause> { return this.node.type === 'CatchClause'; }
  isIdentifier(): this is NodePath<ir.Identifier> { return this.node.type === 'Identifier'; }
  isObjectPattern(): this is NodePath<ir.ObjectPattern> { return this.node.type === 'ObjectPattern'; }
  isExportDefaultDeclaration(): this is NodePath<ir.ExportDefaultDeclaration> { return this.node.type === 'ExportDefaultDeclaration'; }
  isExportAllDeclaration(): this is NodePath<ir.ExportAllDeclaration> { return this.node.type === 'ExportAllDeclaration'; }
  isTryStatement(): this is NodePath<ir.TryStatement> { return this.node.type === 'TryStatement'; }
  isSequenceExpression(): this is NodePath<ir.SequenceExpression> { return this.node.type === 'SequenceExpression'; }
}
