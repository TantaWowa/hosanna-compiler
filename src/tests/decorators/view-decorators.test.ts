import { describe, expect, it } from 'vitest'
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('View decorators', async () => {
  describe('layoutState', async () => {
    it('does nothing with default values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { View } from './View';
              function _main() {
                const v= new View();

                ht_return([
                  ht_testResult(v.name, 'sample'),
                  ht_testResult(v.age, 47),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
            export function state(target: any, propertyKey: string): void {
              // This decorator intentionally does nothing at runtime
            }
              export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
            export class View {
              state = {
                name: 'sample',
                age: 47,
              };

              @layoutState name = 'sample';
              @layoutState age = 47;

              getField(field: string) {
                return this.state[field];
              }

              setField(field: string, value: any) {
                this.state[field] = value;
              }

              makeDirty(field: string) {
              }
            }
            `),
      ]);

    });
    it('replaces own refs with getField and setField', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            import { View } from './View';
              function _main() {
                const v= new View();
                v.doUpdates();

                ht_return([
                  ht_testResult(v.name, 'fred'),
                  ht_testResult(v.age, 48),
                ]);
              }
            `),
        new HsTestFile('source/View.ts',
          `
            export function state(target: any, propertyKey: string): void {
              // This decorator intentionally does nothing at runtime
            }
            export function layoutState(target: any, propertyKey: string): void {
              // This decorator intentionally does nothing at runtime
            }
            export class View {
              state = {
                name: 'sample',
                age: 47,
              };

              @layoutState name = 'sample';
              @layoutState age = 47;

              doUpdates() {
                console.info('>>>> doing updates');
                this.name = 'fred';
                this.age = 48;
                console.info(this.name, this.age);
              }
              getField(field: string) {
                return this.state[field];
              }
              setLayoutField(field: string, value: any) {
                this.state[field] = value;
              }

              makeDirty(field: string) {
              }
            }
            `),
      ]);
    });

    it('supports getting value from state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();

              ht_return([
                ht_testResult(v.name, 'sample'),
                ht_testResult(v.age, 47),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }

            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('supports boolean state fields on this with hs_truthy wrapping in comparisons', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
          function _main() {
            const v = new View();
            v.configure(); // Call the configure method to set up and modify visible

            ht_return([
              ht_testResult(v.isFalse, false, 'isFalse'),  // Adjusted expectation
              ht_testResult(v.isTrue, true, 'isTrue'),     // Adjusted expectation
              ht_testResult(v.visible, true, 'updated visible check'),
            ]);
          }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
          state = {
            name: 'sample',
            age: 47,
            visible: true,
            canFocus: false,
            isTrue: false,
            isFalse: false
          };

            @layoutState name = 'sample';
            @layoutState age = 47;
            @layoutState visible = true;
            @layoutState canFocus = false;
            @layoutState isTrue = false;  // Add isTrue as a state field
            @layoutState isFalse = false; // Add isFalse as a state field

            getField(field: string) {
              return this.state[field];
            }

            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }

            configure() {
              if (!this.visible) { // Should use hs_truthy in transpiled output
                this.setLayoutField('isFalse', true);
              }
              if (this.visible) { // Should use hs_truthy in transpiled output
                this.setLayoutField('isTrue', true);
              }
              this.setLayoutField('visible', true); // Update visible using setter
            }
          }
          `),
      ]);
    });

    it('supports boolean state fields with hs_truthy wrapping in comparisons', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
          function _main() {
            const v = new View();

            let isFalse = false;
            let isTrue = false;
            if (!v.visible) { // Should still use hs_truthy
            isFalse = true;
            }
            if (v.visible) { // Should still use hs_truthy
              isTrue = true;
            }

            v.visible = true;

            ht_return([
              ht_testResult(isFalse, true, 'isFalse'),
              ht_testResult(isTrue, false, 'isTrue'),
              ht_testResult(v.visible, true, 'updated canFocus if check'),
            ]);
          }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
            };

            @layoutState name = 'sample';
            @layoutState age = 47;
            @layoutState visible = true;
            @layoutState canFocus = false;

            getField(field: string) {
              return this.state[field];
            }

            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }

          }
          `),
      ]);
    });

    it('supports setting value of one state field to  value of another, on this', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              v.doUpdates();

              ht_return([
                ht_testResult(v.name, '47'),
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            doUpdates() {
              this.name = \`\${this.age}\`;
              this.age = 48;
            }
            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('supports setting value of one state field to  value of another, on another object, i.e. from main', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              console.info('>>>> before', v.name, v.age);
              v.name = \`\${v.age}\`;
              v.age = 48;

              console.info('>>>> after', v.name, v.age);

              ht_return([
                ht_testResult(v.name, '47'),
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('supports declaring field with values to another variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              const name = v.name;
              const age = v.age;

              ht_return([
                ht_testResult(name, 'sample'),
                ht_testResult(age, 47),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('supports assigning state value to existing local let variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              let name = 'fred';
              let age = 48;
              name = v.name;
              age = v.age;

              ht_return([
                ht_testResult(name, 'sample'),
                ht_testResult(age, 47),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });


    it('supports updateEsxpression on state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              v.age = 48;


              ht_return([
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('throws unsupported diagnostic when doing update operation on a string state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              // @ts-expect-error
              v.name++;
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @layoutState name = 'sample';
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });

    it('throws unsupported diagnostic when doing update operation on a boolean state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              // @ts-expect-error
              v.isEnabled++;
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              isEnabled: true,
              age: 47,
            };

            @layoutState isEnabled = true;
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });
    it('throws unsupported diagnostic when doing update operation on a non-number/string/boolean state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              // @ts-expect-error
              v.isEnabled++;
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              isEnabled: [],
              age: 47,
            };

            @layoutState isEnabled = [];
            @layoutState age = 47;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });
    //END layoutState
  });

  describe('state', async () => {

    it('does nothing with default values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();

              ht_return([
                ht_testResult(v.name, 'sample'),
                ht_testResult(v.age, 47),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @state name = 'sample';
            @state age = 47;

            getField(field: string) {
              return this.state[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);

    });
    it('replaces own refs with getField and setField', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              v.doUpdates();

              ht_return([
                ht_testResult(v.name, 'fred'),
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export class View {
            state = {
              name: 'sample',
              age: 47,
            };

            @state name = 'sample';
            @state age = 47;

            doUpdates() {
              console.info('>>>> doing updates');
              this.name = 'fred';
              this.age = 48;
              console.info(this.name, this.age);
            }
            getField(field: string) {
              return this.state[field];
            }
            setField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });
    it('replaces own refs with getField and setField AND DOES NOT BREAK IF THERE ARE COMMENTS', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              v.doUpdates();

              ht_return([
                ht_testResult(v.name, 'fred'),
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        new HsTestFile('source/api.ts', `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function layoutState(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export function view(viewName: string) {
              return function (target: unknown) {
            };
          }
          `),
        new HsTestFile('source/View.ts',
          `
          import { state, view, layoutState } from './api';


          class BaseView {
            state = {}
          }

          /**
           * some comment that will stop this view from transpiling .getField, in the wild
           */
          @view('MyView')
          export class View extends BaseView {
            @state name = 'sample';
            @state age = 47;

            doUpdates() {
              console.info('>>>> doing updates');
              this.name = 'fred';
              this.age = 48;
              console.info(this.name, this.age);
            }

            // ***************************************************************************
            // * These methods will not call before each rerender
            // ***************************************************************************

            // ***************************************************************************
            getField(field: string) {
              return this.state[field];
            }
            setField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `),
      ]);
    });

    it('supports getting value from state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();

            ht_return([
              ht_testResult(v.name, 'sample'),
              ht_testResult(v.age, 47),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }

          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('supports setting value of one state field to  value of another, on this', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            v.doUpdates();

            ht_return([
              ht_testResult(v.name, '47'),
              ht_testResult(v.age, 48),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          doUpdates() {
            this.name = \`\${this.age}\`;
            this.age = 48;
          }
          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('supports setting value of one state field to  value of another, on another object, i.e. from main', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            console.info('>>>> before', v.name, v.age);
            v.name = \`\${v.age}\`;
            v.age = 48;

            console.info('>>>> after', v.name, v.age);

            ht_return([
              ht_testResult(v.name, '47'),
              ht_testResult(v.age, 48),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('supports declaring field with values to another variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            const name = v.name;
            const age = v.age;

            ht_return([
              ht_testResult(name, 'sample'),
              ht_testResult(age, 47),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('supports assigning state value to existing local let variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            let name = 'fred';
            let age = 48;
            name = v.name;
            age = v.age;

            ht_return([
              ht_testResult(name, 'sample'),
              ht_testResult(age, 47),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });


    it('supports updateEsxpression on state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            v.age = 48;


            ht_return([
              ht_testResult(v.age, 48),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('throws unsupported diagnostic when doing update operation on a string state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            // @ts-expect-error
            v.name++;
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });

    it('throws unsupported diagnostic when doing update operation on a boolean state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            // @ts-expect-error
            v.isEnabled++;
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            isEnabled: true,
            age: 47,
          };

          @state isEnabled = true;
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });
    it('throws unsupported diagnostic when doing update operation on a non-number/string/boolean state field', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            // @ts-expect-error
            v.isEnabled++;
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            isEnabled: [],
            age: 47,
          };

          @state isEnabled = [];
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ], /UnsupportedUpdateExpressionOperator.*/);
    });

    it('supports getField in a variable declarator', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View } from './View';
          function _main() {
            const v= new View();
            const name = v.name;
            const age = v.age;

            ht_return([
              ht_testResult(name, 'sample'),
              ht_testResult(age, 47),
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export class View {
          state = {
            name: 'sample',
            age: 47,
          };

          @state name = 'sample';
          @state age = 47;

          getField(field: string) {
            return this.state[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }

          makeDirty(field: string) {
          }
        }
        `),
      ]);
    });

    it('supports direct access to state id in a variable declarator for passed in object, adhering to interface with simple AA and getField/setField', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, ViewState, View } from './View';
          function _main() {
            const v = new View();

            const id = getViewValues(v);

            ht_return([
              ht_testResult(id, 'sample')
            ]);
          }
          function getViewValues(v: IHosannaView) {
            const id = v.id;
            return id;
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
          export interface ViewState {
            canReceiveFocus;
            id;
          }

          export interface IHosannaView {
            state: ViewState;
            id: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class View implements IHosannaView {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field) { // Removed type annotation
              // hs:disable-next-line HS-1163
              return this.state[field];
            }

            setField(field, value) { // Removed type annotation
              // hs:disable-next-line HS-1163
              this.state[field] = value;
            }
          }
        `),
      ]);
    });

    it('supports access to parent state id field, from subclass, via interface reference', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, ViewState, BaseView, SubView } from './View';
          function _main() {
            const v = new SubView();

            const id = getViewValues(v);

            ht_return([
              ht_testResult(id, 'sample')
            ]);
          }
          function getViewValues(v: IHosannaView) {
            const id = v.id;
            return id;
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
          export interface ViewState {
            canReceiveFocus;
            id;
          }

          export interface ISubInterface {
          }
          export interface IOtherInterface {
          }

          export interface IHosannaView {
            state: ViewState;
            id: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class BaseView implements IHosannaView, IOtherInterface {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field) { // Removed type annotation
              // hs:disable-next-line HS-1163
              return this.state[field];
            }

            setField(field, value) { // Removed type annotation
              // hs:disable-next-line HS-1163
              this.state[field] = value;
            }
          }

          export class SubView extends BaseView implements ISubInterface {
          }
        `),
      ]);
    });

    it('supports optional access to parent state id field from subclass via IHosannaView interface', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, TestView, ViewState, BaseView, SubView } from './View';

          function _main() {
            const view: TestView = new TestView();
            const id = view.children[0]?.id;
            const id2 = view.children[0].id;
            ht_return([
              ht_testResult(id, 'sample')
            ]);
          }
          function getViewValues(v: IHosannaView | undefined): string | undefined {
            return v?.id;
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }


          export interface ViewState {
            canReceiveFocus: boolean;
            id: string;
          }

          export interface ISubInterface {
          }
          export interface IOtherInterface {
          }

          export interface IHosannaView {
            state: ViewState;
            id: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class BaseView implements IHosannaView, IOtherInterface {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field: string) { // Added type annotation for clarity
              return this.state[field];
            }

            setField(field: string, value: any) { // Added type annotation for clarity
              this.state[field] = value;
            }
          }


          export class TestView extends BaseView {
            children: IHosannaView[] = [new SubView()];
          }

          export class SubView extends BaseView implements ISubInterface {
          }
        `),
      ]);
    });

    it('supports optional access to state closure', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { TestView } from './View';

          function _main() {
            const view: TestView = new TestView();
            const result = view.processResult?.(view);
            const result2 = view.processResult!(view); //not supported
            view.doSomething();

            ht_return([
              ht_testResult(view.getField('id'), 'sample')
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }

          export type ViewEventHandler<T extends TestView> = (event: T) => string;

          export interface ViewState {
            processResult?: ViewEventHandler<TestView>;
            id: string;
          }

          export class TestView {
            @state processResult?: ViewEventHandler<TestView> = (event: TestView) => {
              return event.constructor.name;
            };

            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field: string) {
              return this.state[field] ?? this[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

            doSomething() {
              this.processResult?.(this);
            }
          }


        `),
      ], /NonNullOperatorOnCallExpressionIsNotSupported.*/);
    });

    it('supports optional access to state closure - statements', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { TestView } from './View';

          function _main() {
            const view: TestView = new TestView();
            view.processResult?.(view);
            view.processResult!(view);
            view.doSomething();

            ht_return([
              ht_testResult(view.getField('id'), 'sample')
            ]);
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }

          export type ViewEventHandler<T extends TestView> = (event: T) => string;

          export interface ViewState {
            processResult?: ViewEventHandler<TestView>;
            id: string;
          }

          export class TestView {
            @state processResult?: ViewEventHandler<TestView> = (event: TestView) => {
              return event.constructor.name;
            };

            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field: string) {
              return this.state[field] ?? this[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

            doSomething() {
              this.processResult?.(this);
            }
          }


        `),
      ], /NonNullOperatorOnCallExpressionIsNotSupported.*/);
    });




    it('supports optional access to parent state id field from subclass via IHosannaView interface with generics', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, ViewState, BaseView, SubView, ISGNGroup } from './View';
          class TestView<T extends ViewState> extends BaseView<T, ISGNGroup> {
            // @ts-expect-error
            children: IHosannaView<T>[] = [new SubView() as IHosannaView<T>];
          }
          function _main() {
            const view = new TestView<ViewState>();
            const a:IHosannaView<ViewState> = view.children[0];
            console.info(a.id);
            const b:IHosannaView<ViewState> = view.children[0];
            console.info(b.id);

            const id = view.children[0]?.id;
            const id2  = view.children[0].id;
            const id3  = (view.children[0] as IHosannaView<ViewState>).id;
            const id4  = (view.children[0] as TestView<ViewState>).id;
            ht_return([
              ht_testResult(true, true),
              ht_testResult(id2, 'sample'),
              ht_testResult(id3, 'sample'),
              ht_testResult(id4, 'sample'),
              ht_testResult(getViewValues(view), 'sample'),
            ]);
          }
          function getViewValues<T extends ViewState>(v: IHosannaView<T> | undefined): string | undefined {
            return v?.id;
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export interface ViewState {
            canReceiveFocus: boolean;
            id: string;
          }

          export interface ISGNGroup {
            // Add any properties for ISGNGroup if needed
          }

          export interface IHosannaView<T> {
            state: T;
            id: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class BaseView<T extends ViewState, G> implements IHosannaView<T> {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state: T = {
              id: 'sample',
              canReceiveFocus: false,
            } as T;

            getField(field: string) {
              return this.state[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }
          }

          export class SubView extends BaseView<ViewState, ISGNGroup> {
          }
          `
        ),
      ]);
    });
    //END state
  });

  describe('inject', async () => {
    it('injects a service', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, Service } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const service = new Service();

              // @ts-expect-error
              hs_core_ioc_register("service", service);
              const v= new View();

              ht_return([
                ht_testResult(v.service, service)
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function inject(serviceIdentifier?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class Service {
          }
          export class View {
            @inject() service: Service;
          }
          `)
      ]);
    });

    it('injects a service, using provided key', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, Service } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const service = new Service();

              // @ts-expect-error
              hs_core_ioc_register("authService", service);
              const v= new View();

              ht_return([
                ht_testResult(v.service, service)
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function inject(serviceIdentifier?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class Service {
          }
          export class View {
            @inject('authService') service: Service;
          }
          `)
      ]);
    });


    it('injects in both parent and subclass', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SubView, Service } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const service = new Service();
              const subService = new Service();

              // @ts-expect-error
              hs_core_ioc_register("authService", service);
              // @ts-expect-error
              hs_core_ioc_register("subService", subService);
              const v= new SubView();

              ht_return([
                ht_testResult(v.service, service),
                ht_testResult(v.subService, subService),
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function inject(serviceIdentifier?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class Service {
          }
          export class View {
            @inject('authService') service: Service;
          }

          export class SubView extends View {
              @inject('subService') subService: Service;
          }
          `)
      ]);
    });

    //END inject
  });
  describe('injectFlags', async () => {
    it('injects build config values with injectBuildConfig', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, BuildConfig } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const buildConfig = new BuildConfig();

              // @ts-expect-error
              hs_core_ioc_register("buildConfig", buildConfig);
              const v= new View();

              ht_return([
                ht_testResult(v.url, '1')
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function injectBuildConfig(path?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class BuildConfig {
            getConfig(path: string) {
              if (path === 'url1') {
                return '1';
              }
            }
          }
          export class View {
            @injectBuildConfig('url1') url: string;
          }
          `)
      ]);
    });

    it('warns that injectFlag is deprecated', async () => {
      const builder = new ProgramBuilder();
      await builder.runTestFiles([
        new HsTestFile('source/View.ts',
          `
          export function injectFlag(path?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class View {
            @injectFlag('url1') url: string;
          }
          `)
      ], false);

      expect(builder.program.getDiagnostics().map((diagnostic) => diagnostic.code)).toContain(
        HsDiagnosticCode.DeprecatedInjectFlagDecorator
      );
    });

    it('warns that AppUtils.getDebugFlag is deprecated', async () => {
      const builder = new ProgramBuilder();
      await builder.runTestFiles([
        new HsTestFile('source/main.ts',
          `
          export class AppUtils {
            static getDebugFlag<T>(path: string): T {
              return undefined as T;
            }
          }

          const host = AppUtils.getDebugFlag<string>('remoteDebug.host');
          `)
      ], false);

      expect(builder.program.getDiagnostics().map((diagnostic) => diagnostic.code)).toContain(
        HsDiagnosticCode.DeprecatedGetDebugFlagApi
      );
    });

    it('injects a flag', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, DeveloperUtils } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const developerUtils = new DeveloperUtils();

              // @ts-expect-error
              hs_core_ioc_register("developerUtils", developerUtils);
              const v= new View();

              ht_return([
                ht_testResult(v.url, '1')
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function injectFlag(path?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class DeveloperUtils {
            getFlag(path: string) {
              if (path  === 'url1') {
                return '1';
              } else if (path === 'url2') {
                return '2';
              }
            }
          }
          export class View {
            @injectFlag('url1') url: string;
          }
          `)
      ]);
    });


    it('injects in both parent and subclass', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SubView, View, DeveloperUtils } from './View';
            function _main() {
              // @ts-expect-error
              hs_core_init();
              const developerUtils = new DeveloperUtils();

              // @ts-expect-error
              hs_core_ioc_register("developerUtils", developerUtils);

              const v= new View();
              const v2= new SubView();

              ht_return([
                ht_testResult(v.url, '1', 'view'),
                ht_testResult(v2.url, '2', 'subView'),
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function injectFlag(path?: string) {
            return function (target: any, key?: string): void {
            }
          }

          export class DeveloperUtils {
            getFlag(path: string) {
              if (path  === 'url1') {
                return '1';
              } else if (path === 'url2') {
                return '2';
              }
            }
          }
          export class View {
            @injectFlag('url1') url: string;
          }

          export class SubView extends View {
              @injectFlag('url2') url: string;
          }
          `)
      ]);
    });

    //END inject
  });
  describe('injectObservable', async () => {
    it('injects an observable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/View.ts',
          `
              export function observable(fields?: string[]) {
      return function (target: any, key?: string): void {
      }
    }
      export function observableField(target: any, key: string): void;
      export function observableField(alwaysNotify?: boolean): (target: any, key: string) => void;
      export function observableField(
        targetOrAlwaysNotify?: any,
        key?: string
      ): void | ((target: any, propertyKey: string) => void) {
        if (arguments.length >= 2 && typeof key === 'string') {
          return;
        }
        return function (target: any, propertyKey: string): void {
        };
      }

        export function state(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
        export function layoutState(target: any, propertyKey: string): void {
          // This decorator intentionally does nothing at runtime
        }
            export function injectObservable(serviceIdentifier?: string) {
              return function (target: any, key?: string): void {
              }
            }

            export class Person {
      state = {
        name: ''
      };

      @observableField name = '';

      getField(field: string) {
        return this.state[field];
      }

      setField(field: string, value: any) {
        this.state[field] = value;
      }
    }

        export class View {
          state = {
          };

          @injectObservable() person: Person;

          getField(field: string) {
          //note - safe setting will cause an infinite loop here, so we have to cast to simple keyed access here.
            //  return this.state[field];
            // return this.state[field] ?? this[field];
            return this.state[field] ?? (this as Record<string, unknown>)[field];
          }
          setField(field: string, value: any) {
            this.state[field] = value;
          }
              _registeredKey = '';
              _updateKey = '';
            _registeredFields = [];
            _updateValue = undefined;

//tracking
              registerObservableField(key: string, fields: string[]) {
                this._registeredKey = key;
                this._registeredFields = fields;
              }

                updateObservable(key: string, value: any) {
                  this._updateKey = key;
                  this._updateValue = value;
                }

            makeDirty(field: string) {
            }
          getValue(): any {
            return {};
          }
        }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { View, Person } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const person = new Person();

            // @ts-expect-error
            hs_core_ioc_register("person", new Person());
            const v = new View();
            const p = v.person;
            console.info('===> p ', p);
            p.name = 'sample2';
            v.person.name = 'sample';

            ht_return([
              ht_testResult(true, true),
              ht_testResult(v.person.name, 'sample')
            ]);
          }
        `),
      ]);
    });

    //END injectObservable
  });

  describe('observable', async () => {

    it('transpiles simple observable class', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { SimpleObservable } from './SimpleObservable';
            function _main() {
              const o = new SimpleObservable();
              o.counter = 1;
              o.name = 'Fred';
              o.counter++;
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewTestFile(),
        new HsTestFile('source/SimpleObservable.ts',
          `
          import { observableField } from './View';

export class SimpleObservable {
  @observableField
  counter = 0;

  @observableField
  name = 'John Doe';

  //hsObservable
  setField(field: string, value: any) {
    //note - safe setting will cause an infinite loop here, so we have to cast to simple keyed access here.
    // this[field] = value;
    (this as Record<string, unknown>)[field] = value;
  }
  getField(field: string) {
    //note - safe setting will cause an infinite loop here, so we have to cast to simple keyed access here.
    // return this[field];
    return (this as Record<string, unknown>)[field];
  }

  resetCounter() {
    this.counter = 0;
  }
}
        `),
      ]);
    });
    it('replaces own refs with getField and setField', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();
              v.doUpdates();

              ht_return([
                ht_testResult(v.person.name, 'fred'),
                ht_testResult(v.age, 48),
              ]);
            }
          `),
        getViewTestFile(),
      ]);
    });

    it('passes along fields to observe', async () => {
      await transpileAndRunBrs([
        getViewTestFile(),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View } from './View';
            function _main() {
              const v= new View();

              ht_return([
                ht_testResult(v._registeredKey, 'person', 'registeredKey'),
                ht_testResult(v._registeredFields, ['name'], 'registeredFields'),

                ht_testResult(v._updateKey, 'person', 'updateKey'),
                ht_testResult(v._updateValue.constructorName, 'Person', 'updateValue'),
                ]);
                }
          `),
      ]);
    });


    describe('observableField', async () => {
      it('replaces refs to an observable field with   getField and setField', async () => {
        const result = await transpileAndRunBrs([
          getViewTestFile(),
          new HsTestFile('source/main.ts',
            `// hs:no-module
          import { View, Person } from './View';
            function _main() {
              const v = new View();
              v.person = new Person();
              const p = v.person;
              console.info('===> p ', p);
              p.name = 'sample2';
              v.person.name = 'sample';

              ht_return([
                ht_testResult(true, true),
                ht_testResult(v.person.name, 'sample')
              ]);
            }
          `),
        ]);
        const viewSource = result.files.find(f => f.path.endsWith('View.brs')).contents;
        expect(viewSource).toContain('setObservableStateField("person"');
        expect(viewSource).not.toContain('setObserverableStateField');
      });

      it('observableField(alwaysNotify): only true adds onlyNotifyOnChangeKeys entry', async () => {
        await transpileAndRunBrs([
          getViewTestFile(),
          new HsTestFile('source/main.ts',
            `// hs:no-module
          import { NotifySubject } from './View';
            function _main() {
              const s = new NotifySubject();
              ht_return([
                ht_testResult(s.onlyNotifyOnChangeKeys["b"], true),
                ht_testResult(!s.onlyNotifyOnChangeKeys["a"], true),
                ht_testResult(!s.onlyNotifyOnChangeKeys["c"], true)
              ]);
            }
          `),
        ]);
      });
    });

    //END observable
  });

  describe('platformGlobal', async () => {
    it('injects platformGlobal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, Service } from './View';

            function _main() {

              const fakeGlobal = {
                isFakeGlobal: true
              };
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.fakeGlobal = fakeGlobal;
              // @ts-expect-error
              hs_core_init();
              const service = new Service();

              // @ts-expect-error
              hs_core_ioc_register("service", service);
              const v= new View();

              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(v.global.fakeGlobal, fakeGlobal)
              ]);
            }
          `),

        new HsTestFile('source/View.ts',
          `
          export function platformGlobal(target: any, key: string): void {

          }

          export class Service {
          }
          export class View {
            @platformGlobal global: any;
          }
          `)
      ]);
    });

    //END platformGlobal
  });

  describe('platformAppGlobal', async () => {
    it('injects platformAppGlobal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, Service } from './View';

          function _main() {
            const fakeGlobal = {
              isFakeGlobal: true
            };

            // Simulate Roku's global object
            // @ts-expect-error
            GetGlobalAA().global = {
              fakeGlobal
            };

            // @ts-expect-error
            hs_core_init();
            const service = new Service();

            // @ts-expect-error
            hs_core_ioc_register("service", service);
            const v = new View();

            ht_return([
              ht_testResult(v.global.fakeGlobal, fakeGlobal)
            ]);
          }
          `),

        new HsTestFile('source/View.ts',
          `
          export function platformAppGlobal(target: any, key: string): void {
            // Decorator logic goes here
          }

          export class Service {
          }

          export class View {
            @platformAppGlobal global: { fakeGlobal: { isFakeGlobal: boolean } };
          }
          `)
      ]);
    });

    // END platformAppGlobal
  });


  describe('edge cases that have arisen', async () => {
    it('Handles setter with if statements on this ', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `

          export enum ViewPhase {
            Initial,
            Pending,
            Mounted,
            Unmounted,
            Hibernating,
          }

          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }

          export class BaseClass {
            private _viewPhase: ViewPhase = ViewPhase.Initial;
            state = {
              name: 'sample',
              age: 47,
            };

            @state name = 'sample';
            @state age = 47;

            getField(field: string) {
              return this.state[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

              get viewPhase(): ViewPhase {
                return this._viewPhase;
            }

            set viewPhase(phase: ViewPhase) {
              if (this._viewPhase !== phase) {
                this._viewPhase = phase;
              }
            }

            configure() {
              if(this.viewPhase === ViewPhase.Initial) {
                this.viewPhase = ViewPhase.Pending;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }

          export class Example extends BaseClass {
              configure2() {
              if(this.viewPhase === ViewPhase.Pending) {
                this.viewPhase = ViewPhase.Mounted;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example();
            example.configure();
            example.configure2();
            ht_return([
              ht_testResult(true, true),
              // @ts-expect-error
              ht_testResult(example.viewPhase, ViewPhase.Mounted),
            ]);
          }
          `),
      ]);
    });
    it('can delare a function as view state and set it in constructor ', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Example.ts',
          `

          export enum ViewPhase {
            Initial,
            Pending,
            Mounted,
            Unmounted,
            Hibernating,
          }

          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }

          export class BaseClass {
            private _viewPhase: ViewPhase = ViewPhase.Initial;
            state = {
              name: 'sample',
              age: 47,
            };

            @state name = 'sample';
            @state age = 47;

            getField(field: string) {
              return this.state[field];
            }

            setField(field: string, value: any) {
              this.state[field] = value;
            }

              get viewPhase(): ViewPhase {
                return this._viewPhase;
            }

            set viewPhase(phase: ViewPhase) {
              if (this._viewPhase !== phase) {
                this._viewPhase = phase;
              }
            }

            configure() {
              if(this.viewPhase === ViewPhase.Initial) {
                this.viewPhase = ViewPhase.Pending;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }

          export class Example extends BaseClass {
              configure2() {
              if(this.viewPhase === ViewPhase.Pending) {
                this.viewPhase = ViewPhase.Mounted;
              }
              const vp = this.viewPhase;
              console.info(\` ViewPhase is \${vp}\`);
            }
          }
          `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Example } from './Example';

          function _main() {
            const example = new Example();
            example.configure();
            example.configure2();
            ht_return([
              ht_testResult(true, true),
              // @ts-expect-error
              ht_testResult(example.viewPhase, ViewPhase.Mounted),
            ]);
          }
          `),
      ]);
    });


    //FIXME - this case is stopping us progressing
    it('supports optional access to function call which is getField', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, TestView, ViewState, BaseView, SubView } from './View';

          function _main() {
            const view: TestView = new TestView();
            const id = view.children[0]?.id;
            console.info('child..... ', view.children[0]);
            const id2 = view.children[0]?.id;

            ht_return([
              ht_testResult(id, undefined)
            ]);
          }
          function getViewValues(v: IHosannaView | undefined): string | undefined {
            return v?.id;
          }
        `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }


          export interface ViewState {
            canReceiveFocus: boolean;
            id: string;
          }

          export interface ISubInterface {
          }
          export interface IOtherInterface {
          }

          export interface IHosannaView {
            state: ViewState;
            id: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class BaseView implements IHosannaView, IOtherInterface {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state = {
              id: 'sample',
              canReceiveFocus: false,
            };

            getField(field: string) { // Added type annotation for clarity
              return this.state[field];
            }

            setField(field: string, value: any) { // Added type annotation for clarity
              this.state[field] = value;
            }
          }


          export class TestView extends BaseView {
            children: IHosannaView[] = [];
          }

          export class SubView extends BaseView implements ISubInterface {
          }
        `),
      ]);
    });
    //FIXME NOW
    it.skip('overrides optional access with !', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }


          export interface ViewState {
            canReceiveFocus: boolean;
            id: string;
            optionalProp?: string;
          }

          export interface ISubInterface {
          }
          export interface IOtherInterface {
          }

          export interface IHosannaView {
            state: ViewState;
            id: string;
            optionalProp?: string;
            getField(field: string): any; // Explicitly include getField in interface
            setField(field: string, value: any): void; // Explicitly include setField in interface
          }

          export class BaseView implements IHosannaView, IOtherInterface {
            @state id = 'notSet';
            @state canReceiveFocus = false;
            state = {
              id: 'sample',
              optionalProp: '',
              canReceiveFocus: false
            };

            getField(field: string) { // Added type annotation for clarity
              return this.state[field];
            }

            setField(field: string, value: any) { // Added type annotation for clarity
              this.state[field] = value;
            }
          }


          export class TestView extends BaseView {
            children: IHosannaView[] = [];
          }

          export class SubView extends BaseView implements ISubInterface {
          }
        `),
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { IHosannaView, TestView, ViewState, BaseView, SubView } from './View';

          function _main() {
            const view: TestView = new TestView();
            let hadError = false;
            try {
            console.info(view.children[0]!.id);
            console.info(view.optionalProp!);
            } catch (e) {
              hadError = true;
            }
            ht_return([
              ht_testResult(hadError, true)
            ]);
          }
          function getViewValues(v: IHosannaView | undefined): string | undefined {
            return v?.id;
          }
        `),
      ]);
    });


  });
});

function getViewTestFile(): HsTestFile {
  return new HsTestFile('source/View.ts',
    `
    export function state(target: any, propertyKey: string): void {
      // This decorator intentionally does nothing at runtime
    }
    export function layoutState(target: any, propertyKey: string): void {
      // This decorator intentionally does nothing at runtime
    }

    export function observable(fields?: string[]) {
      return function (target: any, key?: string): void {
      }
    }
      export function observableField(target: any, key: string): void;
      export function observableField(alwaysNotify?: boolean): (target: any, key: string) => void;
      export function observableField(
        targetOrAlwaysNotify?: any,
        key?: string
      ): void | ((target: any, propertyKey: string) => void) {
        if (arguments.length >= 2 && typeof key === 'string') {
          return;
        }
        return function (target: any, propertyKey: string): void {
        };
      }

      export class NotifySubject {
        onlyNotifyOnChangeKeys: Record<string, boolean> = {};
        state = {
          a: '',
          b: '',
          c: ''
        };

        @observableField() a = '';
        @observableField(true) b = '';
        @observableField(false) c = '';

        getField(field: string) {
          return this.state[field];
        }

        setField(field: string, value: any) {
          this.state[field] = value;
        }
      }

      export class Person {
      state = {
        name: ''
      };

      @observableField name = '';

      getField(field: string) {
        return this.state[field];
      }

      setField(field: string, value: any) {
        this.state[field] = value;
      }
    }

    export class View {
      state = {
        age: 47,
      };

      @observable(['name']) person = new Person();
      @state age = 47;
      _registeredKey!: string;
      _updateKey!: string;
      _registeredFields!: string[];
      _updateValue!: { constructorName: string };

      doUpdates() {
        console.info('>>>> doing updates');
        this.person = new Person();
        this.person.name = 'fred';
        this.age = 48;
        console.info(this.person, this.age);
      }
      getField(field: string) {
        return this.state[field];
      }
      setField(field: string, value: any) {
        this.state[field] = value;
      }

      //tracking
        registerObservableField(key: string, fields: string[]) {
          console.info('>>>> registerObservableField', key, fields);

          this._registeredKey = key;
          this._registeredFields = fields;
        }

          updateObservable(key: string, value: any) {
            console.info('>>>> updateObservable', key, value);
            this._updateKey = key;
            this._updateValue = value;
          }

      setObservableStateField(key: string, value: any) {
        this.state[key] = value;
    }

      makeDirty(field: string) {
      }
    }
    `);
}
