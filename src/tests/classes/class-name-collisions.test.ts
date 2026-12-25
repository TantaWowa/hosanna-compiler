import { expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

it.each([false, true])('keeps case-distinct class references separate (reversed: %s)', async reversed => {
  const classes = [
    'export class Row { static tag = 10; value() { return 1; } }',
    'export class row { static tag = 20; value() { return 2; } }',
  ];
  const file = new HsTestFile('source/rows.ts', `
    ${(reversed ? classes.reverse() : classes).join('\n')}
    const row_3 = 9;
    export class Child extends row {}
    export class Row_2 { value() { return 3; } }
    export function values() {
      const First = Row;
      const Second = row;
      const child = new Child();
      return [new First().value(), new Second().value(), new Row_2().value(), child.value(),
        child instanceof row, child instanceof Row, Row.tag, row.tag, row_3];
    }
  `);
  await transpileAndRunBrs([
    file,
    new HsTestFile('source/main.ts', `// hs:no-module
      import { values, Row as Upper, row as Lower } from './rows';
      function _main() {
        const a: () => Upper = hs_getClassByName("Row");
        const b: () => Lower = hs_getClassByName("row");
        ht_return({ values: values(), direct: [new Upper().value(), new Lower().value()], reflected: [a().value(), b().value()] });
      }
    `),
  ], { values: [1, 2, 3, 2, true, false, 10, 20, 9], direct: [1, 2], reflected: [1, 2] }, true, undefined, true);
  expect(file.hsFile.transpiledCode).toContain('function __Row_2_builder()');
  expect(file.hsFile.transpiledCode).toContain('function __row_4_builder()');
});

it('keeps aliased constructors in separate modules independently callable', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/first.ts', 'export class Row { value() { return 3; } }'),
    new HsTestFile('source/second.ts', 'export class row { value() { return 5; } }'),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Row as A } from './first';
      import { row as B } from './second';
      function _main() {
        ht_return({ values: [new A().value(), new B().value()] });
      }
    `),
  ], { values: [3, 5] });
});

it('preserves ordinary class builders and calls', async () => {
  const file = new HsTestFile('source/models.ts', 'export class Model { value() { return 7; } }');
  await transpileAndRunBrs([
    file,
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Model } from './models';
      function _main() { ht_return({ value: new Model().value() }); }
    `),
  ], { value: 7 });
  expect(file.hsFile.transpiledCode).toContain('function __Model_builder()');
  expect(file.hsFile.transpiledCode).toContain('instance = __Model_builder()');
});

it('keeps case-distinct classes callable in a no-module source', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/main.ts', `// hs:no-module
      class Row { value() { return 3; } }
      class row { value() { return 5; } }
      function _main() { ht_return({ values: [new Row().value(), new row().value()] }); }
    `),
  ], { values: [3, 5] });
});

it('preserves case-distinct class names through aliases and namespace references', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/rows.ts', `
      export class Row { value() { return 3; } }
      export class row { value() { return 5; } }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Row as A, row as B } from './rows';
      import * as rows from './rows';
      function _main() {
        const x = new rows.Row();
        const y = new rows.row();
        ht_return({ values: [
          x.value(), y.value(), x instanceof A, x instanceof B, y instanceof A, y instanceof B,
          y instanceof rows.row, new rows["row"]().value()
        ] });
      }
    `),
  ], { values: [3, 5, true, false, false, true, true, 5] }, true, undefined, true);
});

it('inherits from the class selected by an import alias', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/bases.ts', `
      export class Row { value() { return 3; } }
      export class row { value() { return 5; } }
    `),
    new HsTestFile('source/child.ts', `
      import { row as Base } from './bases';
      export class Child extends Base {}
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { Child } from './child';
      import { Row, row } from './bases';
      function _main() {
        const child = new Child();
        ht_return({ values: [child.value(), child instanceof row, child instanceof Row] });
      }
    `),
  ], { values: [5, true, false] }, true, undefined, true);
});

it('resolves the same imported constructor alias independently in each module without a collision', async () => {
  await transpileAndRunBrs([
    new HsTestFile('source/models.ts', 'export class First {} export class Second {}'),
    new HsTestFile('source/first.ts', `
      import { First as Kind } from './models';
      export function isFirst(value: unknown) { return value instanceof Kind; }
    `),
    new HsTestFile('source/second.ts', `
      import { Second as Kind } from './models';
      export function isSecond(value: unknown) { return value instanceof Kind; }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { First, Second } from './models';
      import { isFirst } from './first';
      import { isSecond } from './second';
      function _main() {
        const a = new First();
        const b = new Second();
        ht_return({ values: [isFirst(a), isFirst(b), isSecond(a), isSecond(b)] });
      }
    `),
  ], { values: [true, false, false, true] }, true, undefined, true);
});

it.each([false, true])('resolves namespace constructors and checks identity (collision: %s)', async collision => {
  await transpileAndRunBrs([
    new HsTestFile('source/models.ts', 'export class row { read() { return 4; } } export class Other {}'),
    new HsTestFile('source/side.ts', collision ? 'export class Row {}' : 'export class Control {}'),
    new HsTestFile('source/probe.ts', `
      import * as lib from './models';
      export function check() {
        const x = new lib.row();
        const y = new lib.Other();
        return [x.read(), x instanceof lib.row, x instanceof lib.Other, y instanceof lib.row, y instanceof lib.Other];
      }
    `),
    new HsTestFile('source/main.ts', `// hs:no-module
      import { check } from './probe';
      function _main() { ht_return({ values: check() }); }
    `),
  ], { values: [4, true, false, false, true] }, true, undefined, true);
});
