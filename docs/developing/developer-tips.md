# Debugging the transpiler

Hosanna UI targets Roku only. Browser tooling provides Roku emulation for
development and testing. Validate device-specific behavior on Roku hardware.

Use `state.nodePath` to inspect the active Babel node. Set breakpoints in the
relevant `BabelVisitor` handler, such as `traverseExitHandlers.ForOfStatement`,
and inspect the node's type metadata and generated chunks.

## Inspecting syntax trees

- [TypeScript AST Viewer](https://ts-ast-viewer.com/) shows the TypeScript tree. Select the project's TypeScript version and enable binding information when investigating types.
- [Babel AST Explorer](https://lihautan.com/babel-ast-explorer/) shows the Babel tree. Enable TypeScript parsing and retain comments when inspecting directives.
- [BRSFiddle](https://brsfiddle.net/) can help isolate small BrightScript examples. Confirm device-specific behavior on Roku hardware.

## Running tests

Find a nearby test for the affected feature and run it directly:

```sh
TZ=UTC npx vitest --run src/tests/path/to/example.test.ts
```

Use `npm run test:sanity` for routine validation. Do not use `npm test` for this
check; it runs the full sharded suite.

Tests transpile TypeScript and execute the generated BrightScript in-process.
Use `undefined` in TypeScript snippets; it lowers to BrightScript `invalid`.
Follow nearby tests when choosing a success or expected-diagnostic helper.

## Investigating diagnostics

Look up the diagnostic in `src/DiagnosticMessages.ts`, then search for its
emission site. A breakpoint in `addTranspileDiagnostic` shows the source node
and compiler state when the diagnostic is added.
