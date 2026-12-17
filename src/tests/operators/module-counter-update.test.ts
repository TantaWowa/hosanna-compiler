import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('module-owned counter postfix and prefix updates', () => {
  it('mutates a module-owned counter once on standalone postfix increment and decrement', async () => {
    const tsIds = { nextValue: 0 };
    const tsAllocate = () => {
      tsIds.nextValue++;
      return tsIds.nextValue;
    };
    const tsRelease = () => {
      tsIds.nextValue--;
      return tsIds.nextValue;
    };
    const tsExpected = [
      tsAllocate(),
      tsAllocate(),
      tsAllocate(),
      tsRelease(),
      tsRelease(),
    ];

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/counter.ts',
        `const ids = { nextValue: 0 };

export function allocate() {
  ids.nextValue++;
  return ids.nextValue;
}

export function release() {
  ids.nextValue--;
  return ids.nextValue;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { allocate, release } from './counter';

function _main() {
  ht_return([
    ht_testResult(allocate(), ${tsExpected[0]}, 'first allocate'),
    ht_testResult(allocate(), ${tsExpected[1]}, 'second allocate'),
    ht_testResult(allocate(), ${tsExpected[2]}, 'third allocate'),
    ht_testResult(release(), ${tsExpected[3]}, 'first release'),
    ht_testResult(release(), ${tsExpected[4]}, 'second release')
  ]);
}
`
      ),
    ]);

    const counterBrs = getBrsFile(suite.files, 'source/counter.brs');
    expect(counterBrs).not.toMatch(/hs_tmp_\d+\s*=\s*[^\n]*\s*=\s*[^\n]*[+-]\s*1/);
    expect(counterBrs).toMatch(/\.nextValue\s*=\s*[^\n]*\.nextValue\s*\+\s*1/);
    expect(counterBrs).toMatch(/\.nextValue\s*=\s*[^\n]*\.nextValue\s*-\s*1/);
  });

  it('evaluates side-effecting receivers once for standalone increment and decrement statements', async () => {
    const tsState = { calls: 0, keyCalls: 0, bucket: { nextValue: 10 } };
    const tsRows = [tsState.bucket];
    const tsGetBucket = () => {
      tsState.calls += 1;
      return tsState.bucket;
    };
    const tsNextIndex = () => {
      tsState.calls += 1;
      return 0;
    };
    const tsNextKey = (): 'nextValue' => {
      tsState.keyCalls += 1;
      return 'nextValue';
    };
    tsGetBucket().nextValue++;
    tsGetBucket().nextValue--;
    ++tsGetBucket().nextValue;
    tsRows[tsNextIndex()].nextValue++;
    tsRows[tsNextIndex()].nextValue--;
    tsGetBucket()[tsNextKey()]++;
    tsGetBucket()[tsNextKey()]--;

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/receiverCounter.ts',
        `const state = { calls: 0, keyCalls: 0, bucket: { nextValue: 10 } };
const rows = [state.bucket];

function getBucket() {
  state.calls = state.calls + 1;
  return state.bucket;
}

function nextIndex() {
  state.calls = state.calls + 1;
  return 0;
}

function nextKey(): 'nextValue' {
  state.keyCalls = state.keyCalls + 1;
  return 'nextValue';
}

export function runReceiverUpdates() {
  getBucket().nextValue++;
  getBucket().nextValue--;
  ++getBucket().nextValue;
  rows[nextIndex()].nextValue++;
  rows[nextIndex()].nextValue--;
  getBucket()[nextKey()]++;
  getBucket()[nextKey()]--;
  return {
    calls: state.calls,
    keyCalls: state.keyCalls,
    nextValue: state.bucket.nextValue
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runReceiverUpdates } from './receiverCounter';

function _main() {
  const result = runReceiverUpdates();
  ht_return([
    ht_testResult(result.calls, ${tsState.calls}, 'receiver evaluated once per update'),
    ht_testResult(result.keyCalls, ${tsState.keyCalls}, 'computed key evaluated once per update'),
    ht_testResult(result.nextValue, ${tsState.bucket.nextValue}, 'receiver mutations applied once')
  ]);
}
`
      ),
    ]);

    const receiverBrs = getBrsFile(suite.files, 'source/receiverCounter.brs');
    expect(receiverBrs).not.toMatch(/hs_tmp_\d+\s*=\s*[^\n]*\s*=\s*[^\n]*[+-]\s*1/);
    expect(receiverBrs).toMatch(/hs_tmp_\d+\s*=\s*[^\n]*getBucket\(\)/);
    expect(receiverBrs).toMatch(/hs_tmp_\d+\s*=\s*[^\n]*nextKey\(\)/);
  });

  it('retains assignment-expression, class-member, and local-counter update behavior', async () => {
    const tsModIds = { nextValue: 0 };
    const tsAssignPost = tsModIds.nextValue++;
    const tsAssignPre = ++tsModIds.nextValue;
    const tsAssignDec = tsModIds.nextValue--;

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/retained.ts',
        `const ids = { nextValue: 0 };

class MemberCounter {
  value = 0;

  next() {
    const previous = this.value++;
    return previous;
  }

  bumpStandalone() {
    this.value++;
    return this.value;
  }
}

export function checkModuleValueUpdates() {
  const assignPost = ids.nextValue++;
  const assignPre = ++ids.nextValue;
  const assignDec = ids.nextValue--;
  return {
    assignPost,
    assignPre,
    assignDec,
    finalValue: ids.nextValue
  };
}

export function checkLocalAndMemberCounters() {
  let localCount = 0;
  localCount++;
  localCount++;
  localCount--;
  ++localCount;

  const localObj = { nextValue: 5 };
  localObj.nextValue++;
  localObj.nextValue--;

  const member = new MemberCounter();
  const prev = member.next();
  const afterStandalone = member.bumpStandalone();

  return {
    localCount,
    localObjValue: localObj.nextValue,
    memberPrev: prev,
    memberAfterStandalone: afterStandalone
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { checkModuleValueUpdates, checkLocalAndMemberCounters } from './retained';

function _main() {
  const modResult = checkModuleValueUpdates();
  const localResult = checkLocalAndMemberCounters();

  ht_return([
    ht_testResult(modResult.assignPost, ${tsAssignPost}, 'module postfix assignment expression'),
    ht_testResult(modResult.assignPre, ${tsAssignPre}, 'module prefix assignment expression'),
    ht_testResult(modResult.assignDec, ${tsAssignDec}, 'module decrement assignment expression'),
    ht_testResult(modResult.finalValue, ${tsModIds.nextValue}, 'module final counter'),
    ht_testResult(localResult.localCount, 2, 'local scalar counter'),
    ht_testResult(localResult.localObjValue, 5, 'local object counter'),
    ht_testResult(localResult.memberPrev, 0, 'class member postfix assignment'),
    ht_testResult(localResult.memberAfterStandalone, 2, 'class member standalone increment')
  ]);
}
`
      ),
    ]);

    const retainedBrs = getBrsFile(suite.files, 'source/retained.brs');
    expect(retainedBrs).toContain('localCount = localCount + 1');
    expect(retainedBrs).toContain('localObj.nextValue = localObj.nextValue + 1');
    expect(retainedBrs).toContain('hs_value_object_postfix(');
  });

  it('mutates imported module-owned counters in statements and for-loop updates', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/shared.ts',
        `export const sharedIds = { nextValue: 0 };
`
      ),
      new HsTestFile(
        'source/consumer.ts',
        `import { sharedIds } from './shared';

export function runImportedUpdates() {
  sharedIds.nextValue++;
  let visits = 0;
  for (; sharedIds.nextValue < 3; sharedIds.nextValue++) {
    visits = visits + 1;
  }
  sharedIds.nextValue--;
  return {
    visits,
    nextValue: sharedIds.nextValue
  };
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runImportedUpdates } from './consumer';

function _main() {
  const result = runImportedUpdates();
  ht_return([
    ht_testResult(result.visits, 2, 'for-loop visits with imported module counter update'),
    ht_testResult(result.nextValue, 2, 'imported module counter final value')
  ]);
}
`
      ),
    ]);

    const consumerBrs = getBrsFile(suite.files, 'source/consumer.brs');
    expect(consumerBrs).not.toMatch(/hs_tmp_\d+\s*=\s*[^\n]*\s*=\s*[^\n]*[+-]\s*1/);
  });
});
