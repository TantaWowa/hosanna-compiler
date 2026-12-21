import { describe, expect, it } from 'vitest'
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('logical expressions', () => {

  describe('boolean only short ciruit tests', async () => {
    describe('simple value assignment short circuit || [boolean receiver enforced]', async () => {
      it('[b] value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: true};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: true};
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: false};
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: true};
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: false};
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `
          )
        ]);
      });

      // These ones don't make sense to type as boolean because they are mixing string/number,
      // so we skip converting those — they are non-boolean value paths.

      // Example: 'string' || 'string2' should still be string, not boolean.

      // If you want me to also convert the "string" and "number" mixed cases to enforce boolean
      // result type (e.g., force hs_truthy on them and ensure result is boolean), let me know and I can do that next.
    });

    describe('[fc] simple value assignment short circuit || [boolean receiver enforced via function call]', async () => {

      it('[b] value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = { a: true};
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = { a: false};
              const v2 = { a: true};
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = { a: false};
              const v2 = { a: false};
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = { a: false};
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnBoolean(value: boolean): boolean {
              return value;
            }

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1 = returnBoolean(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('[array] simple value assignment short circuit || [boolean receiver enforced via boolean array]', async () => {

      it('[b] value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              const results: boolean[] = [];
              // hs:disable-next-line HS-1163
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const results: boolean[] = [];
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = { a: false };
              const results: boolean[] = [];
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const results: boolean[] = [];
              // hs:disable-next-line HS-1163
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true };
              const results: boolean[] = [];
              // hs:disable-next-line HS-1163
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false };
              const results: boolean[] = [];
              // hs:disable-next-line HS-1163
              results.push(v1?.a || v2?.a);

              ht_return([
                ht_testResult(results[0], false),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('[fc] value assignment short circuit || [value chain via function call]', async () => {

      it('[a] value assignment short circuit - first value truthy string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnAny(value: any): any {
              return value;
            }

            function _main() {
              const v1 = { a: "first" };
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const result1 = returnAny(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, "first"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] value assignment short circuit - first value falsy string, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnAny(value: any): any {
              return value;
            }

            function _main() {
              const v1 = { a: "" };
              const v2 = { a: "second" };
              const result1 = returnAny(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, "second"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] value assignment short circuit - first value falsy string, second value falsy string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnAny(value: any): any {
              return value;
            }

            function _main() {
              const v1 = { a: "" };
              const v2 = { a: "" };
              const result1 = returnAny(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, ""),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] value assignment short circuit - first value undefined, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnAny(value: any): any {
              return value;
            }

            function _main() {
              const v1 = undefined;
              const v2 = { a: "second" };
              // hs:disable-next-line HS-1163
              const result1 = returnAny(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, "second"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] value assignment short circuit - first value undefined, second value empty string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function returnAny(value: any): any {
              return value;
            }

            function _main() {
              const v1 = undefined;
              const v2 = { a: "" };
              // hs:disable-next-line HS-1163
              const result1 = returnAny(v1?.a || v2?.a);

              ht_return([
                ht_testResult(result1, ""),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('[interface] assignment short circuit || [boolean context via IBooleanValue]', async () => {

      it('[b] first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IBooleanValue { value: boolean }

            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const obj: IBooleanValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] first false, second true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IBooleanValue { value: boolean }

            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const obj: IBooleanValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] both false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IBooleanValue { value: boolean }

            function _main() {
              const v1 = { a: false };
              const v2 = { a: false };
              const obj: IBooleanValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] first false, second undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IBooleanValue { value: boolean }

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const obj: IBooleanValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] first undefined, second true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IBooleanValue { value: boolean }

            function _main() {
              const v1 = undefined;
              const v2 = { a: true };
              // hs:disable-next-line HS-1163
              const obj: IBooleanValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, true),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('[interface] assignment short circuit || [value chain via IAnyValue]', async () => {

      it('[a] first value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IAnyValue { value: any }

            function _main() {
              const v1 = { a: "hello" };
              const v2 = undefined;
              // hs:disable-next-line HS-1163
              const obj: IAnyValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, "hello"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] first empty string, second string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IAnyValue { value: any }

            function _main() {
              const v1 = { a: "" };
              const v2 = { a: "fallback" };
              const obj: IAnyValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, "fallback"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] both empty strings', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IAnyValue { value: any }

            function _main() {
              const v1 = { a: "" };
              const v2 = { a: "" };
              const obj: IAnyValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, ""),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] first undefined, second string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IAnyValue { value: any }

            function _main() {
              const v1 = undefined;
              const v2 = { a: "fallback" };
              // hs:disable-next-line HS-1163
              const obj: IAnyValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, "fallback"),
              ]);
            }
            `
          )
        ]);
      });

      it('[a] first undefined, second empty string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            interface IAnyValue { value: any }

            function _main() {
              const v1 = undefined;
              const v2 = { a: "" };
              // hs:disable-next-line HS-1163
              const obj: IAnyValue = { value: v1?.a || v2?.a };

              ht_return([
                ht_testResult(obj.value, ""),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('simple value assignment short circuit && [boolean receiver enforced]', async () => {
      it('[b] value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: true};
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false};
              const v2 = { a: true};
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value true, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: false};
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });
      //END simple value assignment short circuit &&
    });

    describe('value assignment short circuit 3 values || [boolean receiver enforced]', async () => {

      it('[b] value assignment short circuit - first value truthy, second and third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';

              // @ts-expect-error
              const result1: boolean = !!(v1 || v2 || v3);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first falsy, second truthy, third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';


              // @ts-expect-error
              const result1: boolean = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first and second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 'third';
              // @ts-expect-error
              const result1: boolean = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - all falsy values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 0;
              // @ts-expect-error
              const result1: boolean = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first undefined, second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 'third';
              const result1: boolean = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first undefined, second falsy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 0;
              const result1: boolean = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object false field, undefined object, final string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = 'hello';
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object false field, undefined object, undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = undefined;
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object false field, undefined object, object false field', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = { a: false };
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a || v2?.a || v3?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      //END value assignment short circuit 3 values ||
    });

    describe('boolean tests with ()', async () => {

      it('[b] simple nested OR inside OR', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = { a: true };
              // hs:disable-next-line HS-1163
              const result1: boolean = (v1?.a || (v2?.a || v3?.a));
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] simple nested AND inside OR', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = { a: false };
              const result1: boolean = (v1?.a || (v2?.a && v3?.a));
              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] simple nested OR inside AND', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              const v3 = { a: true };
              // hs:disable-next-line HS-1163
              const result1: boolean = (v1?.a && (v2?.a || v3?.a));
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] simple nested AND inside AND', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: true };
              const v2 = { a: true };
              const v3 = { a: false };
              const result1: boolean = (v1?.a && (v2?.a && v3?.a));
              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] chained OR and AND with parentheses', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: true };
              const v2 = { a: false };
              const v3 = { a: true };
              const result1: boolean = ((v1?.a || v2?.a) && v3?.a);
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] chained AND and OR with parentheses (false case)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = { a: false };
              const result1: boolean = ((v1?.a && v2?.a) || v3?.a);
              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] nested OR and AND with parentheses (complex true case)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = { a: true };
              const result1: boolean = ((v1?.a || v2?.a) && (v3?.a || v1?.a));
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] nested OR and AND with parentheses (complex false case)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: false };
              const v2 = { a: false };
              const v3 = { a: false };
              const result1: boolean = ((v1?.a || v2?.a) && (v3?.a || v1?.a));
              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] nested with multiple levels of parentheses', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: true };
              const v2 = { a: false };
              const v3 = { a: true };
              const v4 = { a: false };
              const result1: boolean = ((v1?.a && (v2?.a || v3?.a)) || (v4?.a && v1?.a));
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] deep nesting with AND, OR, and parentheses', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const v1 = { a: true };
              const v2 = { a: false };
              const v3 = { a: true };
              const v4 = { a: false };
              const v5 = { a: true };
              const result1: boolean = (((v1?.a && v2?.a) || (v3?.a && v4?.a)) || v5?.a);
              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

    });

    describe('value assignment short circuit 3 values && [boolean receiver enforced]', async () => {

      it('[b] value assignment short circuit - first falsy, stops immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';
              const result1: boolean = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first truthy, second falsy, stops at second', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 0;
              const v3 = 'third';
              const result1: boolean = !!(v1 && v2 && v3);

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - first and second truthy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = false;
              const result1: boolean = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - all truthy values, returns last as true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1: boolean = !!(v1 && v2 && v3);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object field true, object field true, string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: 'valid' };
              const v2 = { a: true };
              const v3 = 'third';
              const result1: boolean = !!(v1?.a && v2?.a && v3);

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object field false, second not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = 'third';
              const result1: boolean = v1?.a && !!v2?.a && !!v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object field true, undefined, not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              const v3 = 'third';

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - object field true, string, false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = 'second';
              const v3 = false;

              // @ts-expect-error
              const result1: boolean = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - undefined field, short-circuits immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = 'second';
              const v3 = 'third';

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      it('[b] value assignment short circuit - undefined field, then true, then string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: undefined };
              const v2 = { a: true };
              const v3 = 'third';

              // @ts-expect-error
              const result1: boolean = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `
          )
        ]);
      });

      //END value assignment short circuit 3 values &&

    });
    //END boolean only short ciruit tests
  });

  describe('[imported-fn] value assignment short circuit || [boolean receiver enforced via imported function]', async () => {

    it('[b] first value true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnBoolean } from './helpers';

          function _main() {
            const v1 = { a: true };
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result = returnBoolean(v1?.a || v2?.a);

            ht_return([ht_testResult(result, true)]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnBoolean(value: boolean): boolean {
            return value;
          }`
        )
      ]);
    });

    it('[b] first false, second true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnBoolean } from './helpers';

          function _main() {
            const v1 = { a: false };
            const v2 = { a: true };
            const result = returnBoolean(v1?.a || v2?.a);

            ht_return([ht_testResult(result, true)]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnBoolean(value: boolean): boolean {
            return value;
          }`
        )
      ]);
    });

    it('[b] both false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnBoolean } from './helpers';

          function _main() {
            const v1 = { a: false };
            const v2 = { a: false };
            const result = returnBoolean(v1?.a || v2?.a);

            ht_return([ht_testResult(result, false)]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnBoolean(value: boolean): boolean {
            return value;
          }`
        )
      ]);
    });

  });

  describe('[imported-fn] value assignment short circuit || [value chain via imported function]', async () => {

    it('[a] first value string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnValue } from './helpers';

          function _main() {
            const v1 = { a: "hello" };
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result = returnValue(v1?.a || v2?.a);

            ht_return([ht_testResult(result, "hello")]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnValue(value: any): any {
            return value;
          }`
        )
      ]);
    });

    it('[a] first empty string, second fallback', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnValue } from './helpers';

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "fallback" };
            const result = returnValue(v1?.a || v2?.a);

            ht_return([ht_testResult(result, "fallback")]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnValue(value: any): any {
            return value;
          }`
        )
      ]);
    });

    it('[a] both empty string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { returnValue } from './helpers';

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "" };
            const result = returnValue(v1?.a || v2?.a);

            ht_return([ht_testResult(result, "")]);
          }
          `
        ),
        new HsTestFile('source/helpers.ts',
          `export function returnValue(value: any): any {
            return value;
          }`
        )
      ]);
    });

  });

  describe('boolean context - logical expressions without chains', async () => {
    it('boolean context - logical expressions without chains (const test)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

        function _main() {
          const forced = false;
          const newFocus = { isDescendantOf: (view: any) => false };
          const context = { isFocusLocked: true, focusLockedView: {} };

          const test: boolean = ((context.isFocusLocked && !forced) && !newFocus.isDescendantOf(context.focusLockedView)) === true;

          ht_return([
            ht_testResult(test, true)
          ]);
        }
        `)
      ]);
    });

    it('boolean context - logical expressions without chains (if statement)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

        function _main() {
          const forced = false;
          const newFocus = { isDescendantOf: (view: any) => false };
          const context = { isFocusLocked: true, focusLockedView: {} };

          let ifResult = "did not run";
          if ((context.isFocusLocked && !forced) && !newFocus.isDescendantOf(context.focusLockedView)) {
            ifResult = "ran";
          }

          ht_return([
            ht_testResult(ifResult, "ran")
          ]);
        }
        `)
      ]);
    });
  });

  describe('value assignment short circuit ||', async () => {
    describe('simple value assignment short circuit ||', async () => {
      it('value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: true};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1: boolean = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: true};
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = { a: false};
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value false, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = { a: false};
            const v2 = undefined;
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, undefined),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value true: any receiver', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: true};
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, true),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: false};
            // hs:disable-next-line HS-1163
            const result1 = v1?.a || v2?.a;

            ht_return([
              ht_testResult(result1, false),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = undefined;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = false;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = true;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = 'string2';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });
      it('value assignment short circuit - first value undefined, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = 'string2';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string2'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value string, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 'string';
            const v2 = 1;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 'string'),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 'string';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 2;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ]);
      });

      it('value assignment short circuit - first value number, second value falsey number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = 0;
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ])
      );

      it('value assignment short circuit - first value number, second value falsey string', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

          function _main() {
            const v1 = 1;
            const v2 = '';
            const result1 = v1 || v2;

            ht_return([
              ht_testResult(result1, 1),
            ]);
          }
          `)
        ])
      );
      //END simple value assignment short circuit ||
    });


    describe('simple value assignment short circuit &&', async () => {
      it('value assignment short circuit - first value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: true};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false};
              const v2 = { a: true};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value true, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true};
              const v2 = { a: false};
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW - this is broken
      it('value assignment short circuit - first value undefined, second value true - any type', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: true};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value undefined, second value false - in boolean context', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1: boolean = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW
      //FIXME NOW - this is broken
      it('value assignment short circuit - first value undefined, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = { a: false};
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = undefined;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = false;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = true;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, true),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = 'string2';
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 'string2'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value string, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'string';
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 1),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value number, second value string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 1;
              const v2 = 'string';
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 'string'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value number, second value number', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 1;
              const v2 = 2;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 2),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first value falsey number, second value number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 0;
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ])
      );

      it('value assignment short circuit - first value falsey string, second value number', async () =>
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 1;
              const result1 = v1 && v2;

              ht_return([
                ht_testResult(result1, ''),
              ]);
            }
            `)
        ])
      );
      // END simple value assignment short circuit &&
    });

    describe('value assignment short circuit 3 values ||', async () => {

      it('value assignment short circuit - first value truthy, second and third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'first'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first falsy, second truthy, third not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first and second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all falsy values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 0;
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first undefined, second falsy, third truthy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 'third';
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first undefined, second falsy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = '';
              const v3 = 0;
              const result1 = v1 || v2 || v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, final string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = 'hello';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, 'hello'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = undefined;
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object false field, undefined object, object false field', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = undefined;
              const v3 = { a: false };
              // hs:disable-next-line HS-1163
              const result1 = v1?.a || v2?.a || v3?.a;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

    });

    describe('value assignment short circuit 3 values &&', async () => {

      it('value assignment short circuit - first falsy, stops immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first truthy, second falsy, stops at second', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 0;
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, 0),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - first and second truthy, third falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = false;
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all truthy values, returns last', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = v1 && v2 && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, object field true, string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: 'valid' };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      //FIXMENOW - Doing primitive short-circuiting on BOOLEAN WHEN ONE OPERAND IS STRING -
      it('value assignment short circuit - object field true, object field true, string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: 'valid' };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field false, second not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: false };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, undefined, not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = undefined;
              const v3 = 'third';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - object field true, string, false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: true };
              const v2 = 'second';
              const v3 = false;
              const result1 = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, false),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - undefined field, short-circuits immediately', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = undefined;
              const v2 = 'second';
              const v3 = 'third';
              // hs:disable-next-line HS-1163
              const result1 = v1?.a && v2 && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - undefined field, then true, then string', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = { a: undefined };
              const v2 = { a: true };
              const v3 = 'third';
              const result1 = v1?.a && v2?.a && v3;

              ht_return([
                ht_testResult(result1, undefined),
              ]);
            }
            `)
        ]);
      });

    });
    //END value assignment

    describe('value assignment short circuit multiple values || with parentheses', async () => {

      it('value assignment short circuit - first value truthy, others in group not evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = 'first';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'first'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - second value truthy, first falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - third value truthy, first and second falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = false;
              const v3 = 'third';
              const result1 = (v1 || v2) || v3;

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - grouped (first || second) is truthy, third ignored', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = 'second';
              const v3 = 'third';
              const result1 = (v1 || v2) || (v3 || 'fourth');

              ht_return([
                ht_testResult(result1, 'second'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - all falsy, return last in group', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = '';
              const v2 = false;
              const v3 = undefined;
              const v4 = null;
              const result1 = (v1 || v2) || (v3 || v4);

              ht_return([
                ht_testResult(result1, null),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - deep grouping, second branch evaluated', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = 'third';
              const v4 = 'fourth';
              const result1 = (v1 || (v2 || (v3 || v4)));

              ht_return([
                ht_testResult(result1, 'third'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - final fallback used after all falsy', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = undefined;
              const v4 = null;
              const v5 = 'final';
              const result1 = (v1 || v2 || v3 || v4 || v5);

              ht_return([
                ht_testResult(result1, 'final'),
              ]);
            }
            `)
        ]);
      });

      it('value assignment short circuit - final fallback used after all falsy with mixed &&', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module

            function _main() {
              const v1 = false;
              const v2 = '';
              const v3 = undefined;
              const v4 = null;
              const v5 = 'final';
              const v6 = 'ignored';

              const result1 = (v1 || v2 && v6 || v3 && v4 || v5);

              ht_return([
                ht_testResult(result1, 'final'),
              ]);
            }
            `)
        ]);
      });

    });
  });

  describe('Roku expression complexity', () => {
    it('uses native logic for an inferred chain of comparisons and preserves grouping', async () => {
      const file = new HsTestFile('source/main.ts', `// hs:no-module
        function marked(x: number, y: number) {
          const result = x >= 0 && x <= 6 && y >= 0 && y <= 6
            && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
          return result;
        }
        function _main() {
          ht_return([
            ht_testResult(marked(-1, 0), false),
            ht_testResult(marked(0, 6), true),
            ht_testResult(marked(1, 3), false),
            ht_testResult(marked(3, 4), true),
            ht_testResult(marked(6, 7), false)
          ]);
        }
      `);
      await transpileAndRunBrs([file]);
      expect(file.hsFile.transpiledCode).toContain('x >= 0 and x <= 6 and y >= 0 and y <= 6 and (x = 0 or x = 6');
      expect(file.hsFile.transpiledCode).not.toContain('hs_logical_');
    });

    it('preserves implicit && precedence after || in comparisons and selected values', async () => {
      const file = new HsTestFile('source/main.ts', `// hs:no-module
        function check(x: number, y: number, a: boolean, b: boolean) {
          const flag = x === 1 || y === 2 && a === b;
          return flag;
        }
        function selectValue(first: string, second: string) {
          return first || second && 'last';
        }
        function _main() {
          ht_return([
            ht_testResult(check(1, 0, true, false), true),
            ht_testResult(check(0, 2, false, false), true),
            ht_testResult(check(0, 2, true, false), false),
            ht_testResult(selectValue('first', 'second'), 'first'),
            ht_testResult(selectValue('', 'second'), 'last'),
            ht_testResult(selectValue('', ''), '')
          ]);
        }
      `);
      await transpileAndRunBrs([file]);
      expect(file.hsFile.transpiledCode).toContain('x = 1 or (y = 2 and a = b)');
    });

    it('compares the entire logical result to a switch discriminant', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function pick(x: number, y: number, value: boolean) {
            switch (value) {
              case x === 1 || y === 2: return 1;
              default: return 0;
            }
          }
          function _main() {
            ht_return([
              ht_testResult(pick(0, 2, false), 0),
              ht_testResult(pick(0, 2, true), 1),
              ht_testResult(pick(0, 0, false), 1)
            ]);
          }
        `),
      ]);
    });

    it('keeps a discarded comparison chain from becoming a BrightScript assignment', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          function bump(state: { calls: number }) {
            state.calls++;
            return state.calls;
          }
          function check(x: number) {
            const state = { calls: 0 };
            x === 1 || bump(state) === 1;
            return [x, state.calls];
          }
          function _main() {
            ht_return([
              ht_testResult(check(1), [1, 0]),
              ht_testResult(check(2), [2, 1])
            ]);
          }
        `),
      ]);
    });

    it('keeps selected values in mixed chains and skips unreachable comparisons', async () => {
      const file = new HsTestFile('source/main.ts', `// hs:no-module
        function bump(state: { calls: number }) {
          state.calls++;
          return state.calls;
        }
        function _main() {
          const state = { calls: 0 };
          const flag = state.calls === 0 || bump(state) > 0;
          const selected = state.calls === 0 && (state.calls < 1 || state.calls > 5) && 'selected';
          const absent: any = undefined;
          const missing = absent && state.calls === 0;
          ht_return([
            ht_testResult(flag, true),
            ht_testResult(state.calls, 0),
            ht_testResult(selected, 'selected'),
            ht_testResult(missing, undefined)
          ]);
        }
      `);
      await transpileAndRunBrs([file]);
      expect(file.hsFile.transpiledCode).toContain('hs_logical_chain(');
    });

    it('still rejects comparison-only chains at the native instruction limit', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/limits.ts', `// hs:no-module
          function check(n: number) {
            const result = ${Array.from({ length: 17 }, (_, i) => 'n === ' + i).join(' || ')};
            return result;
          }
        `),
      ], /LogicalExpressionExceedsLimit: Estimated generated BrightScript complexity 32/);
    });

    it('includes array entries in a validator with seven scalar checks and three grouped checks', async () => {
      const checks = [
        ...Array(7).fill('fieldOk(record.field)'),
        ...[8, 7, 6].map(size => `fieldsOk(record, [${Array(size).fill('"field"').join(', ')}])`),
      ];
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/validator.ts', `// hs:no-module
          function fieldOk(value: unknown): boolean { return value !== undefined; }
          function fieldsOk(record: any, fields: string[]): boolean { return fields.length > 0; }
          function validate(record: any): record is object { return ${checks.join(' && ')}; }
        `),
      ], /LogicalExpressionExceedsLimit: Estimated generated BrightScript complexity 52/);
    });

    it('measures the emitted expression and reports the root TypeScript range', async () => {
      const fields = Array(26).fill(JSON.stringify('or, "and"')).join(', ');
      const accepted = `flag && check([{ fields: [${fields}] }])`;
      const rejected = `flag &&\n    check([{ fields: [${fields}, "extra"] }])`;
      const file = new HsTestFile('source/limits.ts', [
        '// hs:no-module',
        'function check(input: any): boolean { return true; }',
        `function edge(flag: boolean): boolean { return ${accepted}; }`,
        'function over(flag: boolean): boolean {',
        `  return ${rejected};`,
        '}',
        `function plain(flag: boolean): boolean { return ${Array(17).fill('flag').join(' || ')}; }`,
        `function values(text: string): string { return ${Array(11).fill('text').join(' || ')}; }`,
      ].join('\n'));
      const builder = new ProgramBuilder();
      try {
        await builder.runTestFiles([file], false);
        const limits = builder.program.getDiagnostics().filter(d => d.code === HsDiagnosticCode.LogicalExpressionExceedsLimit);
        expect(limits.map(d => d.range.start.line)).toEqual([5, 8, 9]);
        expect(limits[0].range).toEqual({
          start: { line: 5, character: 9 },
          end: { line: 6, character: rejected.split('\n')[1].length },
        });
        expect(limits[0].message).toMatch(/complexity 32.*limit of 32.*sequential guards/);
        expect(limits[1].message).toContain('complexity 32');
        // Eleven selected values produce eleven operand helpers and a root helper.
        expect(limits[2].message).toContain('complexity 32');
      } finally {
        builder.program?.cleanup();
      }
    });

    it('emits boolean logic for a type predicate and preserves a selected string value', async () => {
      const file = new HsTestFile('source/main.ts', `// hs:no-module
        function predicate(value: unknown): value is string {
          return typeof value === 'string' && value.length > 0;
        }
        function pick(first: string, second: string): string {
          return first || second;
        }
        function _main() {
          ht_return([
            ht_testResult(predicate('ok'), true),
            ht_testResult(predicate(''), false),
            ht_testResult(predicate(5), false),
            ht_testResult(pick('', 'fallback'), 'fallback')
          ]);
        }
      `);
      await transpileAndRunBrs([file]);
      expect(file.hsFile.transpiledCode).toContain('return getInterface(value, "ifStringOps") <> invalid and len(value) > 0');
      expect(file.hsFile.transpiledCode).toContain('return hs_logical_chain(');
    });
  });

  describe('warnings', async () => {
    it('should trigger recursion warning when function calls are present in logical expression', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function getDefaultView(): any {
            return { a: true };
          }

          function _main() {
            const v1 = { a: true };
            const result = v1?.a || getDefaultView(); // Function call should trigger recursion warning
          }
          `
        )
      ], /RecursionPossibleInLogicalExpression.*/);
    });

    it('should trigger instruction limit warning when logical expression exceeds 32 branches/instructions', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            let v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19, v20, v21, v22, v23, v24, v25, v26, v27, v28, v29, v30, v31, v32, v33;
            const result = v1?.a
              || v2 || v3 || v4 || v5 || v6 || v7 || v8 || v9 || v10
              || v11 || v12 || v13 || v14 || v15 || v16 || v17 || v18 || v19 || v20
              || v21 || v22 || v23 || v24 || v25 || v26 || v27 || v28 || v29 || v30
              || v31 || v32 || v33; // More than 32, should trigger limit warning
          }
          `
        )
      ],  /LogicalExpressionExceedsLimit.*/);
    });

    //END warnings
  });

  describe('[if-statement] value chain vs boolean enforcement (non-boolean values used)', () => {

    it('[if] is efficienty with booleans', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = false;
            const v2 = true;
            let result = false;
            if (v1 || v2) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });
    it('[if] is efficinet with nullable booleans and truthy values', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1: boolean | undefined = false;
            const v2 = 'true';
            let result = false;
            if (v1 || v2) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should execute if branch when first value is string (truthy)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "one" };
            const v2 = { a: "" };
            let result = false;
            if (v1?.a || v2?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should execute if branch when second value is string (truthy)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "two" };
            let result = false;
            if (v1?.a || v2?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should not execute if branch when both values are empty strings (falsey)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "" };
            let result = false;
            if (v1?.a || v2?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, false)]);
          }
          `
        )
      ]);
    });

    it('[if] should execute if branch when combined && and || with strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "one" };
            const v2 = { a: "" };
            const v3 = { a: "three" };
            let result = false;
            if ((v1?.a && v2?.a) || v3?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should not execute if branch when combined && and || with empty strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "one" };
            const v2 = { a: "" };
            const v3 = { a: "" };
            let result = false;
            if ((v1?.a && v2?.a) || v3?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, false)]);
          }
          `
        )
      ]);
    });

    it('[if] should execute if branch when optional chained undefined || string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: "two" };
            let result = false;
            // hs:disable-next-line HS-1163
            if (v1?.a || v2?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should not execute if branch when optional chained undefined || empty string', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: "" };
            let result = false;
            // hs:disable-next-line HS-1163
            if (v1?.a || v2?.a) {
              result = true;
            }
            ht_return([ht_testResult(result, false)]);
          }
          `
        )
      ]);
    });

    it('[if] should correctly handle complex (a && b) || (c && d) with strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "two" };
            const v3 = { a: "three" };
            const v4 = { a: "four" };
            let result = false;
            if ((v1?.a && v2?.a) || (v3?.a && v4?.a)) {
              result = true;
            }
            ht_return([ht_testResult(result, true)]);
          }
          `
        )
      ]);
    });

    it('[if] should not execute if branch on complex (a && b) || (c && d) when all empty strings', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: "" };
            const v2 = { a: "" };
            const v3 = { a: "" };
            const v4 = { a: "" };
            let result = false;
            if ((v1?.a && v2?.a) || (v3?.a && v4?.a)) {
              result = true;
            }
            ht_return([ht_testResult(result, false)]);
          }
          `
        )
      ]);
    });


    //END if statement value chain vs boolean enforcement
  });

  describe('[ternary + logical] ternary expressions based on logical checks (should NOT be chains)', async () => {

    it('[t] logical OR inside ternary - first true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: true };
            const v2 = { a: false };
            const result = (v1?.a || v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'yes'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] logical OR inside ternary - both false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            const v2 = { a: false };
            const result = (v1?.a || v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'no'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] logical OR inside ternary - first undefined, second true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = undefined;
            const v2 = { a: true };
            // hs:disable-next-line HS-1163
            const result = (v1?.a || v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'yes'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] logical AND inside ternary - both true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: true };
            const v2 = { a: true };
            const result = (v1?.a && v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'yes'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] logical AND inside ternary - first false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            const v2 = { a: true };
            const result = (v1?.a && v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'no'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] logical AND inside ternary - second false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: true };
            const v2 = { a: false };
            const result = (v1?.a && v2?.a) ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'no'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] mixed AND + OR inside ternary - true case', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: true };
            const v2 = { a: false };
            const v3 = { a: true };
            const result = (v1?.a && v2?.a) || v3?.a ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'yes'),
            ]);
          }
          `
        )
      ]);
    });

    it('[t] mixed AND + OR inside ternary - false case', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            const v2 = { a: true };
            const v3 = { a: false };
            const result = (v1?.a && v2?.a) || v3?.a ? 'yes' : 'no';

            ht_return([
              ht_testResult(result, 'no'),
            ]);
          }
          `
        )
      ]);
    });
    //END ternary tests
  });

  describe('troublesome conditions from real code', async () => {
    // Test case for: boolean assignment with === true
    it('boolean assignment with === true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            // @ts-expect-error
            // hs:disable-next-line HS-1163
            const test: boolean = ((isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView])) === true;

            ht_return([
              ht_testResult(test, true),
            ]);
          }
          `
        )
      ]);
    });

    //FIXME - BECOMES LOGICAL CHAIN!!!
    // Test case for: boolean assignment (type enforced)
    it('boolean assignment via explicit type', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            // @ts-expect-error
            // hs:disable-next-line HS-1163
            const test2: boolean = (isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView]);

            ht_return([
              ht_testResult(test2, true),
            ]);
          }
          `
        )
      ]);
    });

    it('boolean comparison with interface optional boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IProfile {
            isGuest?: boolean;
            isLoggedIn?: boolean;
            hasId: boolean;
            text?: string;
          }

          function _main() {
            const profile: IProfile = {
              hasId: true,
              text: ''
            };
            // @ts-expect-error
            const isReady:boolean = profile?.hasId && !profile.isGuest && profile.text && profile?.text && profile.isLoggedIn && profile.hasId;

            ht_return([
              ht_testResult(isReady, false),
            ]);
          }
          `
        )
      ]);
    });


    //FIXME - BECOMES LOGICAL CHAIN!!!
    // Test case for: boolean assignment with "as boolean"
    it('boolean assignment via "as boolean"', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            // @ts-expect-error
            // hs:disable-next-line HS-1163
            const test3: boolean = (isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView]) as boolean;

            ht_return([
              ht_testResult(test3, true),
            ]);
          }
          `
        )
      ]);
    });

    // Test case for: if condition with "as boolean" cast
    it('if statement with "as boolean" cast', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            let result = false;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            if ((((isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView])) as boolean)) {
              result = true;
            }

            ht_return([
              ht_testResult(result, true),
            ]);
          }
          `
        )
      ]);
    });

    // Test case for: if condition with redundant "as boolean"
    it('if statement with wrapped "as boolean"', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            let result = false;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            if (((isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView])) as boolean) {
              result = true;
            }

            ht_return([
              ht_testResult(result, true),
            ]);
          }
          `
        )
      ]);
    });

    // Test case for: plain if condition without explicit cast
    it('plain if statement (boolean context)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          interface IFocusable {
            isDescendantOf(other: any): boolean;
          }

          function _main() {
            const newFocus: IFocusable = {
              // hs:disable-next-line HS-1135
              isDescendantOf: (other) => false
            };
            const forced = false;
            const isFocusLocked = true;
            const focusLockedView = {};

            let result = false;
            // @ts-expect-error
            // hs:disable-next-line HS-1163
            if ((isFocusLocked && !forced) && !(newFocus as any).isDescendantOf.call(this, [focusLockedView])) {
              result = true;
            }

            ht_return([
              ht_testResult(result, true),
            ]);
          }
          `
        )
      ]);
    });
    //END troublesome conditions
  });

  describe('[while] direct expression condition tests (boolean vs value chain)', async () => {

    // [a] Value chain (non-boolean enforced)
    it('[a] while loop with value chain (array access)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = [false];
            const v2 = [true];
            let counter = 0;

            while (v1[0] || v2[0]) {
              counter++;
              break; // prevent infinite loop
            }

            ht_return([
              ht_testResult(counter, 1), // Should enter loop once because v2[0] is true
            ]);
          }
          `
        )
      ]);
    });

    // [b] Boolean enforced by array type
    it('[b] while loop with boolean array type enforced (direct expression)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1: boolean[] = [false];
            const v2: boolean[] = [true];
            let counter = 0;

            while (v1[0] || v2[0]) {
              counter++;
              break; // prevent infinite loop
            }

            ht_return([
              ht_testResult(counter, 1), // Should enter loop once because v2[0] is true
            ]);
          }
          `
        )
      ]);
    });

    // [a] Value chain from object properties
    it('[a] while loop with value chain (object property)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            const v2 = { a: true };
            let counter = 0;

            while (v1?.a || v2?.a) {
              counter++;
              break; // prevent infinite loop
            }

            ht_return([
              ht_testResult(counter, 1), // Should enter loop once because v2.a is true
            ]);
          }
          `
        )
      ]);
    });

    // [b] While loop with boolean enforced by function return
    it('[b] while loop with boolean function result (direct expression)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function isReady(): boolean {
            return true;
          }

          function _main() {
            let counter = 0;

            while (isReady()) {
              counter++;
              break; // prevent infinite loop
            }

            ht_return([
              ht_testResult(counter, 1), // Should enter loop once because isReady() returns true
            ]);
          }
          `
        )
      ]);
    });

    // [b] While loop with complex boolean logic
    it('[b] while loop with complex boolean logic (direct expression)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function isValid(): boolean {
            return true;
          }

          function _main() {
            const v1 = { a: false };
            const v2 = { a: true };
            let counter = 0;

            while ((isValid() && v1?.a === false) || v2?.a) {
              counter++;
              break; // prevent infinite loop
            }

            ht_return([
              ht_testResult(counter, 1), // Should enter loop once because v2.a is true
            ]);
          }
          `
        )
      ]);
    });

    // [a] While loop where all values are false — should not enter
    it('[a] while loop with false value chain (direct expression)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function _main() {
            const v1 = { a: false };
            const v2 = { a: false };
            let counter = 0;

            while (v1?.a || v2?.a) {
              counter++;
              break; // prevent infinite loop (but should never run)
            }

            ht_return([
              ht_testResult(counter, 0), // Should NOT enter loop — both are false
            ]);
          }
          `
        )
      ]);
    });

    // [b] While loop where all values are false but typed as boolean — should not enter
    it('[b] while loop with false boolean expression (direct expression)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module

          function isReady(): boolean {
            return false;
          }

          function _main() {
            let counter = 0;

            while (isReady()) {
              counter++;
              break; // prevent infinite loop (should not enter)
            }

            ht_return([
              ht_testResult(counter, 0), // Should NOT enter loop
            ]);
          }
          `
        )
      ]);
    });

    //END while loop tests
  });
});


//FIXME
// //export function isValidResponse(event: ISGROURLEvent): boolean {
//   const code = event.GetResponseCode();
//   return code >= 200 && code < 300;
// }


//BOOLEAN IN TERNARY ARG
// return (part !== undefined && part !== null ? part : defaultValue) as T;

// BECOMES A CHAIN!
// this.errors = this.errors.filter((e) => ((e.errorField?.Hosanna !== errorField.Hosanna && e.errorField?.SG !== errorField.SG) as boolean));
