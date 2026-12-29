# AGENTS.md

## Git Branch Naming

Agents may create sensible, semantic feature branch names when a task needs a
branch or worktree. Do not include `codex`, `codex/`, `codex-`, or any other
automatic agent prefix in branch names.

## Development

### Overview

Hosanna Transpiler converts TypeScript into BrightScript for Roku. It is a fully self-contained Node.js CLI project with zero external service dependencies. See `README.md` for full details.

Treat Roku as the only supported Hosanna UI application platform. Browser tooling emulates Roku for development and testing. Native compiler packages for macOS and Linux are development tools that emit Roku code.

### Key commands

| Task | Command |
|------|---------|
| Build | `npm run build` |
| Lint | `npm run lint` |
| Sanity tests | `npm run test:sanity` |
| Recommend focused tests without running them | `npm run test:plan` |
| Test file or named example | [Focused tests](#focused-tests) |
| Type check | `npm run type-check` |
| CLI help | `hsc --help` (after `npm link`) |

### Focused tests

Use `npm run test:plan` for suggestions. Start with the closest unit test or
failing example before running optional comparisons. Run one of these commands
from the repository root. Both use the sanity script's heap limit and cap
Vitest at two workers.

Run the whole diagnostics file.

```sh
TZ=UTC NODE_OPTIONS=--max-old-space-size=16000 npx --no-install vitest --run \
  src/tests/diagnostics/typescript-validation-diagnostics.test.ts \
  --minWorkers=1 --maxWorkers=2 --silent --reporter=verbose
```

Run just the TS1109 range example in that file.

```sh
TZ=UTC NODE_OPTIONS=--max-old-space-size=16000 npx --no-install vitest --run \
  src/tests/diagnostics/typescript-validation-diagnostics.test.ts \
  --minWorkers=1 --maxWorkers=2 --silent --reporter=verbose -t 'keeps the TypeScript range for TS1109'
```

Keep the file path with `-t` so Vitest collects only the intended file.
Check the reported names and counts. Never count an empty, skipped-only or
interrupted run as a pass. After a fix, run nearby cases. Include affected
callers when changing shared behavior or when the impact is unclear.

Reuse a passing result while its code, inputs, dependencies and settings
are unchanged. Rerun affected checks after a change. Before testing the CLI,
run `npm run build` if `dist` is missing or stale. A normal `npm ci` already
builds the compiler through `prepare`.

While awaiting approval, continue independent tests and evidence collection.
Keep merges, expectation changes and integration runs that depend on the
decision on hold. Verify the combined compiler revision before claiming parity.

### Pull request readiness workflow

When the user asks an agent to make, create, open, publish, or prepare a PR, the agent must first run the local validation sequence:

1. `npm run lint`
2. `npm run type-check`
3. `npm run build`
4. `npm run test:sanity`

Focused runs do not replace these checks, consumer validation or required CI on the PR head.

For compiler, source-map, code generation, diagnostic, or runtime-emission changes, also validate a consumer project. Run `npm run install-local-hsc -- ../app`, then invoke `hsc` through npm in that project using its Roku build config. Inspect the changed TypeScript against generated BrightScript and source maps before committing, pushing, or opening the PR.

If any command fails, fix the issue or report the blocker before creating the PR.

### Critical warnings

- Run the full local suite (`npm test` or all three batches) only on explicit request.
- The `canvas` native module (transitive dependency of `brs-engine`) requires system libraries: `libcairo2-dev libjpeg-dev libpango1.0-dev libgif-dev librsvg2-dev libpixman-1-dev`. These are pre-installed in the VM snapshot.
- **`brs-engine` is pinned** for the in-process BrightScript test runner; see [`brs-engine.md`](brs-engine.md) (includes upstream [brs-engine#916](https://github.com/lvcabral/brs-engine/issues/916)).

### Testing notes

- Tests transpile TypeScript snippets and execute the generated BrightScript using `brs-engine` in-process. No Roku device is needed.
- Use `undefined` (not `null` or `invalid`) in test TypeScript code. The transpiler converts `undefined` to `invalid` in generated BrightScript.
- Set `TZ=UTC` when running tests for consistent date-related output.
- Vitest emits a CJS deprecation warning ("The CJS build of Vite's Node API is deprecated"). This is harmless and can be ignored.

### CLI (hsc)

- Run `npm link` to build the compiler and expose `hsc`; rebuild with `npm run build` after source changes.
- To test this compiler in a sibling app, run `npm run install-local-hsc -- ../app`. This links `hosanna-transpiler` without changing the app manifest. Invoke `hsc` through npm; older app scripts that call `bin/hsc` need migration before they use the link.
- Follow [LICENSING.md](LICENSING.md). Compiler and launcher code uses MPL-2.0. Runtime files and Hosanna fragments copied into generated apps use 0BSD. Preserve third-party notices and keep the root npm package `private: true`.
- Keep private Git history private. Prepare public source from a reviewed snapshot only with authorization. Never change repository visibility, push private history or publish a release as part of routine validation.
- npm distribution uses `@tantawowa/hsc` and four native `pkg` executable packages for macOS/Linux on x64/ARM64. Preserve the exact source link, license files and notices in every package. Run `npm run test:npm` for packaging changes and inspect `npm run package:npm` output.
- While the compiler is private, push changes to this private repository and merge through the normal PR checks. Publish an authorized version from clean, updated `main` using `npm run release -- <version> --publish`. The workflow selects binary terms and uses npm trusted publishing for all five packages. No local npm publish. Follow the [public cutover checklist](release-process.md#public-source-transition) to remove the private packaging step when the reviewed public snapshot is ready.
- Native registry publication requires explicit authorization and the main-only `npm-release.yml` workflow with the `compiler-release` environment. See [release-process.md](release-process.md). Do not publish during routine PR validation.
- The [Hosanna UI repository](https://github.com/TantaWowa/hosanna-ui) owns ESLint diagnostic parity in `packages/eslint-plugin` and shared metadata in `packages/supported-apis`. Update the shared mappings when adding a compiler diagnostic with a lint rule or `hs:disable` token.

## Repository content

Use synthetic examples such as `client1` and `client2` in fixtures and reports.
Keep credentials, customer identities, private plans, local logs, and machine-specific paths out of source and documentation.

For compiler terminology and ownership, see [the domain reference](docs/agents/domain.md).
