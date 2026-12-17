# type-check-bench

Standalone Roku sideload channel that benchmarks the `hs_bridge_core.brs`
type-check helpers on real hardware. Files under `native-spikes/` are excluded
from the compiler package.

Compares, per helper:

- **old**: chained `getInterface`, string-valued type map
- **new**: substring type checks, integer-code map
- **alt**: AA integer-map lookup, string comparisons, and a single `getInterface` call

It also runs an old-vs-new **equivalence sweep** across all probe values
(intrinsic literals, `parseJson`-boxed, node-field-boxed) with try/catch, so
the old `hs_isLong` crash bug is demonstrated rather than fatal.

## Run

```sh
./deploy.sh            # uses ROKU_DEV_TARGET / ROKU_DEVPASSWORD from env
```

Results land in `out/console.log` as CSV marker lines:

| marker | meaning |
|---|---|
| `TYPE,<probe>,<type>` | actual runtime type of each probe value (verifies boxing flavor) |
| `BASELINE,<us>` | empty-function dispatch cost (µs/op); subtract for net cost |
| `RESULT,<group>,<variant>,<probe>,<us>` | raw µs/op, best of 3 × 50 000 iters |
| `EQUIV,<group>,<probe>,<old>,<new>,<status>` | `OK` / `DIFF` (semantic change) / `OLDCRASH` |
| `BENCH_DONE,EQUIV_DIFFS,<n>,OLD_CRASHES,<n>` | summary |

The only expected `DIFF` is the *intended* semantic fix: `isInteger` now true
for LongInteger (matches JS `Number.isInteger`). Old `isLong` reports
`OLDCRASH` on nearly every input. See [RESULTS.md](RESULTS.md) for the
2026-07-06 run analysis.
