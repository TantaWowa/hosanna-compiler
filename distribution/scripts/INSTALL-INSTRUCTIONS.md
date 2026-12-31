# Install the Hosanna compiler

## Portable compiler

Use Node.js 24.17 or later in the 24.x series. Install the package and
commit the manifest and lockfile together.

```sh
npm install --save-dev --save-exact @tantawowa/hsc@2.5.0
npm exec -- hsc --version
npm exec -- hsc --project hsconfig.json --clearCache
```

The same compiled JavaScript runs across operating systems and CPUs.
The package includes its MPL-2.0 compiler license, 0BSD runtime license,
third-party notices and a link to its exact source revision. See the
[source licensing guide](../../LICENSING.md) for generated code.

Rebuild the host app and its [code libraries](../../README.md#code-libraries-and-callbacks)
together. Generated code that uses explicit receivers or registered method
tables requires core ABI 2. Version 2.4.1 added helpers for optional field
comparisons and `value || 0`. Version 2.4.2 adds `hs_toStringNumeric` and
`hs_toStringText`. Use the matching `hs_bridge_core.brs` in each scope.

To update a project, install the chosen published version and commit its manifest
and lockfile. To install a global CLI, run the following commands.

```sh
npm install --global @tantawowa/hsc
hsc --version
```

Use the project's local installation in automated builds.

## Build from source

Follow [compiler package distribution](../../RELEASE.md) to build and link
a local checkout. See the [release process](../../release-process.md)
for npm publication details.
