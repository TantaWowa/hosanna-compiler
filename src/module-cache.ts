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
import { captureDeclarations, restoreDeclarations, type DeclarationMetadata } from './declaration-cache.js';
import type { HsFile } from './HsFile.js';
import type { HsDiagnostic } from './interfaces.js';
import type { Program } from './Program.js';

interface Fragment {
  sources: string[];
  chunks: [sourceIndex: number, line: number, column: number, text: string, name?: string][];
}

interface FileAnalysis {
  hash: string;
  signature?: string;
  owners?: MapOwner[];
  declarations?: DeclarationMetadata;
}

interface Entry {
  startTemp: number;
  temps: number;
  startSwitch: number;
  switches: number;
  diagnostics: Omit<HsDiagnostic, 'file'>[];
  fragment?: Fragment;
}

interface Snapshot {
  moduleNames: [string, string][];
  analysis: [string, FileAnalysis][];
  structuralReads: string[];
  constructors: [string, string[]][];
  entries: [string, Entry][];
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

function declarationSignature(file: ts.SourceFile, checker: ts.TypeChecker) {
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
  return digest(JSON.stringify(pieces));
}

function hasLocalDeclarations(node: ts.Node): boolean {
  return isNestedType(node) || !!ts.forEachChild(node, hasLocalDeclarations);
}

function sharedInputs(program: Program) {
  const modules = new Map<HsFile, ts.SourceFile>();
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
    if (local) modules.set(file, source);
    hasher.update(JSON.stringify([source.fileName, local ? file.srcPath : null, local ? null : source.text]));
  }
  return { key: hasher.digest('hex'), modules };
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
  private readonly entries = new Map<HsFile, Entry>();
  private readonly previous = new Map<string, Entry>();
  private readonly analysis = new Map<string, FileAnalysis>();
  private readonly skippedBodies = new Set<HsFile>();
  private restoredDeclarations = 0;
  private startTemp = 0;
  private startSwitch = 0;
  private startDiagnostics = 0;
  private reused = 0;

  constructor(program: Program, private state: TranspileState, previous?: ModuleCacheInfo) {
    const { key, modules } = sharedInputs(program);
    this.key = key;
    this.fileName = moduleCachePath(program.config.cwd, program.config.outDir);
    const snapshot = previous?.inputs === key ? this.readSnapshot(previous) : undefined;
    const cached = new Map(snapshot?.analysis);
    const checker = program.tsProgram.tsProgram.getTypeChecker();
    const changed = new Set<string>();
    let compatible = !!snapshot;
    for (const file of program.getFiles()) {
      if (!file.needsTranpsile) continue;
      const analysis: FileAnalysis = { hash: digest(file.fileContents) };
      this.analysis.set(file.srcPath, analysis);
      const old = cached.get(file.srcPath);
      if (old?.hash === analysis.hash) continue;
      changed.add(file.srcPath);
      changed.add(file.resolvedSourcePath);
      const source = modules.get(file);
      if (compatible && source) {
        analysis.signature = declarationSignature(source, checker);
        compatible = old?.signature === analysis.signature;
      }
    }
    if (!compatible) {
      for (const [file, source] of modules) {
        this.analysis.get(file.srcPath).signature ??= declarationSignature(source, checker);
      }
      return;
    }
    for (const [name, analysis] of cached) {
      if (!changed.has(name)) this.analysis.set(name, analysis);
    }
    this.structuralReads = new Set(snapshot.structuralReads);
    this.previous = new Map(snapshot.entries);
    state.moduleManager.restoreModuleNames(snapshot.moduleNames);
    if (this.structuralReads.size) console.info(`Reused ${this.structuralReads.size} structural interface reads`);
    this.invalidate(program, changed, new Map(snapshot.constructors));
  }

