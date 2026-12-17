# Contributing to the Hosanna compiler

Use the Node.js version in `.nvmrc` and run `npm ci`. The
[development guide](README.md#development-checks) lists the checks.
For a compiler fix, include a small TypeScript example, the expected Roku
behavior and a regression test. Use synthetic inputs and remove credentials,
customer data and local paths.

Please submit only work you have the right to license under the
[terms for the component](LICENSING.md). Contributions to the compiler
and launcher use MPL-2.0. Runtime code and fragments incorporated into
application output use 0BSD, including fragments inside compiler source
files. When a change adds both, make the boundary clear in the review.

Keep third-party notices with any code or assets you bring in. Identify
their source and license in the pull request.
