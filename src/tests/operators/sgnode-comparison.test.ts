import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs, transpileAndExpectWarnings } from '../../test-utils/test-utils';

describe('SGNode comparison tests', async () => {
  describe('SGNode equality comparisons (=== and !==)', async () => {
    it('Emits warning and transpiles ISGROSGNode === comparison to hs_equal', async () => {
      await transpileAndExpectWarnings(
        [
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface ISGROSGNode {
            id: string;
          }
          interface ISGNContentNode extends ISGROSGNode {
            content: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGNContentNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGNContentNode = CreateObject('roSGNode', 'Node') as any;
            // This should transpile to hs_equal(node1, node2) with SgnodeEqualityUsesHsEqual warning
            const result = node1 === node2;
            ht_return([
              ht_testResult(typeof result === "boolean", true, 'result is boolean'),
            ]);
          }
        `),
        ],
        /SgnodeEqualityUsesHsEqual/
      );
    });

    it('Emits warning and transpiles ISGROSGNode !== comparison to hs_equal', async () => {
      await transpileAndExpectWarnings(
        [
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface ISGROSGNode {
            id: string;
          }
          interface ISGNContentNode extends ISGROSGNode {
            content: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGNContentNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGNContentNode = CreateObject('roSGNode', 'Node') as any;
            // This should transpile to not hs_equal(node1, node2) with SgnodeEqualityUsesHsEqual warning
            const result = node1 !== node2;
            ht_return([
              ht_testResult(typeof result === "boolean", true, 'result is boolean'),
            ]);
          }
        `),
        ],
        /SgnodeEqualityUsesHsEqual/
      );
    });

    it('Handles comparing ISGROSGNode to null/undefined', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface ISGROSGNode {
            id: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const nullNode: ISGROSGNode | null = null;
            const undefinedNode: ISGROSGNode | undefined = undefined;
            // Nullable comparisons use early exit and regular === operator
            // Just verify the code transpiles without errors
            ht_return([
              ht_testResult(nullNode === null, true, 'null === null'),
            ]);
          }
        `),
      ]);
    });
  });

  describe('SGNode comparison operators that should error (<, >, <=, >=)', async () => {
    it('Throws error for < operator on SGNode', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface ISGROSGNode {
            id: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            // @ts-expect-error
            const result = node1 < node2;
            ht_return([]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    it('Throws error for > operator on SGNode', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            id: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            // @ts-expect-error
            const result = node1 > node2;
            ht_return([]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    it('Throws error for <= operator on SGNode', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            id: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            // @ts-expect-error
            const result = node1 <= node2;
            ht_return([]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    it('Throws error for >= operator on SGNode', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface ISGROSGNode {
            id: string;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node1: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const node2: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            // @ts-expect-error
            const result = node1 >= node2;
            ht_return([]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });
  });

  describe('Non-SGNode object comparisons', async () => {
    it('Warns and uses hs_equal for === on plain objects', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface PlainObject {
            value: number;
          }
          function _main(){
            const obj1: PlainObject = { value: 1 };
            const obj2: PlainObject = { value: 2 };
            // This should warn but still transpile using hs_equal
            const result = obj1 === obj2;
            ht_return([
              ht_testResult(typeof result === "boolean", true, 'result is boolean'),
            ]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });

    it('Warns and uses hs_equal for !== on plain objects', async () => {
      await transpileAndExpectWarnings([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface PlainObject {
            value: number;
          }
          function _main(){
            const obj1: PlainObject = { value: 1 };
            const obj2: PlainObject = { value: 2 };
            // This should warn but still transpile using hs_equal
            const result = obj1 !== obj2;
            ht_return([
              ht_testResult(typeof result === "boolean", true, 'result is boolean'),
            ]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });
  });

  describe('SGNode vs non-SGNode comparisons', async () => {
    it('Throws error when comparing SGNode to plain object', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          interface ISGROSGNode {
            id: string;
          }
          interface PlainObject {
            value: number;
          }
          declare function CreateObject(type: string, subtype?: string): any;
          function _main(){
            const node: ISGROSGNode = CreateObject('roSGNode', 'Node') as any;
            const obj: PlainObject = { value: 1 };
            // @ts-expect-error
            const result = node === obj;
            ht_return([]);
          }
        `),
      ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
    });
  });
});
