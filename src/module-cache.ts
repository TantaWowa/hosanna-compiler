import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { SourceNode } from 'source-map';
import ts from 'typescript';
import { advanceTempVariables, getTempVariableCount } from './babel/BabelUtils.js';
import type { MapOwner } from './babel/PrivateMapIteration.js';
import type { TranspileState } from './babel/TranspileState.js';
import { getBuildOptions, moduleCachePath, type ModuleCacheInfo } from './build-cache.js';
import type { HsFile } from './HsFile.js';
import type { HsDiagnostic } from './interfaces.js';
import type { Program } from './Program.js';

interface Fragment {
  sources: string[];
  chunks: [sourceIndex: number, line: number, column: number, text: string, name?: string][];
}

interface Entry {
  owners?: MapOwner[];
  fullAnalysis: boolean;
  startTemp: number;
  temps: number;
  startSwitch: number;
  switches: number;
  diagnostics: Omit<HsDiagnostic, 'file'>[];
  fragment?: Fragment;
}

function digest(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex');
}

function isNestedType(node: ts.Node) {
  return (ts.isClassLike(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node) || ts.isTypeAliasDeclaration(node)) && !ts.isSourceFile(node.parent);
}

function affectsOtherModules(node: ts.Node): boolean {
  if (isNestedType(node) || (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)) return true;
  return ts.forEachChild(node, affectsOtherModules) ?? false;
}

function publicSource(file: ts.SourceFile, checker: ts.TypeChecker) {
  let start = 0;
  const pieces: (string | number)[] = [];
  function omitBody(node: ts.FunctionDeclaration | ts.MethodDeclaration) {
    if (!node.body || !node.name) return;
    const body = node.body;
    if (affectsOtherModules(body) || /hs:|eslint-disable/.test(file.text.slice(body.pos, body.end))) return;
    let inferred = 0;
    if (!node.type) {
      const signature = checker.getSignatureFromDeclaration(node);
      if (!signature || checker.getTypePredicateOfSignature(signature)) return;
      const type = checker.getReturnTypeOfSignature(signature);
      if (type !== checker.getNumberType() && type !== checker.getStringType() &&
        type !== checker.getBooleanType() && type !== checker.getVoidType()) return;
      inferred = type.flags;
    }
    pieces.push(file.text.slice(start, body.pos), inferred);
    start = body.end;
  }
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement)) omitBody(statement);
    if (ts.isClassDeclaration(statement)) {
      for (const member of statement.members) {
        if (ts.isMethodDeclaration(member)) omitBody(member);
      }
    }
  }
  pieces.push(file.text.slice(start));
  return pieces;
}

function hasLocalDeclarations(node: ts.Node): boolean {
  return isNestedType(node) || !!ts.forEachChild(node, hasLocalDeclarations);
}

function hashModuleInputs(program: Program) {
  const config = getBuildOptions(program.config);
  const typescript = program.tsProgram.tsProgram;
  const hasher = createHash('sha256');
  hasher.update(JSON.stringify([config, ts.version, typescript.getCompilerOptions(), getTempVariableCount()]));
  for (const file of program.getFiles()) {
    hasher.update(JSON.stringify([file.srcPath, file.destinationPkgPath, file.isExcludedFromPlatform, file.isNotWriting]));
  }
  for (const source of typescript.getSourceFiles()) {
    const file = program.getFile(source.fileName);
    const local = file?.needsTranpsile && file.fileContents === source.text && ts.isExternalModule(source);
    hasher.update(JSON.stringify([source.fileName, local ? publicSource(source, typescript.getTypeChecker()) : source.text]));
  }
  return hasher.digest('hex');
}

function capture(node: SourceNode): Fragment {
  const sources: string[] = [];
  const chunks: Fragment['chunks'] = [];
  node.walk((text, { source, line, column, name }) => {
    let index = sources.indexOf(source);
    if (index < 0) index = sources.push(source) - 1;
    const last = chunks[chunks.length - 1];
    if (last && last[0] === index && last[1] === line && last[2] === column && last[4] === name) {
      last[3] += text;
    } else {
      chunks.push([index, line, column, text, name]);
    }
  });
  return { sources, chunks };
}

class CachedSourceNode extends SourceNode {
  constructor(private fragment: Fragment) {
    super();
  }

  walk(visit: Parameters<SourceNode['walk']>[0]) {
    const { sources, chunks } = this.fragment;
    for (const [index, line, column, text, name] of chunks) {
      visit(text, { source: sources[index], line, column, name });
    }
  }
}

export class ModuleCache {
  readonly structuralReads?: ReadonlySet<string>;
  private readonly fileName: string;
  private readonly key: string;
  private readonly hashes = new Map<string, string>();
  private readonly entries = new Map<HsFile, Entry>();
  private readonly previous = new Map<string, Entry>();
  private readonly declarationsOnly = new Set<HsFile>();
  private readonly owners = new Map<HsFile, MapOwner[]>();
  private startTemp = 0;
  private startSwitch = 0;
  private startDiagnostics = 0;
  private reused = 0;

