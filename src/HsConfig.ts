import { LogLevel } from 'roku-deploy/dist/Logger';
import type * as ts from 'typescript';
import { HsTestFile } from './HsFile.js';

export interface SourceGenerationOptions {
  platform: 'roku' | 'web' | 'fire' | 'apple';   // Platform to generate code for
  sourceMode: 'bundle' | 'individual';  // Defines whether to bundle files or keep them separate
  maxLines: number;                     // Max number of lines per generated source file
  maxKb: number;                        // Max file size per generated source file (in KB)
  bundlePath: string;
  bundleFileTemplate: string;
  /**
   * xmlScriptTemplates defines the list of XML templates in your project where script imports should be injected.
   * Each entry specifies:
   * - template: the path to the XML file
   * - scriptPlaceholder: the placeholder in the XML where script imports should be inserted
   * - scope: a string defining which scripts to include (e.g., 'all', 'task', 'ui'). This can be used
   *          to differentiate between various contexts, like task scripts vs. UI scripts.
   */
  xmlScriptTemplates?: XmlScriptTemplate[];
}

export type HsSourceGenerationOptions = Partial<SourceGenerationOptions>;

export interface XmlScriptTemplate {
  path: string;             // Path to the XML template file
  scriptPlaceholder: string;    // Placeholder in the XML file to be replaced with generated script imports
  scope: string[];                // Scope of the scripts to be included (e.g., 'all', 'task', 'ui')
}

export interface TranspileOptions {
  includeComments?: boolean;
  generateIndividualSourceWhenBundling?: boolean;
  indent?: boolean;
  /**
   * The log level for console.info statements.
   * If set to 'off', no console.info statements will be emitted.
   * Log filtered lines will be emitted as comments.
   */
  logLevel?: LogLevel | 'error' | 'warn' | 'log' | 'info' | 'debug' | 'trace' | 'off';
  /**
* When true, console log/debug/warn/error will include the file path of the
* file that generated the log statement.
* If false, the file path will not be included.
* @default true
*/
  emitConsoleFilePathPrintStatements?: boolean;

  /**
   *
   * When true, the compiler will emit console.time and console.timeEnd statements, defaulting to true
   *
   */
  emitLogTimings?: boolean;

  /**
   * When true, `console.remote(...)` transpiles to `hs_console_remote(hs_new_array([...]))` on Roku.
   * When false, calls are stripped at compile time (no emission), like filtered console levels.
   * @default false
   */
  remoteLogging?: boolean;

  /**
   * When true, console log/debug/info/warn/error calls transpile to `hs_console_remote(...)`
   * regardless of the configured log level. Also allows `console.remote(...)` emission.
   * @default false
   */
  remoteLog?: boolean;

  /**
   * Module-scope const literal inlining. When enabled (the default), a reference to a
   * module-scope `const` whose initializer is a compile-time literal primitive (number,
   * boolean, short string, and their unary +/- or as-const/as-cast wrappers) emits the
   * literal VALUE at each reference site instead of a `__hs_m_Mod().CONST` accessor read
   * (a lazy module-accessor call plus an AA read). Set to `false` to restore the accessor
   * read for every reference.
   *
   * The `HS_DISABLE_CONST_INLINE=1` env var also force-disables inlining (retained for
   * benchmark baselines); inlining runs only when this option is not `false` AND the env
   * var is unset.
   * @default true
   */
  optimizeModuleConsts?: boolean;

  /**
   * Conditional-assignment lifting. Lower eligible nullish-coalescing (`x = a ?? b`),
   * ternary (`x = cond ? a : b`) and simple local defaults (`const x = a || b`) to
   * conditional statements. Set to `false` to always emit the expression forms.
   * @default true
   */
  optimizeConditionalAssignments?: boolean;

