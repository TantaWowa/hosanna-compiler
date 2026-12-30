# Hosanna compiler

Hosanna compiles TypeScript to BrightScript for Roku. This repository contains
the [compiler source](LICENSE) and its [runtime helpers](LICENSE-0BSD).
See [licensing for generated applications](LICENSING.md).

Hosanna UI supports Roku as its only application platform. Browser-based
development tools emulate Roku for development and testing.

## Developer guides

The [compiler handbook](https://tantawowa.github.io/hosanna-ui/docs/tools-transpiler)
includes runnable examples and diagrams. The December 26, 2026 regression
workflow passed **3,732 tests in 5 minutes 2 seconds**, with 53 skipped.
A separate comparison checked **8,142 projects** against reviewed expectations.

| In the handbook | In this checkout |
| --- | --- |
| [Architecture](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-internals) and [a two-module lab](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-output) | [Trace the compiler and debug generated code](docs/developing/developer-tips.md) |
| [Reporting a compiler bug](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-testing#report-a-compiler-bug-and-remove-the-workaround) | [Collect reports with `console.transpileError`](#collect-workaround-reports) and remove temporary polyfills |
| [Linter and diagnostics](https://tantawowa.github.io/hosanna-ui/docs/tools-linter-and-diagnostics) | [Read ESLint and compiler output](#compiler-and-lint-diagnostics) |
| [Language limits and workarounds](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-language) | [Check dynamic values](#migrating-unsafe-operations-on-any-hs-1163) and [choose equality semantics](#strict-object-equality) |
| [Incremental builds](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-incremental) | [Compare an edit with a clean build](#check-an-edit-against-a-clean-build) |
| [Test coverage](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-testing) and [how the tests stay fast](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-test-speed) | [Select tests and reproduce the results](docs/developing/testing.md) |

## Install the compiler

Install the native compiler and commit the manifest and lockfile together.
Use your project's Roku config for the first clean build. If you use
[code libraries](#code-libraries-and-callbacks), rebuild them and the host
with the same compiler. HSC 2.4.0 introduced core ABI 2 for method receivers.
HSC 2.4.1 added helpers for optional field comparisons and `value || 0`.
HSC 2.4.2 adds helpers for converting numbers and strings to text.
Use the matching `hs_bridge_core.brs`.

```sh
npm install --save-dev --save-exact --include=optional @tantawowa/hsc@2.4.2
npm exec -- hsc --version
npm exec -- hsc --project hsconfig.json --clearCache
```

The launcher selects a native executable for macOS or glibc Linux on x64 or
ARM64. All four targets compile for Roku. HSC 2.4.2 ships under the Hosanna
Compiler Binary License and requires no key. See the
[installation instructions](distribution/scripts/INSTALL-INSTRUCTIONS.md).

## Build from source

Use the Node.js version in `.nvmrc`. Install dependencies and link the CLI
from this checkout to try the current source locally.

```bash
npm ci        # include devDependencies for the in-process tests
npm link      # prepare builds the compiler and exposes hsc
hsc --version
npm run test:sanity
```

After source changes, run `npm run build`; the linked `hsc` uses the new build.
To use it in a consumer project, run `npm link hosanna-transpiler --no-save`
there, then invoke `hsc` in npm scripts or `npm exec -- hsc --project hsconfig.json`.

Keep the root source package `private: true`. Public distribution uses only the
npm launcher and native `pkg` executables. See [compiler package distribution](RELEASE.md)
and the [native npm release process](release-process.md).

## BrightScript emission

HSC lowers the checked TypeScript tree into a typed intermediate representation.
The emitter resolves names and types, then writes BrightScript and source maps
in the same process. See [debugging the transpiler](docs/developing/developer-tips.md)
for the stages and source location conventions.

### `typeof` and `String` on Roku

BrightScript represents both `null` and `undefined` as `invalid`. HSC emits
`"object"` for `typeof null` and `"undefined"` for `typeof void expression`,
evaluating the discarded expression once. It can also use a known null
declaration or a direct conditional to preserve the distinction.

If an operand explicitly permits both values and the result depends on which
one it holds, HSC reports HS-1070 at `typeof`. Carry a separate tag when storing
or passing those values. An untyped dynamic `invalid` still reports
`"undefined"`. Guards such as `typeof value === "string"` work for either value.

`String(undefined)` returns `"undefined"`. This includes missing properties and
uninitialized variables. `String(null)` returns `"null"`. For a value that can
hold both, see [how to preserve the distinction](docs/transpiler/unsupported-and-limitations.md#string-conversion).

## Incremental builds

Run `hsc` again after editing a project. Unchanged builds use the existing
output. For edits confined to function or method bodies in TypeScript
modules, HSC can reuse declarations, analysis results, BrightScript and
source mappings from unchanged files. This works with explicit return types
and stable inferred `number`, `string`, `boolean` or `void` returns.
HSC reuses a bundle map when every module in the bundle is reusable and the
module order is unchanged. It restores embedded sources from the current
inputs and regenerates maps for changed bundles. If an edit changes temporary
variable or switch numbering, HSC analyzes and emits affected files again.
XML imports and reflection data are generated for each build.

Changes to imports, exported constants, inferred return types, shared
assignments or compiler options can trigger a full pass.

HSC stores build metadata in `outDir/.hosanna-build-cache` and compressed
module data in `node_modules/.cache/hosanna-compiler` under the project
working directory. A missing or damaged module cache falls back to normal
compilation. Virtual builds, partial builds and projects that configure their
own TypeScript incremental settings skip module caching. Use
`hsc --forceRebuild` to skip reuse of compiled data or
`hsc --clearCache` to remove the caches before rebuilding. Both options use
the previous output record for cleanup.

### Failed builds and upgrades

A successful build records the files HSC created, including sibling bundles,
maps, static copies and optional source copies. Before rebuilding, HSC removes
those files only if their paths and contents still match the record. Cleanup
skips tracked files, links and pre-existing files. If Git cannot report which
files are tracked in a checkout, HSC leaves the affected files in place.

An older or damaged cache may have no ownership record. HSC preserves those
existing files, even if a later build writes to the same paths. For the first
build after upgrading, use a fresh checkout with the project's tracked Roku
files and dependencies, or move known generated files aside before building.
Keep any local edits and hand-written files. Package output only after HSC
exits successfully.

### Check an edit against a clean build

From the compiler checkout, build the compiler and run the project once to
populate the cache.

```sh
npm run build
node dist/cli.js --project ../client1/platforms/hsconfig-roku.dev.json
```

Edit a TypeScript file in the project and verify the same configuration.

```sh
npm run verify:incremental -- --project ../client1/platforms/hsconfig-roku.dev.json
```

Verification runs a cached build and a forced rebuild in separate processes.
It times each compiler run, bypasses the unchanged-build shortcut, compares
output paths and bytes (including bundles outside `outDir`), and checks
diagnostics before display filters. A mismatch or a failed build exits with
an error. Both passes write to the configured output paths, leaving the
clean result in place.

To compare two compiler versions, build both checkouts and pass the path
of the reference checkout. Both builds run with `--forceRebuild`. The
reference runs first, leaving the current checkout's outputs in place.
The reported durations cover `Program.run` and exclude CLI startup.

```sh
npm run verify:incremental -- --project ../client1/platforms/hsconfig-roku.dev.json --reference ../compiler-main
```

## Development checks

Run `npm run lint`, `npm run type-check`, `npm run build`, and
`npm run test:sanity` before submitting a change. Use the Node.js version in
`.nvmrc`. Repository contribution instructions are in [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

CI runs on ready pull requests targeting `main`. Drafts, PRs targeting other
branches and pushes to `main` skip the suite. Marking a draft ready or
retargeting a ready PR to `main` starts CI. All three batches of `npm test`
run in parallel regardless of label, including `ci:full` and `ci:fast`.
Merging requires both `build` and `Full regression` from GitHub Actions.
Every batch must pass.

For private, same-repository PRs, the [runner check](.github/workflows/studio-route.yml)
loads the policy from the base commit. The PR author, event sender, latest
branch pusher and rerun requester each need current write access and
organization membership. The only exception to membership is the
`ops316` automation account with GitHub ID `359271984`. Both its login and
ID must match. The check also verifies the current merge commit and both
parents before using the Mac Studios for builds, regressions, benchmarks
and package checks. Forks, other outside collaborators and public copies
use GitHub-hosted runners.

Set the repository variable `STUDIO_CANDIDATE_IDS` to a JSON array of
account IDs including `359271984`, members with hidden affiliations and
members who push to teammates' PRs. This lets those accounts reach the
check. Each account still has to pass the live permission checks.

Runner group access applies to the whole repository. A writer who can
change workflows can request Studio labels directly. Keep the group
private, restrict workflow changes to trusted maintainers and remove
direct runner access before making the repository public. Public member
builds would need a separate private dispatcher.

Studios with the additional `hosanna-linux-ci` label need Colima, the Docker
CLI and Rosetta. Each Linux target runs in a disposable VM without host
mounts. Set `HSC_LINUX_VM_ROOT` to a short, writable scratch directory on
the mounted Studio data volume. macOS builds create a private `pkg` cache
in each job's temporary directory. Both Linux and macOS
targets run the binary smoke test before packaging. Manual release jobs
retain their GitHub-hosted targets and protected publishing environment.

Editing the PR title or description leaves the original jobs running.
GitHub evaluates only the latest run of each required workflow, so lightweight
checks wait for the original build and all regression shards on the same PR
and commit. Missing or unsuccessful results block merging.

Adding labels leaves both required checks alone. On a ready PR to `main`,
adding `bench:in-depth` requests a separate runtime comparison.
Scheduled and manual benchmarks also use the Runtime benchmarks workflow
(`benchmarks.yml`).

The tests load `brs-engine` version `1.8.9`. Keep the exact pin until the
`ParseJson` regression described in [brs-engine.md](brs-engine.md) is resolved
and verified. See [debugging the transpiler](docs/developing/developer-tips.md)
for focused test commands.

## Experimental async/await on Roku

Async/await is experimental and disabled by default. Enable the supported
subset in the relevant Roku `hsconfig`:

```json
{
  "transpileOptions": {
    "enableAsyncAwait": true
  }
}
```

The compiler accepts async module functions, instance methods and arrow callbacks,
including nested calls such as `setContent(JSON.parse(await res.text()))`.
Set the `@hosanna-eslint/no-await-expression` rule option `enableAsyncAwait` to
`true` for the same files.

Every supported `await` yields and resumes through the Hosanna scheduler. Code
between awaits runs synchronously and can block its SceneGraph interpreter.
The implementation supports a limited grammar and runtime contract, with
differences from JavaScript Promise and event-loop behavior.

Read the [async/await reference](docs/async-await-status.md) for supported syntax,
diagnostics, compatibility limits, and performance measurements before enabling
the option.

## Collect workaround reports

If a compiler bug forces you to write a temporary polyfill or rewrite valid
TypeScript, put `console.transpileError` beside the workaround. **The report
doesn't block the build.** You can keep shipping the working code, gather
the reports in one rebuild and find each workaround again after a fix ships.

For example, an older compiler produced `64` for `2 ** 3 ** 2` instead of
`512`. The [handbook example](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-testing#report-a-compiler-bug-and-remove-the-workaround)
shows how to record that bug while computing the exponent separately.
Save this as `src/app/probe.ts` to try it.

```ts
export function probe() {
  console.transpileError(
    "Chained powers return 64 on Roku. Expected 512.",
    "return 2 ** 3 ** 2;",
    "return 2 ^ 3 ^ 2",
    "Calculate the exponent in a separate statement."
  );
  const exponent = 3 ** 2;
  return 2 ** exponent;
}
```

Pass the symptom and original TypeScript as string literals. The faulty
BrightScript and the workaround description are optional. If you don't
have the generated code, pass `undefined` third and describe the workaround
fourth. The compiler reads the strings at build time, so keep runtime
values out of them.

### Gather and file reports

From a Hosanna starter app with generated sources in place, force a rebuild
to include unchanged files. Save the log locally.

```sh
npm exec -- hsc --version
npm exec -- hsc --project platforms/hsconfig-roku.json --forceRebuild > hsc.log 2>&1
```

Search `hsc.log` for ` - transpileError`. The compiler prints the issue tracker
URL, each report and nearby source lines. For single-line fields like these,
this optional command extracts one copy of each report without the context.

```sh
awk 'BEGIN { RS = ""; ORS = "\n\n" } / - transpileError\n/ && !seen[$0]++' hsc.log
```

The report for `probe.ts` reads as follows.

```text
src/app/probe.ts lines 2-7, cols 2-3 - transpileError
Description: Chained powers return 64 on Roku. Expected 512.
Source Code: return 2 ** 3 ** 2;
Transpiled Code: return 2 ^ 3 ^ 2
Workaround: Calculate the exponent in a separate statement.
```

`Transpiled Code` is the **old output you supplied**. The marker emits
no runtime log call. The compiler generates this BrightScript for the
workaround.

```brightscript
exponent = 3 ^ 2#

return 2 ^ exponent
```

Nothing gets submitted automatically. Check each report for private code
and secrets, then paste it and the compiler version into a
[compiler issue](https://github.com/TantaWowa/hosanna-compiler/issues).
If you need to share details privately, [contact us](https://tantawowa.github.io/hosanna-ui/docs/thanks-contact-us).
Keep the marker beside the workaround so a rebuild points back to it.

### Retire the polyfill after upgrading

Use the file and line in the report to find the temporary code. Restore
the original TypeScript and run a regression test on the new compiler.
For `probe`, replace the marker and temporary calculation with
`return 2 ** 3 ** 2;`. The fixed compiler emits `return 2 ^ (3 ^ 2#)`.
Verify that `probe()` returns `512` and the report disappears on rebuild.
Keep the test. For a shared polyfill, migrate and test each caller before
deleting the helper.

## Compiler and lint diagnostics

Run ESLint while editing for fast feedback, then build the Roku project.
The compiler checks types and generated code across the project. A clean
lint run alone can't tell you whether the app builds.

In a Hosanna starter app, run `npm run lint` and `npm run build:roku` for
the full app. For a single edit, lint that file and rebuild the prepared
project directly. In this compiler checkout, `npm run lint` checks the
compiler's own sources.

```sh
npm exec -- eslint src/app/probe.ts
npm exec -- hsc --project platforms/hsconfig-roku.json --forceRebuild
```

### A warning about unsigned arithmetic

Try this as the contents of `src/app/probe.ts`. Both commands exit `0`
with the starter defaults. The following output excerpts show the same
operation under the shared code `HS-1119`.

```ts
export function half(n: number) {
  return n >>> 1;
}
```

```text
ESLint
2:10  warning  HS-1119: Unsigned right shift (`>>>` / `>>>=`) is transpiled to hs_unsigned_right_shift (polyfill). …

hsc
src/app/probe.ts lines 2-2, cols 9-16 - warning HS-1119: UnsignedRightShiftPolyfill: …
Warnings: 1
Build succeeded
```

The compiler emits `return hs_unsigned_right_shift(n, 1)`. Check whether
you want unsigned arithmetic. For example, `half(-1)` returns `2147483647`.
If that's intentional, keep a test for it. If you meant division, use `n / 2`.

### Iterating a SceneGraph node

The compiler warns with `HS-1122` when the value after `in` can be a SceneGraph
node. Roku enumerates the field names returned by `getFields()`. If you need a
specific field, read it directly.

For `posters: Record<string, ISGNPoster>`, `for (const key in posters)` visits
the dictionary keys. Access each poster with `posters[key]`. Iterating
`posters[key]` itself would enumerate that poster's fields and trigger the warning.

### An error for an unsupported string method

Replace the file with this example. Both commands exit `1` with the
starter defaults.

```ts
export function title() {
  return "Pilot".normalize();
}
```

```text
ESLint
2:18  error  HS-1109: String instance method "normalize" is not supported in Hosanna/BrightScript  @hosanna-eslint/no-unsupported-string-methods

hsc
src/app/probe.ts lines 2-2, cols 9-28 - error HS-1109: StringInstanceMethodNotSupported: string instance method "normalize" is not supported on Roku
Errors: 1
```

For this ASCII literal, return `"Pilot"` directly. If your app needs
Unicode normalization, normalize the text before sending it to Roku.

### How developers and agents should act on the output

- **Check both exit codes.** Fix errors first, rerun both tools and test
  the affected behavior. A search for `error` can flag a successful build.
  The `console.transpileError` example above passes ESLint and `hsc` with
  exit code `0`. Collect those reports separately from failures.
- **Match by file, operation and `HS-` code.** Columns can differ as above.
  For automation, run `npm exec -- eslint src/app/probe.ts --format json`.
  Read `filePath` and each message's `ruleId`, `line`, `column`, `message` and
  `severity` (`1` warning, `2` error). For example, the warning above has
  `ruleId` `@hosanna-eslint/no-unsigned-right-shift` and `HS-1119` in its
  message. Keep compiler-only findings too.
- **Review warnings against the app's requirements.** ESLint's
  `--max-warnings 0` makes warnings fail that lint run. In `hsc`,
  `--diagnosticLevel error` hides ordinary warnings. To change the severity
  of a particular diagnostic, use [diagnosticSeverityOverrides](#persistent-hsc-diagnostic-config).
  Prefer a tested fix. If a warning is intentional, use the narrowest
  [supported suppression](https://tantawowa.github.io/hosanna-ui/docs/tools-linter-and-diagnostics#suppression-syntax)
  only after verifying the behavior.

## Persistent `hsc` diagnostic config

`hsc` can load persistent diagnostic-only config from:

- Global default: `~/.hsc/config.json`
- Global override: `HSC_CONFIG=/absolute/path/to/config.json`
- Project-local: `.hsc/config.json`

Project-local config is resolved from the effective compiler/project cwd. Config precedence is:

```text
built-in defaults -> global .hsc -> local .hsc -> hsconfig -> CLI flags
```

Persistent `.hsc/config.json` files support diagnostic settings only:

```json
{
  "diagnosticLevel": "warn",
  "diagnosticSeverityOverrides": {
    "HS-1138": "hint"
  },
  "diagnosticFilters": [
    { "codes": ["HS-1138"], "src": "src/hosanna-ui/lib/debug-overlay/**" }
  ],
  "diagnosticExcludePaths": []
}
```

To demote noisy interface function-property dispatch warnings from the default warning output:

```json
{
  "diagnosticSeverityOverrides": {
    "HS-1138": "hint"
  }
}
```

## Migrating unsafe operations on `any` (HS-1163)

HSC now reports an error at an operation whose operand resolves to `any`.
This includes inferred values and values that pass through generics. You can
still declare, store, return and pass through `any`. A member read, index
(receiver or key), computed property key, call, construction, spread, iteration, destructuring,
arithmetic, bitwise operation or ordered comparison needs a known type.

```ts
interface User { update(): void }

function refresh(user: User) {
  user.update();
}

function receive(response: any) {
  const saved = response;        // Pass-through is allowed.
  saved.update();                // HS-1163 at saved.update
  const user: User = response;   // Typed boundary
  user.update();
  refresh(response);             // Typed parameter
  (response as User).update();   // Explicit assertion

  const other: User = response.user; // HS-1163 at response.user
}
```

An annotation or assertion tells the compiler what to expect. It does not
validate incoming data. For untrusted input, check its shape first. TypeScript
must narrow the operand at the point of use.

```ts
function label(value: any) {
  if (typeof value === 'string') return value.trim();
  return '';
}
```

After a guard ends or a write widens the value, check it again. Optional
chaining alone leaves the type dynamic. Truth tests, equality and `typeof`
remain available for guards.

For a deliberately dynamic call, put `// hs:disable-next-line HS-1163`
immediately above it. To inventory a migration, put the following in a
temporary diagnostic config and run
`HSC_CONFIG=/absolute/path/to/migration.json npm exec -- hsc --project hsconfig.json`.

```json
{
  "diagnosticSeverityOverrides": { "HS-1163": "warn" }
}
```

Removing this override restores the error. Existing runtime checks, dynamic
dispatch and other diagnostics still apply. The matching type-aware ESLint rule
is `@hosanna-eslint/no-unsafe-any-operation`.

## Case-preserving data writes

Set `transpileOptions.preserveObjectKeyCase: true` to preserve the spelling of
camelCase writes to data interfaces and object type literals on Roku. It is off
by default. When enabled, `item.percentWatched = 50` emits
`item["percentWatched"] = 50`; ordinary interface reads remain dotted. This
prevents lowercased keys from breaking JSON output, key enumeration, and
string-based data bindings.

Compound writes capture their receiver and current value before evaluating the
right-hand side. Increment/decrement expressions retain their prefix/postfix
result and use a case-insensitive read before the exact-case write.

In an enabled project, a measured hot path can opt out on a data interface or
an individual property:

```ts
interface RowData {
  percentWatched: number; // preserved while the project flag is enabled
  /** @preserveKeyCase false */
  hotCounter: number;     // dotted writes; stored key can be lowercased
}

/** @preserveKeyCase false */
interface InternalCounters {
  updateCount: number;
}
```

Interface opt-outs apply to inherited interfaces and constrained generic
helpers. Property opt-outs also apply when inherited. Enable the project with
`transpileOptions.preserveObjectKeyCase: true` (or CLI
`--transpileOptions preserveObjectKeyCase:true`). Explicit bracket accesses and
`hs_native_roku` snippets are unchanged by this option or the annotation.

The rule uses static types: known classes, SceneGraph nodes, arrays, strings,
enums, callable types, and `any`/`unknown` are excluded. An interface can hide a
class implementation, so callers should reserve data contracts for data objects.
All-lowercase writes need no conversion. The existing `JsonData`/string-indexed
`Record` rule still emits brackets for reads and writes independently of this
option. Native Roku testing confirmed that dotted reads are case-insensitive and
do not preserve JavaScript semantics when JSON contains wrong-case or
case-colliding keys, while computed reads select the exact key.

This preserves the spelling of new writes; it does not migrate persisted objects
with old lowercased keys or provide case-sensitive semantics for dotted reads.
The hardware benchmark and its limits are recorded in
[`native-spikes/property-access-bench/RESULTS.md`](native-spikes/property-access-bench/RESULTS.md).

## Method receivers on Roku

A TypeScript `this` parameter describes the receiver and takes no argument
slot in BrightScript. An indexed call such as `row[key](value)` uses `row`
as its receiver. Closures pass the receiver directly, so calls preserve its
identity, keys and writes, even if a callback throws. This includes observer
callbacks and objects with fields named `__hsFunc`, `__hsCall` or `Delete`.

A raw BrightScript method already present on its receiver runs normally.
When an extracted method is missing or has been replaced, the runtime binds
the original function. With at least one argument it restores the receiver
before the method body starts. For zero arguments, the compiler identifies
methods it can bind safely, including inline functions in `hs_native_roku`.

Extracting a typed class method with a fixed parameter list captures the
selected function once. A later replacement on the owner does not change
the saved callback. A callback such as an array mapper receives up to its
declared number of arguments. Binding the method with `.bind(target)`
also preserves that receiver across later `.call` and `.apply` calls.
Calling a typed method callback without an explicit receiver retains
the owner. Selecting a
raw function through an untyped record and calling it detached keeps
BrightScript's ordinary global `m` behavior. Use `.call(target)` to specify
a different receiver.

A borrowed zero-argument function from a separately built BrightScript file
can lack this binding information. The runtime throws
`Cannot borrow a zero-argument BrightScript method` before invoking the
function or changing the receiver. Call it on its original owner or give
the raw function an explicit receiver parameter and pass the object directly.

### Code libraries and callbacks

Rebuild the host and its code libraries with matching compiler versions.
Libraries using explicit receivers check for core ABI 2 or newer during
initialization. An older host must upgrade its single `hs_bridge_core.brs`
in every scope that uses such a library. Libraries with registered method
tables also require ABI 2. An older callback that takes a scope or argument
array still works. On a Roku Ultra, the compatibility path added about
3 microseconds per call for those callbacks. An older zero-argument
callback that needs an implicit receiver can hit the same borrowing
restriction. For example, an older library can initialize successfully
and still fail when an `AsyncCommand` registers a zero-argument
`cancellationToken.onCancel` callback. Rebuild the library and host
with the same compiler to use explicit receivers.

The callback ABI keeps the original four scope and argument modes (0–3).
Modes 4–7 pass the receiver first. Mode 8 forwards a raw bound method's
arguments. Mode 9 stores a bound zero-argument method's property name in
the closure scope slot and checks the current function identity before
direct invocation. Higher modes encode the minimum and maximum argument counts as
`9 * (minimum + 1) + maximum` for the runtime's zero-to-eight argument
range. Missing required positions receive `invalid`, and omitted optional
positions keep their defaults. These modes are internal to generated code.

## Strict object equality

Set `transpileOptions.strictObjectEquality: true` (or CLI
`--transpileOptions strictObjectEquality:true`) to compare records, arrays, and
other non-primitive values by reference identity for `===` and `!==`. It is off
by default so existing Hosanna applications keep their current `hs_equal`
structural comparison semantics.

When enabled, strict equality that would otherwise call `hs_equal(...)` emits
`hs_strict_equal(...)` instead. Two distinct records with equal fields (`{ a: 1 }`
and `{ a: 1 }`) and two distinct empty arrays (`[]` and `[]`) compare `false`,
while aliases of the same reference compare `true`. Nested and cyclic structures
are handled in constant time without recursion. On Roku, `hs_strict_equal` uses
`roUtils.IsSameObject` for object references and `isSameNode` for SceneGraph
nodes; runtimes without `roUtils` fall back to a polyfill probe that restores
the compared container.

Explicit value-comparison callers such as `hs_equal(...)` and
`hs_Set(values, "compare")` keep structural value comparison regardless of this
option.

## Roku node libraries

The transpiler can generate Roku XML/BRS wrappers for decorated TypeScript node-library classes. `@node` and `@taskNode` name the generated component, while the `HsSGNode<TTop>` interface defines generated fields and functions.

See [`docs/node-library.md`](docs/node-library.md) for the authoring pattern.

## Observable models and view models

`@observableField` and `@observable([...])` compile on classes that extend
`HsObservable`. Models can publish their own fields and observe other models.
Initialised fields use observable state, and accessor overrides can forward
through `super`.

See [observable decorators](docs/observable-decorators.md) for emitted BrightScript
and supported forms.

## License

The compiler and launcher source in this repository use the
[Mozilla Public License 2.0](LICENSE). For the installed binaries and launcher,
read the `LICENSE` file in your version of `@tantawowa/hsc`.
The BrightScript runtime and Hosanna code included in your generated app
use [0BSD](LICENSE-0BSD). You can ship proprietary apps without publishing
your application code. Dependencies such as Hosanna UI keep their own terms.

Read the [licensing guide](LICENSING.md) for the exact scope and source
distribution requirements, and [Contributing](CONTRIBUTING.md) before
submitting changes.
