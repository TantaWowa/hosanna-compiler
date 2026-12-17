import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs, transpileAndExpectBrsErrors } from '../../test-utils/test-utils';

describe('CollectionView layout', async () => {

  it('negative property access transpilation issue', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
import { BaseCollectionViewRow } from './BaseCollectionViewRow';
import { ListRowLayout } from './ListRowLayout';

class CollectionViewView {
  private virtualY = 0;
  rows: BaseCollectionViewRow<ListRowLayout>[] = [];

  invalidateRowLayout() {
    const row = this.rows[0];
    this.virtualY = -row.layout.screenYPosition;
    return this.virtualY;
  }
}

function _main(){
  const cv = new CollectionViewView();
  const mockRow = new BaseCollectionViewRow<ListRowLayout>();
  mockRow.layout = new ListRowLayout();
  mockRow.layout.screenYPosition = 100;
  cv.rows = [mockRow];

  const result = cv.invalidateRowLayout();
  ht_return([
    ht_testResult(result, -100)
  ]);
}`),
      new HsTestFile('source/BaseCollectionViewRow.ts',
        `export class BaseCollectionViewRow<T> {
  layout!: T;
}`),
      new HsTestFile('source/ListRowLayout.ts',
        `export class ListRowLayout {
  screenYPosition: number = 0;
}`)
    ]);
  });

  it('unary minus on nullable property - malformed output test', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts',
        `// hs:no-module
function _main(){
  const foo: any = 100;
  const a = -foo; // This should generate: a = - (true = foo) and a diagnostic
  ht_return([
    ht_testResult(a, -1)
  ]);
}`)
    ], /UnaryOperatorOnInvalidType/);
  });

});
