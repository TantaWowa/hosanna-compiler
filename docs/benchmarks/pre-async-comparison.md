# Pre-async runtime benchmark comparison

Initial per-feature runtime comparison of transpiled BrightScript on `main` against two historical pre-async snapshots (`v1.44.0` and `v1.53.0`), using the machine-profiled baselines committed in `perf-bench-baselines.json`.

## Measured commits and environment

The revisions below identify historical measurements taken before the public source snapshot.

| Snapshot | Git ref | Commit SHA | Workload coverage | Role |
| --- | --- | --- | --- | --- |
| Pre-async | `v1.44.0` | `e1b136b67fe2ec4e0939524231005cd02073b821` | 10 core workloads (40 features) | Historical baseline before scheduled async/await |
| Pre-npm/pooling/SolidJS | `v1.53.0` | `bb1500fb4e3e019e38dc11218a9cc2b18c82f921` | 10 core workloads (40 features) | Historical baseline before npm binary, parity, closure pooling, and SolidJS work |
| Current default baseline | `main` (default entry) | `85e1c7f7fdb3e4af00b7c0a5245950bdef2f0ee4` | 10 core + 2 opt-in workloads (48 features) | Active regression baseline for routine canary and in-depth runs |

- **Machine profile:** Apple M4 Max (16 cores, 64GB), `darwin/arm64`, fingerprint `e1740e3d94d3428d`
- **BrightScript runtime:** `brs-engine@1.8.9` (identical pinned version on `v1.44.0`, `v1.53.0`, and `main`)
- **Sampling:** `in-depth` mode with 2 warmup runs and 7 measured samples per feature (`TZ=UTC`), using the median BrightScript `roTimespan` duration
- **Regression gate:** default `+25%` tolerance on `us/op` with a `2ms` minimum delta floor

### Historical tag capture method

Both historical baselines were captured from clean detached git checkouts of `v1.44.0` and `v1.53.0` by copying `src/benchmarks/` into each detached checkout, running `npm ci` and `npm run build`, and executing `dist/benchmarks/cli.js --mode in-depth --group core --warmup 2 --samples 7 --update-baseline`. Zero bytes of compiler codegen or release tag history were modified, and neither remote release tag was force-updated because neither tag has a tag-triggered CI workflow.

### CI runner profile note

`perf-bench-baselines.json` currently stores baselines for the local Apple M4 Max fingerprint (`e1740e3d94d3428d`). When a runner with an unseen hardware fingerprint (such as GitHub Actions `ubuntu-latest`) runs the benchmark CLI without `--fail-on-missing-baseline`, `src/benchmarks/baseline.ts` reports `warn_no_baseline` and exits `0`.

## Key findings

Across all 40 core features, aggregate BrightScript execution time is nearly flat: 5501ms on `v1.44.0`, 5670ms on `v1.53.0`, and 5493ms on `main` (-0.1% vs `v1.44.0`, -3.1% vs `v1.53.0`). That aggregate hides real per-feature slowdowns offset by major closure and operator speedups.

### Flagged regressions (> +25% and > +2ms)

| Feature | v1.44.0 | v1.53.0 | main | vs v1.44.0 | vs v1.53.0 | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `arrays:dynamic-length` | 99.0ms (165.00 us/op) | 97.0ms (161.67 us/op) | 141.0ms (235.00 us/op) | **+42.4%** | **+45.4%** | Largest slowdown; regressed after v1.53.0 while typed array loops stayed flat (-4.3%). |
| `equality:union-mixed` | 74.0ms (123.33 us/op) | 64.0ms (106.67 us/op) | 88.0ms (146.67 us/op) | **+18.9%** | **+37.5%** | Regressed after v1.53.0 during strict equality and parity work; primitive equality improved (-4.5% / -7.2%). |
| `arrays` | 132.0ms (220.00 us/op) | 149.0ms (248.33 us/op) | 173.0ms (288.33 us/op) | **+31.1%** | **+16.1%** | Composite canary workload slowed by dynamic length and spread/build overhead. |
| `objects:record-literals` | 115.0ms (191.67 us/op) | 120.0ms (200.00 us/op) | 148.0ms (246.67 us/op) | **+28.7%** | **+23.3%** | Exceeded +25% vs v1.44.0 and sits just below the gate (+23.3%) vs v1.53.0. |

### Smaller slowdowns (+10% to +25%)

These features did not breach the +25% gate on either tag, but slowed down enough to track:

