import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectWarnings } from '../../test-utils/test-utils.js';

describe('FOR-IN rhs diagnostics (hs_for_in_rhs)', () => {
  it('warns when iterating a SceneGraph node type (getFields semantics)', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function CreateObject<T>(t: string, type?: string, arg1?: any, arg2?: any): T;

interface ISGROSGNode {
  subtype(): string;
}

function takeNode(n: ISGROSGNode) {
  for (const k in n) {
    const _x = k;
  }
}

function _main() {
  takeNode(CreateObject('roSGNode', 'Node') as ISGROSGNode);
  ht_return([]);
}
`
        ),
      ],
      /ForInOverSceneGraphNode/
    );
  });

  it('warns for for-in over Map (not a plain object pattern on Roku)', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const m = new Map<string, number>([['a', 1]]);
  for (const k in m) {
    const _x = k;
  }
  ht_return([]);
}
`
        ),
      ],
      /ForInRhsUnsupportedType/
    );
  });

  it('warns for for-in over any-typed value', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  let a: any = {};
  for (const k in a) {
    const _x = k;
  }
  ht_return([]);
}
`
        ),
      ],
      /ForInRhsUnsupportedType/
    );
  });
});
