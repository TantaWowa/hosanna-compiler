import { describe, expect, it } from 'vitest';
import { DiagnosticSeverity } from '../../DiagnosticSeverity.js';
import { HsTestFile } from '../../HsFile.js';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { transpileAndExpectWarnings } from '../../test-utils/test-utils.js';

async function compileLoops(source: string) {
  const builder = new ProgramBuilder();
  const file = new HsTestFile('source/loops.ts', source);
  try {
    await builder.runTestFiles([file]);
    return { diagnostics: builder.program.getDiagnostics(), code: file.hsFile.transpiledCode };
  } finally {
    builder.program.cleanup();
  }
}

describe('FOR-IN rhs diagnostics (hs_for_in_rhs)', () => {
  it('iterates poster, view and fragment dictionaries without node warnings', async () => {
    const { diagnostics, code } = await compileLoops(`
interface ISGNNode { id: string }
interface ISGNPoster extends ISGNNode { uri: string }
interface ISGNGroup extends ISGNNode { visible: boolean }
interface BaseView<T> { node: T }
interface Fragment {
  viewsById: { [key: string]: ISGNNode };
  dataMapViewsById?: { [key: string]: ISGNNode };
}

export class NodePool {
  private inUseByType: Record<string, Record<string, ISGNNode>> = {};
  private subViewsById: Record<string, BaseView<ISGNGroup>> = {};
  private viewsThatNeedToBeRemovedById: Record<string, ISGNGroup> = {};

  suspendLoadingPosters() {
    const posters = this.inUseByType.Poster;
    if (!posters) return;
    for (const key in posters) {
      const poster = posters[key] as ISGNPoster;
      poster.uri = '';
    }
  }

  visit(fragment: Fragment) {
    for (const key in this.subViewsById) {}
    for (const id in this.viewsThatNeedToBeRemovedById) {}
    for (const id in fragment.viewsById) {}
    if (fragment.dataMapViewsById) {
      for (const key in fragment.dataMapViewsById) {}
    }
  }
}
`);
    expect(diagnostics.map(d => d.message)).toEqual([]);
    expect(code.match(/hs_for_in_rhs\(/g)).toHaveLength(5);
  });

  it('distinguishes nodes from aliases, nested records and mixed dictionary values', async () => {
    const { diagnostics } = await compileLoops(`
interface ISGNNode { id: string }
type ISGNNodeById = Record<string, ISGNNode>;
type ISGNFeatured = Record<'hero' | 'focus', ISGNNode>;
type ISGNAlias = { [key: string]: ISGNNode; first: ISGNNode };
interface ISGNLookup { [key: string]: ISGNNode; first: ISGNNode }
type Lookup<T> = { [key: string]: T };
export function visit(
  alias: ISGNNodeById,
  featuredByKey: ISGNFeatured,
  indexedAlias: ISGNAlias,
  indexedInterface: ISGNLookup,
  nested: Record<string, ISGNNodeById>,
  mixed: Lookup<ISGNNode | string>,
  either: ISGNNodeById | Record<string, string>,
  object: { poster: ISGNNode },
  featured: Record<string, ISGNNode> & { first: ISGNNode }
) {
  for (const key in alias) {}
  for (const key in featuredByKey) {}
  for (const key in indexedAlias) {}
  for (const key in indexedInterface) {}
  for (const key in nested) {}
  for (const key in mixed) {}
  for (const key in either) {}
  for (const key in object) {}
  for (const key in featured) {}
}
`);
    expect(diagnostics.map(d => d.message)).toEqual([]);
  });

  it('recognizes inherited node types without treating every BrightScript interface as a node', async () => {
    const { diagnostics } = await compileLoops(`interface IBrsNode {}
interface ISGIAssociativeArray extends IBrsNode { Count(): number }
interface ISGROSGNode extends ISGIAssociativeArray { getFields(): object }
interface ISGNPoster extends ISGROSGNode { uri: string }
interface CustomPoster extends ISGNPoster {}
interface CustomView extends CustomPoster {}
interface CustomNode extends ISGROSGNode {}
interface ISGNIndexed { [field: string]: unknown; id: string }
export function visit(view: CustomView, node: CustomNode, indexed: ISGNIndexed, data: ISGIAssociativeArray) {
  for (const key in view) {}
  for (const key in node) {}
  for (const key in indexed) {}
  for (const key in data) {}
}
`);
    expect(diagnostics.map(d => [d.code, d.range.start.line])).toEqual([
      ['HS-1122', 10], ['HS-1122', 11], ['HS-1122', 12],
    ]);
  });

  it('preserves ordered warnings, suppression and RHS ranges for possible nodes', async () => {
    const { diagnostics } = await compileLoops(`interface ISGNNode { id: string }
type Poster = ISGNNode;
type ISGNGroup = { visible: boolean };
export function visit(node: Poster, map: Map<string, ISGNNode>, group: ISGNGroup,
                      mixed: Poster | Record<string, Poster>, nodes: Record<string, Poster>) {
  for (const k in node) {}
  for (const k in map) {}
  // hs:disable-next-line HS-1122
  for (const k in group) {}
  for (const k in mixed) {}
  for (const k in nodes.first) {}
  for (const k in group) {}
  for (const k in node as ISGNNode & { selected: boolean }) {}
}
`);
    expect(diagnostics.every(d => d.severity === DiagnosticSeverity.Warning)).toBe(true);
    expect(diagnostics.map(({ code, range: { start, end } }) =>
      [code, start.line, start.character, end.line, end.character])).toEqual([
      ['HS-1122', 6, 18, 6, 22],
      ['HS-1123', 7, 18, 7, 21],
      ['HS-1122', 10, 18, 10, 23],
      ['HS-1122', 11, 18, 11, 29],
      ['HS-1122', 12, 18, 12, 23],
      ['HS-1122', 13, 18, 13, 58],
    ]);
  });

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