- `objects`: +20.0% vs `v1.44.0` (140.0ms to 168.0ms), +13.5% vs `v1.53.0` (148.0ms to 168.0ms). Driven by `objects:record-literals`; `objects:spread-merge` (-5.8%) and `objects:property-access` (-5.0%) got faster.
- `strings`: +19.6% vs `v1.44.0` (153.0ms to 183.0ms), +12.3% vs `v1.53.0` (163.0ms to 183.0ms). Composite workload slowed across both spans, while `strings:concat-and-slice` got faster (-5.4% / -12.9%).
- `equality`: +6.8% vs `v1.44.0` (162.0ms to 173.0ms), +16.1% vs `v1.53.0` (149.0ms to 173.0ms). Driven by `equality:union-mixed` after `v1.53.0`.
- `strings:spread-and-split`: +15.8% vs `v1.44.0` (177.0ms to 205.0ms), -5.1% vs `v1.53.0` (216.0ms to 205.0ms). Regressed between `v1.44.0` and `v1.53.0`, then recovered slightly on `main`.
- `arrays:spread-and-build`: +12.3% vs `v1.44.0` (155.0ms to 174.0ms), +1.8% vs `v1.53.0` (171.0ms to 174.0ms). Most of the slowdown landed between `v1.44.0` and `v1.53.0`.
- `calls:dynamic-receiver`: +10.6% vs `v1.44.0` (141.0ms to 156.0ms), +5.4% vs `v1.53.0` (148.0ms to 156.0ms). Direct calls and method dispatch stayed flat.

### Notable speedups

- `operators:nullish-coalescing`: -31.6% vs `v1.44.0` (98.0ms to 67.0ms), -9.5% vs `v1.53.0` (74.0ms to 67.0ms). Most of the gain landed between `v1.44.0` and `v1.53.0`.
- `closures`: -30.0% vs `v1.44.0` (260.0ms to 182.0ms), -20.5% vs `v1.53.0` (229.0ms to 182.0ms). Closure pooling after `v1.53.0` drove the drop across every closure sub-case.
- `closures:factory-escape`: -22.3% vs `v1.44.0` (175.0ms to 136.0ms), -24.4% vs `v1.53.0` (180.0ms to 136.0ms). Largest closure sub-case gain after `v1.53.0`.
- `operators:ternary`: -14.7% vs `v1.44.0` (102.0ms to 87.0ms), -7.4% vs `v1.53.0` (94.0ms to 87.0ms). Improved across both spans.

## Full in-depth comparison (40 core features)

Baseline medians captured in `in-depth` mode (2 warmups, 7 samples) on `e1740e3d94d3428d`.