  /**
   * Case-preserving property writes. BrightScript dot-assignment stores associative-array keys
   * LOWERCASED (`item.progressWidth = x` stores key "progresswidth"), which breaks JS parity for
   * every consumer of the key string: `Object.keys()`, `hasOwnProperty`/`in` existence checks,
   * `JSON.stringify` output, and string-path lookups (e.g. UI data-map bindings like
   * "${data.progressWidth}"). When enabled, an assignment or update to a
   * non-computed property whose name contains an uppercase letter, on a plain data object type
   * (interface / type literal — NOT a class instance, SceneGraph node, array, string or enum),
   * emits bracket notation (`item["progressWidth"] = x`) so the stored key keeps its exact
   * spelling. Reads keep dot emission (dot-get is case-insensitive, so reads resolve either
   * spelling). `JsonData` / `Record<string, *>`-typed objects always use bracket notation for
   * both reads and writes, regardless of this option. Set to `true` to enable case-preserving
   * writes. For a local hot-path opt-out in an enabled project, put `@preserveKeyCase false`
   * in the JSDoc on a data interface or one of its properties. Opt-outs follow interface
   * inheritance and generic constraints; explicitly computed writes remain unchanged.
   * @default false
   */
  preserveObjectKeyCase?: boolean;

  /**
   * Queue ordinary HsPromise and remapped Promise callbacks through TimerService.
   * Executors remain synchronous. Does not enable async/await syntax.
   * @default false
   */
  deferPromiseCallbacks?: boolean;

  /**
   * EXPERIMENTAL: lower async module functions, instance methods and block or
   * expression arrows to scheduled HsPromise results. Use await in a statement,
   * initializer, simple assignment, return value, ordinary call argument or
   * ordinary array element. Tests in if/else-if, ternaries and short-circuit
   * operators (&&, ||, ??) can suspend. Only the selected branch executes.
   * Branches, try/catch/finally and for-of bodies may suspend. Ordinary async
   * functions also support await in while and counted for bodies. Loop tests,
   * initializers and updates must stay synchronous.
   * Unsupported loops, switch and other unsupported shapes receive HS-1150
   * through HS-1152 or HS-1154 through HS-1156.
   * Every await queues and suspends, including plain values and already-settled or
   * rejected promises. Async-result `then`, `catch`, and `finally` reactions also
   * queue FIFO through a per-interpreter TimerService scheduler. Application-created
   * legacy `HsPromise.then` remains synchronous unless deferPromiseCallbacks is enabled.
   * When false (the default), HS-1032 flags each `await` or the `async` keyword
   * on a function with no awaits of its own.
   * This is an experimental supported subset; unsupported shapes receive diagnostics.
   * @default false
   */
  enableAsyncAwait?: boolean;

  /**
   * When true, non-eager `@inject()` fields compile to locally cached getter/setter
   * methods (`get_<prop>` / `set_<prop>` backed by `m.__hs_inj_<prop>`) that resolve
   * lazily via `hs_core_ioc_inject(key)` on first read and allow direct assignment
   * before first read. Passing `{ eager: true }` on `@inject` preserves eager direct
   * field injection. When false (the default), `@inject()` emits eager direct field
   * injection unchanged and `eager` options are ignored.
   * @default false
   */
  lazyInject?: boolean;

  /**
   * When true, strict equality (`===` and `!==`) on non-primitive values (plain records,
   * arrays, `object`, `any`, `unknown`, generic type parameters, and unions that may
   * hold objects) compiles to `hs_strict_equal(...)` instead of `hs_equal(...)`,
   * preserving JavaScript object-reference identity rather than structural value
   * comparison. Explicit value-comparison helpers such as `hs_equal` and
   * `hs_Set(..., "compare")` keep their structural comparison semantics.
   * When false (the default), strict equality retains existing `hs_equal(...)` behavior
   * so existing Hosanna applications do not change semantics.
   * @default false
   */
  strictObjectEquality?: boolean;
}

export type StaticFileEntry =
  | string
  | {
    src: string | string[];
    dest?: string;
  };

