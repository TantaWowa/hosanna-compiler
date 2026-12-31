# Compiler package distribution

The root Node.js package `hosanna-transpiler` keeps `private: true` to
prevent an accidental registry upload. The [release workflow](release-process.md)
packs the compiled CLI separately as `@tantawowa/hsc`. The same archive
works for all supported Node.js hosts. See the
[installation instructions](distribution/scripts/INSTALL-INSTRUCTIONS.md).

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

For packaging changes, also run `npm run test:npm` and inspect the staged
package with `npm run package:npm` as described in the release process.

The CLI version and `hosanna.json` compatibility check read this compiler's own
`package.json`. The build date also participates in cache invalidation, so
rebuilding a linked compiler invalidates caches even when its version is unchanged.

## Distribution boundary

`npm run build:distro` compiles the CLI and its imports into `dist/distro`
without bundling or minification. The launcher at `bin/hsc.cjs` loads
`dist/cli.js` in the installed package. The build embeds the three 0BSD
runtime files. npm installs the direct runtime dependencies at the versions
in the compiler lockfile. The published package has no lifecycle scripts.

Inspect and smoke-test the actual archive using the
[release process](release-process.md). Only the protected workflow can
publish from a reviewed public revision. Earlier native releases retain
their original terms.
