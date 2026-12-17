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
| Specific test | `npx vitest --run path/to/test.ts` |
| Test by pattern | `npx vitest --run --testNamePattern="pattern"` |
| Type check | `npm run type-check` |
| CLI help | `hsc --help` (after `npm link`) |

### Pull request readiness workflow

When the user asks an agent to make, create, open, publish, or prepare a PR, the agent must first run the local validation sequence:

1. `npm run lint`
2. `npm run type-check`
3. `npm run build`
4. `npm run test:sanity`

Do not substitute full `npm test` for `npm run test:sanity` unless the user explicitly asks for the full sharded suite.

For compiler, source-map, code generation, diagnostic, or runtime-emission changes, also validate a consumer project. Run `npm run install-local-hsc -- ../app`, then invoke `hsc` through npm in that project using its Roku build config. Inspect the changed TypeScript against generated BrightScript and source maps before committing, pushing, or opening the PR.

If any command fails, fix the issue or report the blocker before creating the PR.

### Critical warnings

- Do not run `npm test`. It runs the full sharded suite. Use `npm run test:sanity` or specific test files unless the user asks for the full suite.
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
- Native registry publication requires explicit authorization and the main-only `npm-release.yml` workflow with the `compiler-release` environment. See [release-process.md](release-process.md). Do not publish during routine PR validation.
- The [Hosanna UI repository](https://github.com/TantaWowa/hosanna-ui) owns ESLint diagnostic parity in `packages/eslint-plugin` and shared metadata in `packages/supported-apis`. Update the shared mappings when adding a compiler diagnostic with a lint rule or `hs:disable` token.

## Repository content

Use synthetic examples such as `client1` and `client2` in fixtures and reports.
Keep credentials, customer identities, private plans, local logs, and machine-specific paths out of source and documentation.

For compiler terminology and ownership, see [the domain reference](docs/agents/domain.md).
