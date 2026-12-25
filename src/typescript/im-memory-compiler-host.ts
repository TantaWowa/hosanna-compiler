import * as ts from 'typescript';
import * as path from 'path';
import { HsTestFile } from '../HsFile.js';
import { DiagnosticMessages } from '../DiagnosticMessages.js';
import { createRange } from '../utils.js';

interface VirtualBuild {
  key: string;
  program: ts.Program;
  libraries: Map<string, ts.SourceFile>;
}

let previousBuild: VirtualBuild | undefined;

export class InMemoryCompilerHost implements ts.CompilerHost {
  files: { [fileName: string]: HsTestFile } = {};
  rootDir = '';
  compilerOptions: ts.CompilerOptions = {};
  private readonly libraryDir = path.dirname(ts.getDefaultLibFilePath({}));
  private libraries = new Map<string, ts.SourceFile>();

  constructor(rootDir: string, files: HsTestFile[]) {
    this.rootDir = rootDir;
    for (const file of files.filter(f => f.path.endsWith('.ts') || f.path.endsWith('.json'))) {
      this.files[this.getCanonicalFileName(file.path)] = file;
    }
  }

  fileExists(fileName: string): boolean {
    const normalizedFileName = this.getVirtualFileKey(fileName);
    // eslint-disable-next-line no-prototype-builtins
    const existsInVirtual = this.files.hasOwnProperty(normalizedFileName) || this.findVirtualFileKeyBySuffix(normalizedFileName) !== undefined;
    // Virtual builds still need TypeScript's default lib (.d.ts) files on disk.
    // Without them, checker.isArrayType cannot reliably identify array receivers.
    return existsInVirtual || ts.sys.fileExists(fileName);
  }

  private virtualFile(fileName: string) {
    const key = this.getVirtualFileKey(fileName);
    return this.files[key] ?? this.files[this.findVirtualFileKeyBySuffix(key) ?? ''];
  }

  readFile(fileName: string): string | undefined {
    return this.virtualFile(fileName)?.contents ?? ts.sys.readFile(fileName);
  }

  getSourceFile(
    fileName: string,
    languageVersion: ts.ScriptTarget | ts.CreateSourceFileOptions,
    onError?: (message: string) => void,
    shouldCreateNewSourceFile?: boolean
  ): ts.SourceFile | undefined {
    const name = this.getCanonicalFileName(fileName);
    const virtual = this.virtualFile(name);
    if (virtual) return ts.createSourceFile(name, virtual.contents, languageVersion);

    const library = path.dirname(name) === this.libraryDir && /^lib(?:\.[\w.-]+)?\.d\.ts$/.test(path.basename(name));
    if (library && !shouldCreateNewSourceFile) {
      const cached = this.libraries.get(name);
      if (cached) return cached;
    }
    const text = ts.sys.readFile(name);
    if (text === undefined) return;
    const source = ts.createSourceFile(name, text, languageVersion);
    if (library) this.libraries.set(name, source);
    return source;
  }

  getDefaultLibFileName(options: ts.CompilerOptions): string {
    return ts.getDefaultLibFilePath(options);
  }

  writeFile(fileName: string, content: string, writeByteOrderMark: boolean): void {
    ts.sys.writeFile(fileName, content, writeByteOrderMark);
  }

  getCurrentDirectory(): string {
    return this.rootDir;
    // const cd = ts.sys.getCurrentDirectory();
    // return cd;  // or set to your virtual base path
  }

  getDirectories(path: string): string[] {
    return ts.sys.getDirectories(path);
  }

  directoryExists(directoryName: string): boolean {
    const normalizedDirectoryName = this.getVirtualFileKey(directoryName);
    const existsInVirtual = Object.keys(this.files).some(fileName => fileName.startsWith(normalizedDirectoryName + path.posix.sep));
    return existsInVirtual || ts.sys.directoryExists(directoryName);
  }

  getCanonicalFileName(fileName: string): string {
    return this.useCaseSensitiveFileNames() ? fileName : fileName.toLowerCase();
    // return ts.sys.useCaseSensitiveFileNames ? fileName : fileName.toLowerCase();
  }

