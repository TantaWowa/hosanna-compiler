import * as ts from 'typescript';
import { receiverTable } from './receiver-methods.js';
import {
  isArrayPattern, isCallExpression, isClassDeclaration, isClassMethod, isClassProperty, isEmptyStatement,
  isExportAllDeclaration, isExportDeclaration, isExportDefaultDeclaration, isExportNamedDeclaration,
  isExportSpecifier, isExpressionStatement, isFunctionDeclaration, isIdentifier, isImportDefaultSpecifier,
  isImportSpecifier, isTSEnumDeclaration, isTSExportAssignment, isTSImportType, isTSInterfaceDeclaration,
  isVariableDeclaration,
  type ClassDeclaration, type ClassMethod, type ExportAllDeclaration, type ExportNamedDeclaration,
  type Identifier, type ImportDeclaration, type Node, type NodePath,
  type Program, type Statement,
} from '../ir/index.js';
import * as path from 'path';
import { HsFile } from '../HsFile.js';
import { TranspileState } from './TranspileState.js';
import { EmissionNode, ModuleItem, IProgram } from '../interfaces.js';
import { HsSourceNode } from './HsSourceNode.js';
import { createSourceNode, chunks, childChunks, Chunks, HsIndent, HsOutdent, addIndentationToStatements } from './EmitUtils.js';
import { FinalizedHsConfig } from '../HsConfig.js';
import { getCachedType, getCachedTypeSymbol } from '../TypeUtils.js';
import { getAllEnums } from './enumMap.js';
import { getImportPathRelativeToSource, getRangeFromLoc } from '../utils.js';
import { indentNode } from '../lib/SourceIndentationUtil.js';
import { addTranspileDiagnostic } from '../diagnosticUtils.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { getParamNodesAsSourceNodes } from './class-builder.js';
import { isModuleInitShallowlyPure, isShallowlyPureExpression } from './module-const-inline.js';



function getFilePathWithoutExtension(filePath: string): string {
  // normalizeFilePath already strips the source extension (.ts/.brs). Do NOT
  // strip a second "extension" here: for a file like `Foo.generated.ts`,
  // normalizeFilePath yields `.../Foo.generated`, and stripping extname again
  // would remove `.generated`, collapsing it onto `.../Foo` — the same key as a
  // sibling `Foo.ts`. That collision makes two distinct source files share one
  // module name and emit duplicate `__hs_m_create_*` functions.
  return normalizeFilePath(filePath);
}

const normalizedFilePathCache = new Map<string, string>();

function normalizeFilePath(filePath: string): string {
  // Normalize the file path (remove extension, use POSIX separators)
  let normalized = normalizedFilePathCache.get(filePath);
  if (normalized === undefined) {
    normalized = path.posix.normalize(filePath
      .replace(/\.(ts|brs)$/, '')
      .split(path.sep)
      .join(path.posix.sep));
    normalizedFilePathCache.set(filePath, normalized);
  }
  return normalized;
}

type ModuleDependency = ImportDeclaration | ExportNamedDeclaration | ExportAllDeclaration;

export class ModuleManager {

  private filePathToAlias: Map<string, string> = new Map(); // Keep as Map - strings are lightweight
  private wildcardPatterns: Map<string, string> = new Map(); // Wildcard alias patterns for fast resolution
  private resolvedAliases: Map<string, string> = new Map(); // Cache of resolved aliases for performance
  private files: Map<string, HsFile> = new Map(); // Map of files by module name
  private filePathToModuleName: Map<string, string> = new Map(); // Map of file paths to module names
  private readonly importNames = new WeakMap<ModuleDependency, string>();
  private initializerModules?: Set<HsFile>;
  private moduleIndex: number = 0;
  private readonly classAliases = new Map<string, string>();
  private readonly classCollisions = new Set<string>();
  importMap: Map<string, Map<string, string>> = new Map(); // Keep as Map - strings are lightweight
  moduleclassMap: Map<string, Map<string, ClassDeclaration>> = new Map(); // Keep as Map - strings are lightweight
  //note - these can collide!
  globalClasses: Map<string, Array<{filePath: string, moduleName: string, classDeclaration: ClassDeclaration}>> = new Map(); // Support multiple classes with same name
  config: FinalizedHsConfig;
  private readonly allowedImportExtensions: string[] = ['.ts', '.brs'];
  private program: IProgram;

  constructor(program: IProgram) {
    this.program = program;
    this.config = program.config;
  }

  getFileByModuleName(moduleName: string): HsFile | undefined {
    return this.files.get(moduleName);
  }

  /**
   * Is the given module's `__hsModuleInit` side-effect-free? (memoized per file)
   *
   * Used by module-const inlining: when a consumer inlines a literal const from
   * module B, the accessor call that used to force B's init disappears. If B's
   * init is IMPURE (top-level calls, mutations, JSON loads, non-pure
   * initializers), the consumer must inject one idempotent `__hs_m_B()` call in
   * its own init to preserve B's side effects (ES import semantics). Unknown
   * modules are conservatively treated as impure.
   */
  isModuleInitPure(moduleName: string): boolean {
    const file = this.files.get(moduleName);
    if (!file) {
      return false;
    }
    let cached = (file as any).__hsModuleInitPure;
    if (cached === undefined) {
      cached = isModuleInitShallowlyPure(
        file.moduleDeclarations as any,
        file.moduleOtherStatements as any,
        file.moduleStaticStatements as any
      );
      (file as any).__hsModuleInitPure = cached;
    }
    return cached;
  }

  getModuleNames() {
    return [...this.filePathToModuleName];
  }

  restoreModuleNames(names: [string, string][]) {
    this.filePathToModuleName = new Map(names);
    this.moduleIndex = this.filePathToModuleName.size;
  }

  registerModule(file: HsFile, program: Program) {
    console.debug(`🔍 Processing file: ${file.srcPath}`);
    const hasNoModuleDirective = hasNoModuleComment(file);
    //if this file starts with // hs:no-module, skip it.
    if ((file.ast as any)?.comments && (file.ast as any)?.comments?.length > 0) {
      for (const comment of (file.ast as any).comments) {
        if (isModuleSkipComment(comment)) {
          file['hs-skip-module'] = true;
          //but we continue with processing, because we want to know if we have a global function declaraions
          // return;
        } if (isCodeBehindComment(comment)) {
          // Mark file as codebehind and set the target XML path automatically
          file['hs-codebehind-for'] = inferXmlPath(file);
        }
      }
    }
    if (hasNoModuleDirective) {
      file['hs-skip-module'] = true;
    }
    const moduleName = file['hs-skip-module'] ? 'globalModule' : this.getModuleName(file.srcPath);
    this.files.set(moduleName, file);
    file.moduleName = moduleName;
    this.moduleclassMap.set(moduleName, new Map());
    this.collectModuleStatements(program, file);
  }

  private validateNoModuleFileScopeOnce(programPath: NodePath<Program>, state: TranspileState, isFatal = false) {
    if (state.file['hs-no-module-file-scope-validated']) {
      return;
    }
    state.file['hs-no-module-file-scope-validated'] = true;
    this.validateNoModuleFileScope(programPath, state, isFatal);
  }

  private validateNoModuleFileScope(programPath: NodePath<Program>, state: TranspileState, isFatal: boolean) {
    for (const statement of programPath.node.body) {
      if (statement.type === 'ImportDeclaration' && isSideEffectImport(statement)) {
        const target = this.importTarget(state.file, statement);
        if (target && (this.getInitializerModules().has(target) || hasRuntimeInitializer(target))) {
          addTranspileDiagnostic(DiagnosticMessages.topLevelRuntimeInNoModule(), state, false, statement.source.tsNode);
        }
      }
      const isAllowed = isAllowedNoModuleTopLevelStatement(statement);
      if (!isAllowed) {
        state.nodePath = programPath.get('body').find((path) => path.node === statement) as NodePath || programPath;
        addTranspileDiagnostic(DiagnosticMessages.topLevelRuntimeInNoModule(), state, isFatal);
        if (state.config.isVirtualBuild !== true) {
          const projectFile = (state.program as any).projectFile as HsFile | undefined;
          projectFile?.addDiagnostic({
            ...DiagnosticMessages.topLevelRuntimeInNoModule(),
            file: state.file,
            range: getRangeFromLoc(statement.loc),
          } as any);
        }
      }
    }
  }

