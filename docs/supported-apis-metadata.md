# Supported API metadata

The [`@tantawowa/hosanna-supported-apis`](https://www.npmjs.com/package/@tantawowa/hosanna-supported-apis)
package contains API support lists and mappings from ESLint rules to compiler
`HS-` diagnostic codes.

The transpiler uses these tables for call handling, Promise mappings, regular
expression checks, and diagnostic suppression. The Hosanna ESLint plugin uses
the same metadata for editor diagnostics.

When a change adds an API or alters a rule-to-diagnostic mapping, update the
shared metadata package and the dependency versions in its consumers together.
The installed version is recorded in `package-lock.json`.
