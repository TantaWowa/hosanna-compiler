import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Regressions for two BrightScript codegen bugs found on-device:
//
//   BUG 4 - a plain (named) module function used as an object-literal property
//           VALUE was emitted as a bare raw function reference. Raw BrightScript
//           functions have fixed declared arity, so invoking the property with
//           more args than the function declares (hs_callable_invoke dispatch)
//           crashes with &hf1. Arrow functions in the same position are wrapped
//           in hs_function_create closures (arity-agnostic (__hsScope, arguments)
//           convention); named references must be wrapped the same way.
//           Root cause: the "used as a value" context check tested
//           ts.isObjectLiteralExpression(node.parent), but a property value's
//           parent is the PropertyAssignment, so the flag never applied.
//
//   BUG 5 - `if (obj.maybeFlag)` where maybeFlag comes from an OPTIONAL property
//           (`?:`, incl. Partial<Record<K, boolean>> mapped types) was emitted as
//           a bare BrightScript `if obj.maybeFlag`. When the key is absent the
//           value is Invalid, and BrightScript throws "Invalid used in IF-clause"
//           (&h18) — while JS treats undefined as falsy. With strictNullChecks
//           disabled the checker erases `| undefined` from the TYPE, so the
//           existing nullable-type wrap never fired; optionality must be read
//           from the SYMBOL (ts.SymbolFlags.Optional) instead.

