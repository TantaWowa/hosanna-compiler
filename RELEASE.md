# Compiler package distribution

The root Node.js package `hosanna-transpiler` keeps `private: true` to
prevent an accidental registry upload. npm distribution uses the
`@tantawowa/hsc` launcher and four native `pkg` executables. The
[2.4.0 binary release](release-process.md#published-binary-releases)
includes its own license, the [source and runtime terms](LICENSING.md),
third-party notices and a link to the corresponding source. See the
[installation instructions](distribution/scripts/INSTALL-INSTRUCTIONS.md)
and [native npm release process](release-process.md).

## Local builds

Use the Node.js version in `.nvmrc`, then run the following commands.

```sh
npm ci
npm link
hsc --version
```

`prepare` builds the JavaScript CLI and embedded BrightScript runtime during
installation and linking. After editing compiler source, run `npm run build`.
The existing link picks up that build.

To use the compiler in another project, link it from that checkout.

```sh
cd /path/to/project
npm link hosanna-transpiler --no-save
npm exec -- hsc --project hsconfig.json
```

Project npm scripts can invoke `hsc` directly. Update any script that still calls
an old `bin/hsc` executable to use `hsc` from npm's PATH.

From this checkout, `npm run install-local-hsc -- ../project` performs the link
for a sibling project. With no argument, it links into `../hosanna-ui`.

## Validate a compiler change

```sh
npm run lint
npm run type-check
npm run build
npm run test:sanity
```

For packaging changes, also run `npm run test:npm` and inspect the staged native
packages with `npm run package:npm` as described in the release process.

The CLI version and `hosanna.json` compatibility check read this compiler's own
`package.json`. The build date also participates in cache invalidation, so
rebuilding a linked compiler invalidates caches even when its version is unchanged.

## Distribution boundary

Inspect the staged tarballs for the launcher or executable, package
metadata, README, licensing guide, both license texts and third-party
notices. Each README must point to the same source revision that built
the executables. While this repository is private, push changes here and
merge the reviewed PR before dispatching a release. The workflow applies
the [binary terms](release-process.md#releasing-while-the-compiler-repository-is-private).
Follow the [public cutover checklist](release-process.md#public-source-transition)
to remove the temporary packaging step and require public source.
For local previews the link uses the checked-out commit, so uncommitted edits are
only suitable for local testing.

## Native releases

The native npm pipeline builds a launcher and four `pkg` executable packages for
macOS/Linux on x64/ARM64. All four emit code for Roku. Preview it
with `npm run release -- 2.0.1 --dry-run` after pushing the candidate commit.
Publication requires explicit authorization and runs only from `main` through
the `compiler-release` environment. See the [native release process](release-process.md)
for exact-version selection, package inspection, and publishing commands.
