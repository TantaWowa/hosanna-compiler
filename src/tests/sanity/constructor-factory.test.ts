import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: constructor factories with a later superclass', () => {
  it('preserves explicit child parameters instead of inheriting the base signature', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Child } from './child';
        function _main() {
          const child = new Child(42);
          ht_return([
            ht_testResult(child.value, 42),
            ht_testResult(child.initialized, true),
          ]);
        }
      `),
      new HsTestFile('source/child.ts', `
        import { Base } from './base';
        export class Child extends Base {
          value: number;
          constructor(value: number) {
            super();
            this.value = value;
          }
        }
      `),
      new HsTestFile('source/base.ts', `
        export class Base {
          initialized = false;
          constructor() {
            this.initialized = true;
          }
        }
      `),
    ]);
  });

  it('preserves callback parameter properties and omitted or supplied optional callbacks', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Controls } from './controls';
        function _main() {
          const output = { visible: false };
          const plain = new Controls(() => 50, () => false);
          const observed = new Controls(() => 75, () => true, value => { output.visible = value; });
          plain.notify(true);
          observed.notify(true);
          ht_return([
            ht_testResult(plain.delay(), 50),
            ht_testResult(plain.accessible(), false),
            ht_testResult(observed.delay(), 75),
            ht_testResult(observed.accessible(), true),
            ht_testResult(output.visible, true),
          ]);
        }
      `),
      new HsTestFile('source/controls.ts', `
        import { Base } from './base';
        export class Controls extends Base {
          constructor(
            private readonly delayMs: () => number,
            private readonly screenReader: () => boolean,
            private readonly changed: ((visible: boolean) => void) | undefined = undefined,
          ) {
            super();
          }
          delay(): number { return this.delayMs(); }
          accessible(): boolean { return this.screenReader(); }
          notify(visible: boolean): void { this.changed?.(visible); }
        }
      `),
      new HsTestFile('source/base.ts', `
        export class Base {
          constructor() {}
        }
      `),
    ]);
  });

  it('preserves object parameter properties containing callback outputs', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Marker } from './marker';
        function _main() {
          const output = { value: '' };
          const marker = new Marker({ accepted: value => { output.value = value; } });
          marker.accept('client1');
          ht_return([ht_testResult(output.value, 'client1')]);
        }
      `),
      new HsTestFile('source/marker.ts', `
        import { Base } from './base';
        interface Outputs { accepted: (value: string) => void; }
        export class Marker extends Base {
          constructor(private readonly outputs: Outputs) {
            super();
          }
          accept(value: string): void { this.outputs.accepted(value); }
        }
      `),
      new HsTestFile('source/base.ts', `
        export class Base {
          constructor() {}
        }
      `),
    ]);
  });
});
