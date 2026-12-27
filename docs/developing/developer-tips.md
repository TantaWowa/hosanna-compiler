# Debugging the transpiler

Hosanna UI targets Roku only. Browser tooling provides Roku emulation for
development and testing. Validate device-specific behavior on Roku hardware.

## Choose a breakpoint

The [two-module lab](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-output)
creates a disposable project. To debug it in a single process, run the
following command from this checkout in the same shell as the lab. Attach
your Node.js debugger and continue from the initial pause.

```sh
node --inspect-brk dist/cli.js --project "$LAB/hsconfig.json" --forceRebuild
```

| Symptom | Inspect | What to compare |
| --- | --- | --- |
| A file never reaches the emitter | [ProgramBuilder](../../src/ProgramBuilder.ts), [Program](../../src/Program.ts) and [TSProgram](../../src/typescript/TSProgram.ts) | The resolved project, platform exclusions, explicit inputs and TypeScript source file names. |
| A reference resolves to the wrong declaration | [Lowering](../../src/ir/lower.ts) and [binding](../../src/ir/bindings.ts) | Source spans and declaration identity for each read and write, especially shadowed parameters. |
| A warning appears without the expected helper | [Binary expression handler](../../src/emitter/BinaryExpression-utils.ts) and [instructions](../../src/ir/instructions.ts) | The selected operation, operand order and rendered call. |
| A script exists but the component cannot call it | [Source generator](../../src/SourceGenerator.ts) and [Roku generator](../../src/RokuSourceGenerator.ts) | Bundle membership, component template scope and generated script paths. |
| The second build differs from the first | [Build record](../../src/build-cache.ts), [module reuse](../../src/module-cache.ts) and [output ownership](../../src/build-outputs.ts) | The project hash, declaration signature, restored emission and the paths recorded after success. |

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

## Debug an edit

Follow the [incremental build walkthrough](https://tantawowa.github.io/hosanna-ui/docs/tools-compiler-incremental)
with a small body edit. Leave off `--forceRebuild` for the warm pass.
At `ModuleCache.startFile`, inspect the file and declaration signatures.
At `ModuleCache.restore`, compare the result with the branch taken in
`Program.finishTranspile`. A restored declaration can still require fresh
body analysis. Inspect [declarations](../../src/declaration-cache.ts)
and [emission](../../src/emission-cache.ts) separately.

Run [incremental verification](../../README.md#check-an-edit-against-a-clean-build)
to compare the complete output. If only a bundle map differs, check
module order, generated positions and embedded source text. Reproduce a
cleanup problem with [ownership tests](../../src/tests/sanity/module-cache-ownership.test.ts)
in a disposable project before editing cleanup logic.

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
