# property-access-bench

Standalone Roku sideload channel that measures the operation the
`preserveObjectKeyCase` compiler option changes:

- dotted read: `item.camelCaseValue`
- computed read: `item["camelCaseValue"]`
- dotted write: `item.camelCaseValue = value`
- computed write: `item["camelCaseValue"] = value`

The benchmark runs raw BrightScript on real hardware. It warms every variant,
alternates execution order across seven rounds, and reports both every sample
and the best microseconds per operation. Read variants use separate
`ParseJson` associative arrays with the same exact-case key. Write variants
start from empty associative arrays so the emitted key spelling can also be
checked after timing.

Before timing, it also probes `ParseJson` reads with an exact-case key, a
wrong-case key, and two keys that differ only by case. `READ` rows distinguish
case-insensitive dotted lookup from exact computed lookup.

Run with the standard Roku development environment variables:

```sh
./deploy.sh
```

Captured output is written to the ignored `out/` directory. `results.csv`
contains the stable benchmark markers and `console.log` contains the raw Roku
debug console stream.
