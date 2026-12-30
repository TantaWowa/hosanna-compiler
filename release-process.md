# Compiler npm releases

Publish one portable JavaScript CLI as `@tantawowa/hsc`. Keep the source
package private in `package.json`. The publishable package is staged in a
separate directory. The compiler and launcher use MPL-2.0. The embedded
runtime and generated fragments use 0BSD. See [licensing](LICENSING.md).

## Preview and inspect

Use the Node version in `.nvmrc` and choose an unused exact stable version.
For example, use an empty output directory and run the following commands.

```sh
npm ci
npm run test:npm
npm run package:npm -- --version 2.5.0 --output artifacts/npm
tar -tzf artifacts/npm/tantawowa-hsc-2.5.0.tgz
node scripts/smoke-npm-package.mjs artifacts/npm/tantawowa-hsc-2.5.0.tgz 2.5.0
npm run publish:npm -- --version 2.5.0 --directory artifacts/npm
```

The final command performs a read-only registry check. The smoke test installs
the archive in an empty consumer without lifecycle scripts or optional
dependencies, checks the version and help, and compiles two Roku examples.
Inspect `bin/hsc.cjs`, the compiled modules, pinned dependencies, licenses,
notices and source link. Local previews link to the checked-out commit.
Use `npm run release -- 2.5.0 --dry-run` to test a pushed branch.

## Public source transition

Export a reviewed source snapshot with a new history. Keep private branches,
issues, CI logs, release records and historical artifacts in their private
repository. Review the snapshot for credentials, customer identifiers, local
paths and rights to distribute contributions. Confirm that anonymous users
can read the exact commit and its license files before publication.

Previous versions through 2.4.3 used platform executables. They retain their
original distribution terms. Leave those registry versions intact. New
releases require only the `@tantawowa/hsc` package.

## Publishing access

Keep the public repository outside self-hosted runner groups. Require
reviewed PRs, the build and all regression shards on `main`. Limit the
`compiler-release` environment to the `main` branch with maintainer approval.
Only the maintainer and authorized automation account may request publication.
The publishing job runs on a GitHub-hosted runner and uses npm OIDC.

Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
for `TantaWowa/hosanna-compiler`, workflow `npm-release.yml`, environment
`compiler-release` and direct publish permission. Require two-factor
authentication and disallow traditional publishing tokens. Never store an
npm token in GitHub. When replacing a repository, verify the immutable GitHub
ID and replace the old trusted publisher. A repository name alone cannot
transfer that trust. Review the binding with `npm trust list @tantawowa/hsc`.

`npm run release -- --check-trust` requests the protected OIDC exchange
without uploading or tagging. Complete the first authorized publication
within npm's initial binding window. A trust check alone does not bind the
new publisher.

## Publish from main

After approval and merge, check out the exact public `origin/main` commit
in a clean checkout. Confirm the npm version and Git tags are unused.
For an explicitly authorized version run the following command.

```sh
npm run release -- 2.5.0 --publish
```

The workflow requires the supplied source SHA to match the checked-out
main revision. It runs compiler and packaging checks, verifies anonymous
access to source and licenses, rechecks live repository visibility and the
main tip, and checks artifact integrity before publishing with provenance.

Verify the registry integrity against the `npm-publication-receipt` artifact,
the `latest` tag, and the `npm/v2.5.0` Git tag at the approved commit.
Install from the registry in a clean consumer and compile a Roku project.
If an upload succeeds but a later step fails, inspect the receipt before
retrying. Reuse the same verified archive. Never move an existing tag or
overwrite a version.