  addClassToModule(fileName: string, className: string, classDeclaration: ClassDeclaration, state: TranspileState) {
    const moduleName = this.getModuleName(fileName);
    this.moduleclassMap.get(moduleName)?.set(className, classDeclaration);
    classDeclaration['hs_moduleName'] = moduleName;

    // Store normalized file path - use state.file if available, otherwise use fileName
    const file = (classDeclaration['file'] || state.file) as HsFile | undefined;
    const normalizedPath = file?.srcPath ? normalizeFilePath(file.srcPath) : normalizeFilePath(fileName);

    // Get or create the array for this class name
    if (!this.globalClasses.has(className)) {
      this.globalClasses.set(className, []);
    }

    const classArray = this.globalClasses.get(className)!;

    // Check if this exact path/module combination already exists
    const exists = classArray.some(
      entry => entry.filePath === normalizedPath && entry.moduleName === moduleName
    );

    if (!exists) {
      // Ensure file property is set on class declaration for later use
      if (!classDeclaration['file']) {
        classDeclaration['file'] = file || state.file;
      }

      classArray.push({
        filePath: normalizedPath,
        moduleName: moduleName,
        classDeclaration: classDeclaration
      });

      // Warn about duplicates (but allow them)
      if (classArray.length > 1) {
        addTranspileDiagnostic(DiagnosticMessages.duplicateClassName(className, classArray[0].classDeclaration), state);
      }
    }
  }

