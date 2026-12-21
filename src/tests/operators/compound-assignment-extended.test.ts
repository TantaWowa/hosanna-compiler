import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('extended compound assignment operators', () => {
  it('emits warnings for helper-lowered operators and logical assignment lowering', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  let a = 1;
  let b = 2;
  a &= b;
  a |= b;
  a ^= b;
  a >>>= b;
  a ||= b;
  const c = a & b;
  const d = a | b;
  const e = a ^ b;
  const f = ~a;
  ht_return([ht_testResult(true, true)]);
}
        `),
      ],
      /BitwiseOperatorPolyfill|UnsignedRightShiftPolyfill|LogicalCompoundAssignmentLowered/
    );
  });

  it('transpiles and runs arithmetic, shift, and bitwise compound assignments on locals', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  let modValue = 10;
  modValue %= 3;

  let powValue = 2;
  powValue **= 3;

  let leftShift = 1;
  leftShift <<= 5;

  let rightShift = 32;
  rightShift >>= 3;

  let unsignedShift = -1;
  unsignedShift >>>= 0;

  let bitAnd = 5;
  bitAnd &= 3;

  let bitOr = 5;
  bitOr |= 2;

  let bitXor = 5;
  bitXor ^= 3;

  let signedAnd = -1;
  signedAnd &= 0xff;

  let signedOr = -1;
  signedOr |= 0;

  let signedXor = -1;
  signedXor ^= 0xff;

  let floatXor = 5.9;
  floatXor ^= 1.2;

  let maskedShift = 1;
  maskedShift >>>= 32;

  ht_return([
    ht_testResult(modValue, 1, 'modValue'),
    ht_testResult(powValue, 8, 'powValue'),
    ht_testResult(leftShift, 32, 'leftShift'),
    ht_testResult(rightShift, 4, 'rightShift'),
    ht_testResult(unsignedShift > 2147483647, true, 'unsignedShift'),
    ht_testResult(bitAnd, 1, 'bitAnd'),
    ht_testResult(bitOr, 7, 'bitOr'),
    ht_testResult(bitXor, 6, 'bitXor'),
    ht_testResult(signedAnd, 255, 'signedAnd'),
    ht_testResult(signedOr, -1, 'signedOr'),
    ht_testResult(signedXor, -256, 'signedXor'),
    ht_testResult(floatXor, 4, 'floatXor'),
    ht_testResult(maskedShift, 1, 'maskedShift'),
    ht_testResult(~0, -1, 'bitwiseNotZero'),
    ht_testResult(~-1, 0, 'bitwiseNotMinusOne')
  ]);
}
      `)
    ]);
  });

  it('transpiles and runs logical compound assignments with short-circuiting', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function nextValue(marker: any){
  // hs:disable-next-line HS-1163
  marker.calls += 1;
  return 9;
}

function _main(){
  const marker = { calls: 0 };

  let orEmpty = 0;
  orEmpty ||= nextValue(marker);

  let orFull = 3;
  orFull ||= nextValue(marker);

  let andFull = 4;
  andFull &&= nextValue(marker);

  let andEmpty = 0;
  andEmpty &&= nextValue(marker);

  let nullishEmpty = undefined;
  nullishEmpty ??= nextValue(marker);

  let nullishFull = 5;
  nullishFull ??= nextValue(marker);

  ht_return([
    ht_testResult(orEmpty, 9, 'orEmpty'),
    ht_testResult(orFull, 3, 'orFull'),
    ht_testResult(andFull, 9, 'andFull'),
    ht_testResult(andEmpty, 0, 'andEmpty'),
    ht_testResult(nullishEmpty, 9, 'nullishEmpty'),
    ht_testResult(nullishFull, 5, 'nullishFull'),
    ht_testResult(marker.calls, 3, 'calls')
  ]);
}
      `)
    ]);
  });

  it('transpiles and runs extended compound assignments through instance setters', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Counter.ts', `
export class Counter {
  private _value: number = 0;
  private _enabled: boolean = false;

  get value(): number {
    return this._value;
  }

  set value(newValue: number) {
    this._value = newValue;
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(newValue: boolean) {
    this._enabled = newValue;
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { Counter } from './Counter';

function _main(){
  const counter = new Counter();

  counter.value = 10;
  counter.value %= 4;
  const afterMod = counter.value;

  counter.value = 5;
  counter.value ^= 3;
  const afterXor = counter.value;

  counter.enabled ||= true;
  const afterLogicalOr = counter.enabled;

  counter.enabled &&= false;
  const afterLogicalAnd = counter.enabled;

  ht_return([
    ht_testResult(afterMod, 2, 'afterMod'),
    ht_testResult(afterXor, 6, 'afterXor'),
    ht_testResult(afterLogicalOr, true, 'afterLogicalOr'),
    ht_testResult(afterLogicalAnd, false, 'afterLogicalAnd')
  ]);
}
      `),
    ]);
  });

  it('transpiles and runs extended compound assignments through static setters', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/Counter.ts', `
export class Counter {
  private static _value: number = 0;

  static get value(): number {
    return Counter._value;
  }

  static set value(newValue: number) {
    Counter._value = newValue;
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { Counter } from './Counter';

function _main(){
  Counter.value = 2;
  Counter.value **= 5;
  const afterPow = Counter.value;

  Counter.value >>= 2;
  const afterShift = Counter.value;

  Counter.value ??= 99;
  const afterNullish = Counter.value;

  ht_return([
    ht_testResult(afterPow, 32, 'afterPow'),
    ht_testResult(afterShift, 8, 'afterShift'),
    ht_testResult(afterNullish, 8, 'afterNullish')
  ]);
}
      `),
    ]);
  });
});
