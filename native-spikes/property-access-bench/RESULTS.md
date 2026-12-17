# Property-access results, 24 September 2026

Device: Roku Ultra 4850X running Roku OS 15.3.4.

The app ran seven alternating-order rounds of 2,000,000 operations per
variant. Values below are the best raw time per operation reported by
`roTimespan`; the baseline is the equivalent loop and local arithmetic or
assignment without associative-array access.

Both read inputs came from `ParseJson` with an existing exact-case
`camelCaseValue` key. Both write inputs came from `ParseJson("{}")`.

| Operation | baseline µs/op | dot µs/op | computed µs/op | computed / dot |
| --- | ---: | ---: | ---: | ---: |
| read | 0.1470 | 0.3880 | 0.4670 | 1.204× |
| write | 0.0895 | 0.3710 | 0.4135 | 1.115× |

The samples were tightly clustered:

- dotted reads: 0.3880–0.3890 µs/op;
- computed reads: 0.4670–0.4685 µs/op;
- dotted writes: 0.3710–0.3725 µs/op;
- computed writes: 0.4135–0.4140 µs/op.

After subtracting each loop baseline, computed access cost about 33% more for
reads and 15% more for writes. The absolute write delta was 0.0425 µs/op, or
about 42.5 ms per million writes.

The semantic probe also reproduced the casing issue:

```text
KEYS,dotWrite,camelcasevalue
KEYS,computedWrite,camelCaseValue
```

The follow-up JSON read probe showed why exact computed reads remain useful for
`JsonData`/`Record` values:

```text
READ,exactOnly,dotWrongCase,17
READ,exactOnly,bracketWrongCase,<invalid>
READ,lowerOnly,dotExpectedCase,29
READ,lowerOnly,bracketExpectedCase,<invalid>
READ,collision,dotExact,29
READ,collision,dotLower,29
READ,collision,bracketExact,17
READ,collision,bracketLower,29
```

Dotted reads are case-insensitive. They are convenient for a single key, but do
not match JavaScript exact-key semantics: with two JSON keys differing only by
case, both dotted spellings selected the lowercase key. Computed reads selected
the exact corresponding key, and returned `invalid` for a wrong-case lookup.

## Interpretation

Computed access is measurably slower, especially for reads. The opt-in compiler
feature does **not** rewrite ordinary interface reads; it only rewrites eligible
camelCase writes on plain interface/type-literal data objects. On this device,
that targeted write-only cost is roughly 11.5% raw and very small in absolute
time. The pre-existing `JsonData`/`Record` rule still uses computed reads because
those types promise arbitrary string keys and therefore need exact-key semantics.
