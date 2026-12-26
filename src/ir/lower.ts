import ts from 'typescript';
import { runtimeParameters } from '../typescript/runtime-parameters.js';
import type * as ir from './nodes.js';
import { attachComments, skipTrivia } from './comments.js';

type Key = ir.Expression | ir.PrivateName;
type Attributes = Pick<
  ir.ClassProperty,
  'static' | 'readonly' | 'abstract' | 'declare' | 'override' | 'accessibility' | 'decorators'
>;

function flags(node: ts.Declaration) {
  return ts.getCombinedModifierFlags(node);
}

function access(modifiers: ts.ModifierFlags): Attributes['accessibility'] {
  if (modifiers & ts.ModifierFlags.Private) return 'private';
  if (modifiers & ts.ModifierFlags.Public) return 'public';
  if (modifiers & ts.ModifierFlags.Protected) return 'protected';
}

function literalType(kind: ts.SyntaxKind): ir.TypeSyntax['type'] {
  switch (kind) {
    case ts.SyntaxKind.AnyKeyword:
      return 'TSAnyKeyword';
    case ts.SyntaxKind.StringKeyword:
      return 'TSStringKeyword';
    case ts.SyntaxKind.BooleanKeyword:
      return 'TSBooleanKeyword';
    case ts.SyntaxKind.NumberKeyword:
      return 'TSNumberKeyword';
    case ts.SyntaxKind.VoidKeyword:
      return 'TSVoidKeyword';
    case ts.SyntaxKind.NullKeyword:
      return 'TSNullKeyword';
    case ts.SyntaxKind.UndefinedKeyword:
      return 'TSUndefinedKeyword';
    case ts.SyntaxKind.ThisType:
      return 'TSThisType';
    case ts.SyntaxKind.UnknownKeyword:
      return 'TSUnknownKeyword';
    case ts.SyntaxKind.NeverKeyword:
      return 'TSNeverKeyword';
    case ts.SyntaxKind.ObjectKeyword:
      return 'TSObjectKeyword';
    case ts.SyntaxKind.TypeQuery:
      return 'TSTypeQuery';
    case ts.SyntaxKind.FunctionType:
      return 'TSFunctionType';
    case ts.SyntaxKind.ConstructorType:
      return 'TSConstructorType';
    case ts.SyntaxKind.ImportType:
      return 'TSImportType';
    case ts.SyntaxKind.TupleType:
      return 'TSTupleType';
    default:
      return 'ErasedType';
  }
}

export class LoweringError extends Error {
  constructor(
    message: string,
    readonly loc: ir.SourceLocation
  ) {
    super(message);
  }
}

export function lowerFile(source: ts.SourceFile, asyncEnabled = false): ir.File {
  return new Lowerer(source, asyncEnabled).lower();
}

class SourceRange implements ir.SourceLocation {
  filename: string | undefined = undefined;

  constructor(
    readonly start: ir.Position,
    private readonly endOffset: number,
    private readonly source: ts.SourceFile
  ) {}

  get end(): ir.Position {
    const { line, character } = this.source.getLineAndCharacterOfPosition(this.endOffset);
    return { line: line + 1, column: character, index: this.endOffset };
  }

  toJSON() {
    return { start: this.start, end: this.end, filename: this.filename };
  }
}

class Lowerer {
  private readonly text = this.source.text;
  private readonly lines = this.source.getLineStarts();
  private line = 0;
  private readonly literals: ts.Node[] = [];

  constructor(
    private readonly source: ts.SourceFile,
    private readonly asyncEnabled: boolean
  ) {}

  lower(): ir.File {
    const directives: ir.Directive[] = [];
    const program = this.make(
      this.source,
      {
        type: 'Program',
        sourceType: 'module' as const,
        body: this.statements(this.source.statements, directives),
        directives,
      },
      0
    );
    const file = this.make(this.source, { type: 'File', program, comments: [] }, 0);
    attachComments(file, this.source, this.literals, index => this.position(index));
    return file;
  }

  private position(index: number): ir.Position {
    const starts = this.lines;
    let i = this.line;
    if (starts[i] > index || starts[i + 1] <= index) {
      if (starts[i] <= index && !(starts[i + 2] <= index)) i++;
      else if (i && starts[i - 1] <= index && starts[i] > index) i--;
      else i = this.source.getLineAndCharacterOfPosition(index).line;
      this.line = i;
    }
    return { line: i + 1, column: index - starts[i], index };
  }

  private location(start: number, end: number): ir.SourceLocation {
    return new SourceRange(this.position(start), end, this.source);
  }

  private make<T extends { type: ir.Node['type'] }>(
    source: ts.Node,
    fields: T,
    start = source.getStart(this.source),
    end = source.end
  ): T & ir.Origin {
    const node = fields as T & ir.Origin;
    node.start = start;
    node.end = end;
    node.loc = this.location(start, end);
    node.tsNode = source;
    switch (node.type) {
      case 'ClassDeclaration':
      case 'ClassProperty':
      case 'ClassMethod':
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
      case 'AssignmentExpression':
      case 'CallExpression':
      case 'OptionalCallExpression':
      case 'TSInterfaceDeclaration':
      case 'TSMethodSignature':
      case 'TSPropertySignature':
        source.irNode = node as ir.Node;
    }
    return node;
  }

