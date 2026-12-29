# Install the Hosanna compiler

## Published native release

Install 2.4.1 and save the version exactly.

```sh
npm install --save-dev --save-exact --include=optional @tantawowa/hsc@2.4.1
npm exec -- hsc --version
npm exec -- hsc --project hsconfig.json --clearCache
```

The package selects the `pkg` executable matching the host OS and CPU. Supported hosts
are macOS and Linux with glibc, on x64 or ARM64. Keep optional dependencies enabled
because the executable is supplied through a platform package. Commit the
package lock to keep the compiler version consistent in development and CI.

HSC 2.4.1 runs locally without a license key. The npm packages include the
Hosanna Compiler Binary License in `LICENSE`, the runtime terms in
`LICENSE-0BSD` and third-party notices. The package README identifies the
[matching source revision](https://github.com/TantaWowa/hosanna-compiler/tree/238426d9eacf35470bb8a73d7af547c1294fb82d).
Viewing the source requires repository access. The [source licensing guide](../../LICENSING.md)
explains which generated fragments use 0BSD.

Rebuild the host app and its [code libraries](../../README.md#code-libraries-and-callbacks)
together. Generated code that uses explicit receivers or registered method
tables requires core ABI 2. Version 2.4.1 also adds helpers for optional field
comparisons and `value || 0`. Use the matching `hs_bridge_core.brs` in each scope.

To update a project, install the chosen published version and commit its manifest
and lockfile. To install a global CLI, run the following commands.

```sh
npm install --global @tantawowa/hsc
hsc --version
```

Use the project's local installation in automated builds.

## Build from source

Follow [compiler package distribution](../../RELEASE.md) to build and link
a local checkout. See the [native release process](../../release-process.md)
for npm publication details.