  useCaseSensitiveFileNames(): boolean {
    return true;
    // return ts.sys.useCaseSensitiveFileNames;
  }

  getNewLine(): string {
    return ts.sys.newLine;
  }

  resolveModuleNames(
    moduleNames: string[], containingFile: string, _reused?: string[], _redirect?: ts.ResolvedProjectReference,
    _options?: ts.CompilerOptions, source?: ts.SourceFile
  ): (ts.ResolvedModule | undefined)[] {
    return moduleNames.map(moduleName => {
      const normalizedPath = this.getPossibleFilePathForModule(containingFile, moduleName);

      // Check if it exists in the virtual file system
      if (this.files[normalizedPath]) {
        console.info(`Manually resolved module: ${moduleName} to ${normalizedPath}`);
        // Return a `ResolvedModule` object
        return {
          resolvedFileName: normalizedPath,
          isExternalLibraryImport: false, // Since it's not an external library
          extension: ts.Extension.Ts, // Specify the extension (ts, tsx, etc.)
        };
      }

      const resolved = ts.resolveModuleName(moduleName, containingFile, this.compilerOptions, this);
      if (resolved.resolvedModule) {
        return resolved.resolvedModule;
      }

      if (ts.isExternalModuleNameRelative(moduleName) && source?.statements.some(statement =>
        ts.isImportDeclaration(statement) && !statement.importClause &&
        ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === moduleName)) return undefined;

      // Log failure if not found
      console.warn(`Failed to resolve module: ${moduleName} from ${containingFile}`);
      const file = this.getFileForFullPath(containingFile);
      if (file) {
        file.hsFile.addDiagnostic({
          ...DiagnosticMessages.genericParserMessage(`Failed to resolve module: ${moduleName} from ${containingFile}`),
          range: createRange(0, 0, 0, 0)
        })
      }
      return undefined;
    });
  }
  getPossibleFilePathForModule(containingFile: string, moduleName: string) {
    const candidates = this.getModulePathCandidates(containingFile, moduleName);
    for (const candidate of candidates) {
      const possiblePath = this.getVirtualFileKey(candidate);
      if (this.files[possiblePath]) {
        return possiblePath;
      }
    }
    return this.getVirtualFileKey(candidates[0]);
  }

  private getModulePathCandidates(containingFile: string, moduleName: string): string[] {
    const extension = moduleName.endsWith('.json') ? '' : '.ts';
    const moduleBasePaths = this.getModuleBasePaths(containingFile, moduleName);
    return moduleBasePaths.flatMap(moduleBasePath => {
      if (/\.(ts|tsx|json)$/.test(moduleBasePath)) {
        return [moduleBasePath];
      }
      return [
        moduleBasePath + extension,
        path.join(moduleBasePath, 'index.ts')
      ];
    });
  }

  private getModuleBasePaths(containingFile: string, moduleName: string): string[] {
    if (moduleName.startsWith('.') || moduleName.startsWith('/')) {
      return [path.resolve(path.dirname(containingFile), moduleName)];
    }

    const paths = this.compilerOptions.paths ?? {};
    const resolvedPaths: string[] = [];
    for (const [aliasPattern, targetPatterns] of Object.entries(paths)) {
      if (!aliasPattern.includes('*')) {
        if (aliasPattern === moduleName) {
          resolvedPaths.push(...targetPatterns);
        }
        continue;
      }

      const [aliasPrefix, aliasSuffix] = aliasPattern.split('*');
      if (moduleName.startsWith(aliasPrefix) && moduleName.endsWith(aliasSuffix ?? '')) {
        const matched = moduleName.slice(aliasPrefix.length, moduleName.length - (aliasSuffix ?? '').length);
        for (const targetPattern of targetPatterns) {
          resolvedPaths.push(targetPattern.replace('*', matched));
        }
      }
    }

    return resolvedPaths.length > 0 ? resolvedPaths : [moduleName];
  }
  getFileForFullPath(containingFile: string) {
    return Object.values(this.files).find(f => f.hsFile?.resolvedSourcePath === containingFile);
  }

