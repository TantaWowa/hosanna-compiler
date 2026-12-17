# BrightScript runtime performance after the 1.61 optimizations

On 17 December 2026, the 40 core benchmarks took **2,421 ms** in total, compared with 5,200 ms on v1.53.0 (-53.4%) and 4,937 ms before this change (-51.0%). Totals are sums of the per-feature median execution times. The suite gives each workload its own iteration count, so these totals do not predict app startup or frame times.

## Four previously flagged workloads

The [first comparison](pre-async-comparison.md) identified four slowdowns. Each row below gives the median of three runs, with the range in parentheses, in milliseconds. The first run measured all 40 features. Two further runs selected equality, arrays and objects. All checksums passed.

| Workload | v1.53.0 | Candidate | Change |
| --- | ---: | ---: | ---: |
| `arrays:dynamic-length` | 72 (72–74) | 40 (40–44) | -44.4% |
| `arrays` | 123 (123–131) | 73 (70–79) | -40.7% |
| `equality:union-mixed` | 53 (50–54) | 43 (41–45) | -18.9% |
| `objects:record-literals` | 92 (91–94) | 28 (27–38) | -69.6% |

The array changes check ordinary arrays before other dynamic receivers and use native append when spreading arrays. Equality handles primitive types before checking object identity. Small case-sensitive records with known keys avoid a temporary array and the key conversion loop.

All four workloads also use remainder operations for indexing, branching or checksums. The runtime now uses native MOD for nonnegative 32-bit integer values and positive 32-bit divisors, including exact doubles in range. This change affects many other workloads too. The table measures entire loops, so the gains include arithmetic savings. Direct count, raw mixed-type comparisons and case-insensitive literals from older releases are unsafe for some inputs.

## All 40 core workloads

The table shows one full run per build in milliseconds. Changes below zero mean faster execution. The candidate crossed the historical slowdown threshold on 0 of 40 features versus v1.53.0 and 0 of 40 versus the pre-change build. Flag a slowdown only when median time per operation increases by more than 25% and elapsed time increases by more than 2 ms.

| Feature | v1.44.0 | v1.53.0 | Before | Candidate | vs v1.53.0 | vs before |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `closures` | 184 | 186 | 155 | 164 | -11.8% | +5.8% |
| `closures:capture-read` | 110 | 114 | 111 | 113 | -0.9% | +1.8% |
| `closures:capture-write` | 143 | 154 | 139 | 83 | -46.1% | -40.3% |
| `closures:factory-escape` | 141 | 147 | 117 | 46 | -68.7% | -60.7% |
| `equality` | 127 | 120 | 156 | 60 | -50.0% | -61.5% |
| `equality:strict-primitive` | 53 | 54 | 58 | 35 | -35.2% | -39.7% |
| `equality:union-nullable` | 66 | 57 | 68 | 33 | -42.1% | -51.5% |
| `equality:union-mixed` | 59 | 53 | 79 | 43 | -18.9% | -45.6% |
| `calls` | 126 | 127 | 156 | 79 | -37.8% | -49.4% |
| `calls:direct-function` | 118 | 121 | 135 | 32 | -73.6% | -76.3% |
| `calls:method-dispatch` | 95 | 100 | 109 | 29 | -71.0% | -73.4% |
| `calls:dynamic-receiver` | 112 | 122 | 142 | 68 | -44.3% | -52.1% |
| `arrays` | 101 | 123 | 160 | 70 | -43.1% | -56.2% |
| `arrays:loops-and-typed-length` | 36 | 38 | 40 | 15 | -60.5% | -62.5% |
| `arrays:spread-and-build` | 114 | 132 | 158 | 59 | -55.3% | -62.7% |
| `arrays:dynamic-length` | 75 | 74 | 124 | 40 | -45.9% | -67.7% |
| `strings` | 116 | 128 | 168 | 103 | -19.5% | -38.7% |
| `strings:concat-and-slice` | 73 | 80 | 79 | 32 | -60.0% | -59.5% |
| `strings:last-index-of` | 83 | 91 | 103 | 81 | -11.0% | -21.4% |
| `strings:spread-and-split` | 140 | 166 | 191 | 142 | -14.5% | -25.7% |
| `objects` | 108 | 112 | 151 | 50 | -55.4% | -66.9% |
| `objects:record-literals` | 91 | 94 | 140 | 28 | -70.2% | -80.0% |
| `objects:spread-merge` | 79 | 85 | 89 | 38 | -55.3% | -57.3% |
| `objects:property-access` | 172 | 186 | 196 | 41 | -78.0% | -79.1% |
| `classes` | 156 | 461 | 194 | 127 | -72.5% | -34.5% |
| `classes:construct-and-fields` | 147 | 398 | 164 | 81 | -79.6% | -50.6% |
| `classes:inheritance-dispatch` | 88 | 223 | 92 | 42 | -81.2% | -54.3% |
| `classes:super-chain` | 86 | 110 | 76 | 27 | -75.5% | -64.5% |
| `operators` | 202 | 185 | 196 | 113 | -38.9% | -42.3% |
| `operators:nullish-coalescing` | 80 | 57 | 60 | 20 | -64.9% | -66.7% |
| `operators:ternary` | 81 | 76 | 83 | 17 | -77.6% | -79.5% |
| `operators:logical` | 123 | 130 | 135 | 106 | -18.5% | -21.5% |
| `numeric` | 153 | 172 | 164 | 138 | -19.8% | -15.9% |
| `numeric:int-and-math` | 149 | 150 | 153 | 123 | -18.0% | -19.6% |
| `numeric:float-and-inc` | 53 | 52 | 59 | 16 | -69.2% | -72.9% |
| `numeric:epoch-arithmetic` | 126 | 126 | 150 | 35 | -72.2% | -76.7% |
| `try-finally` | 143 | 147 | 143 | 35 | -76.2% | -75.5% |
| `try-finally:normal-path` | 70 | 71 | 70 | 15 | -78.9% | -78.6% |
| `try-finally:catch-recovery` | 102 | 106 | 103 | 27 | -74.5% | -73.8% |
| `try-finally:nested` | 70 | 72 | 71 | 15 | -79.2% | -78.9% |
| **Total** | **4351** | **5200** | **4937** | **2421** | **-53.4%** | **-51.0%** |

## Method

- Built the historical tags v1.44.0 and v1.53.0 with their own lockfiles and the same benchmark sources as the pre-change build. The candidate includes the 1.61 runtime and record-emission changes. All builds used Node 24.17.0 and brs-engine 1.8.9 on one Apple M5 Max.
- Ran each build sequentially using `TZ=UTC node dist/benchmarks/cli.js --mode in-depth --group core --warmup 2 --samples 7`. The two shorter repeats added `--feature equality,arrays,objects`. The benchmark discards the warmups and times the generated BrightScript with roTimespan. Compilation is measured separately.
- The historical measurements are local controls. The checked-in CI baselines and benchmark inputs are unchanged. Emulator timings vary with host load. Several v1.53.0 class timings were unusually high compared with both neighboring builds, which increases the apparent overall gain. The four repeated measurements above give a better estimate for the original regressions. In particular, brs-engine uses the BrightScript fallback for object identity. Verify device performance separately.
