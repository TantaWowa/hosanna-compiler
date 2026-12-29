# Compatibility and limitations

Roku is the only supported Hosanna UI application platform. Browser tooling
emulates Roku for development and testing.

Hosanna translates TypeScript into BrightScript and supplies runtime helpers for
selected JavaScript APIs. It does not embed a JavaScript engine. A program that
type-checks in TypeScript can still use syntax or runtime behavior that the Roku
target cannot represent.

## Diagnosing unsupported code

The compiler reports unsupported syntax and APIs with `HS-` diagnostic codes.
Read the diagnostic message for the affected expression and suggested rewrite.
The current definitions live in [`DiagnosticMessages.ts`](../../src/DiagnosticMessages.ts).
[Supported API metadata](../supported-apis-metadata.md) supplies the shared API
lists and ESLint mappings.

Keep diagnostics enabled when porting code. Suppressing a warning changes the
report, not the emitted behavior.

## Runtime differences

- Closures capture local values. Updating captured locals is restricted; use an object field when shared mutable state is required.
- Arrow parameter defaults run for omitted arguments and `undefined`. Roku represents both `null` and `undefined` as `invalid`. The compiler reports `HS-1164` when it can trace a known `null` argument to a defaulted arrow parameter. A dynamic value whose origin is unavailable also selects the default if it arrives as `invalid`. Handle `null` before the call or carry a separate flag when the distinction matters.
- BrightScript associative arrays have different key-case behavior from JavaScript objects. See the [case-preserving writes option](../../README.md#case-preserving-data-writes).
- Object equality defaults to structural comparison (`hs_equal`) for plain records and arrays. Enable `transpileOptions.strictObjectEquality: true` for JavaScript reference identity on `===` and `!==`; see [strict object equality](../../README.md#strict-object-equality). Numeric representation and native Roku method references also have target-specific behavior. Use focused tests for code that depends on JavaScript edge cases.
- `hs_native_roku` embeds BrightScript directly. TypeScript does not validate the embedded code.
- Async/await supports a limited, opt-in grammar. See the [async/await reference](../async-await-status.md).
- Promise callbacks are synchronous by default. See [deferred promise callbacks](../deferred-promises.md) for queued scheduling.

## Object.is

Direct calls to the global `Object.is(a, b)` compare records and arrays by
identity regardless of `strictObjectEquality`. Both arguments run once, from
left to right. A spread of a two-element array literal also works. Wrap the
call in a function if you need a callback. Taking the method as a value
produces `HS-1129`.

Roku can lose the sign of zero, round numbers and represent both `null` and
`undefined` as `invalid`. HSC uses known values to preserve the distinction,
including literal and constant signed zeros. HSC reports `HS-1166` when
both operands could be zero with unknown signs, a comparison depends on
erased nullish values or a dynamic number is compared to a rounded literal.
For example, `Object.is(n, 3)` works for a number parameter. To check
`Object.is(n, 0)`, track the sign separately. Pass two explicit arguments
for dynamic spreads.
The existing errors for `NaN` and unsafe numeric conversions still apply.

## String conversion

`String()` returns an empty string. `String(undefined)` returns `"undefined"`
and `String(null)` returns `"null"`. The compiler can preserve a known null
value and convert the two arms of `String(flag ? null : undefined)` separately.

When a stored value explicitly allows both `null` and `undefined`, the Roku
value `invalid` cannot tell them apart. HSC reports `HS-1167` at the argument
when the distinction matters. Convert before storing the value or carry a
separate tag. A guard that excludes both values also works.

```ts
function label(value: string | null | undefined) {
  if (value == null) return "missing"
  return String(value)
}
```

A dynamic `invalid` without type information becomes `"undefined"`. Use a
specific nullable type to retain `"null"`. These rules apply to explicit
`String(...)` calls. Implicit conversions and array formatting are unchanged.

## Object.fromEntries

`Object.fromEntries(entries)` compiles to `hs_object_from_entries(entries)` and returns a plain BrightScript associative array with no runtime `Object` reference.

- **TypeScript `lib` requirement.** Include ES2019 object declarations in `tsconfig.json` `compilerOptions.lib` (for example `["es2019", "dom"]`, `["es2019.object", "dom"]`, or `["es2020", "dom"]`). Narrower libraries such as `["es2017", "es2019.array", "dom"]` fail TypeScript type checking with `TS2550`.
- **Supported inputs.** Arrays and tuples of `[key, value]` pairs (including empty arrays, `Object.entries(...)`, and array spreads of pairs), `Map` instances, `Set` instances containing `[key, value]` pairs, and iterators from `Map.prototype.entries()` or `Set.prototype.entries()`. Duplicate keys use last-write-wins semantics.
- **Diagnosed unsupported shapes.** Calls with missing or extra arguments, spread call arguments, non-iterable or primitive/plain-object inputs, object-shaped entries such as `{ 0: 'k', 1: 'v' }`, incomplete pair literals or sparse holes, symbol keys, custom `[Symbol.iterator]` objects, generators, and `Array.prototype.entries()` fail compilation with `HS-1161` (`ObjectFromEntriesUnsupportedShape`). Referencing `Object.fromEntries` as a first-class function value fails with `HS-1114` (`NativeStaticFunctionReferenceNotSupported`). Dynamically typed `any`/`unknown` inputs that violate the pair contract at runtime throw a `TypeError` in `hs_object_from_entries`.
- **Remaining key limitations on Roku.**
  - Associative arrays store string keys only. Non-string keys (such as numbers or booleans) coerce with `hs_toString`, symbol keys are unsupported, and `undefined`/`null` keys coerce via `hs_toString` to `"null"`.
  - BrightScript associative arrays do not guarantee JavaScript property-order rules (ascending non-negative integer indices before insertion-ordered string keys). While `brs-engine` preserves string-key insertion order, Roku firmware associative arrays iterate keys in sorted order.

## Shorter method overrides

TypeScript lets an instance method ignore trailing arguments declared by a
base class or interface. BrightScript checks the number of supplied arguments.
The compiler adds optional, unused parameters to a shorter override so calls
through any declared ancestor reach the same implementation. For example,
an override of `configureHeader(refresh = true)` can declare
`configureHeader()`. Its generated signature is
`function(__hsArityPad1 = invalid)`, which accepts both calls.

A rest parameter receives its whole tail in one array. An override can keep
the base rest position or omit the rest tail and ignore its array. Changing
which argument starts a rest array, or reading the array as a positional
argument, produces HS-1160.

## Checking behavior

Tests under `src/tests` compile small TypeScript programs and execute their
BrightScript output. Use a nearby test as a starting point when isolating a
compatibility issue. The in-process test engine has its own limitations; confirm
native component, scheduling, and performance behavior on Roku hardware.

See [debugging the transpiler](../developing/developer-tips.md) for focused test
commands and AST inspection tools.