  prepareClassNames() {
    for (const entries of this.globalClasses.values()) {
      for (const { classDeclaration } of entries) {
        const base = classDeclaration.superClass;
        if (!isIdentifier(base)) continue;
        const name = this.referencedClassName(base, classDeclaration['file'].typeChecker);
        if (name) base.name = name;
      }
    }

    const names = [...this.globalClasses.keys()];
    const occupied = new Set(names.map(name => name.toLowerCase()));
    if (occupied.size === names.length) return;

    for (const file of this.program.getFiles()) {
      for (const declaration of [...file.moduleDeclarations, ...file.moduleOtherStatements]) {
        if (isFunctionDeclaration(declaration) && declaration.id) occupied.add(declaration.id.name.toLowerCase());
        if (isVariableDeclaration(declaration)) {
          for (const { id } of declaration.declarations) {
            if (isIdentifier(id)) occupied.add(id.name.toLowerCase());
          }
        }
      }
    }
    const seen = new Set<string>();
    for (const name of names.sort()) {
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        continue;
      }
      this.classCollisions.add(key);
      let suffix = 2;
      while (occupied.has(`${key}_${suffix}`) || occupied.has(`__${key}_${suffix}_builder`)) suffix++;
      occupied.add(key + '_' + suffix);
      this.classAliases.set(name, name + '_' + suffix);
    }
  }

  referencedClassName(node: Node, checker: ts.TypeChecker): string | undefined {
    if (!node.tsNode) return;
    const symbol = ts.isElementAccessExpression(node.tsNode)
      ? getCachedType(checker, node.tsNode)?.symbol
      : getCachedTypeSymbol(checker, node.tsNode);
    const target = symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const declaration = target?.valueDeclaration;
    if (declaration && ts.isClassDeclaration(declaration)) return declaration.name?.text;
  }

  emittedClassName(name: string, moduleName?: string): string {
    const alias = this.classAliases.get(name);
    if (!alias || (moduleName && !this.moduleclassMap.get(moduleName)?.has(name))) return name;
    return alias;
  }

  getClassConstructorFunctionText(className: string) {
    //we look this up in the global classes
    const classArray = this.globalClasses.get(className);
    if (classArray && classArray.length > 0) {
      // Return the first match (for backward compatibility)
      return `__hs_m_${classArray[0].classDeclaration['hs_moduleName']}().${this.emittedClassName(className)}`;
    }
  }

  getReflectionFileContents(): string {
    const hierarchy: Record<string, Record<string, boolean>> = {};
    const constructors: Record<string, string | Record<string, string>> = {};

    for (const [className, classArray] of this.globalClasses) {
      // Filter out non-writing classes
      const validClasses = classArray.filter(entry => {
        return !entry.classDeclaration['file']?.['isNotWriting'];
      });

      if (validClasses.length === 0) {
        continue;
      }

      // Build constructors map
      if (validClasses.length === 1) {
        // Unique class name - store as simple string
        const entry = validClasses[0];
        constructors[className] = `${entry.moduleName}.${this.emittedClassName(className)}`;
      } else {
        // Duplicate class names - store as object with paths as keys
        const constructorObj: Record<string, string> = {};
        for (const entry of validClasses) {
          constructorObj[entry.filePath] = `${entry.moduleName}.${this.emittedClassName(className)}`;
        }
        constructors[className] = constructorObj;
      }

      // Compute class hierarchy (use first class for hierarchy computation)
      const classDeclaration = validClasses[0].classDeclaration;
      hierarchy[className] = { [className]: true };

      if (classDeclaration.superClass) {
        let currentSuper = classDeclaration.superClass;

        while (currentSuper) {
          if (currentSuper.type === 'Identifier') {
            const superClassName = (currentSuper as Identifier).name;
            const superClassArray = this.globalClasses.get(superClassName);
            if (superClassArray && superClassArray.length > 0) {
              hierarchy[className][superClassName] = true;
              // Move up the chain if possible
              currentSuper = superClassArray[0].classDeclaration.superClass || null;
            } else {
              if (superClassName === 'Error') {
                hierarchy[className]['Error'] = true;
              }
              break; // Stop if the superclass is unknown
            }
          } else {
            break;
          }
        }
      }

      // Ensure "Object" is always in the hierarchy (as the root type)
      hierarchy[className]["Object"] = true;
    }

    //Add global classes
    hierarchy['RegExp'] = { 'RegExp': true, 'Object': true };
    hierarchy['Error'] = { 'Error': true, 'Object': true };
    hierarchy['Number'] = { 'Number': true, 'Object': true };
    hierarchy['String'] = { 'String': true, 'Object': true };
    hierarchy['Boolean'] = { 'Boolean': true, 'Object': true };

    constructors['RegExp'] = `hs_RegExp`;
    constructors['Error'] = `hs_Error`;
    constructors['Number'] = `hs_Number`;
    constructors['String'] = `hs_String`;

    // Get enum data
    const enums = getAllEnums();

    // Build modules map: exact generated moduleName -> function pointer, plus
    // existing base-name aliases for callers that look up by basename.
    // Registering exact moduleName ensures constructors like "hs_date_1.HsDate"
    // resolve before first import even for hyphenated files (e.g. hs-date.ts)
    // and avoids collisions when both hyphenated and underscore filenames exist
    // (e.g. hs-date.ts vs hs_date.ts).
    const modules: Record<string, string> = {};
    const exactModuleNamesLower = new Set<string>();
    const moduleAliases: Array<{ moduleKey: string; functionPointer: string }> = [];
    for (const [moduleName, file] of this.files.entries()) {
      // Skip globalModule (files with hs-skip-module flag)
      if (moduleName === 'globalModule') {
        continue;
      }

      // Skip files that are excluded from platform (e.g., // hs:exclude-from-platform roku)
      if (file.isExcludedFromPlatform) {
        console.debug(`Skipping excluded platform file: ${file.srcPath} (moduleName: ${moduleName})`);
        continue;
      }

      // Skip files that are not writing (similar to classes)
      if (file['isNotWriting']) {
        continue;
      }

      // Skip empty modules (modules with no exports)
      if (file.isEmptyModule) {
        continue;
      }

      // Skip modules with no declarations (interface-only, enum-only, or type-only files)
      // These files don't generate actual module functions, so they shouldn't be in reflection
      if (!file.moduleDeclarations || file.moduleDeclarations.length === 0) {
        console.debug(`Skipping module with no declarations: ${file.srcPath} (moduleName: ${moduleName})`);
        continue;
      }

      // Extract base name from file path (filename without extension)
      const baseName = path.basename(file.srcPath, path.extname(file.srcPath));

      // Create function pointer: __hs_m_${moduleName}
      const functionPointer = `__hs_m_${moduleName}`;

      modules[moduleName] = functionPointer;
      exactModuleNamesLower.add(moduleName.toLowerCase());

      // Preserve base-name alias (if there are duplicates, last one wins).
      // Code libraries prefix and sanitize the alias key so it matches the
      // library-scoped namespace in the consumer's component scope.
      const libraryPrefix = this.program.config.libraryMode === 'code' && this.program.config.libraryName
        ? `${this.program.config.libraryName.replace(/[^a-zA-Z0-9_]/g, '_')}_`
        : '';
      const moduleKey = libraryPrefix ? `${libraryPrefix}${baseName}`.replace(/[^a-zA-Z0-9_]/g, '_') : baseName;
      moduleAliases.push({ moduleKey, functionPointer });
    }

    for (const { moduleKey, functionPointer } of moduleAliases) {
      // Never let a base-name alias clobber an exact generated moduleName
      // (BrightScript associative array keys are case-insensitive).
      if (!exactModuleNamesLower.has(moduleKey.toLowerCase())) {
        modules[moduleKey] = functionPointer;
      }
    }

    // Generate BrightScript associative array structure
    // Build modules dictionary string
    const modulesEntries = Object.entries(modules).map(([baseName, functionPointer]) => {
      return `"${baseName}": ${functionPointer}`;
    }).join(',\n        ');

    const modulesDict = modulesEntries ? `{
        ${modulesEntries}
      }` : '{}';

    // Build enums dictionary string
    const enumEntries = Object.entries(enums).map(([enumName, enumData]) => {
      const enumMemberEntries = Object.entries(enumData).map(([key, value]) => {
        // Value may already be quoted (e.g., "ItemSelected") or unquoted (e.g., 0)
        // If it's already quoted, use it directly; otherwise quote it
        const quotedValue = (typeof value === 'string' && value.startsWith('"') && value.endsWith('"'))
          ? value
          : `"${value}"`;
        return `"${key}": ${quotedValue}`;
      }).join(',\n          ');
      return `"${enumName}": {
          ${enumMemberEntries}
        }`;
    }).join(',\n        ');

    const enumsDict = enumEntries ? `{
        ${enumEntries}
      }` : '{}';

    type ReflectionRecord = { [key: string]: string | boolean | ReflectionRecord };
    const classRecord = (record: ReflectionRecord): string => {
      if (!this.classCollisions.size || !Object.keys(record).some(name => this.classCollisions.has(name.toLowerCase()))) {
        return JSON.stringify(record, null, 2);
      }
      const pairs = Object.entries(record).map(([key, value]) => {
        const entry = typeof value === 'object' ? classRecord(value) : JSON.stringify(value);
        return `${JSON.stringify(key)}, ${entry}`;
      });
      return `hs_create_record([\n${pairs.join(',\n')}\n])`;
    };
    const emitted = this.program.getFiles().filter(file =>
      !file.isEmptyModule && !file.isExcludedFromPlatform && !file.isNotWriting && !file.isErrorDetected);
    const receivers = emitted.flatMap(file => file.receiverMethods ?? []);
    const dataLiteral = `{
        "hierarchy": ${classRecord(hierarchy)},
        "constructors": ${classRecord(constructors)},
        "modules": ${modulesDict},
        "enums": ${enumsDict}${receiverTable(receivers)}
      }`;

    // code libraries land in the consumer's component scope — a global
    // hs_getReflectionData() would collide with the host app's, so the
    // payload is push-registered through hs_registerReflectionData instead
    if (this.program.config.libraryMode === 'code' && this.program.config.libraryName) {
      const libName = this.program.config.libraryName.replace(/[^a-zA-Z0-9_]/g, '_');
      const needsReceiverAbi = emitted.some(file => file.requiresReceiverAbi);
      const checkCore = needsReceiverAbi ? `
      if m.__hs_class_registry = invalid then hs_core_init()
      if m.__hs_core_abi = invalid or m.__hs_core_abi < 2 then throw "${libName} requires Hosanna core ABI 2 or later"` : '';
      return `
    ' Call once per component scope (and once per Roku task thread) before
    ' using ${libName} classes. Requires the hosanna-core runtime
    ' (hs_bridge_core.brs) to be present in the scope.
    function ${libName}_hs_lib_init() as boolean${checkCore}
      return hs_registerReflectionData("${libName}", ${dataLiteral})
    end function
    `.trim();
    }

    const result = `
    function hs_getReflectionData()
      result = ${dataLiteral}


      return result
    end function
    `.trim();

    return result;
  }

  getBridgeDataFileContents(): string {
    const rootProjectPath = this.config.cwd || process.cwd();
    const rootDir = this.config.rootDir || path.join(rootProjectPath, 'src');
    const sourcePath = path.relative(rootProjectPath, rootDir);
    const sourcePathNormalized = sourcePath ? sourcePath.split(path.sep).join('/') : 'src';
    const rootProjectPathNormalized = this.config.emitFullPaths
      ? rootProjectPath.replace(/\\/g, '/')
      : '';
    const buildFlags = this.config.buildFlags;
    const isDev = buildFlags?.DEV !== undefined
      ? Boolean(buildFlags.DEV)
      : (buildFlags?.PROD !== undefined ? !buildFlags.PROD : false);
    return `
      function hs_getBuildData()
        return {
          "rootProjectPath": "${rootProjectPathNormalized}",
          "sourcePath": "${sourcePathNormalized}",
          "isDev": ${isDev}
        }
      end function
`.trim();
  }

  // Example method to process module-level items across all files
  processModuleItems() {
    for (const file of this.files.values()) {
      const moduleItems = file.getModuleItems();
      // Process moduleItems as needed
      console.info(`Module items for ${file.moduleName}:`, moduleItems);
    }
  }

  handleImportDeclaration(p: NodePath<ImportDeclaration>, file: HsFile, config: FinalizedHsConfig, state: TranspileState) {
    const moduleFilePath = this.resolveImportPath(file, p.node.source.value);

    const moduleName = this.getModuleName(moduleFilePath);
    this.importNames.set(p.node, moduleName);
    const targetFile = this.getFileByModuleName(moduleName);
    const defaultExportName = (targetFile as any)?.defaultExportClassName ?? path.basename(moduleFilePath, '.ts');

    if (isSideEffectImport(p.node) && !file.isExcludedFromPlatform && ts.isExternalModuleNameRelative(p.node.source.value)) {
      const source = p.node.source;
      if (this.program.isFileExcluded(moduleFilePath + '.ts')) {
        addTranspileDiagnostic(DiagnosticMessages.importRefersToExcludedFile(moduleFilePath), state, false, source.tsNode);
      } else if (!this.getSourceFilePaths().has(moduleFilePath)) {
        const symbol = file.typeChecker.getSymbolAtLocation(source.tsNode);
        if (!symbol?.declarations?.some(declaration => declaration.getSourceFile().isDeclarationFile)) {
          addTranspileDiagnostic(DiagnosticMessages.unresolvedSideEffectImport(source.value), state, false, source.tsNode);
        }
      }
    }

    for (const specifier of p.node.specifiers) {
      if (isImportSpecifier(specifier)) {
        let importedName: string;
        if (specifier.imported.type === 'Identifier') {
          importedName = specifier.imported.name;
        } else {
          console.error(`Unsupported import specifier type: ${specifier.imported.type}`);
          continue;
        }
        const localName = specifier.local.name;

        const moduleItem = new ModuleItem(importedName, localName, moduleName, p);
        file.addModuleItem(moduleItem, state);
      } else if (specifier.type === 'ImportNamespaceSpecifier') {
        if (p.node.importKind === 'type') continue;
        file.addModuleItem(new ModuleItem('*', specifier.local.name, moduleName, p), state);
      } else if (isImportDefaultSpecifier(specifier)) {
        const localName = specifier.local.name;
        if (this.isJsonImport(p.node)) this.importMap.get(file.moduleName)?.delete(localName);
        const moduleItem = this.isJsonImport(p.node)
          ? new ModuleItem(localName, localName, file.moduleName, p)
          : new ModuleItem(defaultExportName, localName, moduleName, p);
        file.addModuleItem(moduleItem, state);
      }
      if (this.program.isFileExcluded(moduleFilePath + '.ts')) {
        addTranspileDiagnostic(DiagnosticMessages.importRefersToExcludedFile(moduleFilePath), state, true);
      }
    }
  }

  private computeExcludedImportPatterns(): string[] {
    try {
      const rootDir = this.config.rootDir || process.cwd();
      const patterns = (this.config.excludedFiles || []).slice();
      // Always exclude node_modules
      patterns.push('**/node_modules/**');
      // Normalize to absolute patterns for quick minimatch checks
      return patterns.map((p) => (path.isAbsolute(p) ? p : path.join(rootDir, p)));
    } catch (e) {
      console.error('Failed precomputing excluded import patterns', e);
      return [];
    }
  }

  getModuleName(filePath: string): string {
    // First, resolve any aliases to get the canonical file path
    let resolvedFilePath = filePath;

    // Check if we already have a cached resolution
    if (this.resolvedAliases.has(filePath)) {
      resolvedFilePath = this.resolvedAliases.get(filePath)!;
      // console.info('Using cached alias for file path:', filePath, '->', resolvedFilePath);
    } else if (filePath.startsWith('@')) {
      // Try to resolve wildcard aliases
      for (const [aliasPrefix, targetPrefix] of this.wildcardPatterns.entries()) {
        if (filePath.startsWith(aliasPrefix)) {
          resolvedFilePath = targetPrefix + filePath.slice(aliasPrefix.length);
          // Cache this resolution for future use
          this.resolvedAliases.set(filePath, resolvedFilePath);
          // console.info('Resolved wildcard alias:', filePath, '->', resolvedFilePath);
          break;
        }
      }
    }

    const filePathSanitized = getFilePathWithoutExtension(resolvedFilePath);
    if (this.filePathToModuleName.has(filePathSanitized)) {
      return this.filePathToModuleName.get(filePathSanitized)!;
    }

    this.moduleIndex++;

    const baseName = path.basename(resolvedFilePath, path.extname(resolvedFilePath));
    //sanitize the moduleName
    // code libraries share the consumer's component scope — prefix module
    // names (and therefore the __hs_m_* accessor functions) with the library
    // name so two separately-built artifacts cannot collide
    const libraryPrefix = this.program.config.libraryMode === 'code' && this.program.config.libraryName
      ? `${this.program.config.libraryName.replace(/[^a-zA-Z0-9_]/g, '_')}_`
      : '';
    const moduleName = `${libraryPrefix}${baseName}_${this.moduleIndex}`.replace(/[^a-zA-Z0-9_]/g, '_');

    this.filePathToModuleName.set(filePathSanitized, moduleName);
    return moduleName;
  }

  markModuleIdentifiers(path: NodePath<Program>, file: HsFile) {
    // if (file['hs-skip-module']) {
    //   return;
    // }
    this.markOwnIdentifiers(path, file);
    this.markImportedIdentifiers(path, file);
  }

  discoverAliasedFiles(parsedConfig: ts.ParsedCommandLine) {
    //track all mapped files
    const paths = parsedConfig.options.paths || {};
    for (const [alias, filePaths] of Object.entries(paths)) {
      for (const filePath of filePaths) {
        this.filePathToAlias.set(alias, filePath);

        // Store wildcard patterns separately for efficient resolution
        if (alias.endsWith('/*') && filePath.endsWith('/*')) {
          this.wildcardPatterns.set(alias.slice(0, -1), filePath.slice(0, -1));
        } else {
          // Direct mapping - cache it
          this.resolvedAliases.set(alias, filePath);
        }
      }
    }
  }

  resolveImportPath(file: HsFile, importPath: string): string {
    const modulePath = getImportPathRelativeToSource(file, importPath, this.config);
    if (modulePath.endsWith('.json')) {
      return modulePath;
    }

    return this.resolveExistingModulePath(this.resolveAliasPath(modulePath));
  }

  private resolveAliasPath(filePath: string): string {
    if (this.resolvedAliases.has(filePath)) {
      return this.resolvedAliases.get(filePath)!;
    }

    if (filePath.startsWith('@')) {
      for (const [aliasPrefix, targetPrefix] of this.wildcardPatterns.entries()) {
        if (filePath.startsWith(aliasPrefix)) {
          const resolvedFilePath = targetPrefix + filePath.slice(aliasPrefix.length);
          this.resolvedAliases.set(filePath, resolvedFilePath);
          return resolvedFilePath;
        }
      }
    }

    return filePath;
  }

  private sourceFilePathsCache: { fileCount: number, paths: Set<string> } | undefined;

  private getSourceFilePaths(): Set<string> {
    // Rebuilding the set per import resolution is quadratic; files are only ever
    // added to the program, so a stale cache can only produce false misses, and
    // resolveExistingModulePath refreshes it before treating a miss as real.
    if (!this.sourceFilePathsCache) {
      this.refreshSourceFilePaths();
    }
    return this.sourceFilePathsCache!.paths;
  }

  private refreshSourceFilePaths(): boolean {
    const files = this.program.getFiles();
    if (this.sourceFilePathsCache?.fileCount === files.length) {
      return false;
    }
    this.sourceFilePathsCache = {
      fileCount: files.length,
      paths: new Set(files.map(file => normalizeFilePath(file.srcPath))),
    };
    return true;
  }

  private resolveExistingModulePath(filePath: string): string {
    const filePathWithoutExtension = getFilePathWithoutExtension(filePath);
    const candidates = [
      normalizeFilePath(filePathWithoutExtension),
      normalizeFilePath(path.posix.join(filePathWithoutExtension, 'index'))
    ];
    if (filePathWithoutExtension.endsWith('.js')) candidates.push(filePathWithoutExtension.slice(0, -3));

    let sourceFilePaths = this.getSourceFilePaths();
    for (let attempt = 0; attempt < 2; attempt++) {
      for (const candidate of candidates) {
        if (sourceFilePaths.has(candidate)) {
          return candidate;
        }
      }
      // the cached path set may be missing files added since it was built -
      // refresh it and retry once before treating this as a real miss
      if (!this.refreshSourceFilePaths()) {
        break;
      }
      sourceFilePaths = this.sourceFilePathsCache!.paths;
    }

    return normalizeFilePath(filePathWithoutExtension);
  }


  private importTarget(file: HsFile, statement: ModuleDependency) {
    let name = this.importNames.get(statement);
    if (!name) {
      name = this.getModuleName(this.resolveImportPath(file, statement.source.value));
      this.importNames.set(statement, name);
    }
    const target = this.files.get(name);
    if (target && target !== file && !target.isNotWriting && !target.isExcludedFromPlatform) return target;
  }

  private getInitializerModules() {
    if (this.initializerModules) return this.initializerModules;
    const required = new Set<HsFile>();
    const importers = new Map<HsFile, HsFile[]>();
    for (const file of this.files.values()) {
      if (file.isExcludedFromPlatform || file.isNotWriting || file['hs-skip-module']) continue;
      const registers = (statement: Node) => hasRegistration(statement, file);
      if (file.moduleOtherStatements.some(registers) || file.moduleDeclarations.some(registers) || file.moduleStaticStatements.some(registers)) {
        required.add(file);
      }
      for (const statement of file.ast.program.body) {
        if (!isRuntimeDependency(statement)) continue;
        const target = this.importTarget(file, statement);
        if (!target) continue;
        if (statement.type === 'ImportDeclaration' && isSideEffectImport(statement) && hasRuntimeInitializer(target)) required.add(target);
        const parents = importers.get(target) ?? [];
        parents.push(file);
        importers.set(target, parents);
      }
    }
    for (const module of required) {
      for (const parent of importers.get(module) ?? []) required.add(parent);
    }
    this.initializerModules = required;
    return required;
  }

  private importInitializers(file: HsFile, node: Program, state: TranspileState) {
    const initializers = new Map<string, Node>();
    const required = this.getInitializerModules();
    if (required.has(file)) {
      for (const statement of node.body) {
        if (!isRuntimeDependency(statement)) continue;
        if (statement.type === 'ImportDeclaration' && !isSideEffectImport(statement)
            && !statement.specifiers.some(specifier =>
              !(isImportSpecifier(specifier) && specifier.importKind === 'type') && specifier.local.binding?.referencePaths.length)) continue;
        const target = this.importTarget(file, statement);
        if (!target || initializers.has(target.moduleName)) continue;
        if (required.has(target) || file.inlinedImpureModuleDeps?.has(target.moduleName)) {
          initializers.set(target.moduleName, statement);
        }
      }
    }
    for (const name of [...file.inlinedImpureModuleDeps ?? []].sort()) {
      if (name !== file.moduleName && !initializers.has(name)) initializers.set(name, node);
    }

    const result: Chunks[] = [];
    for (const [name, source] of initializers) {
      const inlined = file.inlinedImpureModuleDeps?.has(name);
      const suffix = inlined ? " ' init inlined-const source module" : '';
      result.push(indentNode(inlined ? node : source, `__hs_m_${name}()${suffix}`), state.newline);
    }
    return result;
  }

  createModuleInitializerFunction(path: NodePath<Program>, state: TranspileState) {
    const file = state.file;
    if (file['hs-skip-module']) {
      this.validateNoModuleFileScopeOnce(path, state, true);
      file.isEmptyModule = path.node.body.length === 0;
      return createSourceNode(path.node, childChunks(path.node.body));
    }
    const declarations = file.moduleDeclarations;
    const otherStatements = file.moduleOtherStatements;
    const moduleStaticStatements = file.moduleStaticStatements;
    const bodyStatements: Chunks[] = [];
    const moduleName = this.getModuleName(file.srcPath);
    const node = path.node;

    const previousModuleCreateContext = (state as any).__moduleCreateContext;
    (state as any).__moduleCreateContext = moduleName;
    const localFunctionNames = new Set<string>();
    for (const d of declarations) {
      if (isFunctionDeclaration(d)) {
        localFunctionNames.add((d.id as Identifier).name);
      }
    }
    const variableDeclarators: Array<{
      name?: string,
      initNode?: any,
      declaratorNode?: EmissionNode,
      idLine?: number,
      preludeChunks?: Chunks[],
      declarationNode?: EmissionNode,
    }> = [];
    const modulePropertiesChunks = declarations.map((decl: EmissionNode) => {
      let id: Identifier | null = null;
      let hasHandledDeclarator = false;
      let valueChunks: Chunks;

      if (isFunctionDeclaration(decl)) {
        id = decl.id;
        console.debug(`Creating initializer for Function ${id.name}`);
        valueChunks = [
          indentNode(node, `module.${id.name} = `),
          chunks(decl)
        ];

      } else if (isClassDeclaration(decl)) {
        id = decl.id;
        const className = this.emittedClassName(id.name);
        console.debug(`Creating initializer for Class ${id.name}`);
        valueChunks = [
          indentNode(node, `module.__${className}_builder = `),
          decl['classBuilder'],
          state.newline,
          indentNode(node, `module.${className} = `),
          decl['classFunction'],
          state.newline,
        ];
        bodyStatements.push(`\n`);
        bodyStatements.push(indentNode(node, `function __${className}_builder()\n`));
        bodyStatements.push(HsIndent);
        bodyStatements.push(indentNode(node, `return __hs_m_${moduleName}().__${className}_builder()\n`));
        bodyStatements.push(HsOutdent);
        bodyStatements.push(indentNode(node, `end function`));
        //TODO add the builder fuction to the body for this file

      } else if (isVariableDeclaration(decl) && decl.declarations.length > 0) {
        // Slow-path expression helpers are attached to their containing
        // declaration. Module variables execute later inside __hsModuleInit,
        // so builder-local emission would leave the init callback unable to
        // call the helper. Move the declaration prelude into the first init
        // unit, where helper definition and invocation share one runtime scope.
        const preludeChunks = (decl as any).transpiledCodeBefore as Chunks[] | undefined;
        if (preludeChunks?.length) {
          delete (decl as any).transpiledCodeBefore;
        }
        // Defer variable assignments to module init to avoid re-entrancy and ensure proper m-context
        for (let declarationIndex = 0; declarationIndex < decl.declarations.length; declarationIndex++) {
          const d = decl.declarations[declarationIndex];
          const idLine = (d as any)?.id?.loc?.start?.line
            ?? (d as any)?.loc?.start?.line
            ?? (decl as any)?.loc?.start?.line
            ?? 0;
          if (d.id && d.id.type === 'Identifier') {
            const name = (d.id as Identifier).name;
            variableDeclarators.push({
              name,
              initNode: (d as any).init || null,
              idLine,
              preludeChunks: declarationIndex === 0 ? preludeChunks : undefined,
              // Every declarator keeps the shared declaration node so a
              // prelude materialized while rendering a later initializer can
              // still be harvested by that initializer's init unit.
              declarationNode: decl,
            });
            // track id for logging
            id = d.id as Identifier;
            hasHandledDeclarator = true;
          } else if (d.id && isArrayPattern(d.id)) {
            variableDeclarators.push({
              declaratorNode: d as EmissionNode,
              idLine,
              preludeChunks: declarationIndex === 0 ? preludeChunks : undefined,
              declarationNode: decl,
            });
            hasHandledDeclarator = true;
          } else {
            const actualType = (d as any)?.id?.type ?? 'unknown';
            console.warn(`Unsupported declarator id type: ${actualType} (expected Identifier) in variable declaration: ${decl.type} `);
          }
        }
        // Do not emit anything here for variables; they will be emitted inside __hsModuleInit
        valueChunks = createSourceNode(decl, []);
      }

      if (!id && !hasHandledDeclarator) {
        throw new Error(`Unsupported declaration type or missing identifier in declaration: ${decl.type} `);
      }
      if (id) {
        console.debug(`Creating module property: ${id.name} `);
      }
      return createSourceNode(decl, valueChunks);
    });
    (state as any).__moduleCreateContext = previousModuleCreateContext;


    if (declarations.length === 0 && otherStatements.length === 0 && !this.getInitializerModules().has(file)) {
      if (!this.isRedirectOnlyModule(node)) {
        console.warn(`No module items found in file, skipping module creation for file: ${file.srcPath}`);
      }
      file.isEmptyModule = true;
      return createSourceNode(node, []);
    }

    // These "other" statements (bare expressions + non-exported consts) run
    // inside this module's __hsModuleInit. Any reference to this module's own
    // items was rendered earlier (outside the init context) as
    // `__hs_m_<self>().name`, which reads Invalid during init. Rewrite those to
    // local `m.name` reads so intra-module constants resolve correctly.
    rewriteSelfModuleAccessorsInOtherStatements(otherStatements, moduleName);

    const staticStatementChunks = getStaticStatementChunks(moduleStaticStatements, state);

    // Build variable assignment chunks inside module init using m["..."] and init-context-aware identifier emission
    const previousModuleInitContext = (state as any).__moduleInitContext;
    (state as any).__moduleInitContext = moduleName;

    // Module-init statements come from two buckets: exported-const declarators
    // (emitted as m["name"] = init) and "other" statements (bare expressions and
    // non-exported consts, emitted as m.name = ...). Both must run in TypeScript
    // source order: a non-exported const like `const C = W * H` may depend on
    // earlier exported consts `W`, `H`. Emitting all "other" statements before
    // all declarators (or vice-versa) breaks that dependency and reads Invalid.
    // Tag every unit with its source line and interleave them in line order.
    type InitUnit = { line: number; chunks: Chunks };
    const initUnits: InitUnit[] = [];

    for (const vd of variableDeclarators) {
      if (vd.declaratorNode) {
        const declaratorSourceNode = vd.declaratorNode.bs;
        if (declaratorSourceNode) {
          rewriteSelfModuleAccessorsToLocal(declaratorSourceNode, moduleName);
        }
        const latePreludeChunks = (vd.declarationNode as any)?.transpiledCodeBefore as Chunks[] | undefined;
        if (latePreludeChunks?.length && vd.declarationNode) {
          delete (vd.declarationNode as any).transpiledCodeBefore;
        }
        if (vd.preludeChunks?.length) {
          rewriteSelfModuleAccessorsToLocal(vd.preludeChunks, moduleName);
        }
        if (latePreludeChunks?.length) {
          rewriteSelfModuleAccessorsToLocal(latePreludeChunks, moduleName);
        }
        initUnits.push({
          line: vd.idLine ?? 0,
          chunks: [
            ...(vd.preludeChunks ?? []),
            ...(latePreludeChunks ?? []),
            chunks(vd.declaratorNode),
            state.newline,
          ],
        });
        continue;
      }

      let initChunks: any = 'invalid';
      if (vd.initNode) {
        const raw = chunks(vd.initNode) as any;
        let rendered = '';
        if (typeof raw === 'string') {
          rendered = raw;
        } else if (raw && typeof (raw as HsSourceNode).getText === 'function') {
          rendered = (raw as HsSourceNode).getText();
        }
        // Prefer local m. access for own-module references to avoid recursive __hs_m_ calls
        if (rendered) {
          const selfModuleAccessor = new RegExp(`__hs_m_${moduleName}\\(\\)\\.`, 'g');
          const replaced = rendered.replace(selfModuleAccessor, 'm.');
          if (replaced !== rendered) {
            initChunks = createSourceNode(vd.initNode, replaced);
          } else {
            initChunks = raw ?? 'invalid';
          }
        } else {
          initChunks = raw ?? 'invalid';
        }
      }
      // Rendering the initializer can materialize prefix metadata lazily. Pick
      // up any such late prelude as well, and consume it before a surrounding
      // source node can accidentally render it in the module builder scope.
      const latePreludeChunks = (vd.declarationNode as any)?.transpiledCodeBefore as Chunks[] | undefined;
      if (latePreludeChunks?.length && vd.declarationNode) {
        delete (vd.declarationNode as any).transpiledCodeBefore;
      }
      initUnits.push({
        line: (vd.initNode as any)?.loc?.start?.line ?? vd.idLine ?? 0,
        chunks: [
          ...(vd.preludeChunks ?? []),
          ...(latePreludeChunks ?? []),
          indentNode(node, `m["${vd.name}"] = `),
          initChunks,
          state.newline,
        ],
      });
    }

    // "Other" statements: rewrite self-accessors to local reads, prefix m. onto
    // non-exported declarations, indent, and tag with their source line.
    const preparedOtherStatements = addIndentationToStatements(addModuleThisToVariableDeclarators(otherStatements));
    for (const stmt of preparedOtherStatements) {
      initUnits.push({
        line: (stmt as any)?.loc?.start?.line ?? 0,
        // Each statement is newline-terminated so it cannot join onto the next.
        chunks: [chunks(stmt), state.newline],
      });
    }

    // Stable sort by source line so intra-line ordering (rare) is preserved.
    const sortedInitUnits = initUnits
      .map((u, i) => ({ u, i }))
      .sort((a, b) => (a.u.line - b.u.line) || (a.i - b.i))
      .map(({ u }) => u);

    const moduleInitStatementChunks: Chunks[] = [];
    for (const unit of sortedInitUnits) {
      moduleInitStatementChunks.push(unit.chunks);
    }
    (state as any).__moduleInitContext = previousModuleInitContext;

    const importInitChunks = this.importInitializers(file, node, state);

    const functionDeclarationChunk = createSourceNode(node, [
      state.newline,
      indentNode(node, `function __hs_m_create_${moduleName}() \n`),
      HsIndent,
      indentNode(node, `module = hs_core_module_create("${moduleName}")`),
      state.newline,
      ...(moduleStaticStatements.some(member => this.classAliases.has(member['className']))
        ? [indentNode(node, 'module.hs_staticMembers.SetModeCaseSensitive()'), state.newline] : []),
      indentNode(node, `module.__hs_getFunctionPointer = function(name as string)`),
      state.newline,
      HsIndent,
      indentNode(node, `return "${moduleName}." + name`),
      state.newline,
      HsOutdent,
      indentNode(node, `end function`),
      state.newline,
      state.newline,
      ...modulePropertiesChunks,
      state.newline,
      indentNode(node, `module.__hsModuleInit = function()`),
      state.newline,
      HsIndent,
      state.newline,
      ...importInitChunks,
      // Module-init statements (exported-const assignments + bare/other
      // statements) interleaved in TypeScript source order. Each unit is already
      // newline-terminated, so statements cannot join onto one line
      // (e.g. `hs_tmp = X.seal()    m["X"] = ...`), and source order is preserved
      // so a const can reference earlier-declared consts.
      ...moduleInitStatementChunks,
      state.newline,
      ...staticStatementChunks,
      state.newline,
      HsOutdent,
      indentNode(node, `end function`),
      state.newline,
      state.newline,
      indentNode(node, `return module`),
      state.newline,
      HsOutdent,
      indentNode(node, `end function`),
      state.newline,
      indentNode(node, `function __hs_m_${moduleName}()`),
      state.newline,
      HsIndent,
      indentNode(node, `if m.__hs_m = invalid then m.__hs_m = {}`),
      state.newline,
      indentNode(node, `if m.__hs_m.${moduleName} = invalid`),
      state.newline,
      HsIndent,
      indentNode(node, `m.__hs_m.${moduleName} = __hs_m_create_${moduleName}()`),
      state.newline,
      indentNode(node, `m.__hs_m.${moduleName}.__hsModuleInit()`),
      state.newline,
      HsOutdent,
      indentNode(node, `end if`),
      state.newline,
      indentNode(node, `return m.__hs_m.${moduleName}`),
      HsOutdent,
      state.newline,
      indentNode(node, `end function`),
      state.newline,
      state.newline,
      ...bodyStatements,
      state.newline
    ]);

    // restore previous context after building
    (state as any).__moduleCreateContext = previousModuleCreateContext;
    return functionDeclarationChunk;
  }

  markImportedIdentifiers(path: NodePath<Node>, file: HsFile) {
    for (const moduleItem of file.getModuleItems()) {
      this.markPathsImportedFromModuleItem(path, moduleItem);
    }
  }

  markPathsImportedFromModuleItem(path: NodePath<Node>, moduleItem: ModuleItem) {
    const aliasName = moduleItem.alias;
    const name = moduleItem.name;
    const binding = path.scope.getBinding(aliasName);
    if (name === aliasName) {
      console.debug(`Transforming imported identifier: ${moduleItem.moduleName}.${name} `);
    } else {
      console.debug(`Transforming imported identifier: ${aliasName} as ${moduleItem.moduleName}.${name} `);
    }

    if (binding) {
      for (const refPath of binding.referencePaths) {
        //check if we are an export statement
        let declarationNode: EmissionNode;
        if (refPath.isExportNamedDeclaration() || refPath.isExportDefaultDeclaration() || refPath.isExportSpecifier() || refPath.isExportDeclaration() || refPath.isExportAllDeclaration()) {
          //we ignore module declarations
          continue;
        } else {
          declarationNode = refPath.node as EmissionNode;
        }
        declarationNode.isHSImport = true;
        declarationNode.hsImportItem = moduleItem;
      };
    }
  }

  markOwnIdentifiers(path: NodePath<Program>, file: HsFile) {
    const isGlobalBrsFunc = file['hs-skip-module'];

    for (const name of file.usedModuleIdentifiers.values()) {
      const binding = path.scope.getBinding(name);
      console.debug(`Checking own identifier: ${name}`);
      if (binding) {
        for (const refPath of binding.referencePaths) {
          let declarationNode: EmissionNode;
          if (refPath.isExportNamedDeclaration() || refPath.isExportSpecifier()) {
            continue;
          } else {
            declarationNode = refPath.node as EmissionNode;
          }

          // Ensure marking
          declarationNode.isHSOwnImport = true;
          declarationNode.isHSImport = true;
          if (isGlobalBrsFunc) {
            declarationNode.isGlobalBrsFunc = true;
          }
          console.debug(`Marked identifier: ${name}, isHSOwnImport: ${declarationNode.isHSOwnImport}`);
        }
      }
    }
  }

  collectModuleStatements(program: Program, file: HsFile) {
    const declarations = file.moduleDeclarations;
    const otherStatements = file.moduleOtherStatements;
    const moduleStaticStatements = file.moduleStaticStatements;

    for (const node of program.body) {
      let moduleItemNode: EmissionNode;
      if (isExportDeclaration(node)) {
        if (node.type === 'ExportAllDeclaration') continue;
        moduleItemNode = node.declaration;
        if (isExportDefaultDeclaration(node) && isClassDeclaration(moduleItemNode)) {
          (file as any).defaultExportClassName = (moduleItemNode as ClassDeclaration).id?.name;
        }
        // Exported variable declarations should be handled as declarations
        if (isVariableDeclaration(moduleItemNode)) {
          moduleItemNode['isModuleItem'] = !file['hs-skip-module'];
          declarations.push(moduleItemNode as Statement);
          continue;
        }
      } else {
        moduleItemNode = node as EmissionNode;
      }
      if (isFunctionDeclaration(moduleItemNode)) {
        moduleItemNode['isModuleItem'] = !file['hs-skip-module'];
        declarations.push(moduleItemNode as Statement);
      } else if (isClassDeclaration(moduleItemNode)) {
        moduleItemNode['isModuleItem'] = !file['hs-skip-module'];
        declarations.push(moduleItemNode as Statement);
        file.addModuleClassDeclaration(moduleItemNode as ClassDeclaration);
        //ascertain static field statements
        this.gatherClassStaticItems(moduleItemNode, moduleStaticStatements);
      } else if (this.isJsonImport(node)) {
        moduleItemNode['isModuleItem'] = !file['hs-skip-module'];
        moduleItemNode['isJsonLoader'] = true;
        moduleItemNode['isModuleInitCode'] = !file['hs-skip-module'];
        const jsonPath = this.resolveJsonImportPath(node, file);
        moduleItemNode['jsonLoadChunks'] = [[
          `m.${this.getJsonVariableName(node)} = hs_core_loadJson("pkg:/${jsonPath}")`,
        ]];
        otherStatements.push(moduleItemNode);
      } else if (moduleItemNode && this.isOtherModuleStatement(node)) {
        moduleItemNode['isModuleItem'] = !file['hs-skip-module'];
        moduleItemNode['isModuleInitCode'] = !file['hs-skip-module'];
        otherStatements.push(moduleItemNode);
      } else {
        // console.debug(`Skipping un-transplable module type: ${moduleItemNode.type} `);
      }
    };
  }

  private isRedirectOnlyModule(node: Program): boolean {
    return node.body.length > 0 && node.body.every((statement) => {
      if (isExportAllDeclaration(statement)) {
        return true;
      }
      return isExportNamedDeclaration(statement) && !statement.declaration;
    });
  }

  gatherClassStaticItems(moduleItemNode: ClassDeclaration, staticMemberStatements: EmissionNode[]) {
    // Traverse the class body for static field declarations
    const classBody = (moduleItemNode as ClassDeclaration).body.body;
    for (const classMember of classBody) {

      if ((classMember as any).static && (isClassMethod(classMember) || isClassProperty(classMember))) {
        classMember['isStatic'] = true;
        classMember['className'] = moduleItemNode.id.name;
        staticMemberStatements.push(classMember);
      }
    }
  }

  isOtherModuleStatement(node: Statement) {
    return !isTSInterfaceDeclaration(node) && (!isExportNamedDeclaration(node) || isVariableDeclaration(node.declaration)) && !isExportSpecifier(node) && !isTSExportAssignment(node) && !isTSImportType(node) && !isTSEnumDeclaration(node);
  }

  collectModuleIdentifiers(programPath: NodePath<Program>, file: HsFile, transpileState: TranspileState) {
    const bindings = programPath.scope.bindings;

    const isGlobalBrsFunc = file['hs-skip-module'];
    for (const name of Object.keys(bindings)) {
      const binding = bindings[name];

      // Check if the binding is not imported
      if (!binding.kind.includes('module') && !binding.kind.includes('import')) {

        if (isGlobalBrsFunc) {
          binding.path.node['isGlobalBrsFunc'] = true;
        } else {
          binding.path.node['isOwnModuleItem'] = true;
          binding.path.node['isHSImport'] = true;
        }
        file.usedModuleIdentifiers.add(name);

        const moduleItem = new ModuleItem(name, name, file.moduleName, binding.path as any);
        // Capture const-ness + initializer for module-const literal inlining.
        // `binding.kind` is 'const' | 'let' | 'var' | 'hoisted' | ...; only a real
        // `const` guarantees the value can never be reassigned, so only those are
        // eligible. The declarator node holds the initializer on `.init`.
        moduleItem.declarationKind = (binding as any).kind;
        const bindingNode = binding.path.node as any;
        if (bindingNode && bindingNode.type === 'VariableDeclarator' && bindingNode.id?.type === 'Identifier' && bindingNode.init) {
          moduleItem.constInitNode = bindingNode.init;
        }
        file.addModuleItem(moduleItem, transpileState);
        binding.path.node['hsImportItem'] = moduleItem;

      }
    }
  }

  // Add alias using source path
  addModuleMapping(fromSourcePath: string, fromItem: string, toSourcePath: string, toItem: string) {
    //if we are mapping to ourself, ignore that, we've just picked up an export alias
    if (fromSourcePath === toSourcePath) {
      return;
    }
    if (!this.importMap.has(fromSourcePath)) {
      this.importMap.set(fromSourcePath, new Map());
    }
    this.importMap.get(fromSourcePath)!.set(fromItem, `${toSourcePath}.${toItem}`);
  }

  // Resolve alias by source path
  resolveModuleMapping(sourcePath: string, itemName: string): string {
    if (this.importMap.has(sourcePath) && this.importMap.get(sourcePath)!.has(itemName)) {
      return this.importMap.get(sourcePath)!.get(itemName)!;
    }
    return `${sourcePath}.${itemName}`; // Return the original if no alias is found
  }


  // Function to get the resolved module reference using the source path and item name
  getModuleReferenceText(sourcePath: string, itemName: string): string {
    const resolved = this.getFinalImplementation(sourcePath, itemName);
    if (!this.classAliases.size) return resolved;
    const [moduleName, name] = resolved.split('.');
    return moduleName + '.' + this.emittedClassName(name, moduleName);
  }

  // Function to get the resolved module reference using the source path and item name
  getClassDeclarationForReferenceText(sourcePath: string, itemName: string): ClassDeclaration & EmissionNode | undefined {
    const [resolvedModuleName, resolvedClassName] = this.getFinalImplementation(sourcePath, itemName).split('.');
    if (resolvedModuleName) {
      const file = this.files.get(resolvedModuleName);
      if (file) {
        return file.classDeclarations.get(resolvedClassName);
      }
    }
    return undefined;
  }

  // Helper function to resolve to the final implementation in the chain
  getFinalImplementation(sourcePath: string, itemName: string): string {
    if (!this.importMap.get(sourcePath)?.has(itemName)) return sourcePath + '.' + itemName;
    let currentSourcePath = sourcePath;
    let currentItemName = itemName;

    // A set to track visited aliases to prevent infinite loops
    const visited = new Set<string>();

    // Follow the alias chain until no further alias is found
    while (this.importMap.has(currentSourcePath) && this.importMap.get(currentSourcePath)!.has(currentItemName)) {
      const aliasKey = `${currentSourcePath}.${currentItemName}`;

      // Check if this alias has already been visited
      if (visited.has(aliasKey)) {
        console.error(`Infinite loop detected while resolving alias for ${aliasKey}`);
        break;
      }

      visited.add(aliasKey);

      const alias = this.importMap.get(currentSourcePath)!.get(currentItemName)!;
      const [resolvedSourcePath, resolvedItemName] = alias.split('.');

      currentSourcePath = resolvedSourcePath;
      currentItemName = resolvedItemName;
    }

    // Return the final resolved source path and item name
    return `${currentSourcePath}.${currentItemName}`;
  }


  isJsonImport(node: Statement): boolean {
    return (
      node.type === 'ImportDeclaration' &&
      (node as ImportDeclaration).source.value.endsWith('.json')
    );
  }

  resolveJsonImportPath(node: Statement, file: HsFile): string {
    const importPath = (node as ImportDeclaration).source.value;
    return getImportPathRelativeToSource(file, importPath, this.config);
  }

  getJsonVariableName(node: Statement): string {
    const declaration = node as ImportDeclaration;
    const binding = declaration.specifiers.find(isImportDefaultSpecifier);
    return binding?.local.name ?? path.basename(declaration.source.value, '.json').replace(/[^a-zA-Z0-9]/g, '_');
  }

  // Add cleanup method to prevent memory leaks
  clearCaches() {
    this.files.clear();
    this.filePathToModuleName.clear();
    this.globalClasses.clear();
    this.classAliases.clear();
    this.classCollisions.clear();
    this.moduleclassMap.clear();
    this.importMap.clear();
    this.initializerModules = undefined;
  }

}

