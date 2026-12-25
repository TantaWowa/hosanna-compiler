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

The following command runs one test file. Substitute a test for the affected feature.

```sh
TZ=UTC npx vitest --run src/tests/path/to/example.test.ts
```

Use `npm run test:sanity` for routine validation. Do not use `npm test` for this
check. It runs the full sharded suite.

Tests transpile TypeScript and execute the generated BrightScript in-process.
Use `undefined` in TypeScript snippets. It lowers to BrightScript `invalid`.
Follow nearby tests when choosing a success or expected-diagnostic helper.

## Investigating diagnostics

Look up the diagnostic in `src/DiagnosticMessages.ts`, then search for its
emission site. A breakpoint in `addTranspileDiagnostic` shows the source node
and compiler state when the diagnostic is added.