  private id(node: ts.Identifier): ir.Identifier {
    const start = node.getStart(this.source);
    return {
      type: 'Identifier',
      name: node.text,
      start,
      end: node.end,
      loc: this.location(start, node.end),
      tsNode: node,
      role: undefined,
      binding: undefined,
    };
  }

  private privateName(node: ts.PrivateIdentifier): ir.PrivateName {
    const id = this.make(node, { type: 'Identifier', name: node.text.slice(1) }, node.getStart(this.source) + 1);
    return this.make(node, { type: 'PrivateName', id });
  }

  private string(node: ts.StringLiteralLike): ir.StringLiteral {
    this.literals.push(node);
    return this.make(node, {
      type: 'StringLiteral',
      value: node.text,
      extra: { raw: node.getText(this.source), rawValue: node.text },
    });
  }

  private key(name: ts.PropertyName): Key {
    if (ts.isComputedPropertyName(name)) return this.expression(name.expression);
    if (ts.isPrivateIdentifier(name)) return this.privateName(name);
    return this.expression(name);
  }

  private entity(name: ts.EntityName): ir.Identifier | ir.TSQualifiedName {
    if (ts.isIdentifier(name)) return this.id(name);
    return this.make(name, { type: 'TSQualifiedName', left: this.entity(name.left), right: this.id(name.right) });
  }

  private annotation(node: ts.TypeNode | undefined): ir.TSTypeAnnotation | undefined {
    if (!node) return;
    const colon = this.text.lastIndexOf(':', node.pos - 1);
    return this.make(
      node,
      { type: 'TSTypeAnnotation', typeAnnotation: this.type(node) },
      colon >= node.parent.pos ? colon : node.pos
    );
  }

  private typeArgs(args: ts.NodeArray<ts.TypeNode> | undefined): ir.TypeParameters | undefined {
    if (!args) return;
    return this.make(
      args[0]?.parent ?? this.source,
      { type: 'TSTypeParameterInstantiation', params: args.map(node => this.type(node)) },
      args.pos - 1,
      this.text.indexOf('>', args.end) + 1
    );
  }

  private constraints(
    node: ts.SignatureDeclaration | ts.ClassLikeDeclaration | ts.InterfaceDeclaration | ts.TypeAliasDeclaration
  ): ir.TypeParameters | undefined {
    const args = node.typeParameters;
    if (!args) return;
    const params: ir.TypeSyntax[] = [];
    for (const arg of args) {
      if (arg.constraint) params.push(this.type(arg.constraint));
      if (arg.default) params.push(this.type(arg.default));
    }
    if (!params.length) return;
    return this.make(
      node,
      { type: 'TSTypeParameterDeclaration', params },
      args.pos - 1,
      this.text.indexOf('>', args.end) + 1
    );
  }

  private nestedTypes(node: ts.Node): ir.TypeSyntax[] {
    const children: ir.TypeSyntax[] = [];
    const collect = (child: ts.Node) => {
      if (ts.isTypeNode(child)) children.push(this.type(child));
      else ts.forEachChild(child, collect);
    };
    ts.forEachChild(node, collect);
    return children;
  }

