# Spread handling

The transpiler lowers array, object, and call spreads using runtime helpers and
metadata on the call expression.

## Call metadata

`setFunctionInfoOnCallExpression` in
[`CallExpression-utils.ts`](../../src/emitter/CallExpression-utils.ts) identifies
user-defined functions, rest parameters, and native methods that require
argument bundling. Call emission uses that metadata to select the wrapper and
argument representation.

## Arrays and objects

[`SpreadUtils.ts`](../../src/emitter/SpreadUtils.ts) handles spread elements and
marks their parent expressions. Array spreads use `hs_spread_array` to flatten
marked values. Object spreads use `hs_ordered_spread_object` so properties are
merged in source order and later entries overwrite earlier entries.

For example, the final value of `value` in this object comes from `overrides`:

```ts
const result = { ...defaults, value: 1, ...overrides };
```

## Function calls

[`CallExpressionExpressionHandler.ts`](../../src/emitter/CallExpressionExpressionHandler.ts)
uses the collected metadata when rendering the call. Rest arguments are bundled
into the argument array expected by the generated function. Closure calls also
pass an argument array. Native methods with special spread behavior use their
runtime helper.

Spread behavior depends on the callee's static type and signature. Preserve
compiler diagnostics when changing a signature or introducing a spread; an
unsupported call shape may require an explicit wrapper.
