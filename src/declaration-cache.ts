import { traverseFast, type Node, type Statement } from './ir/index.js';
import ts from 'typescript';
import { interfaceForDispatch } from './emitter/ClassManager.js';
import { registerDeclaration } from './emitter/Emitter.js';
import { getInlineLiteralForModuleItem } from './emitter/module-const-inline.js';
import type { TranspileState } from './emitter/TranspileState.js';
import type { HsFile } from './HsFile.js';
import { ModuleItem } from './interfaces.js';
import { ClosureInfoFlag } from './typescript/TSProgram.js';

type DeclarationLink = [statement: number] | [statement: number, source: number, members: number[]];

export interface DeclarationMetadata {
  localTypes: boolean;
  declarations: DeclarationLink[];
  imports: [string, string][];
  literals: [string, string][];
  closures: string[];
  directives: HsFile['directiveMap'];
}

function declaration(statement: Statement) {
  return statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
    ? statement.declaration : statement;
}

function declarationNodes(file: HsFile, localTypes: boolean) {
  const program = file.ast.program;
  const source = file.tsSourceFile;
  if (!localTypes) return { statements: source.statements, body: program.body.map(declaration) };

  const statements: ts.Statement[] = [];
  const body: Node[] = [];
  function visit(node: ts.Node): boolean {
    if (ts.isClassLike(node) || ts.isModuleDeclaration(node) || ts.isEnumDeclaration(node)) return true;
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) statements.push(node);
    return ts.forEachChild(node, visit) ?? false;
  }
  for (const statement of source.statements) {
    statements.push(statement);
    if (ts.forEachChild(statement, visit)) return;
  }
  traverseFast(program, node => {
    if (node.type === 'TSInterfaceDeclaration' || node.type === 'TSEnumDeclaration' || node.type === 'ClassDeclaration') body.push(node);
  });
  return { statements, body };
}

export function captureDeclarations(file: HsFile, state: TranspileState, localTypes: boolean): DeclarationMetadata | undefined {
  if (file.ast?.type !== 'File' || file['hs-skip-module']) return;
  const declarations: DeclarationLink[] = [];
  const nodes = declarationNodes(file, localTypes);
  if (!nodes) return;
  const { statements, body } = nodes;
  for (let i = 0; i < body.length; i++) {
    const node = body[i];
    if (node?.type === 'TSEnumDeclaration') {
      declarations.push([i]);
    } else if (node?.type === 'ClassDeclaration' || node?.type === 'TSInterfaceDeclaration') {
      const source = node.type === 'ClassDeclaration' ? node.tsNode as ts.ClassDeclaration : interfaceForDispatch(node);
      const sourceIndex = statements.indexOf(source);
      if (!source?.members || sourceIndex < 0) return;
      if (node.type === 'ClassDeclaration' && !node['hsImportItem']) return;
      const members = node.body.body.map(member => source.members.indexOf(member['tsNode']));
      declarations.push([i, sourceIndex, members]);
    }
  }
  const closures: string[] = [];
  for (const statement of statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { name } of statement.declarationList.declarations) {
      if (ts.isIdentifier(name) && name[ClosureInfoFlag.RequiresClosureCall]) closures.push(name.text);
    }
  }
  const literals: [string, string][] = [];
  for (const [name, item] of file.moduleItems) {
    if (item.declarationKind !== 'const') continue;
    const literal = getInlineLiteralForModuleItem(item);
    if (literal !== null) literals.push([name, literal]);
  }
  const imports = Array.from(state.moduleManager.importMap.get(file.moduleName) ?? []);
  return { localTypes, declarations, imports, literals, closures, directives: file.directiveMap };
}

function link(node: Node, source: ts.Node) {
  node.tsNode = source;
  source.irNode = node;
}

export function restoreDeclarations(file: HsFile, state: TranspileState, metadata: DeclarationMetadata) {
  const program = file.ast.program;
  const { statements, body } = declarationNodes(file, metadata.localTypes);
  file.hasNestedTypes = metadata.localTypes;
  file.directiveMap = metadata.directives;
  if (Object.keys(file.directiveMap).length) file.buildSuppressionMap();
  for (const statement of statements) {
    if (ts.isInterfaceDeclaration(statement)) state.tsInfo.interfaces[statement.name.text] = statement;
    if (ts.isTypeAliasDeclaration(statement)) state.tsInfo.types[statement.name.text] = statement;
    if (metadata.closures.length && ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && metadata.closures.includes(name.text)) name[ClosureInfoFlag.RequiresClosureCall] = true;
      }
    }
  }
  state.moduleManager.registerModule(file, program);
  if (metadata.imports.length) state.moduleManager.importMap.set(file.moduleName, new Map(metadata.imports));
  for (const [name, literal] of metadata.literals) {
    const item = new ModuleItem(name, name, file.moduleName, undefined);
    item.inlineLiteral = literal;
    file.moduleItems.set(name, item);
  }
  for (const [index, sourceIndex, members] of metadata.declarations) {
    const node = body[index];
    if (node.type === 'ClassDeclaration' || node.type === 'TSInterfaceDeclaration') {
      const source = statements[sourceIndex] as ts.ClassDeclaration | ts.InterfaceDeclaration;
      link(node, source);
      if (node.type === 'ClassDeclaration') {
        const name = node.id.name;
        node['hsImportItem'] = new ModuleItem(name, name, file.moduleName, undefined);
      }
      for (let i = 0; i < members.length; i++) {
        if (members[i] >= 0) link(node.body.body[i], source.members[members[i]]);
      }
    }
    registerDeclaration(node, state);
  }
}
