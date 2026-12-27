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
| [Language limits and workarounds](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-language) | [Check dynamic values](#migrating-unsafe-operations-on-any-hs-1163) and [choose equality semantics](#strict-object-equality) |
| [Incremental builds](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-incremental) | [Compare an edit with a clean build](#check-an-edit-against-a-clean-build) |
| [Test coverage](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-testing) and [how the tests stay fast](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-test-speed) | [Select tests and reproduce the results](docs/developing/testing.md) |

## Install the compiler

Install the native compiler and commit the manifest and lockfile together.
Use your project's Roku config for the first clean build.

```sh
npm install --save-dev --save-exact --include=optional @tantawowa/hsc@2.3.0
npm exec -- hsc --version
npm exec -- hsc --project hsconfig.json --clearCache
```

The launcher selects a native executable for macOS or glibc Linux on x64 or
ARM64. All four targets compile for Roku. HSC 2.3.0 ships under the Hosanna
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

### `typeof` on Roku

BrightScript represents both `null` and `undefined` as `invalid`. HSC emits
`"object"` for `typeof null` and `"undefined"` for `typeof void expression`,
evaluating the discarded expression once. It can also use a known null
declaration or a direct conditional to preserve the distinction.

If an operand explicitly permits both values and the result depends on which
one it holds, HSC reports HS-1070 at `typeof`. Carry a separate tag when storing
or passing those values. An untyped dynamic `invalid` still reports
`"undefined"`. Guards such as `typeof value === "string"` work for either value.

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
retargeting a ready PR to `main` starts CI. The self-hosted Mac Studios run
all three batches of `npm test` in parallel regardless of label, including
`ci:full` and `ci:fast`. Merging requires both `build` and `Full regression`
from GitHub Actions. Every batch must pass.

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

In HSC 2.3.0, a TypeScript `this` parameter describes the receiver and takes
no argument slot in BrightScript. An indexed call such as `row[key](value)`
uses `row` as its receiver. Ordinary method calls need no changes.

A borrowed raw BrightScript function can observe a temporary field if the
new receiver has no matching method. The helper can temporarily reuse an
existing `Delete` slot. The helper restores the receiver on return and on
exception. If a function inspects its own fields during a call, keep the
method on its receiver or pass the data the function needs explicitly.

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
