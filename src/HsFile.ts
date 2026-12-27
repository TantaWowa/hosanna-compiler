import * as path from 'path';
import {
  readFileSync,
  writeFileSync
} from 'fs';
import { ensureDirSync } from 'fs-extra';
import ts, { Diagnostic } from 'typescript';
import { EmissionNode, HsDiagnostic, ICodeModule, IProgram, ModuleItem } from './interfaces.js';
import { createRange, getExtension, replaceExtension } from './utils.js';
import type { ClassDeclaration, File, Node, Scope } from './ir/index.js';
import { RawSourceMap, SourceMapGenerator, SourceNode } from 'source-map';
import { chunks } from './emitter/EmitUtils.js';
import { writeIndividual } from './emitter/BundleWriter.js';
import { applyIndentation } from './lib/SourceIndentationUtil.js';
import { SourceGenerationOptions, TranspileOptions } from './HsConfig.js';
import { DiagnosticMessages } from './DiagnosticMessages.js';
import { TSProgram } from './typescript/TSProgram.js';
import { TranspileState } from './emitter/TranspileState.js';
import { addTranspileDiagnostic, resolveToHsCodes } from './diagnosticUtils.js';
import { sanitizeDisplayPath } from './diagnostic-path.js';
//import { __dirname } from './dirname.js';

export interface ISourceLocation {
  path: string;
  line: number;
  column: number;
}

export type HsSlowNodeDiagnostic = {
  node: Node;
  message: string;
}

export enum SlowCodeReason {
  UpdateOperatorsInLoop = 'Using ++ or -- as a prefix operator in a loop can cause performance issues',
}
export class HsFile implements ICodeModule {
  registerSlowNode(node: EmissionNode, reason: SlowCodeReason) {
    this.slowNodes.push({ node, message: reason });
  }

  public directiveMap: Record<number, string[]> = {};
  public suppressedDiagnostics: Record<number, Set<string>> = {};

  isExcludedFromPlatform: boolean;
  isNotWriting = false;
  requiresReceiverAbi?: boolean;
  receiverMethods?: string[];
  isExplicitInput = false;
  isErrorDetected: boolean;
  debugId: string;