function hasRuntimeInitializer(file: HsFile) {
  const runtime = file.moduleOtherStatements.filter(statement =>
    (statement.type !== 'ImportDeclaration' || statement.source.value.endsWith('.json'))
    && statement.type !== 'TSTypeAliasDeclaration' && statement.type !== 'EmptyStatement');
  return !isModuleInitShallowlyPure(file.moduleDeclarations, runtime, file.moduleStaticStatements);
}

function initializesPrivateObject(call: Node, file: HsFile) {
  if (!isCallExpression(call) || !isIdentifier(call.callee) || !call.arguments.every(isShallowlyPureExpression)) return false;
  const name = call.callee.name;
  const fn = file.moduleDeclarations.find(decl => isFunctionDeclaration(decl) && decl.id?.name === name);
  if (!isFunctionDeclaration(fn) || fn.async || fn.generator || !fn.body?.body.length || !fn.params.every(param => isIdentifier(param))) return false;
  return fn.body.body.every(statement => {
    if (!isExpressionStatement(statement) || statement.expression.type !== 'AssignmentExpression') return false;
    const { operator, left, right } = statement.expression;
    if (operator !== '=' || left.type !== 'MemberExpression' || !isIdentifier(left.object)) return false;
    if (!isShallowlyPureExpression(right) || (left.computed && !isShallowlyPureExpression(left.property))) return false;
    const target = left.object.name;
    if (fn.params.some(param => isIdentifier(param) && param.name === target)) return false;
    return file.moduleOtherStatements.some(declaration =>
      isVariableDeclaration(declaration) && declaration.kind === 'const' && declaration.declarations.some(({ id, init }) =>
        isIdentifier(id) && id.name === target && (init?.type === 'ObjectExpression' && !init.properties.length
          || init?.type === 'ArrayExpression' && !init.elements.length)));
  });
}

