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

All five packages use the same exact version. They include the runtime terms,
third-party notices and a README linking to the exact commit. No license key is
required. Package inspection excludes source archives, JavaScript bundles and
source maps. Keep the root package private.

## Releasing while the compiler repository is private

1. Commit and push the reviewed changes to a branch in the private
   `TantaWowa/hosanna-compiler` repository. Open a PR and merge through normal
   checks and branch protections. Update your clean local checkout to the
   merged `origin/main` commit.
2. Choose the explicitly authorized, unused version. Run
   `npm run release -- <version> --publish` from the clean checkout.
   The command dispatches `npm-release.yml` at that exact remote commit.
   No local npm login, browser confirmation or local package upload is part
   of a configured release.
3. Follow the protected workflow through all five registry integrity checks.
   Verify the `v<version>` tag, the five matching GitHub release archives and
   the `npm-publication-receipt` artifact.

GitHub supplies repository visibility. There is no workflow input for choosing
distribution terms. Private builds use the [Hosanna Compiler Binary License](distribution/npm/private/LICENSE),
`LICENSE-0BSD`, the three original source terms under `source-licenses/` and
the third-party notices. The launcher and native executables use the same
package layout as 2.4.0. Access to the linked revision requires repository
access. Only the approved packages go to npm. Keep the history private.

Before the first upload, the workflow confirms the live visibility and
`main` tip against the built revision and verifies the package manifest,
including its revision, visibility and hashes. A change in visibility or
a new main commit stops the release. A failure to read public source never
selects the private distribution.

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

Those manual exceptions are historical. Use the protected workflow for
subsequent authorized releases.

## Public source transition

Remove the temporary private packaging step during the public cutover. The
public path already requires anonymously readable source. Do not publish
private history or change repository visibility as part of a release.

1. Prepare a separately reviewed public source snapshot. Remove
   `distribution/npm/private/` and the private license, README and launcher
   handling from `scripts/npm-distribution.cjs`. Keep the original MPL-2.0
   launcher header, the root source terms, runtime 0BSD and notices.
2. In `npm-release.yml` remove the private `v<version>` tagging and binary
   release branch. Require public visibility and make the anonymous source
   check unconditional before publishing. Keep the source SHA, main,
   environment, native smoke tests, package integrity and npm trust checks.
3. Update the packaging tests, release guidance and agent instructions together.
   Run `npm run test:npm`, verify the public preview contents and anonymous
   access, and recheck the trusted publishers for the public repository.
   Verify that inaccessible source fails closed. Preserve all historical
   release records and their original terms.

### Source availability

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
npm trusted publishers with direct publish permission for all five packages.
The publisher identifies owner
`TantaWowa`, repository `hosanna-compiler`, workflow `npm-release.yml`, and
environment `compiler-release`.

An npm maintainer uses [npm CLI 12](https://docs.npmjs.com/cli/v12/commands/npm-trust/)
to configure each package once. Check the current settings first. For a
package without a publisher, preview the new relationship with `--dry-run`.
Remove that flag after verifying the repository, workflow, environment and
direct publish permission. Complete npm's authentication prompts.

```sh
npm trust list @tantawowa/hsc
npm trust github @tantawowa/hsc --repo TantaWowa/hosanna-compiler --file npm-release.yml --env compiler-release --allow-publish --dry-run
```

Repeat for each platform package in the table. Check `npm trust list` again
for each package and verify direct publish permission. Run
`npm run release -- --check-trust` from the merged checkout to check all
five OIDC exchanges. That protected main job does not build, publish, stage
or tag. It confirms authentication only.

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
npm run package:npm -- --version 2.0.1 --visibility private --binaries dist/bin --output artifacts/npm
npm run publish:npm -- --version 2.0.1 --directory artifacts/npm
```

Use `--visibility public` to inspect the public package layout locally. The
second command previews registry status. Only the protected workflow runs
the publisher with `--publish`.

## Publish an authorized main revision

Publication is a separate, explicitly authorized action. Once the reviewed
change is on `main`, choose an unused exact stable version:

```sh
npm run release -- 2.0.1 --publish
```

The wrapper requires clean local HEAD to match remote `main` and supplies its
exact `source_sha`. The workflow
rejects another branch or a mismatching SHA. A direct dispatch must provide
`version`, `source_sha`, and `publish: true`.

The `compiler-release` job publishes the four compiler packages before the launcher,
using only artifacts from that same workflow run. A private release creates
`v<version>` with all five archives. A public release creates `npm/v<version>`.
Both tag the approved source commit. The workflow does not commit a version bump
to `main`. Legacy release-it publication remains disabled.

Dispatch success means the workflow started. Confirm all five registry versions,
the publication job, and the release tag before reporting a release complete.
If only some packages were published, inspect the receipt and registry state
before retrying. Retain the original archives. Re-running the failed
publication job against the same approved commit skips only previously
published versions with identical hashes. If the tag already exists, inspect
the tag and release assets separately before any recovery. Never overwrite a
version or move a tag.
