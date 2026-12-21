import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

/**
 * Tests for: an ARROW (or function expression) assigned to an object-literal property whose
 * declared/contextual-type member is an interface METHOD signature.
 *
 * On Roku an arrow assigned to an object-literal property transpiles to an `hs_function_create(...)`
 * closure OBJECT (an roAssociativeArray with `.call`), not a raw BrightScript `Function`. Because the
 * declared type is a *method signature*, every call site emits a direct `obj.prop()` call. Calling a
 * closure object with `()` crashes with:
 *
 *   Function Call Operator ( ) attempted on non-function.
 *
 * Surfaced in the wild via FileTaskManager.stat ->
 *   const fs = this.dependencies.createFileSystem();   // FileTaskDependencies.createFileSystem(): T
 *                                                       // implemented as createFileSystem: () => ...
 *
 * A runtime emit fix was rejected (it broke roku-callfunc and the logical-expressions `.call` canary).
 * Instead the transpiler now raises a build-failing diagnostic HS-1135
 * (ArrowAssignedToMethodSignatureMember) at the DEFINITION site, telling the developer to declare the
 * member as a function-typed PROPERTY (`prop: () => T`) or back it with a class instance / named
 * function. These tests assert the diagnostic fires for the dangerous pattern and does NOT fire for the
 * safe patterns (property-of-function-type members, untyped object literals, class-instance backing).
 */