function hasRegistration(statement: Node, file: HsFile): boolean {
  if (isExpressionStatement(statement)) return !initializesPrivateObject(statement.expression, file);
  const checker = file.typeChecker;
  function registers(node: Node): boolean {
    if (!node) return false;
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') return true;
    if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return false;
    if (initializesPrivateObject(node, file)) return false;
    let receiver = node.callee;
    while (receiver.type === 'MemberExpression' || receiver.type === 'OptionalMemberExpression') receiver = receiver.object;
    if (isIdentifier(receiver) && (checker.getSymbolAtLocation(receiver.tsNode)?.flags & ts.SymbolFlags.Alias)) return true;
    return !!(checker.getTypeAtLocation(node.tsNode).flags & (ts.TypeFlags.Void | ts.TypeFlags.Never));
  }
  if (statement.type === 'VariableDeclaration') return statement.declarations.some(declaration => registers(declaration.init));
  return statement.type === 'ClassProperty' && registers(statement.value);
}

function isRuntimeDependency(node: Statement): node is ModuleDependency {
  if (node.type === 'ImportDeclaration') {
    return node.importKind !== 'type' && !node.source.value.endsWith('.json')
      && (isSideEffectImport(node) || node.specifiers.some(specifier => !isImportSpecifier(specifier) || specifier.importKind !== 'type'));
  }
  if (node.type === 'ExportAllDeclaration') return node.exportKind !== 'type';
  return node.type === 'ExportNamedDeclaration' && !!node.source && node.exportKind !== 'type'
    && node.specifiers.some(specifier => specifier.exportKind !== 'type');
}

