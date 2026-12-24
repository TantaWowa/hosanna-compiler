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

Use `npm run test:sanity` for the routine compiler check. `npm test` runs the full
sharded suite and takes substantially longer.