export interface HsConfig {
  /**
   * A path to a project file. This is really only passed in from the command line, and should not be present in hsconfig.json files.
   * Prefix with a question mark (?) to prevent throwing an exception if the file does not exist.
   */
  project?: string;
  /**
   * Override path for tsconfig.json
   */
  tsConfig?: string;
  /**
   * Overrides to pass directly to the TypeScript compiler options.
   * Useful in tests or special builds to tweak TS behavior without modifying tsconfig.json.
   */
  tsCompilerOptions?: ts.CompilerOptions;
  /**
   * Override the current working directory.
   */
  cwd?: string;

  /**
   * The root directory of your Roku project. Defaults to current directory.
   */
  rootDir?: string;
  /**
   * If true, then this build will expect HsTestFiles and will not write any output to disk
   */
  isVirtualBuild?: boolean;
  isWritingFiles?: boolean;
  textFileExtensions?: string[];
  /**
   * Special flag allowing for virtual files to be written to disk, to allow for easy source file maping testing of generated code
   */
  isWritingSourceFiles?: boolean;
  /**
   * When  isWritingSourceFiles is true, this is the output folder for the generated source files - defaults to /tmp/hosanna-files
   */
  sourceOutputFolder?: string;

  /**
   * The list of file globs used to find all files for the project
   * If using the {src;dest;} format, you can specify a different destination directory
   * for the matched files in src.
   */
  files?: Array<string | { src: string | string[]; dest?: string } | HsTestFile>;


  /**
   * The list of static files to copy to the output directory
   * If using the {src;dest;} format, you can specify a different destination directory
   * for the matched files in src.
   * String entries copy to "." by default. String entries starting with "!" are
   * treated as global exclude globs for the static file copy set.
   */
  staticFiles?: StaticFileEntry[];

  /**
   * When true, the hosanna-core runtime profile globs are prepended to `files`,
   * so standalone targets (games, node libraries) don't hand-pick core files.
   * The profile is the explicit unit described in
   * hosanna-ui docs/hosanna-ui-core-extraction-notes.md.
   * @default false
   */
  includeHosannaCore?: boolean;

  /**
   * 'standalone' builds the project as a publishable Roku component library:
   * the program should contain only the library sources (plus the
   * hosanna-core profile), a `manifest` is emitted at the package root, and
   * the default app XML script templates are not applied. Every
   * @node/@taskNode class becomes a public component of the library.
   *
   * 'code' builds the project as a Roku CODE library: plain .brs module
   * files a consumer copies into their own component scopes. Generated
   * module names are prefixed with libraryName (the lib shares the
   * consumer's scope, so per-build module counters would collide), the
   * reflection payload is emitted as `<libraryName>_hs_lib_init()` which
   * push-registers via hs_registerReflectionData (instead of the global
   * hs_getReflectionData, which would collide with the host's), and no
   * XML/manifest/node wrappers are generated.
   */
  libraryMode?: 'standalone' | 'code';

  /**
   * Library title for the generated manifest (libraryMode: 'standalone').
   */
  libraryName?: string;

  /**
   * Library version for the generated manifest, e.g. "1.2.3"
   * (libraryMode: 'standalone'). @default "0.0.1"
   */
  libraryVersion?: string;

  /**
   * Override the file globs that make up the hosanna-core profile.
   * Only used when includeHosannaCore is true.
   */
  hosannaCoreFiles?: string[];

  /**
   * A list of files to transpile. If not provided, all files will be transpiled.
   * e.g. ["source/main.ts", "source/lib.ts"] - will parse the files specified in files and exclude files settings
   * but will only transpile the files specified here
   */
  transpileFiles?: Array<string>;

  /**
   * A list of files to exclude from the build
   */
  excludedFiles?: string[];

  /**
   * If true, the server will keep running and will watch and recompile on every file change
   * @default false
   */
  watch?: boolean;

  /**
   * The path to the target directory
   */
  outDir?: string;

