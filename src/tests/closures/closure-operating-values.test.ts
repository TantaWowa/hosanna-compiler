import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('operating on closures values', async () => {

  it('Ensures logical function existence check does not expand into function creation', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { Parent } from './views';

        function _main() {
          const parent = new Parent();

          if (parent.addSubView !== undefined) {  // Should NOT expand to function creation
            parent.addSubView("childView");
          }
          if (parent.addSubView) {  // Should NOT expand to function creation
            parent.addSubView("childView");
          }

          if (parent.addSubView("children")) {  // Should NOT expand to function creation
            console.info('called it');
          }

          ht_return([
            ht_testResult(parent.hasChild, true), // Confirms function was properly called
          ]);
        }
        `
      ),
      new HsTestFile('source/views.ts',
        `export class Parent {
          private children: string[] = [];

          addSubView(child: string) {
            this.children.push(child);
            return true;
          }

          get hasChild(): boolean {
            return this.children.length > 0;
          }
        }
        `
      ),
    ]);
  });
});