function isSideEffectImport(node: ImportDeclaration) {
  return ts.isImportDeclaration(node.tsNode) && !node.tsNode.importClause;
}

function isModuleSkipComment(comment: any) {
  return comment.value.includes('hs:no-module');
}

function hasNoModuleComment(file: HsFile) {
  return /(^|\n)\s*\/\/\s*hs:no-module\b/.test(file.fileContents);
}

function isCodeBehindComment(comment: any) {
  return comment.value.includes('hs:codebehind');
}

function isAllowedNoModuleTopLevelStatement(node: Statement) {
  if (isHsNativeRokuExpressionStatement(node)) {
    return true;
  }

  if (
    isEmptyStatement(node) ||
    isFunctionDeclaration(node) ||
    isClassDeclaration(node) ||
    isTSInterfaceDeclaration(node) ||
    isTSEnumDeclaration(node) ||
    isTSImportType(node) ||
    node.type === 'ImportDeclaration' ||
    node.type === 'TSTypeAliasDeclaration' ||
    node.type === 'TSDeclareFunction' ||
    node.type === 'TSImportEqualsDeclaration'
  ) {
    return true;
  }

  if (isExportNamedDeclaration(node) || isExportDefaultDeclaration(node)) {
    const declaration = (node as any).declaration as Statement | undefined;
    return !declaration || isAllowedNoModuleTopLevelStatement(declaration);
  }

  return isExportAllDeclaration(node);
}

