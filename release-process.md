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

The [2.4.2 release](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.4.2)
used [the protected workflow](https://github.com/TantaWowa/hosanna-compiler/actions/runs/52604736850)
on [the private main revision](https://github.com/TantaWowa/hosanna-compiler/tree/e4315095007546d2c7722f2a0d42ff1926d79474).
It used the same five trusted publishers as 2.4.1.

The [2.4.1 release](https://github.com/TantaWowa/hosanna-compiler/releases/tag/v2.4.1)
used [the protected workflow](https://github.com/TantaWowa/hosanna-compiler/actions/runs/52595589479)
on [the private main revision](https://github.com/TantaWowa/hosanna-compiler/tree/238426d9eacf35470bb8a73d7af547c1294fb82d).
All five npm trusted publishers were validated against GitHub repository ID
`1501195117`. Compare the npm tarballs
with the GitHub release assets and the workflow's `npm-publication-receipt`
artifact to verify the release.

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
platform, compare the unpacked executable with the build artifact. For those two
versions, the distribution terms and packaging metadata differ from the
workflow preview.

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
   access. Verify that inaccessible source fails closed. Preserve all
   historical release records and their original terms.
4. Check the public repository's numeric GitHub ID against the ID used for
   private releases. A new snapshot repository has a different identity even
   if it reuses the same name. Follow [Publishing access](#publishing-access)
   to set up and validate all five publishers for the new repository when
   the first public release is authorized.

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

Schedule setup alongside an authorized release. Under [npm's publisher
expiry rules](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry),
each new publisher must complete its first successful publish within two
days. That publish binds it to the repository's immutable identity. A preview
or `--check-trust` alone does not complete this step.

An npm maintainer uses [npm CLI 12](https://docs.npmjs.com/cli/v12/commands/npm-trust/)
to configure each package. Check the current settings first. For a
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

If npm returns 404 for an existing package, check the exact case of the
repository, workflow and environment first. Compare the publisher's setup
date with the current repository's creation date and check whether the
publisher expired or belongs to a previous repository. Record the GitHub
identity with `gh api repos/TantaWowa/hosanna-compiler --jq '[.id,.created_at]'`.

When replacing a confirmed stale publisher, match its ID and permissions to
the affected package with `npm trust list`. If the approved permissions also
include staging, add `--allow-stage-publish` to the creation command and its
preview to preserve both permissions. For the launcher, set `TRUST_ID`
to the confirmed ID and preview removal with
`npm trust revoke @tantawowa/hsc --id="$TRUST_ID" --dry-run`. Substitute
the corresponding name and ID for each native package. Remove only that entry,
recreate it with the verified settings above and read it back before proceeding
to the next package. Run the authentication check, then complete the authorized
release within the two-day window. Verify publication for each package.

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
