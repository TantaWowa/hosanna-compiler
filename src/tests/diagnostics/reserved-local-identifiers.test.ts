import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('local TypeScript identifiers reserved by Roku or differing only in case', () => {
  it('accepts reserved parameter and local names and keeps public property goTo', async () => {
    const invokeTs = (goTo: () => string) => {
      const box = { goTo };
      return box.goTo();
    };
    const expectedFromTs = invokeTs(() => 'One');

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/invoke.ts',
        `export function invoke(goTo: () => string) {
  const box = { goTo };
  return box.goTo();
}

export function makeBox(goTo: () => string) {
  const box = { goTo };
  return box;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { invoke, makeBox } from './invoke';

function _main() {
  const result = invoke(() => 'One');
  const exposed = makeBox(() => 'One');
  const exposedResult = exposed.goTo();

  ht_return([
    ht_testResult(result, '${expectedFromTs}', 'invoke returns callback result'),
    ht_testResult(exposedResult, '${expectedFromTs}', 'public goTo property remains callable')
  ]);
}
`
      ),
    ]);

    const invokeBrs = getBrsFile(suite.files, 'source/invoke.brs');
    expect(invokeBrs).toContain('"goTo":');
    expect(invokeBrs).not.toMatch(/function\s*\(\s*goTo\b/);
    expect(invokeBrs).not.toMatch(/^\s*box\s*=/m);
  });

  it('preserves public property names across ordinary, shorthand, and aliased properties', async () => {
    const runTs = (goTo: () => string) => {
      const shorthand = { goTo };
      const ordinary = { goTo: goTo };
      const aliasedValue = { action: goTo };
      const { goTo: extracted } = shorthand;
      const { goTo: fromOrdinary } = ordinary;
      const { action: step } = aliasedValue;
      const { goTo: reExtracted } = { goTo: () => 'Two' };
      const readShorthandLocal = (input: { goTo: () => string }) => {
        const { goTo } = input;
        return goTo();
      };
      const readDefaultedShorthand = (input: { goTo?: () => string }) => {
        const { goTo = () => 'Fallback' } = input;
        return goTo();
      };
      const readDestructuredParam = ({ goTo: next, label: box }: { goTo: () => string; label: string }) =>
        next() + ':' + box;
      const readShorthandParam = ({ goTo }: { goTo: () => string }) => goTo();
      return [
        shorthand.goTo(),
        ordinary.goTo(),
        aliasedValue.action(),
        extracted(),
        fromOrdinary(),
        step(),
        reExtracted(),
        readShorthandLocal(shorthand),
        readDefaultedShorthand({}),
        readDestructuredParam({ goTo, label: 'Slide' }),
        readShorthandParam({ goTo }),
      ].join('|');
    };
    const expectedFromTs = runTs(() => 'One');

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/props.ts',
        `export function readDestructuredParam({ goTo: next, label: box }: { goTo: () => string; label: string }) {
  return next() + ':' + box;
}

export function readShorthandParam({ goTo }: { goTo: () => string }) {
  return goTo();
}

export function readShorthandLocal(input: { goTo: () => string }) {
  const { goTo } = input;
  return goTo();
}

export function readDefaultedShorthand(input: { goTo?: () => string }) {
  const { goTo = () => 'Fallback' } = input;
  return goTo();
}

export function exerciseProperties(goTo: () => string) {
  const shorthand = { goTo };
  const ordinary = { goTo: goTo };
  const aliasedValue = { action: goTo };
  const { goTo: extracted } = shorthand;
  const { goTo: fromOrdinary } = ordinary;
  const { action: step } = aliasedValue;
  const { goTo: reExtracted } = { goTo: () => 'Two' };

  return [
    shorthand.goTo(),
    ordinary.goTo(),
    aliasedValue.action(),
    extracted(),
    fromOrdinary(),
    step(),
    reExtracted(),
    readShorthandLocal(shorthand),
    readDefaultedShorthand({}),
    readDestructuredParam({ goTo, label: 'Slide' }),
    readShorthandParam({ goTo }),
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { exerciseProperties } from './props';

function _main() {
  const actual = exerciseProperties(() => 'One');
  ht_return([
    ht_testResult(actual, '${expectedFromTs}', 'ordinary, shorthand, and aliased properties agree with TypeScript')
  ]);
}
`
      ),
    ]);

    const propsBrs = getBrsFile(suite.files, 'source/props.brs');
    expect(propsBrs).toContain('"goTo":');
    expect(propsBrs).toContain('"action":');
  });

  it('disambiguates local names that only differ in case, including reserved words and closures', async () => {
    const runCaseTs = (item: string) => {
      const Item = item.toUpperCase();
      const value = 'lower';
      const Value = 'UPPER';
      const box = 'b1';
      const Box = 'B2';
      let count = 1;
      let Count = 10;
      const readClosed = () => `${item}:${Item}:${value}:${Value}:${box}:${Box}`;
      const bump = () => {
        count += 1;
        Count += 10;
      };
      bump();
      return `${readClosed()}:${count}:${Count}`;
    };
    const expectedFromTs = runCaseTs('one');

    await transpileAndRunBrs([
      new HsTestFile(
        'source/case_locals.ts',
        `export function pairParams(item: string, Item: string) {
  return item + ':' + Item;
}

export function runCase(item: string) {
  const Item = item.toUpperCase();
  const value = 'lower';
  const Value = 'UPPER';
  const box = 'b1';
  const Box = 'B2';
  let count = 1;
  let Count = 10;
  const readClosed = () => item + ':' + Item + ':' + value + ':' + Value + ':' + box + ':' + Box;
  const bump = () => {
    count += 1;
    Count += 10;
  };
  bump();
  return readClosed() + ':' + count + ':' + Count;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { pairParams, runCase } from './case_locals';

function _main() {
  ht_return([
    ht_testResult(pairParams('lower', 'UPPER'), 'lower:UPPER', 'case-differing parameters stay distinct in BRS'),
    ht_testResult(runCase('one'), '${expectedFromTs}', 'case-differing locals stay distinct in BRS')
  ]);
}
`
      ),
    ]);
  });

  it('supports reserved locals in arrows, loops, catch clauses, ternaries, and class methods/constructors', async () => {
    class HolderTs {
      constructor(public box?: string) {}
      runWith(goTo: (step: number) => string) {
        let total = '';
        for (const end of [1, 2]) {
          total += goTo(end);
        }
        try {
          throw new Error('err');
        } catch (rem) {
          total += ':' + (rem as Error).message;
        }
        const m = this.box ? this.box : 'fallback';
        return total + ':' + m;
      }
    }
    const expectedFromTs = new HolderTs('kept').runWith((step) => `s${step}`);

    await transpileAndRunBrs([
      new HsTestFile(
        'source/constructs.ts',
        `export class Holder {
  constructor(public box?: string) {}

  runWith(goTo: (step: number) => string) {
    let total = '';
    for (const end of [1, 2]) {
      total += goTo(end);
    }
    try {
      throw new Error('err');
    } catch (rem) {
      total += ':' + (rem as Error).message;
    }
    const m = this.box ? this.box : 'fallback';
    return total + ':' + m;
  }
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { Holder } from './constructs';

function _main() {
  const holder = new Holder('kept');
  const actual = holder.runWith((step) => 's' + step);
  ht_return([
    ht_testResult(actual, '${expectedFromTs}', 'reserved locals work across constructs and keep this/m intact')
  ]);
}
`
      ),
    ]);
  });

  it('avoids collisions with user locals named hs_local_* and nested closure case-colliding locals', async () => {
    const outerTs = (item: string) => {
      const hs_local_box = 'user-prefixed';
      const box = 'reserved-box';
      const makeInner = () => {
        const Item = item.toUpperCase();
        return () => `${hs_local_box}:${box}:${item}:${Item}`;
      };
      return makeInner()();
    };
    const expectedFromTs = outerTs('slide');

    await transpileAndRunBrs([
      new HsTestFile(
        'source/nested.ts',
        `export function outer(item: string) {
  const hs_local_box = 'user-prefixed';
  const box = 'reserved-box';
  const makeInner = () => {
    const Item = item.toUpperCase();
    return () => hs_local_box + ':' + box + ':' + item + ':' + Item;
  };
  return makeInner()();
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { outer } from './nested';

function _main() {
  ht_return([
    ht_testResult(outer('slide'), '${expectedFromTs}', 'prefixed user locals and nested case-colliding closures stay distinct')
  ]);
}
`
      ),
    ]);
  });

  it('keeps HS-1027 diagnostics for reserved names at public BrightScript boundaries', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
class Box {
  value = 1;
}
function _main() {
  const b = new Box();
}
`
      ),
    ], /BrightscriptReservedWord.*Box/);

    await transpileAndExpectBrsErrors([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function goTo() {
  return 'One';
}
function _main() {
  goTo();
}
`
      ),
    ], /BrightscriptReservedWord.*goTo/);

    await transpileAndExpectBrsErrors([
      new HsTestFile(
        'source/mod.ts',
        `export const box = 'One';
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { box } from './mod';
function _main() {
  ht_return([ht_testResult(box, 'One')]);
}
`
      ),
    ], /BrightscriptReservedWord.*box/);
  });
});
