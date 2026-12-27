# Testing the compiler

Start with the smallest TypeScript input that reproduces the problem.
Use the Node.js version in [`.nvmrc`](../../.nvmrc) and run `npm ci` from
the compiler root. This builds the CLI. Rebuild with `npm run build` after
editing compiler or runtime sources so tests that launch the CLI use your changes.

## Choose a test

| If you are investigating | Start here |
| --- | --- |
| A wrong result on Roku | [Integer boundaries](../../src/tests/operators/bitwise-int32.test.ts) compare the result of executing BrightScript with values computed in JavaScript. [Unsigned shifts](../../src/tests/operators/unsigned-right-shift.test.ts) also check warning suppression. |
| A variable captured by the wrong function | [Typed IR](../../src/tests/sanity/typed-ir.test.ts) checks which declaration each reference or write belongs to. |
| A diagnostic on the wrong part of a line | [TypeScript diagnostics](../../src/tests/diagnostics/typescript-validation-diagnostics.test.ts) check exact ranges, including malformed input and different line endings. |
| A misleading stack trace | [BrightScript writer](../../src/tests/sanity/brightscript-writer.test.ts) compares the emitted text and mappings with the `source-map` library. |
| Stale output after an edit | [Module cache outputs](../../src/tests/sanity/module-cache-outputs.test.ts) compare incremental builds with forced rebuilds, including bundles outside `outDir`. |
| A problem that only appears in the built CLI | [CLI comparisons](../../src/tests/sanity/differential.test.ts) check diagnostics, emitted files and execution together. |

For example, run the operator tests with the local Vitest installation.

```sh
TZ=UTC NODE_OPTIONS=--max-old-space-size=16000 npx --no-install vitest --run \
  src/tests/operators/unsigned-right-shift.test.ts \
  --minWorkers=1 --maxWorkers=2 --silent --reporter=verbose
```

Check that the intended examples ran. Use [focused tests](../../AGENTS.md#focused-tests)
to select a single example, or `npm run test:plan` to suggest tests for
your changes. The [sanity suite](../../vitest.sanity.config.mjs) runs a
subset selected by file and test name. Its results overlap with the full suite.

## Follow a runtime test through the runner

Use the [CI timelines](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-test-speed)
to compare elapsed workflow time with the time spent running tests. To
investigate a slow or order-dependent scenario, follow these boundaries.

1. [Test utilities](../../src/test-utils/test-utils.ts) build virtual
   inputs and supply the bridge. `getBridgeFiles` caches the core text.
   Inspect each scenario's file objects for accidental mutations.
2. [ProgramBuilder](../../src/ProgramBuilder.ts) runs test files through
   the compiler. The [in-memory host](../../src/typescript/im-memory-compiler-host.ts)
   can pass the previous TypeScript program to the next compatible build.
   It parses virtual files again, including declarations supplied by the test.
3. [The BrightScript runner](../../src/test-utils/brs-runner.ts) loads the
   [pinned engine](../../brs-engine.md) on demand. Inspect the scenario's
   payload, callback output and exit reason. Check the generated source
   together with the original location when the engine reports an error.
4. [Virtual program tests](../../src/tests/sanity/virtual-program.test.ts)
   repeat file names with different contents, options and imports. Run the
   whole file when changing reuse. A stale declaration may only surface in
   the second compilation.

For a change to disk output, add a [project test](../../src/tests/sanity/module-cache-outputs.test.ts)
or a [CLI case](../../scripts/differential/README.md). Virtual builds cannot
establish what a second CLI process will read from disk.

## Read the CI results

The [regression workflow](../../.github/workflows/regression.yml) splits
Vitest across three jobs. To check a run, open **Compiler regression**
in GitHub Actions and read the **Run regression tests** summary in each
shard. Count each shard once. The final **Full regression** job checks
their status without running the suite again.

These were the results for the December 26, 2026 run of all three batches.

| Batch | Tests passed | Tests skipped | Tests failed | Vitest duration |
| --- | ---: | ---: | ---: | ---: |
| `test:batch1` | 1,212 | 29 | 0 | 28.55 s |
| `test:batch2` | 1,324 | 11 | 0 | 31.05 s |
| `test:batch3` | 1,196 | 13 | 0 | 156.46 s |
| **Total** | **3,732** | **53** | **0** | |

The workflow ran from 17:45:42 to 17:50:44 UTC, **5 minutes 2 seconds**
including setup and the final check. Each shard allowed up to eight
workers. Jobs overlapped and started at different times. For another run,
measure from workflow start to completion and read Vitest's duration from
each log separately. The [sanity configuration](../../vitest.sanity.config.mjs)
selects an overlapping subset, so exclude it from the total.

The [batch commands](../../package.json) disable code coverage. A skipped
test provides no evidence about the behavior it describes. Tests that use
[`brs-engine`](../../brs-engine.md) exercise generated BrightScript on the
development host. Confirm device-specific behavior on Roku hardware.

## Check the comparison results

Use the [comparison guide](../../scripts/differential/README.md) to run a
case against a reference build or a saved expectation. The
[coverage tests](../../src/tests/sanity/differential-coverage.test.ts)
check that local inputs are distinct and have expectations. Counting those
inputs does not execute every case.

The December 26 run used the same compiler source as the CI run above.
The full suite compared 7,712 [local cases](../../scripts/differential/suites.mjs)
and 430 [adapted upstream cases](../../scripts/differential/upstream.json)
with the saved expectations. The local cases include 2,048 valid and 2,048
invalid [generated expressions](../../scripts/differential/generated.mjs).

| Measure | Result |
| --- | ---: |
| Distinct projects | 8,142 |
| Compiler invocations across all steps | 9,646 |
| Successful builds with runtime answer checks | 4,902 |
| Successful builds with initialization checks only | 78 |
| Expected rejections with no generated files | 4,666 |
| Differences from reviewed expectations | 0 |
| Runtime check failures | 0 |

The [comparison runner](../../scripts/differential/build.mjs) also checked
752 incremental results against clean builds within those invocations.
All matched. The separate six-worker comparison took **15 minutes 50 seconds**.
Each of 16 original sequences had two clean controls. Each of 240 extended
sequences had three. The 752 additional warm steps and 752 controls explain
the difference between 8,142 projects and 9,646 invocations.

The [runtime checks](../../scripts/differential/probes.mjs)
verify execution independently of the saved output, so a known output
can still fail if the program returns the wrong answer.

For a failure after an edit, inspect
[`recovery-edit-annotation-direct-bundle`](../../scripts/differential/edits.mjs)
with the [worked example](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-testing#compare-builds-after-an-edit).
Compare the edited, failed and repaired outputs with their clean counterparts.
Check both `changed` and `runtimeFailures` in the report.

When [contributing a fix](../../CONTRIBUTING.md), include the smallest
reproducer and assert the expected result or diagnostic. Keep local
comparison reports out of Git because they contain paths and compiler output.
