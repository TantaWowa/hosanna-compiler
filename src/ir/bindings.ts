import type { AssignmentPattern, Identifier, Node, Program, VariableDeclaration } from './nodes.js';
import { NodePath } from './paths.js';
import { isFunction, VISITOR_KEYS } from './tree.js';

type BindingKind = VariableDeclaration['kind'] | 'hoisted' | 'param' | 'module' | 'local';

export class Binding {
  readonly referencePaths: NodePath[] = [];
  readonly constantViolations: NodePath[] = [];

  constructor(
    readonly identifier: Identifier,
    readonly kind: BindingKind,
    readonly path: NodePath,
    readonly scope: Scope
  ) {}

  get constant() {
    return !this.constantViolations.length;
  }
}

export class Scope {
  readonly bindings: Record<string, Binding> = Object.create(null);

  private readonly functionScope: Scope;

  constructor(
    readonly path: NodePath,
    readonly parent: Scope
  ) {
    this.functionScope = path.isFunction() ? this : parent?.functionScope;
  }

  get block() {
    return this.path.node;
  }

  getOwnBinding(name: string): Binding {
    return this.bindings[name];
  }

  hasOwnBinding(name: string) {
    return !!this.bindings[name];
  }

  getBinding(name: string): Binding {
    if (this.bindings[name]) return this.bindings[name];
    for (let scope = this.parent; scope; scope = scope.parent) {
      const binding = scope.bindings[name];
      if (binding) return binding;
    }
  }

  getFunctionParent(): Scope {
    return this.functionScope;
  }

  declare(id: Identifier, kind: BindingKind, path: NodePath): Binding {
    id.role = 'binding';
    const existing = this.bindings[id.name];
    if (existing) {
      if (existing.identifier !== id) existing.constantViolations.push(path);
      id.binding = existing;
      return existing;
    }
    const binding = (this.bindings[id.name] = new Binding(id, kind, path, this));
    id.binding = binding;
    if ((kind === 'var' || kind === 'hoisted') && isRepeatedInitializer(path)) {
      binding.constantViolations.push(path);
    }
    const declaration = path.isVariableDeclarator() ? path.parentPath : path;
    const owner = declaration.parentPath;
    if (owner?.isExportDeclaration()) binding.referencePaths.push(owner);
    return binding;
  }
}

function isRepeatedInitializer(declaration: NodePath): boolean {
  const initialized = !declaration.isVariableDeclarator() || !!declaration.node.init;
  for (let child = declaration; child.parentPath; child = child.parentPath) {
    const owner = child.parentPath;
    if (owner.isFunction() || owner.node.type === 'StaticBlock') return false;
    if (owner.isLoop() && (child.field === 'left' || (child.field === 'body' && initialized))) return true;
  }
  return false;
}

export function isArrowParameterDefault(node: Node, parent: Node): node is AssignmentPattern & { left: Identifier } {
  return node.type === 'AssignmentPattern' && node.left.type === 'Identifier'
    && parent.type === 'ArrowFunctionExpression' && !parent.async;
}

function scopeBoundary(node: Node, parent: Node): boolean {
  switch (node.type) {
    case 'Program':
    case 'ClassDeclaration':
    case 'ClassExpression':
    case 'CatchClause':
    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'WhileStatement':
    case 'DoWhileStatement':
    case 'SwitchStatement':
    case 'StaticBlock':
    case 'TSModuleBlock':
      return true;
    case 'BlockStatement':
      if (parent.type === 'ArrowFunctionExpression') {
        return parent.params.some(param => isArrowParameterDefault(param, parent));
      }
      return parent.type !== 'CatchClause' && !isFunction(parent);
    default:
      return isFunction(node);
  }
}

function eachTarget(node: Node, visit: (name: Identifier) => void) {
  switch (node?.type) {
    case 'Identifier':
      visit(node);
      break;
    case 'ArrayPattern':
      for (const item of node.elements) eachTarget(item, visit);
      break;
    case 'ObjectPattern':
      for (const item of node.properties) eachTarget(item.type === 'RestElement' ? item.argument : item.value, visit);
      break;
    case 'RestElement':
      eachTarget(node.argument, visit);
      break;
    case 'AssignmentPattern':
      eachTarget(node.left, visit);
      break;
    case 'TSParameterProperty':
      eachTarget(node.parameter, visit);
      break;
  }
}