describe('function-reference and truthiness codegen regressions', () => {
  it('BUG4 static: named function as object property value is closure-wrapped', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/tiles.ts', `
          export interface TileLayer {
            getTileUri: (gid: number, options?: unknown) => string;
          }
          function getPixelTileUri(): string {
            return 'pixel.png';
          }
          export const LAYER: TileLayer = {
            // named zero-arg function assigned where a 2-arg signature is expected;
            // must be emitted as an hs_function_create closure, not a bare ref.
            getTileUri: getPixelTileUri,
          };
        `),
      ], false);

      const tiles = Object.values((builder.program as any).files)
        .find((f: any) => /tiles\.ts$/.test(f.srcPath));
      const brs: string = (tiles as any).transpiledCode;
      expect(brs, 'transpiled tiles.ts should have code').toBeTruthy();

      // The property value must not be a bare module-function reference.
      const bareRef = brs.split('\n').filter((l) => /"getTileUri":\s*__hs_m_[A-Za-z0-9_]+\(\)\.getPixelTileUri\s*,?\s*$/.test(l));
      expect(bareRef, `bare function reference emitted:\n${bareRef.join('\n')}`).toHaveLength(0);

      // And it must be wrapped in the closure calling convention.
      const propIdx = brs.indexOf('"getTileUri":');
      expect(propIdx, 'getTileUri property emitted').toBeGreaterThan(-1);
      const after = brs.slice(propIdx, propIdx + 200);
      expect(/hs_function_create\(/.test(after),
        `getTileUri value should be hs_function_create-wrapped: ${after.split('\n')[0]}`).toBe(true);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG4 runtime: named function property invoked with extra args does not crash', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { LAYER, callTile } from './tiles';
        function _main() {
          ht_return([
            ht_testResult(callTile(LAYER, 7), 'pixel.png', 'zero-arg named fn invoked with 2 args'),
            ht_testResult(LAYER.getTileUri(3, undefined), 'pixel.png', 'direct call with extra args')
          ]);
        }
      `),
      new HsTestFile('source/tiles.ts', `
        export interface TileLayer {
          getTileUri: (gid: number, options?: unknown) => string;
        }
        function getPixelTileUri(): string {
          return 'pixel.png';
        }
        export const LAYER: TileLayer = {
          getTileUri: getPixelTileUri,
        };
        export function callTile(layer: TileLayer, gid: number): string {
          // invokes the interface property with more args than the underlying
          // named function declares - JS tolerates this; BRS needs the closure.
          return layer.getTileUri(gid, { targetProfile: 'hd' });
        }
      `),
    ]);
  });

  it('static: imported function in a conditional call argument is closure-wrapped', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/callbacks.ts', `
          export function handleImportedEvent(event: string): string {
            return 'handled:' + event;
          }
        `),
        new HsTestFile('source/configure.ts', `
          import { handleImportedEvent } from './callbacks';

          interface InputAdapterManager {
            setSystemKeyHandler?: (handler?: (event: string) => string) => void;
          }

          export function configure(manager: InputAdapterManager, enabled: boolean): void {
            manager?.setSystemKeyHandler?.(enabled ? handleImportedEvent : undefined);
          }
        `),
      ], false);

      const configure = Object.values((builder.program as any).files)
        .find((f: any) => /configure\.ts$/.test(f.srcPath));
      const brs: string = (configure as any).transpiledCode;
      expect(brs, 'transpiled configure.ts should have code').toBeTruthy();

      const callbackRef = brs.indexOf('handleImportedEvent');
      expect(callbackRef, 'imported callback emitted').toBeGreaterThan(-1);
      const wrapper = brs.lastIndexOf('hs_function_create(', callbackRef);
      expect(wrapper, `callback branch should be closure-wrapped:\n${brs}`).toBeGreaterThan(-1);
      expect(callbackRef - wrapper, 'wrapper should directly contain the imported callback reference').toBeLessThan(700);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('runtime: imported function in a conditional argument can be stored and invoked', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { InputAdapterManager } from './input-adapter';
        import { handleImportedEvent } from './callbacks';

        function _main() {
          const manager = new InputAdapterManager();
          manager?.setSystemKeyHandler?.(true ? handleImportedEvent : undefined);
          ht_return([
            ht_testResult(manager.handle('select'), 'handled:select', 'conditional imported callback')
          ]);
        }
      `),
      new HsTestFile('source/callbacks.ts', `
        export function handleImportedEvent(event: string): string {
          return 'handled:' + event;
        }
      `),
      new HsTestFile('source/input-adapter.ts', `
        export class InputAdapterManager {
          private systemKeyHandler?: (event: string) => string;

          setSystemKeyHandler(handler?: (event: string) => string): void {
            this.systemKeyHandler = handler;
          }

          handle(event: string): string {
            return this.systemKeyHandler?.(event) ?? 'unhandled';
          }
        }
      `),
    ]);
  });

  it('BUG4 static: named function as SHORTHAND typed property value is closure-wrapped', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/tiles.ts', `
          export interface TileLayer {
            getTileUri: (gid: number, options?: unknown) => string;
          }
          // The local function name matches the interface member name, so the
          // property can be written in ES6 shorthand (\`{ getTileUri }\`). The
          // member is a function-typed PROPERTY (not a method signature), so the
          // value must still be closure-wrapped for arity-safe dispatch.
          function getTileUri(): string {
            return 'pixel.png';
          }
          export const LAYER: TileLayer = {
            getTileUri,
          };
        `),
      ], false);

      const tiles = Object.values((builder.program as any).files)
        .find((f: any) => /tiles\.ts$/.test(f.srcPath));
      const brs: string = (tiles as any).transpiledCode;
      expect(brs, 'transpiled tiles.ts should have code').toBeTruthy();

      // Must not emit a bare module-function reference for the shorthand value.
      const bareRef = brs.split('\n').filter((l) => /"getTileUri":\s*__hs_m_[A-Za-z0-9_]+\(\)\.getTileUri\s*,?\s*$/.test(l));
      expect(bareRef, `bare shorthand function reference emitted:\n${bareRef.join('\n')}`).toHaveLength(0);

      const propIdx = brs.indexOf('"getTileUri":');
      expect(propIdx, 'getTileUri property emitted').toBeGreaterThan(-1);
      const after = brs.slice(propIdx, propIdx + 200);
      expect(/hs_function_create\(/.test(after),
        `shorthand getTileUri value should be hs_function_create-wrapped: ${after.split('\n')[0]}`).toBe(true);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG4 static: named function as SHORTHAND value in untyped literal is closure-wrapped', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/ops.ts', `
          function add(a: number, b: number): number {
            return a + b;
          }
          // No contextual type: untyped object literal. Arrow values in this
          // position produce closures and the dispatch is closure-aware, so a
          // named-function shorthand value must be wrapped to match.
          export const OPS = {
            add,
          };
        `),
      ], false);

      const ops = Object.values((builder.program as any).files)
        .find((f: any) => /ops\.ts$/.test(f.srcPath));
      const brs: string = (ops as any).transpiledCode;
      expect(brs, 'transpiled ops.ts should have code').toBeTruthy();

      const bareRef = brs.split('\n').filter((l) => /"add":\s*__hs_m_[A-Za-z0-9_]+\(\)\.add\s*,?\s*$/.test(l));
      expect(bareRef, `bare shorthand function reference emitted:\n${bareRef.join('\n')}`).toHaveLength(0);

      const propIdx = brs.indexOf('"add":');
      expect(propIdx, 'add property emitted').toBeGreaterThan(-1);
      const after = brs.slice(propIdx, propIdx + 200);
      expect(/hs_function_create\(/.test(after),
        `shorthand add value should be hs_function_create-wrapped: ${after.split('\n')[0]}`).toBe(true);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG4 runtime: SHORTHAND named function property invoked with extra args does not crash', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { LAYER, callTile } from './tiles';
        function _main() {
          ht_return([
            ht_testResult(callTile(LAYER, 7), 'pixel.png', 'shorthand zero-arg named fn invoked with 2 args'),
            ht_testResult(LAYER.getTileUri(3, undefined), 'pixel.png', 'shorthand direct call with extra args')
          ]);
        }
      `),
      new HsTestFile('source/tiles.ts', `
        export interface TileLayer {
          getTileUri: (gid: number, options?: unknown) => string;
        }
        function getTileUri(): string {
          return 'pixel.png';
        }
        export const LAYER: TileLayer = {
          getTileUri,
        };
        export function callTile(layer: TileLayer, gid: number): string {
          return layer.getTileUri(gid, { targetProfile: 'hd' });
        }
      `),
    ]);
  });

  it('keeps imported generated-struct factories raw in an any-typed constructor registry', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/generated/TemplateScreen-generated-struct.ts', `
          export class TemplateScreenViewStruct {
            constructor(public id = '') {}
          }

          export function TemplateScreen(state?: { id?: string }): TemplateScreenViewStruct {
            return new TemplateScreenViewStruct(state?.id);
          }
        `),
        new HsTestFile('source/registry.ts', `
          import { TemplateScreen } from './generated/TemplateScreen-generated-struct';

          export class ScreenRegistry {
            private classDictionary: Record<string, any> = {
              TemplateScreen: TemplateScreen,
            };

            create(name: string): unknown {
              const screenClass = this.classDictionary[name];
              // hs:disable-next-line HS-1163
              return screenClass({ id: 'screen-1' });
            }
          }
        `),
      ], false);

      const registry = Object.values((builder.program as any).files)
        .find((f: any) => /registry\.ts$/.test(f.srcPath));
      const brs: string = (registry as any).transpiledCode;
      expect(brs, 'transpiled registry.ts should have code').toBeTruthy();

      const propIdx = brs.indexOf('"TemplateScreen":');
      expect(propIdx, 'TemplateScreen registry property emitted').toBeGreaterThan(-1);
      const property = brs.slice(propIdx, propIdx + 260);
      expect(property).not.toContain('hs_function_create(');
      expect(property).toMatch(/"TemplateScreen":\s*__hs_m_[A-Za-z0-9_]+\(\)\.TemplateScreen/);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('keeps imported generated-struct factories raw in function-typed view data', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/generated/CardLayoutRig-generated-struct.ts', `
          export class CardLayoutRigViewStruct {}

          export function CardLayoutRig(_state?: object): CardLayoutRigViewStruct {
            return new CardLayoutRigViewStruct();
          }
        `),
        new HsTestFile('source/springboard.ts', `
          import { CardLayoutRig } from './generated/CardLayoutRig-generated-struct';

          interface SpringboardButton {
            label: string;
            view: () => CardLayoutRigViewStruct;
          }

          export const VIEW_DATA: SpringboardButton[] = [
            { label: 'Card Layout', view: CardLayoutRig },
          ];
        `),
      ], false);

      const springboard = Object.values((builder.program as any).files)
        .find((f: any) => /springboard\.ts$/.test(f.srcPath));
      const brs: string = (springboard as any).transpiledCode;
      expect(brs, 'transpiled springboard.ts should have code').toBeTruthy();

      const propIdx = brs.indexOf('"view":');
      expect(propIdx, 'view property emitted').toBeGreaterThan(-1);
      const property = brs.slice(propIdx, propIdx + 260);
      expect(property).not.toContain('hs_function_create(');
      expect(property).toMatch(/"view":\s*__hs_m_[A-Za-z0-9_]+\(\)\.CardLayoutRig/);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('runtime: generated-struct factory from an any-typed registry remains directly callable', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { ScreenRegistry } from './registry';

        function _main() {
          const screen = new ScreenRegistry().create('TemplateScreen') as any;
          ht_return([
            // hs:disable-next-line HS-1163
            ht_testResult(screen.id, 'screen-1', 'raw generated-struct factory direct call')
          ]);
        }
      `),
      new HsTestFile('source/generated/TemplateScreen-generated-struct.ts', `
        export class TemplateScreenViewStruct {
          constructor(public id = '') {}
        }

        export function TemplateScreen(state?: { id?: string }): TemplateScreenViewStruct {
          return new TemplateScreenViewStruct(state?.id);
        }
      `),
      new HsTestFile('source/registry.ts', `
        import { TemplateScreen } from './generated/TemplateScreen-generated-struct';

        export class ScreenRegistry {
          private classDictionary: Record<string, any> = {
            TemplateScreen: TemplateScreen,
          };

          create(name: string): unknown {
            const screenClass = this.classDictionary[name];
            // hs:disable-next-line HS-1163
            return screenClass({ id: 'screen-1' });
          }
        }
      `),
    ]);
  });

  it('BUG4 static: SHORTHAND method-signature member stays a raw function value', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/factory.ts', `
          export interface Factory {
            // METHOD signature (not a function-typed property): call sites emit a
            // direct dispatch-free () call, so the value must remain a raw ref.
            make(): string;
          }
          function make(): string {
            return 'thing';
          }
          export const FACTORY: Factory = {
            make,
          };
        `),
      ], false);

      const factory = Object.values((builder.program as any).files)
        .find((f: any) => /factory\.ts$/.test(f.srcPath));
      const brs: string = (factory as any).transpiledCode;
      expect(brs, 'transpiled factory.ts should have code').toBeTruthy();

      const propIdx = brs.indexOf('"make":');
      expect(propIdx, 'make property emitted').toBeGreaterThan(-1);
      const after = brs.slice(propIdx, propIdx + 200);
      // Method-signature member must NOT be closure-wrapped.
      expect(/hs_function_create\(/.test(after.split('\n')[0]),
        `method-signature shorthand value should stay raw: ${after.split('\n')[0]}`).toBe(false);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG5 static: optional-property if-condition is Invalid-safe', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/controller.ts', `
          type GameButton = 'up' | 'down' | 'fastForward' | 'rewind';
          export class ZoomController {
            private readonly heldButtons: Partial<Record<GameButton, boolean>> = {};
            press(button: GameButton): void {
              this.heldButtons[button] = true;
            }
            zoomDirection(): number {
              let dir = 0;
              if (this.heldButtons.fastForward) dir += 1;
              if (this.heldButtons.rewind) dir -= 1;
              return dir;
            }
          }
        `),
      ], false);

      const ctl = Object.values((builder.program as any).files)
        .find((f: any) => /controller\.ts$/.test(f.srcPath));
      const brs: string = (ctl as any).transpiledCode;
      expect(brs, 'transpiled controller.ts should have code').toBeTruthy();

      // No bare `if m.heldButtons.fastForward` — must be coerced.
      const bare = brs.split('\n').filter((l) => /^\s*(else )?if m\.heldButtons\.(fastForward|rewind)\s*$/.test(l));
      expect(bare, `bare Invalid-unsafe if-conditions:\n${bare.join('\n')}`).toHaveLength(0);

      // Positively: coerced via (true = ...) or hs_truthy(...).
      const coerced = brs.split('\n').filter((l) =>
        /(true = m\.heldButtons\.(fastForward|rewind)|hs_truthy\(m\.heldButtons\.(fastForward|rewind)\))/.test(l));
      expect(coerced.length, 'both optional-prop conditions coerced').toBeGreaterThanOrEqual(2);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('BUG5 runtime: absent optional boolean key is falsy, present key is truthy', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { ZoomController } from './controller';
        function _main() {
          const ctl = new ZoomController();
          const before = ctl.zoomDirection();
          ctl.press('fastForward');
          const after = ctl.zoomDirection();
          ht_return([
            ht_testResult(before, 0, 'absent optional keys treated as false'),
            ht_testResult(after, 1, 'pressed key counts')
          ]);
        }
      `),
      new HsTestFile('source/controller.ts', `
        type GameButton = 'up' | 'down' | 'fastForward' | 'rewind';
        export class ZoomController {
          private readonly heldButtons: Partial<Record<GameButton, boolean>> = {};
          press(button: GameButton): void {
            this.heldButtons[button] = true;
          }
          zoomDirection(): number {
            let dir = 0;
            if (this.heldButtons.fastForward) dir += 1;
            if (this.heldButtons.rewind) dir -= 1;
            return dir;
          }
        }
      `),
    ]);
  });

  it('BUG5 runtime: interface optional boolean in if/while conditions', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { describeOpts } from './opts';
        function _main() {
          ht_return([
            ht_testResult(describeOpts({}), 'slow', 'absent optional bool is falsy'),
            ht_testResult(describeOpts({ fast: true }), 'fast', 'true optional bool is truthy'),
            ht_testResult(describeOpts({ fast: false }), 'slow', 'false optional bool is falsy')
          ]);
        }
      `),
      new HsTestFile('source/opts.ts', `
        export interface RunOpts { fast?: boolean; }
        export function describeOpts(opts: RunOpts): string {
          if (opts.fast) {
            return 'fast';
          }
          return 'slow';
        }
      `),
    ]);
  });
});