function isHsNativeRokuExpressionStatement(node: Statement) {
  return isExpressionStatement(node) &&
    isCallExpression(node.expression) &&
    isIdentifier(node.expression.callee) &&
    node.expression.callee.name === 'hs_native_roku';
}

function inferXmlPath(file: HsFile): string {
  const fileBaseName = file.srcPath.replace(/\.(ts|brs)$/, '');
  return `${fileBaseName}.xml`;
}

function getStaticStatementChunks(moduleStaticStatements: EmissionNode[], state: TranspileState) {
  const staticChunks = [];
  for (const node of moduleStaticStatements) {
    if (isClassMethod(node)) {
      const memberName = (node.key as Identifier).name;
      // For getters and setters, append .get or .set to avoid collisions
      let keySuffix = '';
      if (node.kind === 'get') {
        keySuffix = '.get';
      } else if (node.kind === 'set') {
        keySuffix = '.set';
      }

      const sourceNode = indentNode(node, [
        `m.hs_staticMembers["${node['className']}.${memberName}${keySuffix}"] = `,
        ...getChunksForStaticClassMethod(node, state),
        state.newline
      ]);
      staticChunks.push(sourceNode);
    } else if (isClassProperty(node) && node.value) {
      //Note - if there is no value, do not add the static wrapper - that's just a declaration
      const sourceNode = indentNode(node, [
        `m.hs_staticMembers["${node['className']}.${(node.key as Identifier).name}"] = `,
        ...chunks((node as any).value),
        state.newline
      ]);
      staticChunks.push(sourceNode);
    }
  }
  return staticChunks;
}

