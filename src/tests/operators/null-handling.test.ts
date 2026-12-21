import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('null handling tests', async () => {

  describe('null short-circuit', async () => {

    it('transpiles .ts files, runs on brs-engine and verifies expected output', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const thing = null as any;
            // hs:disable-next-line HS-1163
            console.info(" thing ", thing?.property, thing?.functionCall?.(thing?.[0]?.property, thing?.[0]?.functionCall2?.()));
            // hs:disable-next-line HS-1163
            const a = thing?.[0]?.name;
            console.info('a ', a);
            ht_return([ht_testResult(true, true)]);
          }`),
      ]);
    });

    it('handles nested null coalescing', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj = { a: null, b: { c: null } };
            // hs:disable-next-line HS-1163
            const result: string = obj?.a?.b ?? 'default';
            console.info('result', result);
            ht_return([ht_testResult(result === 'default', true)]);
          }`),
      ]);
    });

    it('handles null coalescing with arrays', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const arr = [null, { name: 'test' }];
            const result = arr[0]?.name ?? 'default';
            console.info('result', result);
            ht_return([
              ht_testResult(result === 'default', true)
            ]);
          }`),
      ]);
    });

    it('handles null coalescing with functions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj = { func: null };
            // hs:disable-next-line HS-1163
            const result: string = obj?.func?.() ?? 'default';
            console.info('result', result);
            ht_return([ht_testResult(result === 'default', true)]);
          }`),
      ]);
    });

    it('handles null coalescing with deeply nested properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const obj = { a: { b: { c: null } } };
            // hs:disable-next-line HS-1163
            const result: string = obj?.a?.b?.c?.d ?? 'default';
            console.info('result', result);
            ht_return([ht_testResult(result === 'default', true)]);
          }`),
      ]);
    });

    it('demonstrates null coalescing statement does not crash on statements', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            const myFoo = null as any;
            // hs:disable-next-line HS-1163
            myFoo?.doThis();
            // hs:disable-next-line HS-1163
            myFoo?.doThis?.();
            console.info('No crash');
            ht_return([ht_testResult(true, true)]);
          }`),
      ]);
    });

    it('Ensures optional method calls on interfaces do not transpile as closures', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `import { FocusableView, IFocusable, KeyEvent } from './focusable';

          // hs:no-module
          function _main(){
            const view: IFocusable | undefined = new FocusableView();
            const keyEvent: KeyEvent = { key: "OK" };
            const items = [[{e:view}]];

            view.onKeyEvent?.(keyEvent);
            const a = view.onKeyEvent?.(keyEvent);
            items?.[0]?.[0]?.e?.onKeyEvent?.(keyEvent);
            console.info('a', view.onKeyEvent?.(keyEvent));
            ht_return([ht_testResult(true, true)]);
          }`
        ),
        new HsTestFile('source/focusable.ts',
          `
          export type KeyEvent = { key: string };
          export interface IFocusable {
            onKeyEvent?(keyEvent: KeyEvent): void;
          }

          export class FocusableView implements IFocusable {
            onKeyEvent(keyEvent: KeyEvent) {
              console.info("Key event received:", keyEvent.key);
            }
          }`
        ),
      ]);
    });

    it('supports null coalescing on closure', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main(){
            // const func: Function = function(){
            //   console.info('no crash');
            // };
            // const func = () =>{
            //   console.info('no crash');
            // };
            // myFoo = {
            //   doThis: func.bind(this)
            // }
            const myFoo = {
              doThis:  () =>{
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                this.value = 10;
              }
            }
            myFoo.doThis();
            myFoo?.doThis?.();
            console.info('No crash');
            ht_return([ht_testResult(true, true)]);
          }`),
      ]);
    })
  });
});