| Feature | Iters | v1.44.0 ms (us/op) | v1.53.0 ms (us/op) | main ms (us/op) | vs v1.44.0 | Status vs v1.44.0 | vs v1.53.0 | Status vs v1.53.0 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| `closures` | 600 | 260.0ms (433.33) | 229.0ms (381.67) | 182.0ms (303.33) | -30.0% | IMPROVED | -20.5% | PASS |
| `closures:capture-read` | 600 | 140.0ms (233.33) | 142.0ms (236.67) | 125.0ms (208.33) | -10.7% | PASS | -12.0% | PASS |
| `closures:capture-write` | 600 | 178.0ms (296.67) | 180.0ms (300.00) | 157.0ms (261.67) | -11.8% | PASS | -12.8% | PASS |
| `closures:factory-escape` | 600 | 175.0ms (291.67) | 180.0ms (300.00) | 136.0ms (226.67) | -22.3% | PASS | -24.4% | PASS |
| `equality` | 600 | 162.0ms (270.00) | 149.0ms (248.33) | 173.0ms (288.33) | +6.8% | PASS | +16.1% | PASS |
| `equality:strict-primitive` | 600 | 67.0ms (111.67) | 69.0ms (115.00) | 64.0ms (106.67) | -4.5% | PASS | -7.2% | PASS |
| `equality:union-nullable` | 600 | 85.0ms (141.67) | 75.0ms (125.00) | 79.0ms (131.67) | -7.1% | PASS | +5.3% | PASS |
| `equality:union-mixed` | 600 | 74.0ms (123.33) | 64.0ms (106.67) | 88.0ms (146.67) | +18.9% | PASS | +37.5% | REGRESSION |
| `calls` | 600 | 158.0ms (263.33) | 162.0ms (270.00) | 170.0ms (283.33) | +7.6% | PASS | +4.9% | PASS |
| `calls:direct-function` | 600 | 147.0ms (245.00) | 157.0ms (261.67) | 150.0ms (250.00) | +2.0% | PASS | -4.5% | PASS |
| `calls:method-dispatch` | 600 | 120.0ms (200.00) | 127.0ms (211.67) | 119.0ms (198.33) | -0.8% | PASS | -6.3% | PASS |
| `calls:dynamic-receiver` | 600 | 141.0ms (235.00) | 148.0ms (246.67) | 156.0ms (260.00) | +10.6% | PASS | +5.4% | PASS |
| `arrays` | 600 | 132.0ms (220.00) | 149.0ms (248.33) | 173.0ms (288.33) | +31.1% | REGRESSION | +16.1% | PASS |
| `arrays:loops-and-typed-length` | 600 | 47.0ms (78.33) | 48.0ms (80.00) | 45.0ms (75.00) | -4.3% | PASS | -6.3% | PASS |
| `arrays:spread-and-build` | 600 | 155.0ms (258.33) | 171.0ms (285.00) | 174.0ms (290.00) | +12.3% | PASS | +1.8% | PASS |
| `arrays:dynamic-length` | 600 | 99.0ms (165.00) | 97.0ms (161.67) | 141.0ms (235.00) | +42.4% | REGRESSION | +45.4% | REGRESSION |
| `strings` | 600 | 153.0ms (255.00) | 163.0ms (271.67) | 183.0ms (305.00) | +19.6% | PASS | +12.3% | PASS |
| `strings:concat-and-slice` | 600 | 93.0ms (155.00) | 101.0ms (168.33) | 88.0ms (146.67) | -5.4% | PASS | -12.9% | PASS |
| `strings:last-index-of` | 600 | 104.0ms (173.33) | 137.0ms (228.33) | 114.0ms (190.00) | +9.6% | PASS | -16.8% | PASS |
| `strings:spread-and-split` | 600 | 177.0ms (295.00) | 216.0ms (360.00) | 205.0ms (341.67) | +15.8% | PASS | -5.1% | PASS |
| `objects` | 600 | 140.0ms (233.33) | 148.0ms (246.67) | 168.0ms (280.00) | +20.0% | PASS | +13.5% | PASS |
| `objects:record-literals` | 600 | 115.0ms (191.67) | 120.0ms (200.00) | 148.0ms (246.67) | +28.7% | REGRESSION | +23.3% | PASS |
| `objects:spread-merge` | 600 | 103.0ms (171.67) | 106.0ms (176.67) | 97.0ms (161.67) | -5.8% | PASS | -8.5% | PASS |
| `objects:property-access` | 600 | 221.0ms (368.33) | 230.0ms (383.33) | 210.0ms (350.00) | -5.0% | PASS | -8.7% | PASS |
| `classes` | 600 | 195.0ms (325.00) | 202.0ms (336.67) | 189.0ms (315.00) | -3.1% | PASS | -6.4% | PASS |
| `classes:construct-and-fields` | 600 | 176.0ms (293.33) | 189.0ms (315.00) | 176.0ms (293.33) | +0.0% | PASS | -6.9% | PASS |
| `classes:inheritance-dispatch` | 600 | 108.0ms (180.00) | 114.0ms (190.00) | 105.0ms (175.00) | -2.8% | PASS | -7.9% | PASS |
| `classes:super-chain` | 600 | 92.0ms (153.33) | 100.0ms (166.67) | 88.0ms (146.67) | -4.3% | PASS | -12.0% | PASS |
| `operators` | 480 | 245.0ms (510.42) | 230.0ms (479.17) | 214.0ms (445.83) | -12.7% | PASS | -7.0% | PASS |
| `operators:nullish-coalescing` | 480 | 98.0ms (204.17) | 74.0ms (154.17) | 67.0ms (139.58) | -31.6% | IMPROVED | -9.5% | PASS |
| `operators:ternary` | 480 | 102.0ms (212.50) | 94.0ms (195.83) | 87.0ms (181.25) | -14.7% | PASS | -7.4% | PASS |
| `operators:logical` | 480 | 152.0ms (316.67) | 160.0ms (333.33) | 148.0ms (308.33) | -2.6% | PASS | -7.5% | PASS |
| `numeric` | 480 | 186.0ms (387.50) | 198.0ms (412.50) | 185.0ms (385.42) | -0.5% | PASS | -6.6% | PASS |
| `numeric:int-and-math` | 480 | 186.0ms (387.50) | 191.0ms (397.92) | 181.0ms (377.08) | -2.7% | PASS | -5.2% | PASS |
| `numeric:float-and-inc` | 480 | 64.0ms (133.33) | 70.0ms (145.83) | 63.0ms (131.25) | -1.6% | PASS | -10.0% | PASS |
| `numeric:epoch-arithmetic` | 480 | 158.0ms (329.17) | 174.0ms (362.50) | 154.0ms (320.83) | -2.5% | PASS | -11.5% | PASS |
| `try-finally` | 720 | 179.0ms (248.61) | 190.0ms (263.89) | 180.0ms (250.00) | +0.6% | PASS | -5.3% | PASS |
| `try-finally:normal-path` | 720 | 89.0ms (123.61) | 91.0ms (126.39) | 88.0ms (122.22) | -1.1% | PASS | -3.3% | PASS |
| `try-finally:catch-recovery` | 720 | 134.0ms (186.11) | 135.0ms (187.50) | 133.0ms (184.72) | -0.7% | PASS | -1.5% | PASS |
| `try-finally:nested` | 720 | 91.0ms (126.39) | 90.0ms (125.00) | 90.0ms (125.00) | -1.1% | PASS | +0.0% | PASS |