  constructor(program: Program, private state: TranspileState, previous?: ModuleCacheInfo) {
    this.key = hashModuleInputs(program);
    this.fileName = moduleCachePath(program.config.cwd, program.config.outDir);
    for (const file of program.getFiles()) {
      if (file.needsTranpsile) this.hashes.set(file.srcPath, digest(file.fileContents));
    }
    if (previous?.inputs !== this.key) return;
    let hashes: Map<string, string>;
    let constructors: Map<string, string[]>;
    try {
      const bytes = readFileSync(this.fileName);
      if (digest(bytes) !== previous.checksum) return;
      const data = JSON.parse(inflateRawSync(bytes).toString());
      hashes = new Map(data.hashes);
      constructors = new Map(data.constructors);
      this.structuralReads = new Set<string>(data.structuralReads);
      this.previous = new Map(data.entries);
    } catch {
      console.debug('BrightScript cache unavailable');
      return;
    }
    if (this.structuralReads.size) console.info(`Reused ${this.structuralReads.size} structural interface reads`);
    const changed = new Set<string>();
    for (const file of program.getFiles()) {
      if (!file.needsTranpsile) continue;
      if (hashes.get(file.srcPath) !== this.hashes.get(file.srcPath)) {
        changed.add(file.srcPath);
        changed.add(file.resolvedSourcePath);
        this.previous.delete(file.srcPath);
      }
    }
    const emit = new Set<string>();
    let earlierEdit = getTempVariableCount() !== 0;
    for (const file of program.getFiles()) {
      const entry = this.previous.get(file.srcPath);
      if (changed.has(file.srcPath) || entry?.fragment?.sources.some(source => changed.has(source))) {
        emit.add(file.srcPath);
        earlierEdit = true;
      } else if (!entry?.fragment) {
        if (entry) emit.add(file.srcPath);
      } else if (earlierEdit && (entry.temps || entry.switches)) {
        for (const parent of constructors.get(file.srcPath) ?? []) emit.add(parent);
      } else if (!entry.fullAnalysis) {
        this.declarationsOnly.add(file);
      }
    }
    for (const name of emit) {
      for (const parent of constructors.get(name) ?? []) emit.add(parent);
      const entry = this.previous.get(name);
      if (entry) entry.fragment = undefined;
    }
  }

  startFile(file: HsFile) {
    const entry = this.previous.get(file.srcPath);
    const restored = this.state.privateMapIteration.startFile(entry?.owners, file.tsProgram);
    if (!restored || !entry?.fragment) this.declarationsOnly.delete(file);
    return this.declarationsOnly.has(file);
  }

  finishFile(file: HsFile) {
    const owners = this.state.privateMapIteration.finishFile();
    if (owners) this.owners.set(file, owners);
  }

  restore(file: HsFile) {
    this.startTemp = getTempVariableCount();
    this.startSwitch = this.state.switchStatementCount;
    this.startDiagnostics = file.diagnostics.length;
    const entry = this.previous.get(file.srcPath);
    if (!entry?.fragment || (entry.temps && entry.startTemp !== this.startTemp) ||
      (entry.switches && entry.startSwitch !== this.startSwitch)) return false;
    file.cachedSourceNode = new CachedSourceNode(entry.fragment);
    file.addDiagnostics(entry.diagnostics.map(d => ({ ...d, file })));
    advanceTempVariables(entry.temps);
    this.state.switchStatementCount += entry.switches;
    this.entries.set(file, entry);
    this.reused++;
    return true;
  }

  record(file: HsFile) {
    if (file.isEmptyModule || file.isNotWriting || file.isExcludedFromPlatform) return;
    const diagnostics = file.diagnostics.slice(this.startDiagnostics).map(d => ({ ...d, file: undefined }));
    this.entries.set(file, {
      owners: this.owners.get(file),
      fullAnalysis: this.startDiagnostics > 0 || file.hasSharedClosureAssignments || hasLocalDeclarations(file.tsSourceFile),
      startTemp: this.startTemp,
      temps: getTempVariableCount() - this.startTemp,
      startSwitch: this.startSwitch,
      switches: this.state.switchStatementCount - this.startSwitch,
      diagnostics,
    });
  }

  private constructorDependencies() {
    const parents = new Map<string, string[]>();
    for (const [name, declaration] of this.state.classUtil.knownClasses) {
      if (!declaration.superClass || declaration.body.body.some(m => m.type === 'ClassMethod' && m.kind === 'constructor')) continue;
      const [constructor] = this.state.classUtil.getFunctionInParentChain(name, 'constructor');
      const owner = constructor?.['tsNode']?.getSourceFile();
      if (!owner) continue;
      const parent = this.state.program.getFile(owner.fileName);
      const child = declaration['file'] as HsFile;
      if (!parent || child === parent) continue;
      const list = parents.get(child.srcPath) ?? [];
      list.push(parent.srcPath);
      parents.set(child.srcPath, list);
    }
    return [...parents];
  }

  save(): ModuleCacheInfo | undefined {
    try {
      const entries = Array.from(this.entries, ([file, entry]) => {
        if (file.reportsOtherFiles || this.state.privateMapIteration.consumers.has(file.tsSourceFile)) entry.fragment = undefined;
        else entry.fragment ??= capture(file.sourceNode);
        return [file.srcPath, entry];
      });
      const data = {
        hashes: [...this.hashes],
        structuralReads: [...this.state.classUtil.structuralReads],
        constructors: this.constructorDependencies(),
        entries,
      };
      const bytes = deflateRawSync(JSON.stringify(data), { level: 1 });
      mkdirSync(path.dirname(this.fileName), { recursive: true });
      const temporary = this.fileName + '.' + randomUUID();
      try {
        writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx' });
        renameSync(temporary, this.fileName);
      } finally {
        rmSync(temporary, { force: true });
      }
      console.info(`Skipped body analysis for ${this.declarationsOnly.size} modules`);
      console.info(`Reused ${this.reused} of ${entries.length} BrightScript modules`);
      return { inputs: this.key, checksum: digest(bytes) };
    } catch {
      console.debug('Could not save BrightScript cache');
      return undefined;
    }
  }
}
