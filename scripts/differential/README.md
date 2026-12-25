# Compare two HSC builds

Build both clean compiler checkouts with the same Node version and their locked dependencies. From this checkout, run the controls after building locally, then run the comparison.

```sh
TZ=UTC npx vitest --run src/tests/sanity/{cli-diagnostics,differential}.test.ts
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --cleanup-reference ../cleanup --report ../comparison --jobs 4
```

The optional `--cleanup-reference` selects a third compiler for the recovery sequences. It lets you compare a cleanup fix on the reference branch with the same fix on the candidate. All differences from the original reference still appear.

Use a fresh report directory outside Git. It contains local paths, full diagnostics and per-file hashes. The script refuses to overwrite a prior report. Exit 0 means all comparisons matched, exit 1 means at least one difference, and exit 2 means the run was incomplete. Matching compiler rejections count as failures in each compiler’s outcome totals.

## Reproduce a case

```sh
node scripts/differential/run.mjs --list --group suppression
node scripts/differential/run.mjs --show --case suppression-next-method-bounded
node scripts/differential/run.mjs --reference ../reference --candidate ../candidate \
  --case suppression-next-method-bounded --report ../reproduction
```

The report includes the Git revisions, build dates, built-file fingerprints, Node version, seeds, category totals and differing case IDs. Inspect each case’s snapshots using the same ID. A single-case run also preserves each compiler’s output tree under its side and step name. Preserve the original comparison when reducing a failure. Add a regression for the smallest failing input and confirm any intentional change with the reviewer. There is no expectation update mode.

## Check the reduced cases

```sh
node scripts/differential/reductions.mjs ../candidate
```

Run this separate check against the candidate that implements parser recovery and BOM handling. It checks 18 malformed inputs, a BOM before an unsupported Date declaration and two valid one-line BOM inputs. It verifies exact diagnostic records and printer order, failed-build outputs, or emitted code, XML, mapped positions and runtime results. Older compilers that abort on these inputs will fail this check. It does not suppress or classify differences in the paired run.

## Coverage

| Cases | Inputs |
| ---: | --- |
| 1,152 | Unsafe `any` operations, narrowing, scoped suppression, severity, ordered HSC and TypeScript diagnostics |
| 192 | Parser recovery, unsupported syntax and byte order marks |
| 576 | Async functions, closures and imports |
| 384 | Source locations, bundle formats and Unicode |
| 96 | Executable expressions with independently specified results |
| 256 | Four fixed seeds generating arithmetic, type failures, dynamic operations and warnings |
| 16 | Incremental error and repair sequences, each compared with clean controls |

The suppression and severity fixtures deliberately vary synthetic diagnostic settings on both sides. Other projects use an empty persistent diagnostic config. The harness leaves application checkouts untouched.

Each compiler runs as a fresh Node process with `HSC_EMITTER=js` and `TZ=UTC`. Each worker copies the built files and package manifest, links that checkout’s dependencies, and runs each compiler at the same temporary path. HSC can print its own absolute runtime paths. The project path also stays fixed within each comparison. Clean runs remove the preceding outputs and compiler cache. Recovery sequences keep both through the initial build, failure and repair.

The comparator checks the exit status, ordered diagnostic records including ranges and file names, the diagnostic printer’s writes, the corresponding bytes received over stdout, stderr and every relative output path and SHA-256 digest. It flags lost bytes on either pipe and inventories outputs on failures too. Other stdout, such as the compiler version and build timing, is outside the diagnostic comparison. The compiler’s `.hosanna-build-cache` at the output root or in `components/` contains build-specific metadata. Its digest appears separately. The comparator never sorts diagnostics or rewrites paths, code or maps. Executable fixtures run the emitted scripts and runtime in `brs-engine` and compare the results with each other and the expected return value.
