# Install the Hosanna compiler

## Published native release

Install the published compiler and save the resolved version exactly.

```sh
npm install --save-dev --save-exact @tantawowa/hsc
npm exec -- hsc --version
npm exec -- hsc --project hsconfig.json
```

The package selects the `pkg` executable matching the host OS and CPU. Supported hosts
are macOS and Linux with glibc, on x64 or ARM64. Keep optional dependencies enabled
because the executable is supplied through a platform package. Commit the
package lock to keep the compiler version consistent in development and CI.

No license key is required. Read the license included in the installed
version. Earlier binary releases retain their original terms. Releases
under [MPL-2.0 and 0BSD](../../LICENSING.md) link to their matching
source revision in the package README.

To update a project, install the chosen published version and commit its manifest
and lockfile. For a global CLI installation:

```sh
npm install --global @tantawowa/hsc
hsc --version
```

Use the project's local installation in automated builds.

## Build from source

Follow [compiler package distribution](../../RELEASE.md) to build and link
a local checkout. See the [native release process](../../release-process.md)
for npm publication details.