  /**
   * A list of error codes the compiler should NOT emit, even if encountered.
   */
  ignoreErrorCodes?: (number | string)[];

  /**
   * Emit full paths to files when printing diagnostics to the console. Defaults to false
   */
  emitFullPaths?: boolean;

  /**
   * If true, the compiler will generate build data for the project
   * This is used to generate the build data for the project, which is used by the hosanna CLI
   * to generate the build data for the project.
   */
  generateBuildData?: boolean;

  /**
 * A list of filters used to exclude diagnostics from the output
 */
  diagnosticFilters?: Array<number | string | { src: string; codes: (number | string)[] } | { src: string } | { codes: (number | string)[] }>;

  /**
   * Glob patterns for paths to exclude from diagnostics (e.g. hosanna-ui, hosanna-bridge-targets, node_modules).
   * Defaults to excluding hosanna-ui and hosanna-bridge-targets folders so app projects don't report diagnostics in framework code.
   */
  diagnosticExcludePaths?: string[];

  /**
   * Specify what diagnostic types should be printed to the console. Defaults to 'warn'
   */
  diagnosticLevel?: 'info' | 'hint' | 'warn' | 'error' | 'transpileError';


  /**
 * The log level.
 * @default LogLevel.log
 */
  logLevel?: LogLevel | 'error' | 'warn' | 'log' | 'info' | 'debug' | 'trace' | 'off';

  /**
       * A map of error codes with their severity level override (error|warn|info)
       */
  diagnosticSeverityOverrides?: Record<number | string, 'error' | 'warn' | 'info' | 'hint'>;

  /**
   * When enabled, diagnostics will be printed to the console.
   * When disabled, no diagnostics will be printed to the console.
   * @default true
   */
  sourceMap?: boolean;
  /**
   * Excludes empty files from being included in the output. Some Brighterscript files
   * are left empty or with only comments after transpilation to Brightscript.
   * The default behavior is to write these to disk after transpilation.
   * Setting this flag to `true` will prevent empty files being written and will
   * remove associated script tags from XML
   * @default false
   */
  pruneEmptyCodeFiles?: boolean;
  sourceGenerationOptions?: HsSourceGenerationOptions;
  transpileOptions?: TranspileOptions;

  /**
   * If set, fail the build when overall time exceeds this many seconds.
   * Can also be set via env var `HSC_MAX_SECONDS_BEFORE_TIMEOUT`.
   */
  maxSecondsBeforeTimeout?: number;

  /**
   * How often to check for timeout violations during the build (in milliseconds).
   * Default is 5000ms (5 seconds). Lower values provide faster timeout detection.
   * Can also be set via env var `HSC_TIMEOUT_REFRESH_RATE_MS`.
   */
  timeoutRefreshRateMs?: number;

  /**
   * Build-time flags used for conditional compilation. Example:
   * { DEV: true, PROD: false, ROKU: true }
   * These are referenced in source as __DEV__, __PROD__, __ROKU__, etc.
   */
  buildFlags?: Record<string, boolean>;

  /**
   * If true, ignore version mismatch between hosanna.json transpiler-version and current transpiler version.
   */
  ignoreVersionMismatch?: boolean;

  /**
   * If true, force a rebuild even if the build cache indicates no changes detected.
   */
  forceRebuild?: boolean;

}

type OptionalHsConfigFields =
  | 'project'
  | 'diagnosticLevel'
  | 'excludedFiles'
  | 'rootDir'
  | 'maxSecondsBeforeTimeout'
  | 'timeoutRefreshRateMs'
  | 'includeHosannaCore'
  | 'hosannaCoreFiles'
  | 'libraryMode'
  | 'libraryName'
  | 'libraryVersion';
// | 'outDir';

export type FinalizedHsConfig =
  Omit<Required<HsConfig>, OptionalHsConfigFields | 'sourceGenerationOptions'>
  & Pick<HsConfig, OptionalHsConfigFields>
  & {
    sourceGenerationOptions: SourceGenerationOptions;
  };