  createProgram(rootNames: string[], options: ts.CompilerOptions): ts.Program {
    options.skipDefaultLibCheck ??= !Object.values(this.files).some(file => file.contents.includes('no-default-lib'));
    this.compilerOptions = options;
    const key = JSON.stringify([this.rootDir, options]);
    const previous = previousBuild?.key === key ? previousBuild : undefined;
    previousBuild = undefined;
    if (previous) this.libraries = previous.libraries;
    const program = ts.createProgram({ rootNames, options, host: this, oldProgram: previous?.program });
    previousBuild = { key, program, libraries: this.libraries };
    return program;
  }

  private getVirtualFileKey(fileName: string): string {
    let normalizedFileName = this.getCanonicalFileName(fileName).split(path.sep).join(path.posix.sep);
    const normalizedRootDir = this.getCanonicalFileName(this.rootDir).split(path.sep).join(path.posix.sep);
    if (normalizedFileName.startsWith(normalizedRootDir + path.posix.sep)) {
      normalizedFileName = normalizedFileName.slice(normalizedRootDir.length + 1);
    }
    if (normalizedFileName.startsWith('/')) {
      normalizedFileName = normalizedFileName.substring(1);
    }
    return path.posix.normalize(normalizedFileName);
  }

  private findVirtualFileKeyBySuffix(normalizedFileName: string): string | undefined {
    return Object.keys(this.files).find(fileName => normalizedFileName.endsWith(fileName));
  }
}


let compilerHost: InMemoryCompilerHost;
export function getCompilerHost() {
  return compilerHost;
}

export function loadVirtualFiles(rootDir: string, files: HsTestFile[]) {
  compilerHost = new InMemoryCompilerHost(rootDir, files);
}

export function getVirtualFileNames() {
  return Object.keys(compilerHost.files).filter(f => f.endsWith('.ts') || f.endsWith('.json'));
}

export function getFileNameFromPath(path: string) {
  if (!compilerHost) {
    return undefined as any;
  }
  for (const fileName in compilerHost.files) {
    if (fileName.includes(path)) {
      return compilerHost.files[fileName];
    }
  }
}

//TODO fixme - might need to pair this dcown a bit
export function getVirtualTsConfig() {
  return {
    "compilerOptions": {
      "noImplicitAny": false,
      "target": "es2021",
      "module": "CommonJS",
      "noResolve": true,
      "sourceMap": false,
      "declaration": false,
      "emit": false,
      "strict": true,
      "strictNullChecks": false,
      "experimentalDecorators": true,
      "preserveConstEnums": true,
      "downlevelIteration": true,
      "allowSyntheticDefaultImports": true,
      "resolveJsonModule": true,
      "rootDir": "src",
      "lib": [
        "es2023",
        "es2019.array",
        "dom"
      ],
      "types": [],
      "typeRoots": ["./src/types"],
      "outDir": "dist",
      "baseUrl": "./",
      "paths": {
        "@hs-platform/PlatformAppInitializer": ["src/hosanna-ui/targets/roku/app/AppInitializer.roku.ts"],
        "@hs-platform/PlatformTaskAppInitializer": ["src/hosanna-ui/targets/roku/app/TaskAppInitializer.roku.ts"]
      }
    },
    "include": [
      "./src/**/*.ts",
      "./src/**/*.xml",
      "./src/*.ts",
      "./src/globals.d.ts",
    ],
    "exclude": [
      "node_modules",
      "**/node_modules",
      "node_modules/**/*",
      "**/*.test.ts",
      "src/**/*.test.ts",
      "**/*.spec.ts",
      "src/**/*.spec.ts",
      "src/**/web/*.*",
      "**/tests",
      "src/tests/**/*.ts",
      "src/brs-tests/*/*.ts",
      "**/web/*",
      "**/web/*.*",
      "**/web/**/*.*",
      "**/web/**/*",
      "**/vite*.*",
      "**/vite*.d.ts",
      "**/vite-plugins/**/*.*",
      "**/test-utils.ts",


    ],
    "ts-node": {
      "transpileOnly": true,
      "compilerOptions": {
        "lib": ["es2017", "es2019.array", "dom"]
      }
    }
  }
}

// Clear the current in-memory TS files to avoid cross-test memory growth
export function clearVirtualFiles() {
  if (compilerHost) {
    compilerHost.files = {};
  }
}