  private readSnapshot(previous: ModuleCacheInfo) {
    try {
      const bytes = readFileSync(this.fileName);
      if (digest(bytes) !== previous.checksum) return;
      return JSON.parse(inflateRawSync(bytes).toString()) as Snapshot;
    } catch {
      console.debug('BrightScript cache unavailable');
    }
  }

  private invalidate(program: Program, changed: Set<string>, constructors: Map<string, string[]>) {
    for (const name of changed) this.previous.delete(name);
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
      }
    }
    for (const name of emit) {
      for (const parent of constructors.get(name) ?? []) emit.add(parent);
      const entry = this.previous.get(name);
      if (entry) entry.fragment = undefined;
    }
  }

  startFile(file: HsFile) {
    const analysis = this.analysis.get(file.srcPath);
    const restored = this.state.privateMapIteration.startFile(analysis?.owners, file.tsProgram);
    if (!restored || !analysis?.declarations) return false;
    if (!file.isExcludedFromPlatform && !this.previous.get(file.srcPath)?.fragment) return false;
    restoreDeclarations(file, this.state, analysis.declarations);
    this.skippedBodies.add(file);
    this.restoredDeclarations++;
    return true;
  }

  finishFile(file: HsFile) {
    const owners = this.state.privateMapIteration.finishFile();
    if (this.skippedBodies.has(file)) return;
    const analysis = this.analysis.get(file.srcPath);
    analysis.owners = owners;
    analysis.declarations = owners && !file.diagnostics.length && !file.hasSharedClosureAssignments && !hasLocalDeclarations(file.tsSourceFile)
      ? captureDeclarations(file, this.state) : undefined;
  }

  restore(file: HsFile): 'reused' | 'prepare-body' | 'emit' {
    this.startTemp = getTempVariableCount();
    this.startSwitch = this.state.switchStatementCount;
    this.startDiagnostics = file.diagnostics.length;
    const entry = this.previous.get(file.srcPath);
    if (!entry?.fragment || (entry.temps && entry.startTemp !== this.startTemp) ||
      (entry.switches && entry.startSwitch !== this.startSwitch)) {
      return this.skippedBodies.delete(file) ? 'prepare-body' : 'emit';
    }
    file.cachedSourceNode = new CachedSourceNode(entry.fragment);
    file.addDiagnostics(entry.diagnostics.map(d => ({ ...d, file })));
    advanceTempVariables(entry.temps);
    this.state.switchStatementCount += entry.switches;
    this.entries.set(file, entry);
    this.reused++;
    return 'reused';
  }

  record(file: HsFile) {
    if (file.isEmptyModule || file.isNotWriting || file.isExcludedFromPlatform) return;
    const diagnostics = file.diagnostics.slice(this.startDiagnostics).map(d => ({ ...d, file: undefined }));
    const analysis = this.analysis.get(file.srcPath);
    if (this.startDiagnostics && analysis) analysis.declarations = undefined;
    this.entries.set(file, {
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
      if (!constructor?.params.length) continue;
      const owner = constructor['tsNode']?.getSourceFile();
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
      const entries = Array.from(this.entries, ([file, entry]): [string, Entry] => {
        if (file.reportsOtherFiles || this.state.privateMapIteration.consumers.has(file.tsSourceFile)) entry.fragment = undefined;
        else entry.fragment ??= capture(file.sourceNode);
        return [file.srcPath, entry];
      });
      const data: Snapshot = {
        moduleNames: this.state.moduleManager.getModuleNames(),
        analysis: [...this.analysis],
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
      console.info(`Restored declaration metadata for ${this.restoredDeclarations} module${this.restoredDeclarations === 1 ? '' : 's'}`);
      console.info(`Skipped body analysis for ${this.skippedBodies.size} modules`);
      console.info(`Reused ${this.reused} of ${entries.length} BrightScript modules`);
      return { inputs: this.key, checksum: digest(bytes) };
    } catch {
      console.debug('Could not save BrightScript cache');
      return undefined;
    }
  }
}