describe('Arrow-valued property typed as an interface method', async () => {

  it('flags HS-1135 for an arrow assigned to a method-signature member (minimal)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { make(): string; }
           export function createDeps(): Deps { return { make: () => 'hello' }; }`),
        new HsTestFile('source/Foo.ts',
          `import { Deps, createDeps } from './Deps';
           export class Foo {
             constructor(private deps: Deps = createDeps()) {}
             run(): string { return this.deps.make(); }
           }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { Foo } from './Foo';
           function _main() {
             ht_return([ ht_testResult(new Foo().run(), 'hello', 'deps.make()') ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  it('flags HS-1135 for the FileTaskManager shape (arrow dep typed as a method)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { fsName(path: string): string; }
           export function createDeps(): Deps { return { fsName: (path: string) => 'fs:' + path }; }`),
        new HsTestFile('source/Manager.ts',
          `import { Deps, createDeps } from './Deps';
           export class Manager {
             constructor(private deps: Deps = createDeps()) {}
             stat(p: { path: string }): string { return this.deps.fsName(p.path); }
             statMany(args: { paths?: string[] }): { files: string[] } {
               return { files: (args.paths ?? []).map((path) => this.stat({ path })) };
             }
           }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { Manager } from './Manager';
           function _main() {
             const r = new Manager().statMany({ paths: ['a', 'b'] });
             ht_return([
               ht_testResult(r.files[0], 'fs:a', 'files[0]'),
               ht_testResult(r.files[1], 'fs:b', 'files[1]'),
             ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  // SAFE: the interface method is backed by a CLASS INSTANCE (raw Function), not an arrow. No HS-1135.
  // transpileAndRunBrs fails on any error-severity diagnostic, so this also guards against a false positive.
  it('does NOT flag (and runs) when an interface method is backed by a class instance', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Greeter.ts',
        `export interface IGreeter { greet(name: string): string; }
         export class Greeter implements IGreeter {
           private greeting = 'hi ';
           greet(name: string): string { return this.greeting + name; }
         }
         export function makeGreeter(): IGreeter { return new Greeter(); }`),
      new HsTestFile('source/main.ts',
        `// hs:no-module
         import { makeGreeter } from './Greeter';
         function _main() {
           const g = makeGreeter();
           ht_return([ ht_testResult(g.greet('bob'), 'hi bob', 'greet binds this') ]);
         }`),
    ]);
  });

  // Mirrors the logical-expressions.test.ts canary EXACTLY: an arrow on a method-signature member that
  // is only ever invoked via a manual `.call`. HS-1135 still fires at the definition site (correct), so
  // `// hs:disable-next-line HS-1135` is required to opt out. Proves the suppression the 6 canary cases use.
  it('is suppressible with hs:disable-next-line HS-1135 (manual .call workaround)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         interface IFocusable { isDescendantOf(other: any): boolean; }
         function _main() {
           const newFocus: IFocusable = {
             // hs:disable-next-line HS-1135
             isDescendantOf: (other) => false
           };
           // hs:disable-next-line HS-1163
           const ok = !(newFocus as any).isDescendantOf.call({} as any, [{}]);
           ht_return([ ht_testResult(ok, true, 'suppressed + manual .call works') ]);
         }`),
    ]);
  });

  // SAFE / canary: arrow on a PROPERTY-OF-FUNCTION-TYPE member, and arrow on an UNTYPED object literal.
  // Both emit a `.call` invocation that a closure object supports, so they must NOT be flagged and must
  // run correctly. This is the recommended fix shape and the primary false-positive guard.
  it('does NOT flag (and runs) function-typed property members or untyped object literals', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
         function _main() {
           // Property-of-function-type member (the HS-1135 fix shape):
           const typed: { make: () => string } = { make: () => 'hi' };
           // Untyped object literal (inferred property of function type):
           const untyped = { label: (n: string) => 'x:' + n };
           ht_return([
             ht_testResult(typed.make(), 'hi', 'function-typed property member'),
             ht_testResult(untyped.label('y'), 'x:y', 'untyped object literal arrow'),
           ]);
         }`),
    ]);
  });

  // Copilot review (#9, #206): the rule flags BOTH ArrowFunctionExpression and FunctionExpression.
  // Make sure the function-expression branch can't regress unnoticed.
  it('flags HS-1135 when the value is a function expression (not an arrow)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { make(): string; }
           export function createDeps(): Deps { return { make: function () { return 'hello'; } }; }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { createDeps } from './Deps';
           function _main() {
             ht_return([ ht_testResult(createDeps().make(), 'hello', 'deps.make()') ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  // Copilot review (#206 c1): identifier-backed property value resolving to a local arrow `const`.
  // Same closure-object value, same direct-method-call crash.
  it('flags HS-1135 when the value is an identifier resolving to a local arrow const', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { make(): string; }
           export function createDeps(): Deps {
             const makeImpl = () => 'hello';
             return { make: makeImpl };
           }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { createDeps } from './Deps';
           function _main() {
             ht_return([ ht_testResult(createDeps().make(), 'hello', 'deps.make()') ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  // Copilot review (#206 c1): shorthand `{ make }` where `make` is a local arrow const.
  it('flags HS-1135 for shorthand property whose name resolves to a local arrow const', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { make(): string; }
           export function createDeps(): Deps {
             const make = () => 'hello';
             return { make };
           }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { createDeps } from './Deps';
           function _main() {
             ht_return([ ht_testResult(createDeps().make(), 'hello', 'deps.make()') ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  // Copilot review (#206 c2): literal computed property names (`['make']`, `[0]`) are statically
  // resolvable to the same method-signature member and must be flagged.
  it('flags HS-1135 for a literal computed property name with an arrow value', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile('source/Deps.ts',
          `export interface Deps { make(): string; }
           export function createDeps(): Deps { return { ['make']: () => 'hello' }; }`),
        new HsTestFile('source/main.ts',
          `// hs:no-module
           import { createDeps } from './Deps';
           function _main() {
             ht_return([ ht_testResult(createDeps().make(), 'hello', 'deps.make()') ]);
           }`),
      ],
      /ArrowAssignedToMethodSignatureMember/
    );
  });

  // SAFE: identifier-backed by a MODULE-LEVEL FUNCTION DECLARATION emits a raw function, not a
  // closure object, so the direct `()` call site works. Must NOT fire HS-1135. (Nested function
  // declarations are separately disallowed by HS-1035, so module-level is the only legal form.)
  it('does NOT flag (and runs) identifier-backed by a module-level function declaration', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Deps.ts',
        `export interface Deps { make(): string; }
         function makeImpl(): string { return 'hello'; }
         export function createDeps(): Deps { return { make: makeImpl }; }`),
      new HsTestFile('source/main.ts',
        `// hs:no-module
         import { createDeps } from './Deps';
         function _main() {
           ht_return([ ht_testResult(createDeps().make(), 'hello', 'deps.make() via fn decl') ]);
         }`),
    ]);
  });

});