  buildSuppressionMap(lineCount?: number) {
    this.suppressedDiagnostics = {};
    if (!Object.keys(this.directiveMap).length) return;
    const maxLine = lineCount ?? this.fileContents.split(/\r?\n/).length;
    const currentDisabledHsCodes = new Set<string>();

    // Process each line (1-based)
    for (let line = 1; line <= maxLine; line++) {
      if (!currentDisabledHsCodes.size && !this.directiveMap[line]) continue;
      const comments = this.directiveMap[line] || []; // directiveMap is 1-based
      const suppressedForThisLine = new Set<string>();

      // Process comments on this line
      for (const comment of comments) {
        const commentText = comment.trim().toLowerCase();

        // Existing HS handling (for consistency, integrate into this loop)
        if (commentText.includes('hs:ignore')) {
          suppressedForThisLine.add('*');
        } else if (commentText.match(/hs:\s*disable-next-line/)) {
          const codeMatch = commentText.match(/hs:\s*disable-next-line\s*(.+)/);
          const codes = codeMatch ? codeMatch[1].split(',').map(c => c.trim().toLowerCase()) : ['*'];
          const nextLine = line + 1;
          this.suppressedDiagnostics[nextLine] = this.suppressedDiagnostics[nextLine] || new Set();
          for (const token of codes) {
            this.suppressedDiagnostics[nextLine].add(token);
            // Accept the same mapped ESLint rule names as hs:disable.
            resolveToHsCodes(token).forEach(code => this.suppressedDiagnostics[nextLine].add(code));
          }
        } else if (commentText.match(/hs:\s*disable/)) {
          const codeMatch = commentText.match(/hs:\s*disable\s*(.+)/);
          const tokens = codeMatch ? codeMatch[1].split(',').map(c => c.trim()) : ['*'];
          for (const token of tokens) {
            resolveToHsCodes(token).forEach((code) => currentDisabledHsCodes.add(code));
          }
        } else if (commentText.match(/hs:\s*enable/)) {
          const codeMatch = commentText.match(/hs:\s*enable\s*(.+)/);
          const tokens = codeMatch ? codeMatch[1].split(',').map(c => c.trim()) : ['*'];
          if (tokens.some((t) => t.toLowerCase() === '*')) {
            currentDisabledHsCodes.clear();
          } else {
            for (const token of tokens) {
              resolveToHsCodes(token).forEach((code) => currentDisabledHsCodes.delete(code));
            }
          }
        }

        // ESLint handling
        if (commentText.match(/eslint-disable-next-line/)) {
          const ruleMatch = commentText.match(/eslint-disable-next-line\s*(.+)/);
          let rules = ruleMatch ? ruleMatch[1].split(',').map(r => r.trim()) : ['*'];
          rules = rules.map(rule => rule.replace(/^@hosanna-eslint\//, ''));
          const nextLine = line + 1;
          this.suppressedDiagnostics[nextLine] = this.suppressedDiagnostics[nextLine] || new Set();
          rules.forEach(rule => {
            resolveToHsCodes(rule).forEach((code) =>
              this.suppressedDiagnostics[nextLine].add(code)
            );
          });
        } else if (commentText.match(/eslint-disable/)) {
          const ruleMatch = commentText.match(/eslint-disable\s*(.+)/);
          let rules = ruleMatch ? ruleMatch[1].split(',').map(r => r.trim()) : ['*'];
          rules = rules.map(rule => rule.replace(/^@hosanna-eslint\//, ''));
          rules.forEach(rule => {
            resolveToHsCodes(rule).forEach((code) => currentDisabledHsCodes.add(code));
          });
        } else if (commentText.match(/eslint-enable/)) {
          const ruleMatch = commentText.match(/eslint-enable\s*(.+)/);
          let rules = ruleMatch ? ruleMatch[1].split(',').map(r => r.trim()) : ['*'];
          rules = rules.map(rule => rule.replace(/^@hosanna-eslint\//, ''));
          if (rules.some((r) => r === '*')) {
            currentDisabledHsCodes.clear();
          } else {
            rules.forEach(rule => {
              resolveToHsCodes(rule).forEach((code) => currentDisabledHsCodes.delete(code));
            });
          }
        }
      }

      // Apply current block suppressions to this line (merge with existing)
      currentDisabledHsCodes.forEach((code) => suppressedForThisLine.add(code));
      if (suppressedForThisLine.size > 0) {
        const existing = this.suppressedDiagnostics[line] ?? new Set();
        suppressedForThisLine.forEach((c) => existing.add(c));
        this.suppressedDiagnostics[line] = existing;
      }
    }
  }

  attachTsSourceFile(tsProgram: TSProgram): any {
    this.tsSourceFile = tsProgram.getSourceFile(this.resolvedSourcePath);
    if (!this.tsSourceFile) {
      console.debug(`Could not TS find source file for ${this.srcPath} using resolved source path, trying relative one`);
      this.tsSourceFile = tsProgram.getSourceFile(this.srcPath);
      if (!this.tsSourceFile) {
        console.debug(`Could not find TS source file for ${this.srcPath}`);
      }
    }
  }

  /*******************************************************************
   * Dependencies
   *******************************************************************/

  globalFile?: HsFile;
  program!: IProgram;

  /*******************************************************************
   * File Paths
   *******************************************************************/

  /**
   * Path of the source file relative to the root of the project
   */
  srcPath: string;

  /**
   * Extension of file, in final form
   */
  destinationExtension = '.brs';

  /**
   * Absolute path of the source file, on the file system
   */
  resolvedSourcePath: string;

  /**
   * Path of the output file relative to the root of the project
   */

  private _outPath: string;
  get outPath() {
    return this._outPath;
  }

  /**
   * Path of the output file, in the destination package
  */
  private _destinationPkgPath: string = '';
  get destinationPkgPath() {
    return this._destinationPkgPath;
  }

  /*******************************************************************
   * File Contents
   *******************************************************************/


  isTextFile = true;

  //public for hacky convenience!
  _fileContents: string;
  get fileContents(): string {
    if (!this._fileContents) {
      this.load();
    }
    return this._fileContents;
  }

  /*******************************************************************
   * Typescript support
   *******************************************************************/

  tsProgram: ts.Program;
  typeChecker: ts.TypeChecker;
  tsSourceFile: ts.SourceFile;


  /*******************************************************************
   * BrightScript output
   *******************************************************************/

  bundleMap?: RawSourceMap;
  private individualMap?: RawSourceMap;
  private generatedMap?: SourceMapGenerator;
  private deferredMap = false;

  get rawSourceMap(): RawSourceMap {
    return this.bundleMap ?? this.individualMap ?? this.sourceMap.toJSON();
  }

  get sourceMap(): SourceMapGenerator {
    if (!this.generatedMap && (this.deferredMap || this.bundleMap || this.individualMap)) {
      const options = this.bundleMap ? undefined : { file: this.resolvedSourcePath };
      this.generatedMap = this.sourceNode.toStringWithSourceMap(options).map;
    }
    this.individualMap = undefined;
    return this.generatedMap;
  }

  set sourceMap(value: SourceMapGenerator) {
    this.deferredMap = false;
    this.bundleMap = undefined;
    this.individualMap = undefined;
    this.generatedMap = value;
  }

  sourceNode: SourceNode;
  cachedSourceNode?: SourceNode;
  hasNestedTypes?: boolean;
  hasSharedClosureAssignments = false;
  reportsOtherFiles = false;
  ast?: File;
  readonly bindingScopes = new Set<Scope>();

  /*******************************************************************
   * Transpile support
   *******************************************************************/

  needsTranpsile = true;
  transpiledCode = '';

  /*******************************************************************
   * File bundling support
   *******************************************************************/

  scopeTags: string[] = [];
  parentFile?: HsFile;
  subFiles: HsFile[] = [];

  /*******************************************************************
   * Debug support
   *******************************************************************/

  isVirtual = false;
  virtualContents = '';



  /*******************************************************************
   * Module Support
   *******************************************************************/

  isEmptyModule: boolean;
  moduleName = '';
  modules: Set<string> = new Set(); // Track modules associated with this file
  moduleItemNames: Set<string> = new Set(); // Track modules associated with this file
  moduleItems: Map<string, ModuleItem> = new Map(); // Track modules associated with this file
  classDeclarations: Map<string, ClassDeclaration> = new Map(); // Track modules associated with this file
  moduleDeclarations: EmissionNode[] = [];
  moduleOtherStatements: EmissionNode[] = [];
  usedModuleIdentifiers: Set<string> = new Set()
  moduleStaticStatements: EmissionNode[] = [];
  // perf/inline-module-consts: IMPURE modules this file inlined a literal const
  // from. For each, one idempotent `__hs_m_<dep>()` call is injected at the top
  // of this module's `__hsModuleInit` so the source module's top-level side
  // effects still run (ES import semantics). Populated during rendering
  // (EmitUtils.getIdentifierBrsCode), consumed at Program exit
  // (ModuleManager.createModuleInitializerFunction).
  inlinedImpureModuleDeps: Set<string> | undefined;
  // Memoized result of ModuleManager.isModuleInitPure for this file's module.
  __hsModuleInitPure: boolean | undefined;
  slowNodes: HsSlowNodeDiagnostic[] = [];  //if true, then the virtual contents are used, instead of loading the file


  constructor(srcPath: string, fileContents?: string, ast?: File) {
    this.srcPath = srcPath;
    this.ast = ast;
    this._fileContents = fileContents || '';
    if (path.isAbsolute(srcPath)) {
      console.warn(`Absolute path detected: ${srcPath} be sure to provide a destinationPkgPath for this file`);
    }
    this.extension = getExtension(this.srcPath)!;
    this.setDestinationPkgPath(srcPath);
    this.needsTranpsile = this.extension === '.ts';
    this.destinationExtension = this.needsTranpsile ? '.brs' : this.extension;
  }

  setDestinationPkgPath(pkgPath: string) {
    this.destinationExtension = getExtension(pkgPath);
    //FIXME we are currently hardcoding everything to go to components/generated
    // This should be a glob pattern
    // So we can control everything

    //replace ^comopnents|source with components/generated
    // if (this.destinationExtension === '.ts' || this.destinationExtension === '.brs') {
    //   if (!pkgPath.match(/components|main/)) {
    //     pkgPath = pkgPath.replace(/^components|^source|^components\/generated/, 'components');
    //   }
    // }

    this._destinationPkgPath = this.destinationExtension === '.ts'
      ? replaceExtension(pkgPath, '.ts', '.brs')
      : pkgPath;
  }

  setOutPath(outPath: string) {
    this._outPath = outPath;
  }

  get isProjectFile() {
    return this.srcPath === '__project';
  }

  // ICodeModule methods
  addModuleItem(item: ModuleItem, state: TranspileState) {
    const lowerCaseItemName = item.alias.toLowerCase();
    if (this.moduleItemNames.has(lowerCaseItemName)) {
      addTranspileDiagnostic(DiagnosticMessages.caseInsensitiveModuleItemCollision(item.alias), state);
    }
    this.moduleItems.set(item.alias, item);
  }

  addModuleClassDeclaration(item: ClassDeclaration) {
    this.classDeclarations.set(item.id.name, item);
  }

  getModuleItems(): ModuleItem[] {
    return [...this.moduleItems.values()];
  }

  /**
   * Load the file contents from disk
   */
  load() {
    if (this.isVirtual) {
      console.debug(`File ${this.srcPath} is virtual, using virtualized source`);
    } else if (this.isTextFile) {
      const filePath = this.resolvedSourcePath;
      try {
        const code = readFileSync(filePath, 'utf8');
        this._fileContents = code;
      } catch (error) {
        console.error(`Error loading file ${filePath}: ${(error as any).message}`);
        this.addDiagnostic({
          ...DiagnosticMessages.genericParserMessage(`Could not load file: ${filePath} ${(error as any).message}`),
          range: createRange(0, 0, 0, 0)
        });
      }
    } else {
      console.info(`not loading source for non-text file ${this.srcPath}`);
    }
  }

  addSubFile(file: HsFile) {
    this.subFiles.push(file);
    if (!this.sourceNode) {
      this.sourceNode = new SourceNode(null, null, this.outPath, []);
    }
    file.parentFile = this;
    this.sourceNode.add(file.sourceNode);
    this.sourceNode.setSourceContent(file.srcPath, file.fileContents);
  }

  getSourceMap() {
    return this.parentFile ? this.parentFile.getSourceMap() : this.sourceMap;
  }

  getSourceCodeForLocation(location: ISourceLocation): string {
    return this.getCodeForLocation(this.fileContents, location);
  }

  getTranspiledCodeForLocation(location: ISourceLocation): string {
    return this.getCodeForLocation(this.transpiledCode, location);
  }

  private getCodeForLocation(text: string, location: ISourceLocation, startOffset = 2, endOffset = 2): string {
    const sourceContent = text;
    if (!sourceContent) return undefined;

    const lines = sourceContent.split('\n');
    const errorLineIndex = location.line - 1;  // Convert 1-based line to 0-based index

    if (errorLineIndex < 0 || errorLineIndex >= lines.length) return undefined;

    const startLine = Math.max(0, errorLineIndex - startOffset);  // Clamp to valid range
    const endLine = Math.min(lines.length - 1, errorLineIndex + endOffset);  // Clamp to valid range

    // Determine the width needed for the line numbers to align properly
    const lineNumberWidth = String(endLine + 1).length;

    // Fetch lines from startLine to endLine
    const codeRange = lines.slice(startLine, endLine + 1).map((line, idx) => {
      const currentLineIndex = startLine + idx + 1; // Convert back to 1-based index for display

      // Create a padded line number
      const lineNumber = String(currentLineIndex).padStart(lineNumberWidth, ' ');

      if (currentLineIndex - 1 === errorLineIndex) {
        return `*${lineNumber}: ${line}`;
      }
      return ` ${lineNumber}: ${line}`;
    });

    return codeRange.join('\n');
  }

  /**
   * Indicates whether this file needs to be validated.
   * Files are only ever validated a single time
   */
  isValidated = false;

  /**
   * The all-lowercase extension for this file (including the leading dot)
   */
  extension: string;

  diagnostics = [] as HsDiagnostic[];

  getDiagnostics() {
    return [...this.diagnostics];
  }

  addDiagnostic(diagnostic: Diagnostic & { file?: HsFile }) {
    // Never report diagnostics for files excluded from the current platform
    if (this.isExcludedFromPlatform === true) {
      return;
    }
    if (!diagnostic.file) {
      //FIXME - how does this overlap
      diagnostic.file = this as any;
    }
    this.diagnostics.push(diagnostic as any);
  }

  addDiagnostics(diagnostics: HsDiagnostic[]) {
    this.diagnostics.push(...diagnostics);
  }

  isTaggedInScope(scopes: string[]) {
    return scopes.includes('all') || this.scopeTags.some(tag => scopes.includes(tag));
  }

  async writeSource(sourceTargetPath: string, beforeWrite?: (file: string) => void) {
    console.info(`Writing source code for ${this.srcPath} to path ${sourceTargetPath}`);
    const files = this.subFiles.length > 0 ? this.subFiles : [this];

    for (const file of files) {
      const sourcePath = path.resolve(sourceTargetPath, file.srcPath);
      beforeWrite?.(sourcePath);
      ensureDirSync(path.dirname(sourcePath));
      if (file.isTextFile) {
        console.info(`Writing File source code to ${sourcePath}`);
        writeFileSync(sourcePath, file.fileContents);
      } else {
        await this.writeBinaryFile(sourcePath);
      }
    }
  }

  get sourceMapPath() {
    return this.outPath.replace(new RegExp(`${this.destinationExtension}$`), '.brs.map');
  }

  async writeTranspiledCode(
    transpiledCodeTargetPath: string,
    sourceMap: boolean,
    rootPath: string,
    cwd = rootPath,
    emitFullPaths = false
  ) {
    console.debug(`Writing transpiled code for ${this.srcPath} to path ${transpiledCodeTargetPath}`);
    // const outPath = path.resolve(transpiledCodeTargetPath, this.outPath);
    const outPath = this.outPath;
    ensureDirSync(path.dirname(outPath));

    if (this.isTextFile) {

      console.debug(`Writing transpiled code to ${outPath}`);
      writeFileSync(outPath, this.transpiledCode);
      if (sourceMap) {
        const mapPath = this.sourceMapPath;
        console.debug(`Writing sourcemap for file: ${outPath} to path: ${mapPath}`);
        const json = { ...this.rawSourceMap };
        json.sources = json.sources.map((sourcePath) =>
          sanitizeDisplayPath(sourcePath, cwd, false, rootPath)
        );
        if (json.file) {
          json.file = sanitizeDisplayPath(json.file, cwd, false, cwd);
        }
        const sourceRoot = path.relative(path.dirname(mapPath), path.resolve(cwd)) || '.';
        json.sourceRoot = sourceRoot.split(path.sep).join(path.posix.sep);
        writeFileSync(mapPath, JSON.stringify(json));
      }
    } else {
      await this.writeBinaryFile(outPath);
    }
  }

  async writeBinaryFile(outPath: string) {
    console.debug(`Writing binary file to ${outPath}`);
    try {
      let inputStreamPath = this.srcPath;
      if (this.isVirtual) {
        console.warn('Detected a virtual binary file - using a hardcoded project file as source');
        inputStreamPath = path.resolve(__dirname, '../icon.test.png');
      }

      // Read the binary data asynchronously
      const binaryData = readFileSync(inputStreamPath, { encoding: 'binary' });

      // Write the binary data asynchronously
      writeFileSync(outPath, binaryData, { encoding: 'binary' });

      console.debug(`Binary file written to ${outPath}`);
    } catch (error) {
      console.error(`Error writing binary file: ${error}`);

      this.globalFile.addDiagnostic({
        ...DiagnosticMessages.genericParserMessage(`Could not write to file: ${this.srcPath} ${(error as any).message}`),
        range: createRange(0, 0, 0, 0)
      });
    }
  }

  transpile(options: TranspileOptions, generateSource: boolean, mode: SourceGenerationOptions['sourceMode'] = 'individual') {
    this.sourceNode = this.cachedSourceNode ??
      applyIndentation(chunks(this.ast.program), this.resolvedSourcePath, options.indent === false ? 0 : 2);
    if (generateSource && (this.cachedSourceNode || mode === 'bundle')) {
      this.transpiledCode = this.sourceNode.toString();
      this.sourceMap = undefined;
      this.deferredMap = true;
    } else if (generateSource) {
      const mapped = writeIndividual(this.sourceNode, this.resolvedSourcePath);
      if (mapped) {
        this.sourceMap = undefined;
        this.transpiledCode = mapped.code;
        this.individualMap = mapped.map;
        return;
      }
      const result = this.sourceNode.toStringWithSourceMap({
        file: this.resolvedSourcePath
      });
      this.transpiledCode = result.code;
      this.sourceMap = result.map;
      this.individualMap = result.map.toJSON();
    }
  }

  // Add cleanup method to prevent memory leaks
  cleanup() {
    // Clear large data structures to allow garbage collection
    this.ast = undefined as any;
    this.bindingScopes.clear();
    this.tsSourceFile = undefined as any;
    this.typeChecker = undefined as any;
    this.tsProgram = undefined as any;
    this.transpiledCode = undefined as any;
    this._fileContents = undefined as any;
    this.sourceMap = undefined as any;

    // Keep diagnostics available for final build reporting after source cleanup.
    this.slowNodes = [];

    // Clear directive map
    this.directiveMap = {};

    // Clear suppression map
    this.suppressedDiagnostics = {};
  }


}

export class HsTestFile {

  realPath: string = '';
  hsFile?: HsFile;
  isPreTranspiled: boolean = false;
  isRealFile: boolean = false;
  destinationPkgPath: string = '';

  private _contents: string;
  isGenerated: boolean;

  get contents() {
    return this._contents;
  }

  set contents(contents: string) {
    this._contents = contents;
  }

  constructor(public path: string, contents: string, isRealFile: boolean = false, destinationPkgPath?: string) {
    this.isRealFile = isRealFile;
    this.contents = contents;
    this.destinationPkgPath = destinationPkgPath;
  }

  setHsFile(hsFile: HsFile) {
    this.hsFile = hsFile;
    hsFile.isVirtual = this.isRealFile !== true;

    if (this.destinationPkgPath) {
      console.debug(`Overriding destination path for ${hsFile.srcPath} to ${this.destinationPkgPath}`);
      this.hsFile.setDestinationPkgPath(this.destinationPkgPath);
    }
  }


  cloneWithTranspiledCode(hsFile: HsFile): HsTestFile {
    let code = this._contents;
    if (!hsFile.srcPath.endsWith('.json') || this.isGenerated) {
      code = hsFile.transpiledCode;
    }
    const testFile = new HsTestFile(hsFile.srcPath, code, this.isRealFile, this.destinationPkgPath);
    testFile.path = hsFile.destinationPkgPath;
    testFile.setHsFile(hsFile);
    return testFile
  }

  getLineOfCodeFromError(error: string): string | undefined {
    const errorPattern = /error,(.*)\((\d+),(\d+)-(\d+)\)/;
    const match = error.match(errorPattern);

    if (!match) {
      console.error('Error pattern not matched');
      return undefined;
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars, unused-imports/no-unused-vars
    const [_, filePath, lineNumber] = match;
    const lineNum = parseInt(lineNumber, 10);

    const lines = this.contents.split('\n');

    if (lineNum < 1 || lineNum > lines.length) {
      console.error('Line number out of range');
      return undefined;
    }

    return lines[lineNum - 1];
  }

  getDebugContents(includeLineNumbers = false): any {
    if (includeLineNumbers) {
      const lines = this.contents.split('\n');
      const debugLines = lines.map((line, index) => `${index + 1}: ${line}`);

      return debugLines.join('\n');
    } else {
      return this.contents;
    }
  }


}
