# Compare HSC compilers

Use Node 24 from `package.json`. Install with `npm ci` in each clean checkout. Its `prepare` script builds the CLI. Run `npm run build` if `dist` is missing or stale. Run these commands from the checkout containing this harness. Choose new report directories outside Git. Reports contain local paths, compiler messages and per-file hashes.

```sh
TZ=UTC NODE_OPTIONS=--max-old-space-size=16000 npx --no-install vitest --run \
  src/tests/sanity/{cli-diagnostics,differential,differential-coverage}.test.ts \
  --minWorkers=1 --maxWorkers=2
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --jobs 4 --report ../comparison
```

The default `local` suite has 7,712 cases. The smaller `legacy`, `focused`, `generated`, `edits` and `regressions` selections cover the original corpus, supplemental focused inputs, generated expressions, supplemental edit sequences and reduced regression examples, respectively.

## Resume or review a recording

By default every selected case runs fresh. Keep that default for both release comparisons. Repeat `--case` to select a mixed sample. For example, after interrupting the first command, use the second to finish the sample and the third to review current permanent expectations.

```sh
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --case parser-init-alone --case recovery-edit-annotation-direct-bundle --report ../first
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --case parser-init-alone --case recovery-edit-annotation-direct-bundle --resume ../first --report ../resumed
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --case parser-init-alone --case recovery-edit-annotation-direct-bundle --recheck ../resumed --report ../review
```

Always specify the original compiler options, suite and selection, including `--golden` for a candidate-only recording. Use a new report directory and retain the original, including any single-case output trees. Each report records its inputs in `manifest.json`. Checksums bind the complete case JSON to that particular run. The summary is sealed last. Older reports without this information cannot be reused.

- `--resume` reads verified whole cases and runs every unfinished case from its initial build. It never transfers an output directory or compiler cache. All warm edits, clean controls and compiler sides for a case stay together.
- `--recheck` requires a complete report. It checks the recorded candidate fingerprint against the current `reference.json` and `approved.json` without launching a compiler or runtime. It accepts local edits to just those decisions. It keeps raw differences and runtime failures from every side, even when the candidate matches an approved result. Resume the original comparison if more builds are needed.
- Changed compiler revisions or builds, installed dependencies, harness code, fixtures, settings, seeds or execution environment invalidate the recording. Keep the builds and installations unchanged while running. Corrupt checksums, missing completed results or changed inputs require a fresh run. A failed verification exits 2.

In `summary.json`, `work.fresh` counts the cases, CLI processes (`builds`) and runtime processes (`engines`) executed by this command. `work.recorded` counts those read from the source report. The top-level `builds` counts both. Check `rawChanged`, `goldenChanged` and `runtimeFailures` separately. Each can cause exit 1.

## Include upstream tests

The optional fetch command requires `curl` and `tar`. It downloads public source archives at the exact revisions in [the manifest](upstream.json), extracts only the selected files and license notices, and verifies SHA-256 hashes before use. You can also supply existing source trees named `TypeScript`, `babel`, `swc` and `test262` under the same directory. Keep their original line endings. No upstream package installation or test runner is needed.

```sh
node scripts/differential/fetch-upstream.mjs ../fixtures
node scripts/differential/run.mjs --suite full --upstream ../fixtures \
  --reference ../reference --candidate ../candidate --report ../full --jobs 4
```

Use `--suite upstream` for just the 430 external cases. The adapters use 414 files as inputs to HSC under the same TypeScript project settings as the local tests. They do not reproduce the original suites' compiler flags, harnesses or platform environments.