function getChunksForStaticClassMethod(node: ClassMethod, state: TranspileState) {

  const paramNodes = getParamNodesAsSourceNodes(node.params);

  return [
    `function(`,
    paramNodes, //joinSourceNodes(node.params.map((param: any) => chunks(param))),
    `)\n`,
    HsIndent,
    state.newline,
    chunks(node.body),
    state.newline,
    HsOutdent,
    indentNode(node, `end function`),
  ];
}

// Rewrite references to a module's OWN accessor (`__hs_m_<self>().name`) into
// local `m.name` reads for code that runs inside that module's __hsModuleInit.
// While a module is initializing, calling its own accessor returns the
// not-yet-populated instance, so `__hs_m_<self>().CONST` reads Invalid. Reading
// `m.CONST` instead sees the value the init function has already assigned.
// This mutates the string chunks of the given source-node tree in place.
function rewriteSelfModuleAccessorsToLocal(sourceNode: any, moduleName: string): void {
  const needle = `__hs_m_${moduleName}().`;
  const visit = (chunk: any): void => {
    if (chunk == null) {
      return;
    }
    if (Array.isArray(chunk)) {
      for (let i = 0; i < chunk.length; i++) {
        if (typeof chunk[i] === 'string') {
          if (chunk[i].includes(needle)) {
            chunk[i] = chunk[i].split(needle).join('m.');
          }
        } else {
          visit(chunk[i]);
        }
      }
      return;
    }
    if (chunk instanceof HsSourceNode || (chunk && Array.isArray(chunk.chunks))) {
      visit(chunk.chunks);
    }
  };
  visit(sourceNode);
}

// Apply the self-accessor rewrite to every module-level "other" statement
// (bare expression statements and non-exported variable declarations) so that
// intra-module constant references resolve locally during init.
function rewriteSelfModuleAccessorsInOtherStatements(otherStatements: EmissionNode[], moduleName: string): void {
  for (const node of otherStatements) {
    const sourceNode = node.bs;
    if (sourceNode) {
      rewriteSelfModuleAccessorsToLocal(sourceNode, moduleName);
    }
  }
}

function prependModuleThisToSourceNode(sourceNode: any): void {
  if (!sourceNode?.chunks || sourceNode.chunks.length === 0) {
    return;
  }
  const firstChunk = sourceNode.chunks[0];

  // If the first chunk is an array, prepend 'm.' to its first element
  if (Array.isArray(firstChunk)) {
    firstChunk.unshift('m.');
  } else {
    // If the first chunk is not an array, just prepend 'm.' directly
    sourceNode.chunks.unshift('m.');
  }
}

function addModuleThisToVariableDeclarators(otherStatements: EmissionNode[]): EmissionNode[] {
  for (const node of otherStatements) {
    if (isVariableDeclaration(node)) {
      if (node.declarations.some((declarator) => isArrayPattern(declarator.id))) {
        for (const declarator of node.declarations) {
          if (isIdentifier(declarator.id)) {
            const declaratorNodes = (declarator as any).bs;
            prependModuleThisToSourceNode(declaratorNodes?.[declaratorNodes.length - 1]);
          }
        }
        continue;
      }
      //TODO - I don't know why it's like this
      prependModuleThisToSourceNode(node.bs?.[0]);
    } else if ((node as any).jsonLoadChunks) {
      const sourceNode = node.bs?.[0];
      if (sourceNode) {
        sourceNode.chunks = (node as any).jsonLoadChunks;
      }
    }
  }
  return otherStatements;
}
