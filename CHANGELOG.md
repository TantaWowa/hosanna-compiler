# Changelog

## [2.4.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.4.0) (2026-12-27)

- Rebuild the host and its [code libraries](README.md#code-libraries-and-callbacks)
  together. Explicit receivers and registered method tables require core ABI 2.
- Generated callbacks preserve the receiver's identity and writes without
  exposing temporary binding fields. Saved typed methods keep the function
  selected at extraction.
- Ordinary BrightScript method calls still work. Borrowing an external
  zero-argument method without binding information raises an error before
  the call. See [method receivers](README.md#method-receivers-on-roku)
  for supported ways to pass the receiver.
- [HS-1122](README.md#iterating-a-scenegraph-node) distinguishes iterating
  a dictionary of nodes from enumerating a SceneGraph node's fields.
- Conditions on known object references can use a direct comparison with
  `invalid`. Values that can be numbers or strings retain truthiness checks.

See [installation](README.md#install-the-compiler) and the
[binary release terms](release-process.md#published-binary-releases).

## [2.3.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.3.0) (2026-12-27)

- HSC now generates BrightScript and source maps from a typed intermediate
  representation. [Incremental builds](README.md#incremental-builds) reuse
  eligible analyses, modules and outputs. Use `--clearCache` for the first
  comparison after upgrading.
- A failed rebuild can remove stale, unchanged files that HSC created for
  that target. HSC preserves edited and unrelated files.
- Long literals can span lines. Source maps track the wrapped output.
- Parser errors point to the source. The CLI finishes writing diagnostics
  before exiting. Valid comments and UTF-8 byte order marks no longer cause
  the parser failures seen in earlier versions.
- JavaScript compatibility fixes include exponentiation, numeric precision,
  expression side effects, default arguments, object identity, namespace
  initialization and shadowed variables in nested callbacks.
- TypeScript `this` parameters take no argument slot. Indexed method calls
  retain their receiver. See [method receivers on Roku](README.md#method-receivers-on-roku)
  for the limitation when borrowing raw BrightScript functions.

See [installation](README.md#install-the-compiler) and the
[binary release terms](release-process.md#published-binary-releases).

## [2.2.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.2.0) (2026-12-23)

- With async enabled, `await` works in `finally` blocks, conditional
  expressions and ordinary loop bodies. With async disabled, HS-1032
  also applies to async functions without an `await`.
- Native packages include TypeScript's default `lib.d.ts`. Changes to
  extended TypeScript configuration files invalidate cached results.

## [2.1.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.1.0) (2026-12-22)

- HS-1163 reports unsafe operations on `any`. Narrow the value or supply
  a concrete type before accessing properties, indexing or calling it.
- Typed array spreads, string operations and common Map operations use
  faster paths. Typed object spreads preserve evaluation order.

## 2.0.0 (2026-12-17)

The compiler and CLI source now use MPL-2.0.
Hosanna runtime helpers and code fragments included in generated applications
use 0BSD. See [licensing](LICENSING.md) for details.

The baseline includes the [1.61 runtime optimizations](docs/benchmarks/runtime-1.61.md)
and the 1.61.1 fix for precedence in chains of logical comparisons. The npm
package name and `hsc` command stay the same.

# 1.54.0 (2026-11-12)

### Features

* Remove the runtime license-key requirement.

# 1.53.0 (2026-11-12)

### Features

* Support observable decorators on view models.

# 1.52.0 (2026-10-21)


### Bug Fixes

* defer promise reactions through the shared timer queue

# 1.51.0 (2026-10-07)


### Bug Fixes

* **ci:** keep temporary files in runner-managed job storage
* preserve narrowed types for parameter member access

# 1.50.0 (2026-09-24)


### Bug Fixes

* **codegen:** opt in to case-preserving data writes


### Features

* **roku:** support Main-thread node observer dispatch

# 1.49.0 (2026-09-24)

## 1.48.2 (2026-09-19)


### Bug Fixes

* exclude property names from closure captures

## 1.48.1 (2026-09-16)

# 1.48.0 (2026-09-10)


### Bug Fixes

* restore existing property write lowering

# 1.47.0 (2026-08-21)


### Bug Fixes

* isolate deferred callback dependencies
* preserve direct instance update values
* preserve empty catch semantics
* preserve logical chain grouping
* preserve logical values by receiver context
* wrap conditional imported callbacks

# 1.46.0 (2026-07-22)


### Features

* warn when compiler update is available

# 1.45.0 (2026-07-22)


### Bug Fixes

* hoist slow-path expression helpers
* safely guard native Roku methods

# 1.44.0 (2026-07-21)


### Bug Fixes

* emit portable Roku source map roots
* exclude program bindings from ternary IIFE captures

## 1.43.3 (2026-07-20)

## 1.43.2 (2026-07-19)


### Bug Fixes

* raise packaged compiler heap limit

## 1.43.1 (2026-07-16)


### Bug Fixes

* preserve generated struct constructor references
* reject runtime build flag lookups

# 1.43.0 (2026-07-16)

## 1.42.2 (2026-07-15)


### Bug Fixes

* handle uninitialized values in truthiness

## 1.42.1 (2026-07-14)


### Bug Fixes

* support Map and Set iterator APIs on Roku

# 1.42.0 (2026-07-10)


### Features

* harden distro compiler output

# 1.41.0 (2026-07-08)


### Bug Fixes

* **brs-codegen:** wrap shorthand function-property values in closures
* **codegen:** preserve impure module init side effects under const inlining
* five BRS codegen bugs found running game samples on Roku hardware


### Features

* **config:** add optimizeModuleConsts and optimizeConditionalAssignments transpileOptions


### Performance Improvements

* **codegen:** inline module-scope const literals at reference sites

# 1.40.0 (2026-07-07)


### Performance Improvements

* optimize type-check helpers with instr-list / int-code maps

# 1.39.0 (2026-07-01)


### Bug Fixes

* optimize cast-wrapped ternary assignments

# 1.38.0 (2026-06-30)

# 1.37.0 (2026-06-29)

# 1.36.0 (2026-06-20)

# 1.35.0 (2026-06-17)


### Features

* add persistent hsc diagnostic config
* add remote console mirroring

# 1.34.0 (2026-06-17)


### Bug Fixes

* stabilize build config cache and speed sanity tests

# 1.33.0 (2026-06-16)


### Bug Fixes



### Features

* support static file exclude globs

# 1.32.0 (2026-06-12)


### Bug Fixes

* dual-dispatch calls to interface function-typed properties
* invalidate build cache when a new transpiler build is installed
* register scope bindings for constructor parameter properties


### Features

* HS-1138 warning at interface function-property dual-dispatch call sites
* substitute build flags in expression positions, HS-1137 for unknown flags

# 1.31.0 (2026-06-11)


### Bug Fixes

* coerce logical-expression ternary conditions with hs_truthy
* drop unused expect import in closure-write test
* make transpile-phase errors impossible to miss: detect, gate, and unmask

## 1.30.1 (2026-06-11)


### Bug Fixes

* prefix reflection modules-dict keys in code-library mode

# 1.30.0 (2026-06-11)


### Features

* libraryMode 'code' for Roku code libraries from TypeScript

# 1.29.0 (2026-06-10)


### Bug Fixes

* align node library tasks on run lifecycle
* bare-optional param arity gaps in class codegen + complete reserved-word checks
* capture bare-local left operand in ?? IIFE and use invalid-only check
* surface preprocessing diagnostics before transpile


### Features

* generate Roku wrappers for Hosanna node libraries
* task wrapper promise settlement + node-library scope bootstrap


### Performance Improvements

* fix quadratic and redundant work in build pipeline

## 1.28.2 (2026-06-04)

## [Unreleased]

### Diagnostics

* Added `HS-1133` (`TopLevelRuntimeInNoModule`) to reject top-level runtime statements in `hs:no-module` files before Roku runtime compilation while allowing top-level `hs_native_roku(...)` declaration injection.
* Linked `no-top-level-runtime-in-no-module` to `HS-1133` for ESLint/compiler suppression parity.

## 1.28.1 (2026-06-04)


### Bug Fixes

* **transpile:** do not treat any.slice/toString etc. as array polyfills
* **transpile:** emit ambiguous-array diagnostic for any/unknown .map receivers
* **transpile:** polyfill array methods on values from any-indexed access
* **typescript:** load default lib files in virtual compiler host

# 1.28.0 (2026-06-02)

## Highlights

* Preserved compiler source output paths so generated files remain aligned with their TypeScript source layout.
* Removed the compiler output path rewrite that could move emitted files away from their expected project-relative paths.
* Always generates reflection data, including build-cache flows, so consumers get stable metadata output.

## Module resolution

* Added support for directory index module imports.
* Added support for redirect-only module barrels.

## Diagnostics and API support

* Deprecated debug flag APIs and added guidance for the supported replacements.
* Added a Roku warning for `WeakMap`.
* Rejected `hasOwnProperty` during transpilation.
* Rejected detached native static function references.

## Operator and expression fixes

* Added support for extended compound assignment operators.
* Warned when lowered compound assignment operators have non-native semantics.
* Fixed JavaScript remainder lowering for large color values.
* Fixed `void` expression erasure and reserved-word handling.

# 1.27.0 (2026-05-16)


### Bug Fixes

* create GitHub release from release script

# 1.26.0 (2026-05-08)


### Features

* integrate bridge data checks into build and test scripts

# 1.25.0 (2026-04-23)


### Features

* add diagnostics and handling for for-in RHS types
* add hs_numberToString function for improved number stringification
* add new ESLint rule mappings for for-in loop diagnostics
* enhance classifyForInRhs to support detailed plain type

## 1.24.1 (2026-04-15)


### Bug Fixes

* enhance logical expression handling for optional chaining

# 1.24.0 (2026-04-14)


### Bug Fixes

* **tests:** add canvas mock fallback for brs-node when native binary unavailable
* **transpile:** detect T[] for array method calls via checker.isArrayType
* **transpiler:** avoid (true = ...) for boolean args under optional chains

# 1.23.0 (2026-04-05)


### Features

* add hs_array_slice function enhancements and new tests

## [1.22.0] - 2026-04-04

### Added
- Added support for remote logging in console methods with the new `remoteLogging` option in `TranspileOptions`.
- Implemented `hs_console_remote` function for remote logging functionality.
- Added 'remote' to the list of supported console method names in `@tantawowa/hosanna-supported-apis` (version bumped to 1.9.0).
- Introduced a new diagnostic (HS-1121) for member assignments on callable references.

### Changed
- Updated `@tantawowa/hosanna-supported-apis` to version 1.8.0 and later to 1.9.0.
- Enhanced `AsyncFunctionPointer` type definition with unique symbol branding for better type safety.
- Updated `hs_resolveAsyncFunctionPointer` to accept the new generic `AsyncFunctionPointer` type.

### Fixed
- Removed unnecessary console log statement from `createClosureSourceNode` function.
- Improved identifier handling in closures by skipping type annotations in `handleIdentifier`.
- Added tests for correct behavior of import type identifiers in closure scenarios.

## [1.21.0] - 2026-04-02

### Added
- Support for variadic CallFunc unbundling and diagnostics, including handling of variadic arguments in BrightScript function calls.
- New diagnostic message (HS-1120) to warn when the total number of arguments exceeds the allowed limit.
- New ESLint rule mappings for 'no-unsigned-right-shift' (HS-1119) and 'no-callfunc-too-many-arguments' (HS-1120).
- Tests to verify variadic CallFunc unbundling logic and diagnostic behavior.

### Changed
- Updated `@tantawowa/hosanna-supported-apis` to version 1.7.2.
- Refactored export of variadic unbundling constants in `roku-sg-variadic-unbundle.ts` for better maintainability.
- Added a prepublish script to build the package before publishing.
- Exported the new `roku-callfunc` module in `index.ts`.

## [1.20.0] - 2026-03-28

### Added
- Implemented unsigned right shift operator (>>>) with a polyfill lowering to `hs_unsigned_right_shift`, including diagnostic warning HS-1119 for non-native usage guidance and updated ESLint mappings.
- Added CLI options `buildFlags` and `transpileOptions` for configuration overrides, with parsing logic and tests to ensure proper merging with existing settings.

### Changed
- Refactored console timing functions by removing deprecated timer logic, adopting a more efficient performance tracking system using roDateTime, and updating related methods (`console.time`, `console.timeEnd`, `console.timeLog`) with lazy initialization.

## [1.19.2] - 2026-03-25

### Changed
- Enhanced logical expression handling to exclude '??' from parent chain metadata.
- Improved nullish coalescing and conditional expression logic for unique variable naming based on closure function parameters.

### Added
- Comprehensive test cases for @state fields with nullish coalescing and ternary operations in closures.

### Fixed
- Added handling for closure function stack in nullish coalescing expressions by including '__hsScope' and 'arguments' in unique variable names when applicable.
- Introduced test suite for IIFE identifier mismatch in closures, covering nullish coalescing and ternary operations.

## [1.19.1] - 2026-03-25

### Changed
- Updated package version to 1.19.1 for release.

## [1.19.0] - 2026-03-25

### Added
- Added support for ES Symbol in Roku with a new diagnostic for the `Symbol` function (HS-1117).
- Implemented transpilation of `Symbol` calls to `hs_symbol` in BrightScript.
- Added tests for diagnostic emission and transpilation behavior of `Symbol`.
- Updated ESLint rule mappings to include the new symbol support diagnostic.

## [0.19.0] - 2026-03-25

### Added
- Added support for ES Symbol in Roku with a new diagnostic for the `Symbol` function (HS-1117).
- Implemented transpilation of `Symbol` calls to `hs_symbol` in BrightScript.
- Added tests to verify diagnostic emission and correct transpilation for `Symbol` usage.
- Updated ESLint rule mappings to include the new symbol support diagnostic.

## [1.18.0] - 2026-03-24

### Added
- Introduced new test cases for mapping IHsIdentifiable binary comparison rule to HS-1054 and HS-1058.
- Enhanced ESLint rule mappings with additional HS codes for mixed conditional and binary comparison rules.
- Added support for compound assignment operators in nullish coalescing expressions.
- Implemented `startsWith` and `endsWith` string utility functions for better string handling.
- Introduced diagnostics for native function closure and variadic invocation warnings.
- Added comprehensive class tests covering various scenarios like getters/setters, static members, and generics.
- Created `@tantawowa/hosanna-supported-apis` package with API allowlists and ESLint rule mappings.
- Configured Vitest for testing with inline dependencies.
- Enhanced constructor handling in class transpilation for super calls and field initializers.
- Added new ESLint mappings for closure capture diagnostics and native function invocation issues.

### Changed
- Updated handling of mixed flags with runtime values to throw an error (HS-1011) instead of a warning.
- Bumped `@tantawowa/hosanna-supported-apis` dependency to version 1.5.0 with multiple intermediate updates.
- Improved handling of native array methods to prevent incorrect diagnostics.
- Updated IIFE documentation to clarify support and recommend hoisting for performance.
- Refined IIFE diagnostic messages for better clarity and performance guidance.
- Modified workspace configuration to include correct paths for `hosanna-supported-apis` package integration.

### Fixed
- Prevented incorrect transpilation of equality comparisons in ternary expressions.
- Adjusted IIFE diagnostic handling to avoid unnecessary warnings.
- Updated diagnostic messages for mixed flags with runtime values for improved clarity.
- Fixed dependency references for `@tantawowa/hosanna-supported-apis` to use local file paths for development.

## [1.17.0] - 2026-03-09

### Added
- Added a performance warning for computed property keys in object literals, advising the use of literal keys for better performance on Roku. Includes updated transpiler logic and comprehensive test coverage for various scenarios.

### Changed
- Removed unused `transpileAndExpectBrsErrors` import from object test file to improve code clarity.

## [1.16.0] - 2026-03-05

### Added
- Enhanced handling of risky identifiers in conditional expressions with the new `getRiskyTestIdentifiers` function for safer ternary evaluations.
- Implemented file-level exclusion for platform diagnostics using the `// hs:exclude-from-platform roku` directive to skip reporting diagnostics for specified files.
- Added new diagnostic codes and messages for ternary and nullish coalescing slow paths, and SGNode equality checks, integrated into the transpiler.

### Changed
- Updated the `handleConditionalExpression` function to incorporate risky identifier checks for improved safety in ternary evaluations.
- Modified the `addDiagnostic` method in `HsFile` and the `parse` method in `BabelProgram` to support diagnostic exclusion based on file directives.

## [1.15.0] - 2026-03-03

### Added
- Introduced `VagueStructGetterAccess` diagnostic to warn about ViewStruct getter access relying on state.
- Enhanced transpiler to emit diagnostics for vague field access in struct getters.
- Added support and tests for correct transpilation and diagnostic emission for ViewStruct getter access.

### Fixed
- Improved null safety checks for element access expressions in `getNullSafeTrueValueChunks` and `shouldRenderAsEqualsTrue`.
- Added tests to ensure Record and array element accesses are properly wrapped in conditional statements for safer boolean context handling.

## [1.14.0] - 2026-03-02

### Added
- Introduced `hs_native_log` function for standardized logging of dynamic values.
- Added test for resolving default imports from combined imports in `TSProgram`.
- Enhanced `ModuleManager` to support default exports and improve class name resolution in imports.
- Added `BUILD_DATE` export in `build-flags.js` and updated CLI to display formatted build date.
- Created `DiagnosticSeverity` enum and refactored diagnostic handling for extended severity levels.
- Added banner to `install-local-hsc.js` script for better user guidance during local installation.
- Updated default diagnostic exclusion paths to include 'hosanna-bridge-targets'.

### Changed
- Enhanced console output formatting in `CallExpressionExpressionHandler` for clearer log structure.
- Refactored diagnostic filtering logic for improved exclusion handling based on user-defined paths.
- Updated `handleClassDeclaration` diagnostics to include `ExportDefaultDeclaration` for accurate error reporting.
- Modified `getHsModuleItemForStaticClassAccess` to handle both named and default exports.
- Improved `NativeCodeExpressionHandler` to streamline log statement formatting.

### Fixed
- Refined export declaration handling in `ModuleManager` for clearer logic and relevant processing.
- Ensured `hs_native_log` outputs quoted strings for BrightScript compatibility and improved method call handling in `NativeCodeExpressionHandler`.

## [1.13.0] - 2026-02-27

### Added
- Enhanced null safety for Math functions to handle invalid inputs gracefully.
- Implemented `unshift` method for arrays with support for variadic arguments and spread elements, including a polyfill.
- Added new diagnostic codes and messages for unsupported Math functions, string instance methods, and array instance methods.
- Introduced diagnostic suppression for conditional compilation and logging based on log level.
- Enhanced type checking for member expressions to handle unions of keyed object types.
- Added support for detecting numeric literals cast as `roLongInteger` and handling NaN-returning functions in fallback expressions.
- Implemented new diagnostic warnings for string and number methods called on incorrect types.
- Added diagnostic exclusion paths with default exclusion for 'hosanna-ui' directories and user configuration support.

### Changed
- Updated diagnostic messages for unsupported array instance methods to reflect errors instead of warnings.
- Enhanced transpiler handling for array methods and diagnostics for unsupported operations.

### Fixed
- Fixed linting issues.

## [1.12.0] - 2026-02-26

### Added
- **Transpiler**: Added support for `Boolean(value)` by transpiling to `hs_truthy(value)` for JS-compatible truthiness.
- **Diagnostics**: Introduced ESLint rule `no-unsafe-number-parsing` to warn against dangerous number parsing practices, with suppression support.
- **Diagnostics**: Added warnings for NaN-returning functions (`parseInt`, `parseFloat`, `toFixed`) on Roku, with tests and Babel integration.
- **Diagnostics**: Added warnings for `typeof` and comparison operations on `BrsNode` methods to prevent runtime crashes, with tests.
- **Iteration Utils**: Improved `for-in` transpilation using `hs_object_keys` for safe iteration over non-enumerable objects like `roSGNode`, with new test suites.
- **roLongInteger Handling**: Enhanced Babel transpilation to support `roLongInteger` with `hs_makeLong` wrapping for assignments and operations, including comprehensive tests.

### Changed
- **Transpiler**: Refactored `hs_boolean` to delegate to `hs_truthy`, treating objects/arrays as truthy.
- **Stack Trace**: Updated `hs_getStackFromBacktrace` to use raw paths for improved reliability, with consistent `rootProjectPath` and `sourcePath` in bridge data.

### Fixed
- Cleared `rootProjectPath` in `hs_getBuildData` function to resolve related issues.
- Fixed handling of Sets and Maps for `sgnodes`.

## [1.11.0] - 2026-02-21

### Added
- Enhanced error handling and stack trace printing in console methods with variadic argument support and improved error object handling.
- Implemented Promise to HsPromise remapping in Babel transpilation, including diagnostics for supported and unsupported methods.
- Added support for roLongInteger handling in Babel transpilation with type inference and variable marking.
- Enhanced closure variable handling to support roLongInteger with updated interfaces and parameter marking.

### Changed
- Simplified roLongInteger resolution logic in FunctionManager by removing unnecessary parameters and improving scope resolution accuracy.

### Fixed
- Resolved lint error.

## [1.10.4] - 2026-02-18

### Added
- Enhanced closure variable collection in `FunctionManager` with TypeScript integration.
- Implemented support for collecting closure variable names, including nested closures, using TypeScript's pre-parse data.
- Added a recursive function to walk expression trees and gather variable names for nested closures.
- Introduced a new flag in `ClosureInfoFlag` enum for required scope variables to improve integration with Babel's closure scope management.

### Changed
- Updated tests to validate the new closure variable tracking functionality and ensure accuracy.

## [1.10.3] - 2026-02-11

### Changed
- Adjusted the severity of `JsonStringifySpaceNotSupported` for better handling.

## [1.10.2] - 2026-01-27

### Added
- Implemented automatic conversion of `Date` to `HsDate` using reflection for instantiations and static method calls.
- Added diagnostic messages for `Date` method conversions, emitting warnings for supported methods and errors for unsupported ones.
- Enhanced `JSON.stringify` to match native JavaScript behavior with improved handling of circular references.

### Changed
- Simplified error handling in `isSGNodeType` by removing unnecessary exception variable.
- Updated `hs_JSON_stringify` function for better compatibility with native `JSON.stringify`, including a new helper for circular reference detection.
- Refactored tests for `Date` to `HsDate` remapping to ensure accurate warning and error emissions.
- Enhanced test coverage for `Date` static functions and `JSON.stringify` serialization of various data types.

## [1.10.1] - 2026-01-21

### Added
- Implemented cycle detection and depth limiting in `toString` and `JSON.stringify` to handle circular references and prevent crashes.
- Added internal helper function to track visited objects and manage recursion depth for safe serialization of complex structures.
- Updated tests to ensure proper handling of circular references and deep nesting, aligning with JavaScript behavior for arrays and objects.

## [1.10.0] - 2026-01-19

### Added
- **Closure Handling in MyClass**: Introduced `setAdder` method to dynamically update the `value` property using an adder function, with improved context handling via `this` reference.
- **Debug Logging for Call Expressions**: Added detailed debug logging in `handleCallExpression` and `assignClosureFlags` for function calls and closure flagging, enhancing traceability.
- **Boolean Marshalling Optimizations**: Optimized handling of boolean literals in function calls to avoid unnecessary wrapping, improved default parameter handling with bracket notation, and added support for nullable arguments in class methods.
- **Closure Variable Collection**: Implemented recursive collection of closure variable names in `FunctionManager`, filtering unused variables from scope.
- **String Escaping in BabelUtils**: Enhanced `escapeString` to handle carriage return and newline characters with BrightScript representations.

### Changed
- **Closure Flagging Logic**: Refined `assignClosureFlags` in `CallExpression` to better manage variable assignments and conditional expressions, and prevent flagging module function declarations.
- **Debug Logging Cleanup**: Removed extensive debug logging from `handleCallExpression` and `doPostProcessing` to improve performance.

### Fixed
- **Diagnostic Messages for Closures**: Enhanced error message for `ThisInNonArrowClosure` with suppression guidance and improved case-insensitive suppression logic in `shouldIgnoreDiagnostic`.

## [1.9.3] - 2026-01-16

### Added
- Enhanced handling of `AsyncFunctionPointer` and `roLongInteger` type casts in `BabelProgram`.
- New test case to validate serialization of explicit `AsyncFunctionPointer` casts.

### Changed
- Updated `BabelProgram` to correctly identify and process type casts for `AsyncFunctionPointer` and `roLongInteger`.
- Added logic to set appropriate flags in expression's extra property for improved transpilation.
- Improved identifier handling to ensure explicit casts to `AsyncFunctionPointer` are serialized correctly in object properties.

## [1.9.2] - 2026-01-16

### Added
- Enhanced default parameter invalid checks for `roLongInteger` by appending '&' during transpilation.
- Added tests to ensure correct serialization of inline function types as `AsyncFunctionPointer` and proper handling of optional `AsyncFunctionPointer` properties.

### Changed
- Updated documentation to reflect current behavior of function type recognition.

### Fixed
- Resolved bugs related to function type recognition in tests.

## [1.9.1] - 2026-01-15

### Added
- Enhanced `Array.from` support for array-like objects and collections, including handling for objects with a `length` property and conversion of Sets and Maps to arrays with optional mapping functions.
- Added diagnostics tests for BrightScript reserved words to validate error emissions when used as variable names, function parameters, or function names.

## [1.9.0] - 2026-01-15

### Added
- **Diagnostics**: Added diagnostic `HS-1098` for detecting improper use of `this` in non-arrow function closures, with helper functions and ESLint mappings.
- **Diagnostics**: Improved detection of `this` usage in non-arrow function closures with enhanced `ThisExpression` handling and new test cases.
- **Build-Cache**: Enhanced hash computation for directories by implementing recursive file hashing, with tests for cache invalidation on file changes.

### Changed
- **Diagnostics**: Streamlined `this` usage detection by removing the previous helper function and handling checks directly during traversal.
- **FunctionManager**: Removed unused import of `ThisExpression`.

### Fixed
- Resolved naming issue with `longinteger`.

## [1.8.2] - 2026-01-13

### Added
- New diagnostic code for accessing arrays with non-numeric string literals.
- Enhanced type checking for `RegExpExecArray` and similar types to ensure proper handling.
- Unit tests for array access scenarios, including numeric string literals and edge cases.

### Changed
- Updated `handleMemberExpression` function to emit errors for invalid array accesses.

### Fixed
- Updated unary test to handle undefined results by changing expected result from `false` to `undefined` and ensuring consistency in test assertions.

## [1.8.0] - 2026-01-09

### Fixed
- **transpiler**: Preserve `invalid` for nullable arguments to optional/default boolean parameters to maintain BrightScript semantics.
- **member-expressions**: Preserve optional chaining in `constructor.name` transpilation to prevent runtime errors.
- **conditional-compilation**: Enforce `__FLAGNAME__` convention in `buildFlags` configuration for consistency.

[1.7.1] - 2026-01-07
Added
Support for static getters and setters with collision prevention for static members.
Fixed
Fixed compound assignment operators (+=, -=, *=, /=) on static setters to correctly read the current value via getter before applying the operation.
Fixed ++ and -- operators on static setters to read the current value via getter and handle prefix/postfix behavior correctly (returning new/old value).
Enhanced case-insensitive class collision detection with optional location parameter for more accurate diagnostics and improved error reporting.
Replaced IIFE with helper functions for static setter postfix in update expressions.

## [1.7.0-next] - 2026-01-03

### Changed
- Bumped version to 1.7.0-next for next development cycle

## [1.7.0] - 2026-01-03

### Added
- **uint8array**: Added `Uint8Array` polyfill mapping to `roByteArray` with support for `hs_create_uint8array()` runtime function.
- **reflection**: Added runtime class lookup by name and file path with `hs_getClassByName()` and enhanced `hs_getModuleByName()` methods.
- **config**: Added `forceRebuild` option to configuration to bypass build cache when needed.
- **array**: Added `array.length` assignment support and `Array` constructor polyfill with sparse array support.
- **regex**: Added `RegExp` properties and `toString()` method support, with improved pattern escaping.
- **binary-expressions**: Added SGNode comparison support using `hs_equal()` for proper SceneGraph node equality checks.
- **async**: Added async function pointer restore implementation to properly handle function pointers in async contexts.
- **cli**: Added `ignoreVersionMismatch` option to bypass version check during transpilation.
- **diagnostics**: Added diagnostics for object methods in specific contexts and unsupported `JSON.stringify()` parameters on Roku.

### Changed
- **reflection**: Removed path alias support from reflection data to simplify runtime class lookup.
- **core**: Optimized `hs_equals()` function for improved performance in equality comparisons.
- **iteration-utils**: Improved indentation handling for loop bodies, especially for one-line while loops.
- **eslint**: Updated ESLint to HS mapping by removing outdated rules and replacing with new mappings.
- **program**: Streamlined version check and error handling in Program class.
- **hs_bridge_core**: Removed debug logging from async function pointer resolution.

### Fixed
- **hs_bridge_core**: Fixed file path parsing in `hs_getClassByName()` to correctly handle file paths.
- **hs_bridge_core**: Enhanced `hs_getModuleByName()` and `Uint8Array` methods with improved error handling.
- **hs_bridge_core**: Improved enum handling and enhanced `hs_create_uint8array()` implementation.
- **conditional-compilation**: Fixed negation handling to properly process edge cases in conditional compilation.
- **console**: Fixed `transpileError` to handle undefined descriptions and support template literals in arguments.
- **babel**: Fixed switch statement handling by adding grouping for consecutive switch cases.
- **error-handling**: Improved JSON parse error handling in Program class with better error messages.
- **tests**: Normalized config before hash computation and added type assertions for improved test reliability.

## [1.6.0-next] - 2025-11-25

### Changed
- Bumped version to 1.6.0-next for next development cycle

## [1.6.0] - 2025-11-25

### Added
- **regex**: Implemented global flag support in `exec()` method to iterate through all matches in a string, with caching for performance optimization.
- **babel**: Added support for compound assignment operators (`+=`, `-=`, `*=` , `/=`) in optimized conditional expressions.
- **PR preparation**: Introduced a new Cursor command for comprehensive pre-PR validation and updated ESLint rule mappings.

### Changed
- **release process**: Updated documentation in README.md and release-process.md to reflect GitHub Actions workflow for releases, revised `release.yml` for `-next` versioning, and removed deprecated `release.js` script.
- **cursor**: Reordered PR preparation steps to prioritize linting and removed automatic lint fixing for developer review.

### Fixed
- **regex**: Fixed infinite loop in `exec()` with global flag by caching `MatchAll()` results, and ensured `hs_string_match()` compatibility with array return type from `exec()`.
- **object spread**: Corrected object spread operator property override order to process properties in source code order using `hs_ordered_spread_object()`, ensuring later spreads override earlier properties.
- **typescript**: Fixed closure call flagging to only apply when the callee requires wrapping.
- **core**: Corrected method invocation syntax in `hs_safe_set` by changing `doesExist[key]` to `doesExist(key)` for proper field map existence checks.

## [1.5.0] - 2025-11-25

### Fixed
- Fixed an issue in TypeScript where direct function invocations were incorrectly flagged as closure calls. Now, the `IsTranspiledAsFunctionCall` flag is only assigned when the callee requires closure wrapping.

## [1.3.0] - 2025-11-21

### Changed
- Updated package version from 1.0.1-dev to 1.1.0-next.
- Added ARM64 target to packaging scripts and publish artifacts.

### Fixed
- Corrected syntax in `hs_safe_set` function by changing `doesExist[key]` to `doesExist(key)` for proper method invocation when checking field map existence.

## [1.2.0] - 2025-10-20

### Added
- Added `hs_ordered_spread_object()` runtime function to handle correct property merge order in object spreads.
- Added test case 'allows later spreads to override earlier properties in headers-like scenario'.

### Fixed
- Fixed object spread operator property override order to match JavaScript semantics, ensuring later spreads override earlier properties.
- Updated `SpreadUtils.ts` to process object properties in source code order instead of grouping spreads vs base properties.

## [1.1.0] - 2025-10-13

### Added
- New PR preparation command for comprehensive pre-PR validation
- Updated ESLint rule mappings with new rules and corrections
- Version sync script to manage development versioning

### Changed
- Reordered PR preparation steps to prioritize linting in validation sequence
- Removed automatic lint fixing to allow developers to review changes manually

## [1.0.0] - 2025-10-11

### Added
- **TypeScript to BrightScript Transpiler**: Core transpilation engine that converts TypeScript to BrightScript for Roku development
- **Babel Integration**: Full integration with Babel AST for code transformation and analysis
- **TypeScript AST Analysis**: Comprehensive TypeScript AST parsing with symbol collection and metadata attachment
- **Closure Support**: Emulation of JavaScript closures using closure objects with captured environment
- **Function Pointers**: Support for function pointers passed across boundaries with variadic argument support
- **Runtime Library**: Core runtime library (`hs_bridge_core.brs`) with polyfills and utilities
- **CLI Tool**: Command-line interface (`hsc`) for transpilation with configurable options
- **Diagnostics System**: Comprehensive diagnostic system for unsupported patterns and performance considerations
- **Module System**: Full module import/export support with proper resolution
- **Class Support**: Complete class transpilation with instance methods, static methods, and inheritance
- **Control Flow**: Support for if-else chains, switch statements, loops, and try-catch blocks
- **Array Methods**: Implementation of array methods including `findLast`, `findLastIndex`, `keys`, and `values`
- **Map/Set Support**: Extended support for Map and Set operations
- **Enum Support**: Enhanced enum handling with diagnostics for missing members and computed access
- **Conditional Compilation**: Support for conditional compilation using build flags in `hsconfig.json`
- **ESLint Integration**: ESLint-style diagnostic suppression and rule mappings
- **Test Framework**: Comprehensive test utilities and test execution framework
- **Source Maps**: Source map generation for debugging support
- **Build Configuration**: Configurable build timeout and file exclusion functionality

### Changed
- **Release Workflow**: Streamlined version handling and release process
- **Dependency Management**: Optimized dependency configuration for compatibility
- **Logging**: Implemented configurable logging levels for better output clarity
- **Error Handling**: Enhanced error messages with detailed diagnostics and context

### Fixed
- **Numeric Parsing**: Enhanced `hs_parseInt` and `hs_parseFloat` to support hexadecimal, octal, binary formats, and scientific notation
- **Error Message Handling**: Improved error logging and diagnostics output
- **CLI Validation**: Added validation for project file existence