| Source | Cases | What HSC checks |
| --- | ---: | --- |
| [TypeScript](https://github.com/microsoft/TypeScript/tree/c63de15a992d37f0d6cec03ac7631872838602cb/tests/cases/conformance) | 160 | 96 parse failures and 64 declaration inputs |
| [Babel](https://github.com/babel/babel/tree/37d5595fca9f188f0534458180611f2e776acd31/packages/babel-parser/test/fixtures/typescript) | 120 | 56 parse failures and 64 declaration inputs |
| [SWC](https://github.com/swc-project/swc/tree/65fc676f591025c3cdd388a7fb2f152235473344/crates/swc_ecma_transforms_compat/tests) | 30 | 24 private-member fixtures and 6 field or spread probes |
| [Test262](https://github.com/tc39/test262/tree/3bdf15a6e251c469fea90cc613486b84272785a7/test/language) | 120 | 96 parse failures and 24 scalar `assert.sameValue` expressions from 8 files |

The parser rejects changed source bytes, unexpected AST shapes and missing files. Parse-negative inputs never run. The Test262 adapter reads literal expected values and wraps selected expressions in a probe. Only the emitted BrightScript runs in the engine.

## Interpreting a run

Exit 0 means all comparisons and runtime checks passed. Exit 1 means a difference, broken invariant or runtime failure. Exit 2 means an incomplete run. A matching compiler rejection counts toward the rejection totals and can pass the comparison. A shared runtime failure still fails the run. Review both `changed` and `runtimeFailures` in `summary.json`.

Each case uses fresh CLI processes with `HSC_EMITTER=js` and `TZ=UTC`. A worker stages each compiler's built files and manifest at the same temporary path, linking its own dependencies. It uses the same input directory on both sides. The report records Git revisions, built-file digests, build dates, Node version, seeds and totals. The harness checks that the builds stay unchanged.

- Compare process status, ordered diagnostic records including codes, messages, severity, filenames and ranges, printer writes, diagnostic bytes received on stdout, and stderr. A short stream fails the comparison. Timings and version banners on stdout are excluded.
- Compare every relative output path and file digest, including BrightScript, XML, maps and copied assets. Record the digest of the build-specific `.hosanna-build-cache` at the output root and in `components/` separately. A failed synthetic build must leave no generated files.
- Compare each successful build's `brs-engine` trace and verify the expected answer and normal termination. Declaration-only and excluded modules exercise initialization or absence of emitted code. The harness supplies deterministic date and promise helpers. The local tests use HSC's existing return conventions for single-argument array push and `Number.EPSILON`. Generated arithmetic has an independent result calculated while constructing each expression.
- Run 16 original build, failure and repair sequences with clean controls. Another 240 sequences add a successful edit before the failure and a matching clean edit. Verify that the warm edit actually reused unchanged modules. All clean controls start without output or compiler caches. Use `--cleanup-reference DIR` to add a third build for the recovery sequences.

Suppression and severity tests explicitly vary synthetic settings on both sides. The harness uses an empty persistent diagnostic configuration and creates its own projects. Application mutations require separate disposable copies of consumer inputs.

## Permanent expectations

[The reference](reference.json) pins each input and all of its ordered step results at `d246e9c51421c083bec9c941a11cc5202157f143`, the last main revision before the typed frontend. [Reviewed decisions](approved.json) record individual replacement digests, revisions and reasons. The paired run always shows the raw differences, including approved changes. No command updates expectations.

```sh
node scripts/differential/run.mjs --golden --candidate ../candidate \
  --suite full --upstream ../fixtures --report ../against-goldens --jobs 4
```

For portable fingerprints only, the harness substitutes fixed tokens for the absolute installation paths of three runtime files, the temporary module path in TS2613 and two known Babel stack locations. Live comparisons preserve original bytes and diagnostic order. Runtime checks run independently of the fingerprints. An approved digest cannot excuse a runtime failure.

## Reproduce and reduce a difference

```sh
node scripts/differential/run.mjs --list --group suppression
node scripts/differential/run.mjs --show --case suppression-next-method-bounded
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --case suppression-next-method-bounded --report ../reproduction
node scripts/differential/reduce.mjs --suite full --upstream ../fixtures \
  --reference ../reference --candidate ../candidate --input ../full --output ../reduced --jobs 2
node scripts/differential/reductions.mjs ../candidate
```

A single-case run keeps output trees by side and step. Use the original paired report and the same two unchanged builds for reduction. Add `--case ID` to reduce one changed input. The reducer tests file, line, token and Unicode code point deletions. It uses parser and type checks to speed up familiar failures, then replays the reduced inputs through both CLIs. It preserves the mismatch categories, exit codes and ordered diagnostic file, code and severity signatures at the differing step. Source positions can move as text is deleted. The result is a reproducer, with no guarantee of a global minimum.

The separate `reductions.mjs` check covers 18 malformed inputs and three BOM cases. It verifies exact diagnostics and printer order or the emitted code, XML, mapped positions and runtime. Keep unexplained changes visible until they are fixed or specifically approved.

## Local coverage

| Category | Distinct cases |
| --- | ---: |
| Severity, diagnostic codes, messages and ordering | 576 |
| Unsafe `any`, narrowing and unions | 444 |
| Restricted constructs | 224 |
| Malformed syntax and recovery | 210 |
| Closures, scopes and shadowing | 448 |
| Async, exceptions and control flow | 224 |
| Module resolution, imports and exports | 240 |
| Maps, comments, Unicode and BOM | 432 |
| Diagnostic suppression | 192 |
| Incremental error and repair sequences | 256 |
| Executable expression controls | 96 |
| Additional binding and interface regressions | 18 |
| Seeded inputs including 2,048 valid and 2,048 invalid generated expressions | 4,352 |