## Canary CLI verification (10 primary core workloads)

Live `node dist/benchmarks/cli.js --mode canary` runs on `main` against each committed baseline snapshot (three separate CLI invocations, so 1-2ms run-to-run variance appears between columns):

- **Against default `main` baseline:** `pass` (exit `0`), 10/10 pass, wall time `4.96s`, BRS exec `465.0ms`.
- **Against `v1.44.0` (`--no-auto-in-depth`):** `fail_regression` (exit `2`), 8 pass, 1 improved (`closures`), 1 regressed (`arrays`).
- **Against `v1.53.0` (`--no-auto-in-depth`):** `pass` (exit `0`), 10/10 pass at composite canary level; sub-case regressions (`arrays:dynamic-length`, `equality:union-mixed`) surface in `--mode in-depth`.

| Feature | Canary iters | main canary ms (us/op) | Delta vs main | Delta vs v1.44.0 | Status vs v1.44.0 | Delta vs v1.53.0 | Status vs v1.53.0 |
| --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| `closures` | 150 | 48.0ms (320.00) | +5.5% | -26.1% | IMPROVED | -17.9% | PASS |
| `equality` | 150 | 45.0ms (300.00) | +4.0% | +13.6% | PASS | +20.8% | PASS |
| `calls` | 150 | 42.0ms (280.00) | -1.2% | +13.9% | PASS | +6.2% | PASS |
| `arrays` | 150 | 44.0ms (293.33) | +1.7% | +36.4% | REGRESSION | +15.4% | PASS |
| `strings` | 150 | 47.0ms (313.33) | +2.7% | +22.9% | PASS | +17.8% | PASS |
| `objects` | 150 | 42.0ms (280.00) | +0.0% | +22.9% | PASS | +16.2% | PASS |
| `classes` | 150 | 49.0ms (326.67) | +3.7% | -1.5% | PASS | -5.0% | PASS |
| `operators` | 120 | 55.0ms (458.33) | +2.8% | -11.8% | PASS | -4.3% | PASS |
| `numeric` | 120 | 48.0ms (400.00) | +3.8% | +3.2% | PASS | -3.0% | PASS |
| `try-finally` | 180 | 45.0ms (250.00) | +0.0% | +5.0% | PASS | -5.3% | PASS |

## Main-only opt-in baselines (8 features)

Opt-in workloads (`async-await`, `strict-object-equality`) use compiler features added after `v1.44.0` and are recorded only in the default `main` baseline entry so future PRs can detect regressions in them via `--group opt-in` or `--group all`.

| Feature | Iterations | main median | main us/op |
| --- | ---: | ---: | ---: |
| `async-await` | 160 | 324.0ms | 2025.00 |
| `async-await:fast-return` | 160 | 111.0ms | 693.75 |
| `async-await:sequential-await` | 160 | 217.0ms | 1356.25 |
| `async-await:try-finally` | 160 | 171.0ms | 1068.75 |
| `strict-object-equality` | 600 | 227.0ms | 378.33 |
| `strict-object-equality:object-ref` | 600 | 143.0ms | 238.33 |
| `strict-object-equality:array-ref` | 600 | 63.0ms | 105.00 |
| `strict-object-equality:union-mixed` | 600 | 90.0ms | 150.00 |

## Reproduction

```sh
npm run build

# Fast canary check against the active main baseline (exit 0 on pass)
TZ=UTC node dist/benchmarks/cli.js --mode canary

# In-depth comparison against historical pre-async tags
TZ=UTC node dist/benchmarks/cli.js --mode in-depth --baseline-ref v1.44.0
TZ=UTC node dist/benchmarks/cli.js --mode in-depth --baseline-ref v1.53.0

# Run all workloads including opt-in async-await and strict-object-equality
TZ=UTC node dist/benchmarks/cli.js --mode canary --group all
```
