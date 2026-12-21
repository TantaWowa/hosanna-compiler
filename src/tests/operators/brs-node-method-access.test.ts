import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('BrsNode method access detection (typeof and comparisons)', async () => {
  describe('typeof on BrsNode methods', async () => {
    it('Emits warning for typeof on ISGROSGNode method', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            observeField(): void;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main() {
            const n: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const t = typeof n.observeField;
            ht_return([ht_testResult(t === "function", true, "typeof")]);
          }
        `),
      ], /TypeofOnBrsNodeMethodCausesCrash/);
    });

    it('Emits warning for typeof on IBrsNode method', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IBrsNode {
            someMethod(): void;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main() {
            const obj: IBrsNode = CreateObject('roSGNode', 'Node') as any;
            const t = typeof obj.someMethod;
            ht_return([ht_testResult(t === "function", true, "typeof")]);
          }
        `),
      ], /TypeofOnBrsNodeMethodCausesCrash/);
    });

    it('No warning for typeof on ISGROSGNode property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            id: string;
          }
          function _main() {
            const n = { id: "test" } as ISGROSGNode;
            const t = typeof n.id;
            ht_return([ht_testResult(t === "string", true, "typeof property")]);
          }
        `),
      ]);
    });

    it('No warning for typeof on plain object method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const obj = { fn: () => {} };
            const t = typeof obj.fn;
            ht_return([ht_testResult(t === "function", true, "typeof plain")]);
          }
        `),
      ]);
    });

    it('No warning when interfaces not in project', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const obj: any = {};
            // hs:disable-next-line HS-1163
            const t = typeof obj.foo;
            ht_return([ht_testResult(t === "undefined", true, "typeof any")]);
          }
        `),
      ]);
    });
  });

  describe('comparisons involving BrsNode methods', async () => {
    it('Emits warning when comparing ISGROSGNode method', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable { id: string; _hid?: string; }
          interface ISGROSGNode {
            id: string;
            observeField(): void;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main() {
            const n: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const fn = () => {};
            const result = n.observeField === fn;
            ht_return([ht_testResult(typeof result === "boolean", true, "compare")]);
          }
        `),
      ], /ComparisonOfBrsNodeMethodCausesCrash/);
    });

    it('Emits warning when comparing IBrsNode method', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable { id: string; _hid?: string; }
          interface IBrsNode {
            GetMessagePort(): any;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main() {
            const port: IBrsNode = CreateObject('roMessagePort') as any;
            const x: any = null;
            const result = port.GetMessagePort === x;
            ht_return([ht_testResult(typeof result === "boolean", true, "compare")]);
          }
        `),
      ], /ComparisonOfBrsNodeMethodCausesCrash/);
    });

    it('No warning for comparing ISGROSGNode property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable { id: string; _hid?: string; }
          interface ISGROSGNode {
            id: string;
          }
          function _main() {
            const n = { id: "x" } as ISGROSGNode;
            const result = n.id === "x";
            ht_return([ht_testResult(result === true, true, "compare property")]);
          }
        `),
      ]);
    });

    it('No warning for comparing primitives (no BrsNode method)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const a: number = 1;
            const b: number = 2;
            const result = a === b;
            ht_return([ht_testResult(result === false, true, "compare primitives")]);
          }
        `),
      ]);
    });
  });

  describe('Known Hosanna classes (should NOT warn)', () => {

    it('No warning for typeof on a Hosanna class method that implements ISGROSGNode', async () => {
      const builder = new ProgramBuilder();
      const files = [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          interface ISGROSGNode {
            observeField(): void;
          }
          class BaseView implements ISGROSGNode {
            observeField(): void {}
            getBoundsInApp(): any { return {}; }
          }
          function _main() {
            const foundView = new BaseView();
            const hasBounds = typeof foundView.getBoundsInApp === 'function';
            ht_return([ht_testResult(hasBounds, true)]);
          }
        `),
        ...getBridgeFiles()
      ];
      await builder.runTestFiles(files, false, {});
      const diagnostics = builder.program.getDiagnostics();
      const typeofWarning = diagnostics.find(d =>
        d.message?.includes('TypeofOnBrsNodeMethodCausesCrash')
      );
      expect(typeofWarning).toBeUndefined();
    });

    it('STILL warns for typeof on actual ISGROSGNode (not a known class)', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            observeField(): void;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main() {
            const n: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const t = typeof n.observeField;
            ht_return([ht_testResult(t === "function", true, "typeof")]);
          }
        `),
      ], /TypeofOnBrsNodeMethodCausesCrash/);
    });

  });
});
