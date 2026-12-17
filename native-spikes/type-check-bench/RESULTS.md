# Type-check results, 6 July 2026

Device: Roku Ultra running Roku OS 15.2.4.

50 000 iters × best-of-3, µs/op **raw** (fn-arg dispatch baseline 0.34–0.36 µs included).
The old and new variants are defined in the benchmark source.
Raw CSV lands in `out/results.csv` (git-ignored; `./deploy.sh` regenerates it).

## isNumber

| probe | old getIf-chain | new instr | alt aaIntMap | alt eqChain | floor 1×getIf |
|---|---|---|---|---|---|
| int | 1.36 | 0.94 | 1.06 | 0.94 | 0.74 |
| double (roFloat) | 1.98 | 1.12 | 1.12 | 1.60 | 0.80 |
| trueDbl (Double) | 1.98 | 1.06 | n/a | n/a | n/a |
| roDblObj | 1.98 | 1.16 | n/a | n/a | n/a |
| long | 2.50 | 1.10 | 1.16 | 2.38 | 0.80 |
| jsonFloat | 0.80 | 1.06 | 1.04 | 1.54 | 0.76 |
| nodeInt (roInt) | 1.44 | 0.96 | 1.10 | 2.98 | 0.80 |
| str | 2.46 | 1.08 | 1.06 | 2.90 | 0.78 |
| aa | 2.62 | 1.14 | 1.10 | 2.96 | 0.84 |
| inv | 2.20 | 1.08 | 1.06 | 2.78 | 0.72 |

The substring check measured 0.94 to 1.16 µs across the tested values. The old
implementation ranged from 0.80 to 2.62 µs. Their averages were 1.06 and 1.92 µs,
respectively. Integer-map lookup had similar timings but requires an `m` map.
The string-comparison chain was slower on misses. A single `getInterface` call
was faster but cannot cover all `isNumber` cases.

## Single-interface predicates

| group | old 1×getIf | new instr | note |
|---|---|---|---|
| isInteger | 0.78 avg | 0.97 avg | Old returns false for LongInteger; new matches JavaScript `Number.isInteger`. |
| isBoolean | 0.78 | 0.94 | Same result; substring check costs about 0.15 µs more. |
| isDouble | 0.82 | 0.98 | Same result; substring check costs about 0.16 µs more. |

For predicates with unchanged semantics, `getInterface` was about 0.15 µs faster
than the substring check on this device.

## isLong

The old `hs_isLong` crashed on 19 of 20 input types because
`getInterface(value, "ifDouble")` produced `invalid` in a boolean expression.
LongInteger input short-circuited before that expression. The new version
returned the expected result for all 20 inputs at 0.72 to 0.98 µs per call.

## truthy / Number / numberToString

| group | old avg | new avg | best deltas |
|---|---|---|---|
| truthy | 1.66 | 1.49 | int 1.68→1.42, aa 2.18→1.74; strings tied |
| Number | 4.66 | 4.07 | long 2.80→1.76, bool 3.38→2.52; string-parse cost dominates str probes |
| numberToString | 5.28 | 4.61 | consistent ~0.5–1.0 µs win |

## Equivalence sweep (20 probes × 6 groups + numberToString × 8)

`BENCH_DONE,EQUIV_DIFFS,1,OLD_CRASHES,19`

- `isInteger(long)` changed from false to true, matching JavaScript.
- The old `isLong` implementation crashed on 19 inputs.
- All other results matched across the tested input types.

The 20 inputs include `false`, which exercises the false branch of the truthiness
and numeric conversion helpers.

## Runtime types observed on Roku OS 15.2.4

| source | type() |
|---|---|
| node int field | roInt |
| parseJson 1.5 / 0.0 | roFloat |
| parseJson 1.79e308 | Double |
| parseJson 0.1234567890123457 | Float |
| `1.5#` local | Double |
| `1.5#` after AA/array round-trip | roFloat for the tested value |
| createObject("roDouble") | roDouble |
| node field created via addFields with Double value | Invalid in this probe |
| roIntrinsicDouble | Not observed in these probes |
