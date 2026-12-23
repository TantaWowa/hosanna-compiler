import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// Reference TypeScript implementation matching the ticket repro.
function tsInitial(saved: any, key: any): number {
  const restore = saved && saved.key === key && saved.loaded === true;
  return restore ? Math.min(saved.page, 4) : 0;
}

describe('ternary with optional logical result condition', () => {
  it('coerces a value-preserving logical variable before passing it to the ternary IIFE', async () => {
    const cases: Array<{ label: string; saved: any; key: any }> = [
      { label: 'undefined saved', saved: undefined, key: 3 },
      { label: 'matching loaded page 2', saved: { key: 3, loaded: true, page: 2 }, key: 3 },
      { label: 'mismatched key', saved: { key: 9, loaded: true, page: 2 }, key: 3 },
      { label: 'out-of-range page', saved: { key: 3, loaded: true, page: 10 }, key: 3 },
      { label: 'not loaded', saved: { key: 3, loaded: false, page: 2 }, key: 3 },
      { label: 'falsy zero saved', saved: 0, key: 3 },
      { label: 'falsy empty string saved', saved: '', key: 3 },
      { label: 'falsy false saved', saved: false, key: 3 },
    ];

    const expected = cases.map(c => tsInitial(c.saved, c.key));

    const result = await transpileAndRunBrs([
      new HsTestFile('source/reader.ts', `
export function initial(saved: any, key: any) {
  // hs:disable-next-line HS-1163
  const restore = saved && saved.key === key && saved.loaded === true;
  // hs:disable-next-line HS-1163
  return restore ? Math.min(saved.page, 4) : 0;
}
`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { initial } from './reader';

function _main() {
  ht_return([
    ht_testResult(initial(undefined, 3), ${expected[0]}, 'undefined saved'),
    ht_testResult(initial({ key: 3, loaded: true, page: 2 }, 3), ${expected[1]}, 'matching loaded page 2'),
    ht_testResult(initial({ key: 9, loaded: true, page: 2 }, 3), ${expected[2]}, 'mismatched key'),
    ht_testResult(initial({ key: 3, loaded: true, page: 10 }, 3), ${expected[3]}, 'out-of-range page'),
    ht_testResult(initial({ key: 3, loaded: false, page: 2 }, 3), ${expected[4]}, 'not loaded'),
    ht_testResult(initial(0, 3), ${expected[5]}, 'falsy zero saved'),
    ht_testResult(initial('', 3), ${expected[6]}, 'falsy empty string saved'),
    ht_testResult(initial(false, 3), ${expected[7]}, 'falsy false saved'),
  ]);
}
`)
    ]);

    const readerSource = result.files.find(f => f.path.endsWith('reader.brs'))?.contents ?? '';
    // restore must keep its value-preserving logical result
    expect(readerSource).toMatch(/restore\s*=\s*hs_logical_chain\(/);
    // The ternary IIFE condition must be coerced with hs_truthy(restore) so
    // `if __hsCondition then` never receives invalid/0/"" on Roku hardware (&h18).
    expect(readerSource).toMatch(/if __hsCondition then/);
    expect(readerSource).toMatch(/hs_tmp_\d+\(hs_truthy\(restore\),/);
    expect(readerSource).not.toMatch(/hs_tmp_\d+\(restore,/);
  });

  it('evaluates the condition once, runs only the selected branch, and preserves the original restore value', async () => {
    function tsInspect(saved: any, key: any) {
      let condCalls = 0;
      let trueCalls = 0;
      let falseCalls = 0;

      const computeRestore = () => {
        condCalls++;
        return saved && saved.key === key && saved.loaded === true;
      };
      const restore = computeRestore();
      const page = restore
        ? (() => {
          trueCalls++;
          return Math.min(saved.page, 4);
        })()
        : (() => {
          falseCalls++;
          return 0;
        })();

      // Direct ternary on a helper returning a value-preserving logical result
      let directCondCalls = 0;
      let directTrueCalls = 0;
      let directFalseCalls = 0;
      const getDirect = () => {
        directCondCalls++;
        return saved && saved.key === key && saved.loaded === true;
      };
      const directPage = getDirect()
        ? (() => {
          directTrueCalls++;
          return Math.min(saved.page, 4);
        })()
        : (() => {
          directFalseCalls++;
          return 0;
        })();

      // Non-lifted expression ternary (IIFE path) returning directly
      let iifeCondCalls = 0;
      let iifeTrueCalls = 0;
      let iifeFalseCalls = 0;
      const runIife = () => {
        const getCond = () => {
          iifeCondCalls++;
          return saved && saved.key === key && saved.loaded === true;
        };
        return getCond()
          ? (() => {
            iifeTrueCalls++;
            return Math.min(saved.page, 4);
          })()
          : (() => {
            iifeFalseCalls++;
            return 0;
          })();
      };
      const iifePage = runIife();

      const rawRestore: any = restore;
      return {
        page,
        directPage,
        iifePage,
        condCalls,
        trueCalls,
        falseCalls,
        directCondCalls,
        directTrueCalls,
        directFalseCalls,
        iifeCondCalls,
        iifeTrueCalls,
        iifeFalseCalls,
        restoreIsUndefined: rawRestore === undefined,
        restoreIsFalse: rawRestore === false,
        restoreIsTrue: rawRestore === true,
        restoreIsZero: rawRestore === 0,
        restoreType: typeof rawRestore,
      };
    }

    const tsUndefined = tsInspect(undefined, 3);
    const tsMatched = tsInspect({ key: 3, loaded: true, page: 2 }, 3);
    const tsMismatch = tsInspect({ key: 9, loaded: true, page: 2 }, 3);
    const tsOutOfRange = tsInspect({ key: 3, loaded: true, page: 9 }, 3);
    const tsZero = tsInspect(0, 3);

    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
type SavedState = { key: number; loaded: boolean; page: number };

function inspect(saved: SavedState | 0 | undefined, key: number) {
  let condCalls = 0;
  let trueCalls = 0;
  let falseCalls = 0;

  const computeRestore = () => {
    condCalls++;
    return saved && saved.key === key && saved.loaded === true;
  };
  const restore = computeRestore();
  const pickTrue = () => {
    trueCalls++;
    return Math.min((saved as SavedState).page, 4);
  };
  const pickFalse = () => {
    falseCalls++;
    return 0;
  };
  const page = restore ? pickTrue() : pickFalse();

  let directCondCalls = 0;
  let directTrueCalls = 0;
  let directFalseCalls = 0;
  const getDirect = () => {
    directCondCalls++;
    return saved && saved.key === key && saved.loaded === true;
  };
  const pickDirectTrue = () => {
    directTrueCalls++;
    return Math.min((saved as SavedState).page, 4);
  };
  const pickDirectFalse = () => {
    directFalseCalls++;
    return 0;
  };
  const directPage = getDirect() ? pickDirectTrue() : pickDirectFalse();

  let iifeCondCalls = 0;
  let iifeTrueCalls = 0;
  let iifeFalseCalls = 0;
  const runIife = () => {
    const getCond = () => {
      iifeCondCalls++;
      return saved && saved.key === key && saved.loaded === true;
    };
    const pickIifeTrue = () => {
      iifeTrueCalls++;
      return Math.min((saved as SavedState).page, 4);
    };
    const pickIifeFalse = () => {
      iifeFalseCalls++;
      return 0;
    };
    return getCond() ? pickIifeTrue() : pickIifeFalse();
  };
  const iifePage = runIife();

  const rawRestore: any = restore;
  return {
    page,
    directPage,
    iifePage,
    condCalls,
    trueCalls,
    falseCalls,
    directCondCalls,
    directTrueCalls,
    directFalseCalls,
    iifeCondCalls,
    iifeTrueCalls,
    iifeFalseCalls,
    restoreIsUndefined: rawRestore === undefined,
    restoreIsFalse: rawRestore === false,
    restoreIsTrue: rawRestore === true,
    restoreIsZero: rawRestore === 0,
    restoreType: typeof rawRestore,
  };
}

function _main() {
  ht_return([
    ht_testResult(inspect(undefined, 3), ${JSON.stringify(tsUndefined)}, 'undefined saved'),
    ht_testResult(inspect({ key: 3, loaded: true, page: 2 }, 3), ${JSON.stringify(tsMatched)}, 'matching loaded page 2'),
    ht_testResult(inspect({ key: 9, loaded: true, page: 2 }, 3), ${JSON.stringify(tsMismatch)}, 'mismatched key'),
    ht_testResult(inspect({ key: 3, loaded: true, page: 9 }, 3), ${JSON.stringify(tsOutOfRange)}, 'out-of-range page'),
    ht_testResult(inspect(0, 3), ${JSON.stringify(tsZero)}, 'zero saved preserves 0'),
  ]);
}
`)
    ]);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/if hs_truthy\(restore\) then/);
    expect(mainSource).toMatch(/if hs_truthy\(hs_closure_call\(getDirect,[^\n]*\)\) then/);
    expect(mainSource).toMatch(/hs_tmp_\d+\(hs_truthy\(hs_closure_call\(getCond,[^\n]*\)\),/);
  });

  it('coerces typed optional logical results in expression and lifted ternaries', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
interface SavedState {
  key: number;
  loaded: boolean;
  page: number;
}

function initialTyped(saved: SavedState | undefined, key: number): number {
  const restore = saved && saved.key === key && saved.loaded === true;
  return restore ? Math.min(saved.page, 4) : 0;
}

function initialChained(saved: SavedState | undefined, key: number): number {
  const step1 = saved && saved.key === key && saved.loaded === true;
  const restore = step1;
  const page = restore ? Math.min(saved.page, 4) : 0;
  return page;
}

function initialWithPlainBoolean(flag: boolean, page: number): number {
  return flag ? Math.min(page, 4) : 0;
}

function _main() {
  ht_return([
    ht_testResult(initialTyped(undefined, 3), 0, 'typed undefined'),
    ht_testResult(initialTyped({ key: 3, loaded: true, page: 2 }, 3), 2, 'typed match'),
    ht_testResult(initialTyped({ key: 4, loaded: true, page: 2 }, 3), 0, 'typed mismatch'),
    ht_testResult(initialTyped({ key: 3, loaded: true, page: 7 }, 3), 4, 'typed out-of-range'),
    ht_testResult(initialChained(undefined, 3), 0, 'chained undefined'),
    ht_testResult(initialChained({ key: 3, loaded: true, page: 2 }, 3), 2, 'chained match'),
    ht_testResult(initialWithPlainBoolean(true, 2), 2, 'plain boolean true'),
    ht_testResult(initialWithPlainBoolean(false, 2), 0, 'plain boolean false'),
  ]);
}
`)
    ]);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_tmp_\d+\(hs_truthy\(restore\),/);
    expect(mainSource).toMatch(/if hs_truthy\(restore\) then/);
    // Plain boolean parameter should stay uncoerced
    expect(mainSource).toMatch(/hs_tmp_\d+\(flag,/);
    expect(mainSource).not.toMatch(/hs_truthy\(flag\)/);
  });
});
