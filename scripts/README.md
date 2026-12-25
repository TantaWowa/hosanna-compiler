# Development scripts

Run scripts through the npm commands in `package.json` when available.
The compiler targets Roku. Native distribution packages run the compiler on
macOS or Linux development machines.

- `generateBuildInfo.js` and `generateEmbeddedBrsFiles.js` prepare build metadata and the embedded BrightScript runtime.
- `install-local-hsc.js` links the compiler into a consumer project without changing its manifest.
- [Differential checks](differential/README.md) compare two built CLI checkouts on the same TypeScript inputs.
- `check-hs-bridge-data-neutral.mjs` checks that the checked-in runtime metadata contains no machine-specific build data.
- `buildDistroBundle.js` builds the native distribution bundle and collects third-party notices.
- `package-npm.cjs` stages and inspects the native npm packages; `publish-npm.cjs` previews or explicitly publishes them.
- `release.sh` dispatches the native npm workflow. See the [release process](../release-process.md).
- `sync-version.mjs` updates development version metadata.

Use [focused tests](../AGENTS.md#focused-tests) while developing and
`npm run test:sanity` for the routine compiler check. Run the full local
suite (`npm test`) only on explicit request.

## Plan tests for the current change

Run `npm run test:plan` from the repository root. It reads Git and file
timestamps without installing, building or testing. It combines commits
since the merge base with `origin/main` and staged, unstaged and untracked
paths. Both names of a rename inform the selection. To choose another base,
use `npm run test:plan -- --base HEAD~2`. An unavailable base produces a
broader plan and a nonzero exit.

Start with the local commands. Check the named tests and counts, including
nearby callers. A missing or possibly stale CLI needs a build before CLI
tests. Timestamps are a warning only. For differential checks, use a clean
built checkout and new report directories as described in the
[comparison guide](differential/README.md). Inspect failures even when
the compilers agree.

Estimates vary by machine. With two workers on Node 24, the diagnostic
pair took about 4 seconds, the runtime pair about 3 seconds and the four
module cache files about 36 seconds. Recommendations are advisory.
Keep the PR checks and fresh release comparisons separate.

## Standalone CLI regression cases

Build the TypeScript candidate in its own checkout, then run
`node scripts/standalone-cli/verify.mjs ../candidate` from this checkout.
The argument selects the checkout containing `dist/cli.js` and its installed
dependencies. Each of the eight fixtures starts a fresh CLI with an empty
output directory and no project cache.

The five rejections must each return exit 1, record one error and write no
output files. The checks preserve the exact messages and ranges, including
one-based TypeScript columns and zero-based Hosanna columns. They also check
both copies of the diagnostic header currently printed by the CLI.

The three successful builds must return exit 0 without diagnostics. The
checks compare every generated BrightScript and map file by SHA-256, verify
embedded source and token positions, and run the generated code in
`brs-engine`. The cache filename is checked separately because its contents
include build timestamps and local paths.

These expectations describe the TypeScript candidate. Running the command
against the original compiler at `7a7fae4` should report all eight differences.