  private type(node: ts.TypeNode): ir.TypeSyntax {
    if (ts.isTypeReferenceNode(node)) {
      return this.make(node, {
        type: 'TSTypeReference',
        typeName: this.entity(node.typeName),
        typeParameters: this.typeArgs(node.typeArguments),
      });
    }
    if (ts.isArrayTypeNode(node))
      return this.make(node, { type: 'TSArrayType', elementType: this.type(node.elementType) });
    if (ts.isLiteralTypeNode(node) && node.literal.kind !== ts.SyntaxKind.NullKeyword) {
      return this.make(node, { type: 'TSLiteralType', literal: this.expression(node.literal) });
    }
    if (ts.isTypeLiteralNode(node)) {
      return this.make(node, { type: 'TSTypeLiteral', members: node.members.map(m => this.typeMember(m)) });
    }
    if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) {
      return this.make(node, {
        type: ts.isUnionTypeNode(node) ? 'TSUnionType' : 'TSIntersectionType',
        types: node.types.map(t => this.type(t)),
      });
    }
    if (ts.isExpressionWithTypeArguments(node)) {
      return this.make(node, {
        type: 'TSExpressionWithTypeArguments',
        expression: this.expression(node.expression),
        typeParameters: this.typeArgs(node.typeArguments),
      });
    }
    if (ts.isLiteralTypeNode(node)) return this.make(node, { type: 'TSNullKeyword' });
    if (ts.isTemplateLiteralTypeNode(node)) {
      this.literals.push(node.head);
      for (const span of node.templateSpans) this.literals.push(span.literal);
    }
    const type = literalType(node.kind);
    switch (type) {
      case 'TSFunctionType':
      case 'TSConstructorType':
      case 'TSImportType':
      case 'TSTupleType':
      case 'TSTypeQuery':
      case 'ErasedType':
        return this.make(node, { type, children: this.nestedTypes(node) });
      default:
        return this.make(node, { type }) as ir.TypeSyntax;
    }
  }

  private typeMember(member: ts.TypeElement): ir.TypeMember {
    const key = member.name && (this.key(member.name) as ir.Expression);
    const computed = !!member.name && ts.isComputedPropertyName(member.name);
    const optional = !!member.questionToken;
    if (ts.isPropertySignature(member)) {
      return this.make(member, {
        type: 'TSPropertySignature',
        key,
        computed,
        optional,
        readonly: !!(flags(member) & ts.ModifierFlags.Readonly),
        typeAnnotation: this.annotation(member.type),
      });
    }
    const type = ts.isIndexSignatureDeclaration(member)
      ? 'TSIndexSignature'
      : ts.isConstructSignatureDeclaration(member)
        ? 'TSConstructSignatureDeclaration'
        : ts.isCallSignatureDeclaration(member)
          ? 'TSCallSignatureDeclaration'
          : 'TSMethodSignature';
    const signature = member as ts.SignatureDeclaration;
    const kind = ts.isGetAccessorDeclaration(member) ? 'get' : ts.isSetAccessorDeclaration(member) ? 'set' : 'method';
    return this.make(member, {
      type,
      key,
      computed,
      optional,
      kind,
      typeParameters: this.constraints(signature),
      parameters: signature.parameters.map(p => this.parameter(p)),
      typeAnnotation: this.annotation(signature.type),
    });
  }

  private attributes(node: ts.Declaration): Attributes {
    const modifiers = flags(node);
    const decorators = ts.canHaveDecorators(node)
      ? ts.getDecorators(node)?.map(d => this.make(d, { type: 'Decorator', expression: this.expression(d.expression) }))
      : undefined;
    return {
      accessibility: access(modifiers),
      decorators,
      static: !!(modifiers & ts.ModifierFlags.Static),
      readonly: !!(modifiers & ts.ModifierFlags.Readonly),
      abstract: !!(modifiers & ts.ModifierFlags.Abstract),
      declare: !!(modifiers & ts.ModifierFlags.Ambient),
      override: !!(modifiers & ts.ModifierFlags.Override),
    };
  }

  private binding(
    name: ts.BindingName,
    annotation?: ts.TypeNode,
    optional?: ts.QuestionToken
  ): ir.Identifier | ir.ArrayPattern | ir.ObjectPattern {
    let binding: ir.Identifier | ir.ArrayPattern | ir.ObjectPattern;
    if (ts.isIdentifier(name)) binding = this.id(name);
    else if (ts.isArrayBindingPattern(name)) {
      binding = this.make(name, {
        type: 'ArrayPattern',
        elements: name.elements.map(el => (ts.isOmittedExpression(el) ? null : this.bindingElement(el))),
      });
    } else {
      binding = this.make(name, {
        type: 'ObjectPattern',
        properties: name.elements.map(el => {
          if (el.dotDotDotToken) return this.make(el, { type: 'RestElement', argument: this.binding(el.name) });
          const key = el.propertyName
            ? (this.key(el.propertyName) as ir.Expression)
            : this.id(el.name as ts.Identifier);
          return this.make(el, {
            type: 'ObjectProperty',
            key,
            value: this.bindingElement(el) as ir.Identifier | ir.Pattern,
            computed: !!el.propertyName && ts.isComputedPropertyName(el.propertyName),
            shorthand: !el.propertyName,
          });
        }),
      });
    }
    if (annotation || optional) {
      binding.typeAnnotation = this.annotation(annotation);
      if (optional) binding.optional = true;
      binding.end = (annotation ?? optional).end;
      binding.loc = new SourceRange(binding.loc.start, binding.end, this.source);
    }
    return binding;
  }

  private bindingElement(node: ts.BindingElement): ir.LValue {
    const left = this.binding(node.name);
    if (node.dotDotDotToken) return this.make(node, { type: 'RestElement', argument: left });
    if (!node.initializer) return left;
    return this.make(node, { type: 'AssignmentPattern', left, right: this.expression(node.initializer) }, left.start);
  }

  private parameter(node: ts.ParameterDeclaration): ir.Parameter {
    if (node.dotDotDotToken) {
      return this.make(
        node,
        { type: 'RestElement', argument: this.binding(node.name), typeAnnotation: this.annotation(node.type) },
        node.dotDotDotToken.getStart(this.source)
      );
    }
    const left = this.binding(node.name, node.type, node.questionToken);
    left.tsNode = node.initializer || node.modifiers?.length ? node.name : node;
    const parameter = node.initializer
      ? this.make(node, { type: 'AssignmentPattern', left, right: this.expression(node.initializer) }, left.start)
      : left;
    if (ts.isParameterPropertyDeclaration(node, node.parent)) {
      return this.make(node, {
        type: 'TSParameterProperty',
        ...this.attributes(node),
        parameter: parameter as ir.Identifier | ir.AssignmentPattern,
      });
    }
    return parameter;
  }

  private callable(node: ts.FunctionLikeDeclaration) {
    return {
      typeParameters: this.constraints(node),
      params: runtimeParameters(node.parameters).map(param => this.parameter(param)),
      generator: !!node.asteriskToken,
      async: !!(flags(node) & ts.ModifierFlags.Async),
      returnType: this.annotation(node.type),
    };
  }

  private classMember(node: ts.ClassElement): ir.ClassMember {
    if (ts.isClassStaticBlockDeclaration(node))
      return this.make(node, { type: 'StaticBlock', body: this.statements(node.body.statements) });
    if (ts.isIndexSignatureDeclaration(node)) return this.typeMember(node);
    const attributes = this.attributes(node);
    const computed = !!node.name && ts.isComputedPropertyName(node.name);
    if (ts.isAutoAccessorPropertyDeclaration(node)) {
      return this.unsupported(node, 'Auto-accessor properties are not supported.');
    }
    if (ts.isPropertyDeclaration(node)) {
      const key = this.key(node.name);
      const fields = {
        ...attributes,
        computed,
        optional: !!node.questionToken,
        definite: !!node.exclamationToken,
        value: this.expression(node.initializer),
        typeAnnotation: this.annotation(node.type),
      };
      if (key.type === 'PrivateName') return this.make(node, { type: 'ClassPrivateProperty', key, ...fields });
      return this.make(node, { type: 'ClassProperty', key, ...fields });
    }
    if (!ts.isMethodDeclaration(node) && !ts.isConstructorDeclaration(node) && !ts.isAccessor(node)) {
      return this.unsupported(node);
    }
    const kind: ir.ClassMethod['kind'] = ts.isGetAccessorDeclaration(node)
      ? 'get'
      : ts.isSetAccessorDeclaration(node)
        ? 'set'
        : ts.isConstructorDeclaration(node)
          ? 'constructor'
          : 'method';
    let key: Key;
    if (ts.isConstructorDeclaration(node)) {
      const modifiers = node.modifiers;
      const start = modifiers?.length
        ? skipTrivia(this.text, modifiers[modifiers.length - 1].end)
        : node.getStart(this.source);
      key = this.make(node, { type: 'Identifier', name: 'constructor' }, start, start + 11);
      key.tsNode = undefined;
    } else {
      key = this.key(node.name);
    }
    const fields = { ...attributes, ...this.callable(node), kind, computed, optional: !!node.questionToken };
    if (!node.body) return this.make(node, { type: 'TSDeclareMethod', key: key as ir.Expression, ...fields });
    const body = this.block(node.body, true);
    if (key.type === 'PrivateName') return this.make(node, { type: 'ClassPrivateMethod', key, ...fields, body });
    return this.make(node, { type: 'ClassMethod', key, ...fields, body });
  }

  private classFields(node: ts.ClassLikeDeclaration) {
    const base = node.heritageClauses?.find(c => c.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
    const interfaces = node.heritageClauses?.find(c => c.token === ts.SyntaxKind.ImplementsKeyword);
    const body: ir.ClassMember[] = [];
    for (const member of node.members) {
      if (!ts.isSemicolonClassElement(member)) body.push(this.classMember(member));
    }
    return {
      ...this.attributes(node),
      id: node.name && this.id(node.name),
      typeParameters: this.constraints(node),
      superClass: base && this.expression(base.expression),
      superTypeParameters: base && this.typeArgs(base.typeArguments),
      implements: interfaces?.types.map(t => this.type(t)),
      body: this.make(node, { type: 'ClassBody', body }, node.members.pos - 1),
    };
  }

  private objectMember(node: ts.ObjectLiteralElementLike): ir.ObjectProperty | ir.ObjectMethod | ir.SpreadElement {
    if (ts.isSpreadAssignment(node))
      return this.make(node, { type: 'SpreadElement', argument: this.expression(node.expression) });
    const computed = ts.isComputedPropertyName(node.name);
    const key = this.key(node.name) as ir.Expression;
    if (ts.isMethodDeclaration(node) || ts.isAccessor(node)) {
      const kind = ts.isGetAccessorDeclaration(node) ? 'get' : ts.isSetAccessorDeclaration(node) ? 'set' : 'method';
      return this.make(node, {
        type: 'ObjectMethod',
        key,
        kind,
        computed,
        ...this.callable(node),
        body: this.block(node.body, true),
      });
    }
    const shorthand = ts.isShorthandPropertyAssignment(node);
    const value = shorthand ? this.id(node.name) : this.expression(node.initializer);
    if (shorthand) {
      key.tsNode = node;
      value.tsNode = node;
    }
    return this.make(node, { type: 'ObjectProperty', key, value, computed, shorthand });
  }

  private templateElement(node: ts.TemplateLiteralLikeNode, tail: boolean): ir.TemplateElement {
    const start = node.getStart(this.source) + 1;
    const end = node.end - (tail ? 1 : 2);
    this.literals.push(node);
    const raw = this.text.slice(start, end).replace(/\r\n?/g, '\n');
    return this.make(node, { type: 'TemplateElement', tail, value: { raw, cooked: node.text } }, start, end);
  }

  private template(node: ts.TemplateLiteral): ir.TemplateLiteral {
    const quasis: ir.TemplateElement[] = [];
    const expressions: ir.Expression[] = [];
    if (ts.isNoSubstitutionTemplateLiteral(node)) {
      quasis.push(this.templateElement(node, true));
    } else {
      quasis.push(this.templateElement(node.head, false));
      for (const span of node.templateSpans) {
        expressions.push(this.expression(span.expression));
        quasis.push(this.templateElement(span.literal, ts.isTemplateTail(span.literal)));
      }
    }
    return this.make(node, { type: 'TemplateLiteral', quasis, expressions });
  }

  private assignmentTarget(node: ts.Expression): ir.LValue {
    if (ts.isParenthesizedExpression(node)) return this.assignmentTarget(node.expression);
    if (ts.isArrayLiteralExpression(node)) {
      return this.make(node, {
        type: 'ArrayPattern',
        elements: node.elements.map(el => (ts.isOmittedExpression(el) ? null : this.assignmentTarget(el))),
      });
    }
    if (ts.isObjectLiteralExpression(node)) {
      const properties = node.properties.map(p => {
        if (ts.isSpreadAssignment(p))
          return this.make(p, { type: 'RestElement', argument: this.assignmentTarget(p.expression) });
        const prop = this.objectMember(p) as ir.ObjectProperty;
        if (ts.isShorthandPropertyAssignment(p) && p.objectAssignmentInitializer) {
          prop.value = this.make(p, {
            type: 'AssignmentPattern',
            left: prop.value as ir.Identifier,
            right: this.expression(p.objectAssignmentInitializer),
          });
        } else if (ts.isPropertyAssignment(p)) {
          prop.value = this.assignmentTarget(p.initializer) as ir.Pattern | ir.Expression;
        }
        return prop;
      });
      return this.make(node, { type: 'ObjectPattern', properties });
    }
    if (ts.isSpreadElement(node))
      return this.make(node, { type: 'RestElement', argument: this.assignmentTarget(node.expression) });
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      return this.make(node, {
        type: 'AssignmentPattern',
        left: this.assignmentTarget(node.left),
        right: this.expression(node.right),
      });
    }
    return this.expression(node) as ir.LValue;
  }

  private binary(node: ts.BinaryExpression): ir.Expression {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.CommaToken) {
      const expressions: ir.Expression[] = [];
      let left: ts.Expression = node;
      while (ts.isBinaryExpression(left) && left.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        expressions.push(this.expression(left.right));
        left = left.left;
      }
      expressions.push(this.expression(left));
      return this.make(node, { type: 'SequenceExpression', expressions: expressions.reverse() });
    }
    const operator = ts.tokenToString(op);
    if (op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment) {
      return this.make(node, {
        type: 'AssignmentExpression',
        operator,
        left: this.assignmentTarget(node.left),
        right: this.expression(node.right),
      });
    }
    if (operator === '||' || operator === '&&' || operator === '??') {
      return this.make(node, {
        type: 'LogicalExpression',
        operator,
        left: this.expression(node.left),
        right: this.expression(node.right),
      });
    }
    const left = ts.isPrivateIdentifier(node.left) ? this.privateName(node.left) : this.expression(node.left);
    return this.make(node, { type: 'BinaryExpression', operator, left, right: this.expression(node.right) });
  }

  private argument(node: ts.Expression): ir.Expression | ir.SpreadElement {
    if (ts.isSpreadElement(node))
      return this.make(node, { type: 'SpreadElement', argument: this.expression(node.expression) });
    return this.expression(node);
  }

  private expression(node: ts.Expression | undefined): ir.Expression {
    if (!node) return;
    if (ts.isIdentifier(node)) return this.id(node);
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const object = this.expression(node.expression);
      const computed = ts.isElementAccessExpression(node);
      const property = computed ? this.expression(node.argumentExpression) : this.key(node.name);
      if (ts.isOptionalChain(node)) {
        return this.make(node, {
          type: 'OptionalMemberExpression',
          computed,
          object,
          property: property as ir.Expression,
          optional: !!node.questionDotToken,
        });
      }
      return this.make(node, { type: 'MemberExpression', computed, object, property });
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = this.expression(node.expression);
      const args = node.arguments?.map(arg => this.argument(arg)) ?? [];
      const typeParameters = this.typeArgs(node.typeArguments);
      if (ts.isNewExpression(node))
        return this.make(node, { type: 'NewExpression', callee, arguments: args, typeParameters });
      if (ts.isOptionalChain(node)) {
        return this.make(node, {
          type: 'OptionalCallExpression',
          callee,
          arguments: args,
          typeParameters,
          optional: !!node.questionDotToken,
        });
      }
      return this.make(node, { type: 'CallExpression', callee, arguments: args, typeParameters });
    }
    if (ts.isStringLiteral(node)) return this.string(node);
    if (ts.isNumericLiteral(node)) {
      const value = Number(node.text);
      return this.make(node, {
        type: 'NumericLiteral',
        value,
        extra: { raw: node.getText(this.source), rawValue: value },
      });
    }
    if (ts.isBinaryExpression(node)) return this.binary(node);
    if (ts.isObjectLiteralExpression(node))
      return this.make(node, { type: 'ObjectExpression', properties: node.properties.map(p => this.objectMember(p)) });
    if (ts.isArrayLiteralExpression(node)) {
      return this.make(node, {
        type: 'ArrayExpression',
        elements: node.elements.map(e => (ts.isOmittedExpression(e) ? null : this.argument(e))),
      });
    }
    if (ts.isParenthesizedExpression(node)) {
      const expression = this.expression(node.expression);
      expression.extra = { ...expression.extra, parenthesized: true };
      return expression;
    }
    if (ts.isArrowFunction(node)) {
      const options = this.callable(node);
      let body = ts.isBlock(node.body) ? this.block(node.body, true) : this.expression(node.body);
      if (this.asyncEnabled && options.async && body.type !== 'BlockStatement') {
        const result = this.make(node, { type: 'ReturnStatement', argument: body }, body.start, body.end);
        body = this.make(node, { type: 'BlockStatement', body: [result], directives: [] }, body.start, body.end);
      }
      return this.make(node, { type: 'ArrowFunctionExpression', ...options, body });
    }
    if (ts.isFunctionExpression(node)) {
      return this.make(node, {
        type: 'FunctionExpression',
        id: node.name && this.id(node.name),
        ...this.callable(node),
        body: this.block(node.body, true),
      });
    }
    if (ts.isConditionalExpression(node)) {
      return this.make(node, {
        type: 'ConditionalExpression',
        test: this.expression(node.condition),
        consequent: this.expression(node.whenTrue),
        alternate: this.expression(node.whenFalse),
      });
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      const operator = ts.tokenToString(node.operator);
      const argument = this.expression(node.operand);
      const prefix = ts.isPrefixUnaryExpression(node);
      if (operator === '++' || operator === '--') {
        return this.make(node, { type: 'UpdateExpression', operator, prefix, argument });
      }
      return this.make(node, { type: 'UnaryExpression', operator, prefix, argument });
    }
    if (ts.isVoidExpression(node) || ts.isTypeOfExpression(node) || ts.isDeleteExpression(node)) {
      const operator = ts.isVoidExpression(node) ? 'void' : ts.isTypeOfExpression(node) ? 'typeof' : 'delete';
      return this.make(node, {
        type: 'UnaryExpression',
        operator,
        prefix: true,
        argument: this.expression(node.expression),
      });
    }
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node)) {
      const type = ts.isAsExpression(node)
        ? 'TSAsExpression'
        : ts.isSatisfiesExpression(node)
          ? 'TSSatisfiesExpression'
          : 'TSTypeAssertion';
      return this.make(node, {
        type,
        expression: this.expression(node.expression),
        typeAnnotation: this.type(node.type),
      });
    }
    if (ts.isNonNullExpression(node))
      return this.make(node, { type: 'TSNonNullExpression', expression: this.expression(node.expression) });
    if (ts.isExpressionWithTypeArguments(node)) {
      return this.make(node, {
        type: 'TSInstantiationExpression',
        expression: this.expression(node.expression),
        typeParameters: this.typeArgs(node.typeArguments),
      });
    }
    if (ts.isAwaitExpression(node))
      return this.make(node, { type: 'AwaitExpression', argument: this.expression(node.expression) });
    if (ts.isYieldExpression(node))
      return this.make(node, {
        type: 'YieldExpression',
        argument: this.expression(node.expression),
        delegate: !!node.asteriskToken,
      });
    if (ts.isRegularExpressionLiteral(node)) {
      this.literals.push(node);
      const end = node.text.lastIndexOf('/');
      return this.make(node, {
        type: 'RegExpLiteral',
        pattern: node.text.slice(1, end),
        flags: node.text.slice(end + 1),
      });
    }
    if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) return this.template(node);
    if (ts.isTaggedTemplateExpression(node))
      return this.make(node, {
        type: 'TaggedTemplateExpression',
        tag: this.expression(node.tag),
        quasi: this.template(node.template),
      });
    if (ts.isBigIntLiteral(node)) return this.make(node, { type: 'BigIntLiteral', value: node.text.slice(0, -1) });
    if (ts.isClassExpression(node)) return this.make(node, { type: 'ClassExpression', ...this.classFields(node) });
    if (ts.isMetaProperty(node)) {
      const name = ts.tokenToString(node.keywordToken);
      const meta = this.make(
        node,
        { type: 'Identifier', name },
        node.getStart(this.source),
        node.getStart(this.source) + name.length
      );
      return this.make(node, { type: 'MetaProperty', meta, property: this.id(node.name) });
    }
    switch (node.kind) {
      case ts.SyntaxKind.ImportKeyword:
        return this.make(node, { type: 'Import' });
      case ts.SyntaxKind.ThisKeyword:
        return this.make(node, { type: 'ThisExpression' });
      case ts.SyntaxKind.SuperKeyword:
        return this.make(node, { type: 'Super' });
      case ts.SyntaxKind.NullKeyword:
        return this.make(node, { type: 'NullLiteral' });
      case ts.SyntaxKind.FalseKeyword:
      case ts.SyntaxKind.TrueKeyword:
        return this.make(node, { type: 'BooleanLiteral', value: node.kind === ts.SyntaxKind.TrueKeyword });
      default:
        return this.unsupported(node);
    }
  }

  private importDeclaration(node: ts.ImportDeclaration): ir.ImportDeclaration {
    const clause = node.importClause;
    const specifiers: ir.ImportDeclaration['specifiers'] = [];
    if (clause?.name) {
      specifiers.push(this.make(clause.name, { type: 'ImportDefaultSpecifier', local: this.id(clause.name) }));
    }
    const list = clause?.namedBindings;
    if (list && ts.isNamespaceImport(list)) {
      specifiers.push(this.make(list, { type: 'ImportNamespaceSpecifier', local: this.id(list.name) }));
    } else if (list && ts.isNamedImports(list)) {
      for (const item of list.elements) {
        const name = item.propertyName ?? item.name;
        const imported = ts.isIdentifier(name) ? this.id(name) : this.string(name);
        const local = this.id(item.name);
        if (!item.propertyName && !item.isTypeOnly) imported.tsNode = local.tsNode = item;
        const importKind = item.isTypeOnly ? 'type' : 'value';
        specifiers.push(this.make(item, { type: 'ImportSpecifier', local, imported, importKind }));
      }
    }
    const importKind = clause?.isTypeOnly ? 'type' : 'value';
    return this.make(node, {
      type: 'ImportDeclaration',
      specifiers,
      source: this.string(node.moduleSpecifier as ts.StringLiteral),
      importKind,
    });
  }

  private exportDeclaration(node: ts.ExportDeclaration): ir.ExportDeclaration {
    const source = node.moduleSpecifier && this.string(node.moduleSpecifier as ts.StringLiteral);
    const exportKind = node.isTypeOnly ? 'type' : 'value';
    if (!node.exportClause) return this.make(node, { type: 'ExportAllDeclaration', source, exportKind });
    const specifiers: ir.ExportSpecifier[] = [];
    if (ts.isNamedExports(node.exportClause)) {
      for (const item of node.exportClause.elements) {
        const name = item.propertyName ?? item.name;
        const local = this.id(name as ts.Identifier);
        const exported = ts.isIdentifier(item.name) ? this.id(item.name) : this.string(item.name);
        const kind = item.isTypeOnly ? 'type' : 'value';
        specifiers.push(this.make(item, { type: 'ExportSpecifier', local, exported, exportKind: kind }));
      }
    } else {
      const local = this.id(node.exportClause.name as ts.Identifier);
      specifiers.push(this.make(node.exportClause, { type: 'ExportSpecifier', local, exported: local, exportKind }));
    }
    return this.make(node, { type: 'ExportNamedDeclaration', specifiers, source, exportKind });
  }

  private variables(list: ts.VariableDeclarationList, source: ts.Node = list, start?: number): ir.VariableDeclaration {
    const kind =
      (list.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing
        ? 'await using'
        : list.flags & ts.NodeFlags.Using
          ? 'using'
          : list.flags & ts.NodeFlags.Const
            ? 'const'
            : list.flags & ts.NodeFlags.Let
              ? 'let'
              : 'var';
    const declarations = list.declarations.map(node => {
      const id = this.binding(node.name, node.type);
      if (id.end === node.end) id.tsNode = node;
      return this.make(node, {
        type: 'VariableDeclarator',
        id,
        init: this.expression(node.initializer),
        definite: !!node.exclamationToken,
      });
    });
    return this.make(source, { type: 'VariableDeclaration', kind, declarations }, start);
  }

  private declaration(node: ts.Statement, start: number): ir.Declaration {
    if (ts.isVariableStatement(node)) {
      const variables = this.variables(node.declarationList, node, start);
      variables.declare = !!node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword);
      return variables;
    }
    if (ts.isClassDeclaration(node))
      return this.make(node, { type: 'ClassDeclaration', ...this.classFields(node) }, start);
    if (ts.isFunctionDeclaration(node)) {
      const id = node.name && this.id(node.name);
      if (!node.body) {
        return this.make(
          node,
          {
            type: 'TSDeclareFunction',
            id,
            ...this.callable(node),
            declare: !!(flags(node) & ts.ModifierFlags.Ambient),
          },
          start
        );
      }
      return this.make(
        node,
        { type: 'FunctionDeclaration', id, ...this.callable(node), body: this.block(node.body, true) },
        start
      );
    }
    if (ts.isInterfaceDeclaration(node)) {
      const members = node.members.map(m => this.typeMember(m));
      const body = this.make(node, { type: 'TSInterfaceBody', body: members }, node.members.pos - 1);
      return this.make(
        node,
        {
          type: 'TSInterfaceDeclaration',
          id: this.id(node.name),
          body,
          typeParameters: this.constraints(node),
          declare: !!(flags(node) & ts.ModifierFlags.Ambient),
          extends: node.heritageClauses?.[0].types.map(t => this.type(t)),
        },
        start
      );
    }
    if (ts.isTypeAliasDeclaration(node)) {
      return this.make(
        node,
        {
          type: 'TSTypeAliasDeclaration',
          id: this.id(node.name),
          typeParameters: this.constraints(node),
          typeAnnotation: this.type(node.type),
          declare: !!(flags(node) & ts.ModifierFlags.Ambient),
        },
        start
      );
    }
    if (ts.isEnumDeclaration(node)) {
      const members = node.members.map(m => {
        const id = ts.isIdentifier(m.name) ? this.id(m.name) : this.string(m.name as ts.StringLiteral);
        return this.make(m, { type: 'TSEnumMember', id, initializer: this.expression(m.initializer) });
      });
      return this.make(
        node,
        {
          type: 'TSEnumDeclaration',
          id: this.id(node.name),
          members,
          const: !!(flags(node) & ts.ModifierFlags.Const),
          declare: !!(flags(node) & ts.ModifierFlags.Ambient),
        },
        start
      );
    }
    if (ts.isModuleDeclaration(node)) {
      const id = ts.isIdentifier(node.name) ? this.id(node.name) : this.string(node.name);
      const body =
        node.body &&
        (ts.isModuleBlock(node.body)
          ? this.make(node.body, { type: 'TSModuleBlock', body: this.statements(node.body.statements) })
          : (this.declaration(
              node.body as ts.ModuleDeclaration,
              node.body.getStart(this.source)
            ) as ir.TSModuleDeclaration));
      return this.make(
        node,
        { type: 'TSModuleDeclaration', id, body, declare: !!(flags(node) & ts.ModifierFlags.Ambient) },
        start
      );
    }
    if (ts.isImportEqualsDeclaration(node))
      return this.make(node, { type: 'TSImportEqualsDeclaration', id: this.id(node.name) }, start);
    return this.unsupported(node);
  }

  private block(node: ts.Block, functionBody = false): ir.BlockStatement {
    const directives: ir.Directive[] = [];
    const body = this.statements(node.statements, functionBody ? directives : undefined);
    return this.make(node, { type: 'BlockStatement', body, directives });
  }

  private statements(statements: readonly ts.Statement[], directives?: ir.Directive[]): ir.Statement[] {
    const body: ir.Statement[] = [];
    for (const node of statements) {
      if (directives && !body.length && ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)) {
        directives.push(this.make(node, { type: 'Directive', value: this.string(node.expression) }));
      } else {
        body.push(this.statement(node));
      }
    }
    return body;
  }

  private statement(node: ts.Statement): ir.Statement {
    if (ts.isExpressionStatement(node)) {
      const expression = this.expression(node.expression);
      if (node.end === expression.end && node.getStart(this.source) === expression.start) expression.tsNode = node;
      return this.make(node, { type: 'ExpressionStatement', expression });
    }
    if (ts.isBlock(node)) return this.block(node);
    if (ts.isDebuggerStatement(node)) return this.make(node, { type: 'DebuggerStatement' });
    if (ts.isEmptyStatement(node)) return this.make(node, { type: 'EmptyStatement' });
    if (ts.isReturnStatement(node))
      return this.make(node, { type: 'ReturnStatement', argument: this.expression(node.expression) });
    if (ts.isThrowStatement(node))
      return this.make(node, { type: 'ThrowStatement', argument: this.expression(node.expression) });
    if (ts.isIfStatement(node)) {
      return this.make(node, {
        type: 'IfStatement',
        test: this.expression(node.expression),
        consequent: this.statement(node.thenStatement),
        alternate: node.elseStatement && this.statement(node.elseStatement),
      });
    }
    if (ts.isForStatement(node)) {
      const init =
        node.initializer &&
        (ts.isVariableDeclarationList(node.initializer)
          ? this.variables(node.initializer)
          : this.expression(node.initializer));
      return this.make(node, {
        type: 'ForStatement',
        init,
        test: this.expression(node.condition),
        update: this.expression(node.incrementor),
        body: this.statement(node.statement),
      });
    }
    if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
      const left = ts.isVariableDeclarationList(node.initializer)
        ? this.variables(node.initializer)
        : this.assignmentTarget(node.initializer);
      const right = this.expression(node.expression);
      const body = this.statement(node.statement);
      if (ts.isForOfStatement(node))
        return this.make(node, { type: 'ForOfStatement', left, right, body, await: !!node.awaitModifier });
      return this.make(node, { type: 'ForInStatement', left, right, body });
    }
    if (ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      const type = ts.isWhileStatement(node) ? 'WhileStatement' : 'DoWhileStatement';
      return this.make(node, { type, test: this.expression(node.expression), body: this.statement(node.statement) });
    }
    if (ts.isContinueStatement(node) || ts.isBreakStatement(node)) {
      const type = ts.isContinueStatement(node) ? 'ContinueStatement' : 'BreakStatement';
      return this.make(node, { type, label: node.label && this.id(node.label) });
    }
    if (ts.isLabeledStatement(node))
      return this.make(node, {
        type: 'LabeledStatement',
        label: this.id(node.label),
        body: this.statement(node.statement),
      });
    if (ts.isSwitchStatement(node)) {
      const cases = node.caseBlock.clauses.map(clause =>
        this.make(clause, {
          type: 'SwitchCase',
          test: ts.isCaseClause(clause) ? this.expression(clause.expression) : null,
          consequent: this.statements(clause.statements),
        })
      );
      return this.make(node, { type: 'SwitchStatement', discriminant: this.expression(node.expression), cases });
    }
    if (ts.isTryStatement(node)) {
      const clause = node.catchClause;
      const param = clause?.variableDeclaration;
      const handler =
        clause &&
        this.make(clause, {
          type: 'CatchClause',
          param: param && this.binding(param.name, param.type),
          body: this.block(clause.block),
        });
      return this.make(node, {
        type: 'TryStatement',
        block: this.block(node.tryBlock),
        handler,
        finalizer: node.finallyBlock && this.block(node.finallyBlock),
      });
    }
    if (ts.isImportDeclaration(node)) return this.importDeclaration(node);
    if (ts.isExportDeclaration(node)) return this.exportDeclaration(node);
    if (ts.isExportAssignment(node)) {
      if (node.isExportEquals)
        return this.make(node, { type: 'TSExportAssignment', expression: this.expression(node.expression) });
      return this.make(node, { type: 'ExportDefaultDeclaration', declaration: this.expression(node.expression) });
    }
    const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    if (modifiers?.length && modifiers[0].kind === ts.SyntaxKind.ExportKeyword) {
      const isDefault = modifiers[1]?.kind === ts.SyntaxKind.DefaultKeyword;
      if (isDefault && (ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node)) && !node.name) {
        return this.unsupported(node, 'Default exports of classes and functions require a name.');
      }
      const prefix = modifiers[isDefault ? 1 : 0];
      const start =
        node.getStart(this.source) < modifiers[0].getStart(this.source)
          ? node.getStart(this.source)
          : skipTrivia(this.text, prefix.end);
      const declaration = this.declaration(node, start);
      if (isDefault) return this.make(node, { type: 'ExportDefaultDeclaration', declaration });
      const exportKind = ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) ? 'type' : 'value';
      return this.make(node, { type: 'ExportNamedDeclaration', declaration, exportKind, specifiers: [] });
    }
    return this.declaration(node, node.getStart(this.source));
  }

  private unsupported(node: ts.Node, message = 'Unsupported TypeScript syntax ' + ts.SyntaxKind[node.kind]): never {
    throw new LoweringError(message, {
      start: this.position(node.getStart(this.source)),
      end: this.position(node.end),
    });
  }
}
