import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors } from '../../test-utils/test-utils.js';

/**
 * Tests for the diagnostic: "ClosureCapturesVariableBeforeAssignment" - a closure
 * must not capture a variable that is assigned from the expression that contains it.
 * At closure creation time the variable is uninitialized (e.g. const timerId =
 * setTimeout(() => clearTimeout(timerId), 400)). The fix is to hoist onto an object.
 */
describe('ClosureCapturesVariableBeforeAssignment diagnostic', async () => {
  it('emits error when closure captures variable assigned from enclosing expression (setTimeout pattern)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function setTimeout(cb: () => void, ms: number): number;
declare function clearTimeout(id: number): void;

function _main() {
  // BAD: timerId is assigned from setTimeout, but the callback captures timerId before it's assigned
  const timerId = setTimeout(() => clearTimeout(timerId), 400);
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      /ClosureCapturesVariableBeforeAssignment.*[Hh]oist/
    );
  });

  it('emits error when closure captures variable from register-style API', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function register(cb: () => void): number;
declare function unregister(id: number): void;

function _main() {
  // BAD: id is assigned from register(), but the callback captures id before it's assigned
  const id = register(() => unregister(id));
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      /ClosureCapturesVariableBeforeAssignment.*[Hh]oist/
    );
  });

  it('does NOT emit for closure capturing map callback params (item, index)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const items = [{ id: 1, title: 'a' }];
  const tiles = items.map((item, index) => {
    return { id: item.id, onClick: () => console.info(item, index) };
  });
  ht_return([ht_testResult(true, true)]);
}
`
        ),
      ],
      undefined // no expected errors - params are valid captures
    );
  });

  it('emits error when closure captures self (self-referential toggle pattern)', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
declare function setTimeout(cb: () => void, ms: number): number;

class Foo {
  stickyRowPresent = false;
  resetRows() {}
  debounce(times: number, delay: number) {
    const countInfo = { counter: 0 };
    const toggle = () => {
      this.stickyRowPresent = !this.stickyRowPresent;
      this.resetRows();
      countInfo.counter++;
      if (countInfo.counter < times) setTimeout(toggle, delay);
    };
    toggle();
  }
}
`
        ),
      ],
      /ClosureCapturesVariableBeforeAssignment.*[Hh]oist/
    );
  });
});
