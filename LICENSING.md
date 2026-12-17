# Hosanna compiler licensing

Copyright TantaWowa Ltd and Hosanna contributors.

## Compiler and launcher

The [Mozilla Public License 2.0](LICENSE) (SPDX `MPL-2.0`) applies to the
compiler, CLI, npm launcher, build scripts, tests and other original material
in this repository, with the exceptions below.

> This Source Code Form is subject to the terms of the Mozilla Public
> License, v. 2.0. If a copy of the MPL was not distributed with this
> file, You can obtain one at http://mozilla.org/MPL/2.0/.

You can use the compiler commercially and keep internal changes private.
If you distribute a build, tell recipients where to get the corresponding
MPL-covered source, including changes to covered files, under the MPL.
Keep the license and applicable notices. See sections 1 and 3 of the MPL
for the scope and conditions.

## Runtime and generated applications

The following Hosanna code is licensed under the [Zero-Clause BSD license](LICENSE-0BSD)
(SPDX `0BSD`).

- The runtime sources `src/hs_bridge_core.brs`, `src/hs_bridge_data.brs`
  and `src/hs_bridge_reflection.brs`, including the copies embedded in the CLI.
- All Hosanna-authored code fragments and templates that the compiler
  incorporates into application output, wherever the fragments are defined.
  This includes inline helpers, bootstrap code, reflection and build helpers,
  and generated BrightScript and XML wrappers.

This grant covers those fragments in the compiler sources and in the output.
The compiler logic that selects, constructs or emits them remains under
MPL-2.0. The package expression `(MPL-2.0 AND 0BSD)` describes separate
components. It does not offer a choice of license for the compiler.

You keep your rights in your inputs and can ship proprietary Roku apps.
Using the compiler imposes no MPL source-disclosure requirement on your
application. The 0BSD code requires no attribution or license display.
Libraries, assets and other code you supply, including Hosanna UI, retain
their own licenses.

## Other terms

Third-party material retains its own terms. The range helper in `src/utils.ts`
is adapted from Visual Studio Code (MIT, see `distribution/npm/vscode-LICENSE` in the source tree).
See also `THIRD_PARTY_NOTICES.txt` in the npm packages. For older compiler
releases, consult the license shipped with that version.

For use of the name and logo, see the
[Hosanna brand guidelines](https://github.com/TantaWowa/hosanna-compiler/blob/main/TRADEMARKS.md).
