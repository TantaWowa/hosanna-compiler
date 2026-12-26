# Debugging the transpiler

Hosanna UI targets Roku only. Browser tooling provides Roku emulation for
development and testing. Validate device-specific behavior on Roku hardware.

## Following a source file through the compiler

TypeScript parses and checks the source. The [lowerer](../../src/ir/lower.ts)
builds the [typed intermediate representation](../../src/ir/nodes.ts) from the
same `ts.SourceFile`. Every source span uses UTF-16 offsets, one-based lines
and zero-based columns. For a type query, inspect `node.tsNode`. Several
emitted nodes can share one source construct, as with shorthand properties.

The [binder](../../src/ir/bindings.ts) resolves lexical scopes and classifies
identifier uses before emission. Inspect `state.nodePath.scope.getBinding(name)`
to see the declaration, references and writes. A dotted property name and a
computed index take different paths through identifier emission.

Set a breakpoint in the relevant [emitter handler](../../src/emitter/EmitVisitor.ts),
such as `traverseExitHandlers.ForOfStatement`. Inspect `state.nodePath.node`
and the generated chunks. Use `--forceRebuild` to inspect a module whose
output would otherwise be restored from the incremental cache.

### Trace an unsigned shift

For the [compiler walkthrough](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-internals),
start with the warning-only build in [differential.test.ts](../../src/tests/sanity/differential.test.ts).
The test launches the CLI in a child process. Attach to that process to
follow `n >>> 1` through these steps.

1. In [the binary expression handler](../../src/emitter/BinaryExpression-utils.ts),
   stop at `operator === '>>>'`. Inspect `node.tsNode` for the TypeScript
   expression that receives [HS-1119](../../src/DiagnosticMessages.ts).
2. In [the instruction renderer](../../src/ir/instructions.ts), find the
   `Op.BinaryCall` mapping for `>>>`. Check the resulting helper call in
   the bundle and the [script imports](../../src/RokuSourceGenerator.ts)
   in the component XML.
3. If the call is correct but its result is wrong, inspect
   [`hs_unsigned_right_shift`](../../src/hs_bridge_core.brs) and the
   [integer boundary tests](../../src/tests/operators/bitwise-int32.test.ts).

## Inspecting generated mappings

[Resolved instructions](../../src/ir/instructions.ts) carry BrightScript
operations and text operands. [Module rendering](../../src/lib/SourceIndentationUtil.ts)
writes code and records each run of text with the same source location as four
integers. These hold the source index, line, column and generated UTF-16 length.
A zero line or negative column indicates a missing source position.
The [bundle writer](../../src/emitter/BundleWriter.ts) assigns source indices in
first-use order and encodes the positions as source map v3 mappings.

Run the tests in `src/tests/sanity/brightscript-writer.test.ts` to compare the
result with `source-map` for individual modules and multi-source bundles.

## Inspecting syntax trees

- [TypeScript AST Viewer](https://ts-ast-viewer.com/) shows the TypeScript tree. Select the project's TypeScript version and enable binding information when investigating types.
- [BRSFiddle](https://brsfiddle.net/) can help isolate small BrightScript examples. Confirm device-specific behavior on Roku hardware.

## Running tests

See [testing the compiler](testing.md) to select a regression test or
compare two compiler builds. Use `npm run test:sanity` for routine validation.
Reserve the full local suite (`npm test`) for an explicit request.

Tests transpile TypeScript and execute the generated BrightScript in-process.
Use `undefined` in TypeScript snippets. It lowers to BrightScript `invalid`.
Follow nearby tests when choosing a success or expected-diagnostic helper.

## Investigating diagnostics

Look up the diagnostic in `src/DiagnosticMessages.ts`, then search for its
emission site. A breakpoint in `addTranspileDiagnostic` shows the source node
and compiler state when the diagnostic is added.
