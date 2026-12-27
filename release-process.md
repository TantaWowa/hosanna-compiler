# Native compiler npm releases

npm distributes the JavaScript launcher and four `pkg` executables for
macOS/Linux on x64/ARM64. All four emit code for Roku. Keep the root
package `private: true` and publish only staged native packages. For
local builds see [Compiler package distribution](RELEASE.md).

| Package | Contents |
| --- | --- |
| `@tantawowa/hsc` | `hsc` launcher with exact optional dependencies |
| `@tantawowa/hsc-darwin-arm64` | macOS Apple Silicon executable |
| `@tantawowa/hsc-darwin-x64` | macOS Intel executable |
| `@tantawowa/hsc-linux-arm64` | Linux ARM64 executable |
| `@tantawowa/hsc-linux-x64` | Linux x64 executable |

All five packages use the same exact version and include the
[licensing guide](LICENSING.md), MPL-2.0 and 0BSD texts, third-party notices
and a README linking to their exact source commit. No license key is required.
Package inspection excludes source archives, JavaScript bundles and source maps.

## Published binary releases

[2.2.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.2.0),
[2.3.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.3.0) and
[2.4.0](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.4.0) were
individually authorized binary releases. Their `v<version>` tags identify
private source revisions. Each npm archive includes the Hosanna Compiler
Binary License, `LICENSE-0BSD`, the source terms in `source-licenses/` and
third-party notices. The package README links to the exact revision.

The validated builds for
[2.3.0](https://github.com/TantaWowa/hosanna-compiler/actions/runs/52087032721) and
[2.4.0](https://github.com/TantaWowa/hosanna-compiler/actions/runs/52186460101)
produced the four executables and notices for each version. To verify a release, compare
the five registry tarballs with the corresponding release assets. For each
platform, compare the unpacked executable with the build artifact. The
distribution terms and packaging metadata differ from the workflow preview.

The authorization for those versions does not carry forward. The standard
publication workflow below requires publicly readable source.

## Source availability

Before the first release under these terms, verify the rights to distribute
all contributions and third-party material. Start the public repository from
a reviewed source snapshot. Keep historical private refs, issues, release
artifacts and logs separate. Check the snapshot for secrets, customer material
and machine-specific paths. Never change repository visibility during a release.

Build from the public revision. Before uploading any package, the publication
job checks anonymous access to the compiler entry point and license files at
that exact commit. Keep released source available even after a new version
ships. Older packages retain the terms they shipped with.

## Publishing access

Configure the `compiler-release` GitHub environment for `main` and configure
npm trusted publishers for all five packages. The publisher identifies owner
`TantaWowa`, repository `hosanna-compiler`, workflow `npm-release.yml`, and
environment `compiler-release`.

The workflow uses npm OIDC credentials. Do not add npm tokens to the repository.
Environment reviewers, when configured, are separate from the workflow's branch
and source-revision checks. A passing preview does not prove registry access.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) and
[GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
for account setup.

## Preview a release

Push the candidate commit, then select an exact stable version:

```sh
npm run release -- 2.0.1 --dry-run
```

The wrapper dispatches the pushed branch without registry writes. Uncommitted
changes are excluded. Packaging-related pull requests run the build and artifact
checks without entering the publication job.

The workflow validates the requested version and source SHA, runs compiler and
packaging checks, and builds each executable on a native GitHub-hosted runner.
Each executable must pass version, help, and synthetic compilation checks.
The workflow packs and inspects all five packages and saves them in the
`npm-packages` artifact.

To preview packages locally after producing the four binaries and notices:

```sh
npm run package:npm -- --version 2.0.1 --binaries dist/bin --output artifacts/npm
npm run publish:npm -- --version 2.0.1 --directory artifacts/npm
```

The second command previews publication. It writes to the registry only with
`--publish`.

## Publish an authorized main revision

Publication is a separate, explicitly authorized action. Once the reviewed
change is on `main`, choose an unused exact stable version:

```sh
npm run release -- 2.0.1 --publish
```

The wrapper reads remote `main` and supplies its exact `source_sha`. The workflow
rejects another branch or a mismatching SHA. A direct dispatch must provide
`version`, `source_sha`, and `publish: true`.

The `compiler-release` job publishes the four compiler packages before the launcher,
using only artifacts from that same workflow run. Successful publication creates
`npm/v<version>` at the approved source commit. It does not commit a version bump
to `main`. Legacy release-it publication remains disabled.

Dispatch success means the workflow started. Confirm all five registry versions,
the publication job, and the release tag before reporting a release complete.
If only some packages were published, inspect the receipt and registry state
before retrying.
