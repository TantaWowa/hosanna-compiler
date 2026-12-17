import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('BrightScript Reserved Words diagnostics', async () => {
  it('accepts reserved words as local variable names by mangling them in BrightScript', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const tab = 1;
  const to = 2;
  const step = 3;
  const then = 4;
  const stop = 5;
  const sub = 6;
  const rem = 7;
  const print = 8;
  const or = 9;
  const next = 10;
  const mod = 11;
  const not = 12;
  const invalid = 13;
  const exit = 14;
  const end = 15;
  const m = 16;
  const run = 17;
  const box = 18;
  const goTo = 19;

  const total = tab + to + step + then + stop + sub + rem + print + or + next + mod + not + invalid + exit + end + m + run + box + goTo;
  ht_return([ht_testResult(total, 190)]);
}
      `)
    ]);
  });

  it('accepts run as a local variable name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  const run = 1;
  ht_return([ht_testResult(run, 1)]);
}
      `)
    ]);
  });

  it('accepts reserved words as function parameters', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function sumReserved(
  tab: number,
  to: number,
  step: number,
  then: number,
  stop: number,
  sub: number,
  rem: number,
  print: number,
  or: number,
  next: number,
  mod: number,
  not: number,
  invalid: number,
  exit: number,
  end: number,
  m: number,
  run: number,
  box: number,
  goTo: number
) {
  return tab + to + step + then + stop + sub + rem + print + or + next + mod + not + invalid + exit + end + m + run + box + goTo;
}

function _main() {
  ht_return([ht_testResult(sumReserved(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19), 190)]);
}
      `)
    ]);
  });

  it('emits error for reserved words as class names (case-insensitive)', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
class Sub {
  value = 1;
}
function _main(){
  const s = new Sub();
}
      `)
    ], /BrightscriptReservedWord.*Sub/);
  });

  it('emits error for Box as a class name (reserved built-in)', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
class Box {
  value = 1;
}
function _main(){
  const b = new Box();
}
      `)
    ], /BrightscriptReservedWord.*Box/);
  });

  it('emits error for reserved words as function names regardless of case', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function Rnd() { return 1; }
function _main(){
  const x = Rnd();
}
      `)
    ], /BrightscriptReservedWord.*Rnd/);
  });

  it('accepts reserved words in constructor parameter properties and preserves field name', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
class Holder {
  constructor(private box?: { name: string }) {
  }
  getName() {
    return this.box?.name ?? 'none';
  }
}
function _main(){
  const h1 = new Holder({ name: 'One' });
  const h2 = new Holder();
  ht_return([
    ht_testResult(h1.getName(), 'One'),
    ht_testResult(h2.getName(), 'none')
  ]);
}
      `)
    ]);
  });

  it('emits error for all reserved words as function names', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
// hs:no-module
function tab() { return 1; }
function to() { return 2; }
function step() { return 3; }
function then() { return 4; }
function stop() { return 5; }
function sub() { return 6; }
function rem() { return 7; }
function print() { return 8; }
function or() { return 9; }
function next() { return 10; }
function mod() { return 11; }
function not() { return 12; }
function invalid() { return 13; }
function exit() { return 14; }
function end() { return 15; }
function m() { return 16; }
function run() { return 17; }
      `)
    ], /BrightscriptReservedWord/);
  });
});
