# `brs-engine` pin (BrightScript test runner)

Vitest scenarios that execute generated BrightScript load the Node bundle shipped inside the **`brs-engine`** npm package (`bin/brs.node.js`), not the separate **`brs-node`** package. See `src/test-utils/brs-runner.ts`.

## Why this is pinned

`package.json` pins **`brs-engine` to exactly `1.8.9`** (no semver range). Newer **`brs-node`** releases (which repackage the same engine) exposed a **`ParseJson` regression**: parsing valid JSON whose root is a **primitive number**, and **`ParseJson(FormatJson(x))`** round-trips, can throw inside the engine with:

`ParseJSON: Cannot read properties of undefined (reading 'source')`

That breaks Hosanna tests and runtime helpers that rely on `ParseJson` / `JSON.parse` and on `structuredClone` (implemented via stringify → parse in `hs_bridge_core.brs`).

## Upstream tracking

- **Issue:** [lvcabral/brs-engine#916 — ParseJson throws on primitive JSON and breaks FormatJson→ParseJson round-trips](https://github.com/lvcabral/brs-engine/issues/916)

Do not bump `brs-engine` or switch the test runner to `brs-node` without re-running the sanity suite and checking that issue (or its fix) is resolved.
