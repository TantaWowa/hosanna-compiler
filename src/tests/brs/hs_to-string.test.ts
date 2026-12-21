import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('hs_toString', () => {
  it('formats typed values without losing whitespace, signs, fractions or integer width', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const label = ' tile ';
          const count = -23;
          const wide = 6000000000;
          ht_return([
            ht_testResult(String(''), '', 'empty'),
            ht_testResult(String(label), ' tile ', 'whitespace'),
            ht_testResult(\`\${label}:\${count}\`, ' tile :-23', 'template'),
            ht_testResult(String(0), '0', 'zero'),
            ht_testResult(String(1.25), '1.25', 'fraction'),
            ht_testResult(String(wide), '6000000000', 'wide integer'),
            ht_testResult(String(true), 'true', 'true'),
            ht_testResult(String(false), 'false', 'false')
          ]);
        }
      `)
    ]);
  });

  it('preserves boxed primitives, explicit radix and optional calls', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        declare function hs_toString(value: unknown, radix?: number): string;
        function _main() {
          let boxed: { label: string; count: number; ratio: number; visible: boolean };
          hs_native_roku(\`boxed = parseJson("{""label"":"" hi "",""count"":-9,""ratio"":2.5,""visible"":false}")\`);
          const row: { title?: string } = {};
          ht_return([
            ht_testResult(String(boxed.label), ' hi ', 'boxed string'),
            ht_testResult(String(boxed.count), '-9', 'boxed integer'),
            ht_testResult(String(boxed.ratio), '2.5', 'boxed fraction'),
            ht_testResult(String(boxed.visible), 'false', 'boxed boolean'),
            ht_testResult(hs_toString(255, 16), 'FF', 'explicit hex radix'),
            ht_testResult(hs_toString(255, 10), '255', 'explicit decimal radix'),
            ht_testResult(String(row.title), 'null', 'missing'),
            ht_testResult(row.title?.toString(), undefined, 'optional missing')
          ]);
        }
      `)
    ]);
  });

  it('tracks cycles only within the current array traversal', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const nested = [2, 3];
          const cycle: unknown[] = [];
          cycle.push(cycle);
          const circular = String(cycle);
          cycle.pop();
          ht_return([
            ht_testResult(circular, '[Circular]', 'self reference'),
            ht_testResult(String(cycle), '', 'subsequent conversion'),
            ht_testResult(String([1, nested, true, nested]), '1,[2, 3],true,[2, 3]', 'shared array'),
            ht_testResult(String({ id: 1 }), '[object Object]', 'object'),
            ht_testResult(String([{ id: 1 }]), '{ id : 1 }', 'nested object')
          ]);
        }
      `)
    ]);
  });
});