function declare(path: NodePath, scope: Scope) {
  const { node, parent } = path;
  switch (node.type) {
    case 'VariableDeclarator': {
      const { kind } = parent as VariableDeclaration;
      if (kind === 'var') {
        while (scope.parent && !scope.path.isFunction() && !scope.path.isProgram()) {
          if (scope.path.isBlockStatement() && scope.path.parentPath.isArrowFunctionExpression()) break;
          scope = scope.parent;
        }
      }
      eachTarget(node.id, id => scope.declare(id, kind, path));
      break;
    }
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
      scope.declare(node.local, 'module', path);
      break;
    case 'FunctionDeclaration':
      if (node.id) scope.parent.declare(node.id, 'hoisted', path);
      break;
    case 'ClassDeclaration':
      if (node.id) scope.bindings[node.id.name] = scope.parent.declare(node.id, 'let', path);
      break;
    case 'ClassExpression':
    case 'FunctionExpression':
      if (node.id) scope.declare(node.id, 'local', path);
      break;
    case 'CatchClause':
      eachTarget(node.param, id => scope.declare(id, 'let', path));
      break;
  }
}

function nameRole(path: NodePath): Identifier['role'] {
  const { parent, field } = path;
  switch (parent.type) {
    case 'MemberExpression':
    case 'OptionalMemberExpression':
      if (field === 'property' && !parent.computed) return 'member';
      break;
    case 'ClassProperty':
    case 'ClassMethod':
    case 'ClassPrivateMethod':
    case 'ClassPrivateProperty':
    case 'ObjectMethod':
    case 'ObjectProperty':
      if (field === 'key' && !parent.computed) return 'key';
      break;
    case 'ImportSpecifier':
    case 'ExportSpecifier':
    case 'MetaProperty':
    case 'PrivateName':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'LabeledStatement':
      return 'key';
    case 'TSEnumMember':
    case 'TSModuleDeclaration':
    case 'TSEnumDeclaration':
      if (field === 'id') return 'key';
      break;
  }
  return 'read';
}

function isTypeOnly(node: Node): boolean {
  switch (node.type) {
    case 'TSTypeAnnotation':
    case 'TSTypeParameterInstantiation':
    case 'TSTypeParameterDeclaration':
    case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration':
    case 'TSDeclareMethod':
    case 'TSDeclareFunction':
    case 'TSExpressionWithTypeArguments':
      return true;
    default:
      return false;
  }
}

export function bindProgram(program: Program, scopes: Set<Scope>): NodePath<Program> {
  const references: NodePath<Identifier>[] = [];
  const writes: { id: Identifier; path: NodePath }[] = [];

  function bind(path: NodePath, typeOnly: boolean) {
    const { node, parentPath } = path;
    let scope = parentPath?.scope;
    if (scopeBoundary(node, parentPath?.node)) {
      scope = new Scope(path, scope ?? null);
      scopes.add(scope);
    }
    path.scope = scope;
    if (path.field === 'params' && isFunction(path.parent)) {
      eachTarget(node, id => scope.declare(id, 'param', path));
    }
    if (node.type === 'Identifier') {
      if (!node.role) node.role = typeOnly ? 'type' : nameRole(path);
      if (node.role === 'read') references.push(path as NodePath<Identifier>);
    } else if (!typeOnly) {
      declare(path, scope);
    }
    if (node.type === 'AssignmentExpression' || node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
      eachTarget(node.left, id => {
        id.role = 'write';
        writes.push({ id, path });
      });
    } else if (node.type === 'UpdateExpression' || (node.type === 'UnaryExpression' && node.operator === 'delete')) {
      eachTarget(node.argument, id => writes.push({ id, path }));
    }

    const keys = VISITOR_KEYS[node.type];
    if (!keys) return;
    typeOnly ||= isTypeOnly(node);
    let previous: NodePath;
    for (const field of keys) {
      const children = node[field];
      if (!children) continue;
      const list = Array.isArray(children);
      const count = list ? children.length : 1;
      for (let index = 0; index < count; index++) {
        const child: Node = list ? children[index] : children;
        if (!child) continue;
        const next = new NodePath(child, path, list ? index : field, field);
        if (previous) previous.next = next;
        else path.firstChild = next;
        previous = next;
        bind(next, typeOnly || field === 'typeAnnotation' || field === 'implements');
      }
    }
  }

  const root = new NodePath(program, null, 'program', 'program');
  bind(root, false);
  for (const ref of references) {
    ref.node.binding = ref.scope.getBinding(ref.node.name);
    ref.node.binding?.referencePaths.push(ref);
  }
  for (const { id, path } of writes) {
    id.binding = path.scope.getBinding(id.name);
    id.binding?.constantViolations.push(path);
  }
  return root;
}
