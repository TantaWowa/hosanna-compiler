import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Values and type tests', async () => {
  describe('comparisons', async () => {

    describe('binary expressions', () => {
      it('Handles string with number concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const a = "hello " + 20;
            ht_return([ht_testResult(a, "hello 20")]);
          }
          `),
        ]);
      });

      it('Handles number with string concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const b = 30 + "world";
            ht_return([ht_testResult(b, '30world')]);
          }
          `),
        ]);
      });

      it('Handles number with string literal concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const c = 50 + " apples";
            ht_return([ht_testResult(c, '50 apples')]);
          }
          `),
        ]);
      });

      it('Handles string with number and string concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const d = "There are " + 10 + " oranges.";
            ht_return([ht_testResult(d, "There are 10 oranges.")]);
          }
          `),
        ]);
      });

      it('Handles string with undefined concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const notThere: string | undefined = undefined;
            const f = "Count: " + notThere;
            ht_return([ht_testResult(f, "Count: null")]);
          }
          `),
        ]);
      });

      it('Handles array with string concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const g = [1, 2, 3] + " is a list.";
            ht_return([ht_testResult(g, "1,2,3 is a list.")]);  // JavaScript returns comma-separated, not formatted
          }
          `),
        ]);
      });

      it('Handles string with array concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const h = "My list: " + [4, 5, 6];
            ht_return([ht_testResult(h, "My list: 4,5,6")]);  // JavaScript returns comma-separated, not formatted
          }
          `),
        ]);
      });

      it('Handles string with boolean true concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const i = "The result is " + true;
            ht_return([ht_testResult(i, "The result is true")]);
          }
          `),
        ]);
      });

      it('Handles string with boolean false concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const j = "The flag is " + false;
            ht_return([ht_testResult(j, "The flag is false")]);
          }
          `),
        ]);
      });

      it('Handles mixed types in expression chain concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const k = "Total: " + 5 + " apples and " + 10 + " oranges.";
            ht_return([ht_testResult(k, "Total: 5 apples and 10 oranges.")]);
          }
          `),
        ]);
      });

      it('Handles array with string and array concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const l = [1, 2] + " and " + [3, 4] + " are lists.";
            ht_return([ht_testResult(l, "1,2 and 3,4 are lists.")]);  // JavaScript returns comma-separated, not formatted
          }
          `),
        ]);
      });

      it('Handles method call inside concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            // hs:disable-next-line HS-1163
            const n = "Sum: " + sum(5, 10);
            ht_return([ht_testResult(n, "Sum: 15")]);
          }
          function sum(v1, v2) {
            // hs:disable-next-line HS-1163
            return v1 + v2;
          }
          `),
        ]);
      });

      it('Handles object dereference inside concatenation', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          function _main() {
            const obj = { name: "ObjectName", count: 42 };
            const o = "Object: " + obj.name + " Count: " + obj.count;
            ht_return([ht_testResult(o, "Object: ObjectName Count: 42")]);
          }
          `),
        ]);
      });
    });

    it('Handles string with undefined', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const notThere: any = undefined;
          // hs:disable-next-line HS-1163
          const f = "Count: " + notThere;
          ht_return([
            ht_testResult(f, "Count: null"),
          ]);
        }

        function sum(v1, v2) {
          // hs:disable-next-line HS-1163
          return v1 + v2;
        }
      `),
      ]);
    });


    it('Handles string with undefined - union type', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        function _main(){
          const notThere: string | undefined = undefined;
          const f = "Count: " + notThere;
          ht_return([
            ht_testResult(f, "Count: null"),
          ]);
        }

        function sum(v1, v2) {
          // hs:disable-next-line HS-1163
          return v1 + v2;
        }
      `),
      ]);
    });

    describe('enum comparisons', async () => {

      it('Handles comparing 2 string enum variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        enum Status {
          Success = "success",
          Failure = "failure"
        }
        function _main(){
          const a = Status.Success;
          const b = Status.Failure;
          // @ts-expect-error
          const c = a === b;
          // @ts-expect-error
          const d = a !== b;
          ht_return([
            ht_testResult(a, "success"),
            ht_testResult(b, "failure"),
            ht_testResult(c, false),
            ht_testResult(d, true)
          ]);
        }
      `),
        ]);
      });

      it('handles comparing string enum variable with enum value', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        enum Status {
          Success = "success",
          Failure = "failure"
        }
        function _main(){
          const a = Status.Success;
          // @ts-expect-error
          const c = a === Status.Success;
          ht_return([
            ht_testResult(a, "success"),
            ht_testResult(c, true),
          ]);
        }
      `),
        ]);
      });

      it('handles comparins enum value in dotted get', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        enum Status {
          Success = "success",
          Failure = "failure"
        }
        function _main(){
          const obj = {
            status: Status.Success
            };
          ht_return([
            ht_testResult(obj.status === Status.Success, true),
          ]);
        }
      `),
        ]);
      });

      it('Handles comparing 2 number enum variables', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        enum Status {
          Success = 200,
          Failure = 404
        }
        function _main(){
          const a = Status.Success;
          const b = Status.Failure;
          // @ts-expect-error
          const c = a === b;
          // @ts-expect-error
          const d = a !== b;
          ht_return([
            ht_testResult(a, 200),
            ht_testResult(b, 404),
            ht_testResult(c, false),
            ht_testResult(d, true)
          ]);
        }
      `),
        ]);
      });
      //END enum comparisons
    });
  });
  describe('truthiness', async () => {
    describe('binary expressions', async () => {

      it('Does not modify boolean binary expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = true;
              const b = true;
              const c = a === b;
              const d = b === c;
              const e = a !== b;
              const f = b !== c;
              ht_return([
                ht_testResult(a, true),
                ht_testResult(b, true),
                ht_testResult(c, true),
                ht_testResult(d, true),
                ht_testResult(e, false),
                ht_testResult(f, false)
              ]);
            }
          `),
        ]);
      });


      it('Wraps non-boolean comparisons with wrapWithTruthyCheck for string and boolean', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const str: any = "hello";
              const bool: any = true;
              ht_return([
                ht_testResult(str || bool, 'hello', 'str || bool'),
              ]);
            }
          `),
        ]);
      });

      it('Wraps non-boolean comparisons with wrapWithTruthyCheck for string and boolean - multiple', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const str: any = "hello";
              const notThere: any = undefined;
              const bool: any = true;
              ht_return([
                ht_testResult(str || bool, 'hello', 'str || bool'),
                ht_testResult(bool || str, true, 'bool || str'),
                ht_testResult(bool && str, 'hello', 'bool && str'),
                ht_testResult(false && notThere, false, 'false && notThere'),
                ht_testResult(notThere || true, true, 'notThere || true'),
                ht_testResult(str && bool, true, 'str && bool'),
              ]);
            }
          `),
        ]);
      });

      it('Wraps non-boolean numeric comparisons', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const num: any = 42;
              const isTruthy = num || 0;
              const equalsZero = num && 0;
              ht_return([
                ht_testResult(isTruthy, 42), //Fixed expectation
                ht_testResult(equalsZero, 0)
              ]);
            }
          `),
        ]);
      });

      it('does not call the right side of the expression if the left side is true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.isRightCalled = false;
              ht_return([
                ht_testResult(getLeft() || getRight(), true),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(this.isRightCalled, false)
              ]);
            }

            function getLeft() {
              return true;
            }

            function getRight() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.isRightCalled = true;
              return true;
            }

          `),
        ]);
      });

      it('calls the right side of the expression if the left side is false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {

              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.isRightCalled = false;
              ht_return([
                ht_testResult(getLeft() || getRight(), true),
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                ht_testResult(this.isRightCalled, false)
              ]);
            }

            function getLeft() {
              return true;
            }

            function getRight() {
              // @ts-expect-error
              // hs:disable-next-line HS-1163
              this.isRightCalled = true;
              return true;
            }

          `),
        ]);
      });

      it('can assign using || to get a default value', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = undefined;
              const b = a || 5;
              ht_return([
                ht_testResult(b, 5)
              ]);
            }
          `),
        ]);
      });

      it('can assign using && to get a default value', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const a = undefined;
              const b = a && 5;
              ht_return([
                ht_testResult(b, undefined)
              ]);
            }
          `),
        ]);
      });

      it('Handles mixed-type comparisons with truthy wrapping', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                // @ts-expect-error
                ht_testResult(5 || '5', 5),   //FIXED: Should return 5, not true
                // @ts-expect-error
                ht_testResult('5' || 5, "5"), //FIXED: Should return "5", not true
                // @ts-expect-error
                ht_testResult([] || 10, []), //FIXED: Should return "5", not true
                // @ts-expect-error
                ht_testResult(10 || [], 10), //FIXED: Should return "5", not true
              ]);
            }
          `),
        ]);
      });

      it('Ensures non-boolean object comparisons are truthy-checked', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o: any = {id:'o'};
              const o2: any = {id: 'o2'};
              ht_return([
                ht_testResult(o && o2, o2),
                ht_testResult(o || o2, o),
                // @ts-expect-error
                ht_testResult(o && undefined, undefined),
                ht_testResult(o && true, true),
                ht_testResult(o || undefined, o),
                ht_testResult(o || true, o),
                ht_testResult(true && o, o),
                ht_testResult(true || o, true),
                // @ts-expect-error
                ht_testResult(undefined && o, undefined),
              ]);
            }
          `),
        ]);
      });
      it('Deals with issue that appeared in some hosanna UI code', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const observers = new Map();
              observers.set("a", new Map());
              // hs:disable-next-line HS-1163
              observers.get("a").set("b", new Set());
              ht_return([
                // hs:disable-next-line HS-1163
                ht_testResult(observers.get("a").has("b"), true)
              ]);
            }
          `),
        ]);
      });
    });

    describe('&& and || operators', async () => {
      //**Basic Object Test**
      it('Handles && with 2 object types', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const o: any = {id:'o'};
              const o2: any = {id: 'o2'};
              ht_return([
                ht_testResult(o && o2, o2),
              ]);
            }
          `),
        ]);
      });

      //**Basic Boolean Test**
      it('Handles && and || with booleans', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const truthy = true;
              const falsy = false;
              ht_return([
                ht_testResult(truthy && falsy, false),
                ht_testResult(truthy || falsy, true),
              ]);
            }
          `),
        ]);
      });

      //**Logical Operators in Assignments**
      it('Handles logical operators in assignments', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              let result = undefined;
              // @ts-expect-error
              result = 42 && "hello"; // Should assign "hello"
              let fallback = 0 || "default"; // Should assign "default"
              ht_return([
                ht_testResult(result, "hello"),
                ht_testResult(fallback, "default"),
              ]);
            }
          `),
        ]);
      });

      //**Using Logical Operators Inside Arrays**
      it('Handles && and || inside arrays', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              // @ts-expect-error
              const arr = [(10 && "valid"), (0 || "fallback")];
              ht_return([
                ht_testResult(arr[0], "valid"),
                ht_testResult(arr[1], "fallback"),
              ]);
            }
          `),
        ]);
      });

      //**Using Logical Operators in Object Properties**
      it('Handles && and || inside object properties', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const obj = {
                truthy: 1 && "yes",
                falsy: 0 || "no"
              };
              ht_return([
                ht_testResult(obj.truthy, "yes"),
                ht_testResult(obj.falsy, "no"),
              ]);
            }
          `),
        ]);
      });

      //**Using Logical Operators in Function Calls**
      it('Handles && and || inside function calls', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {

              // @ts-expect-error
              const result1 = returnValue(42 && "hello");
              const result2 = returnValue(0 || "default");
              ht_return([
                ht_testResult(result1, "hello"),
                ht_testResult(result2, "default"),
              ]);
            }
            function returnValue(v: any) {
              return v;
            }
          `),
        ]);
      });

      //**Logical Operators with `undefined` and `null`**
      it('Handles logical operators with undefined/null values', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const maybeUndefined: any = undefined;
              const maybeNull: any = null;
              ht_return([
                ht_testResult(maybeUndefined || "fallback", "fallback"),
                ht_testResult(maybeNull && "should not be assigned", null),
              ]);
            }
          `),
        ]);
      });

      //**Logical Operators with Mixed Types**
      it('Handles mixed-type logical expressions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              const num: any = 42;
              const str: any = "hello";
              ht_return([
                ht_testResult(num || str, 42), // Should return first truthy
                ht_testResult(num && str, "hello"), // Should return second operand
              ]);
            }
          `),
        ]);
      });

      //**Logical Operators with Function Evaluations**
      it('Handles function evaluations with logical operators', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            function _main() {
              ht_return([
                ht_testResult(returnFalse() || returnString(), "valid"),
                ht_testResult(returnString() && returnFalse(), false),
                ]);
              }
              function returnFalse() { return false; }
              function returnString() { return "valid"; }
          `),
        ]);
      });

    });

    it('Handles && with 2 object types in if statement', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            const o: any = {id:'o'};
            const o2: any = {id: 'o2'};
            let isSet = false;
            if (o && o2) {
              isSet = true;
            }
            ht_return([
              ht_testResult(isSet, true)
            ]);
          }
        `),
      ]);
    });
  });

  describe('brs errors', async () => {
    it('Handles brs issue assignments', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {getThing} from './thing';
          function _main(){
          const runInBrs = false; // does not support null shortciruit; but I want to see if this compiles
          if (runInBrs){
            getThing()?.anything?.sayHello?.();
          }
        ht_return([
            ht_testResult(true, true)
            ]);
          }
        `),
        new HsTestFile('source/thing.ts',
          `
          export function getThing(): { anything?: { sayHello?(): void } } | undefined {
            return {};
          }
        `),
      ]);
    });

  });
  describe('enums', async () => {
    it("Retrieves correct enum values in BRS", async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
                  enum Color {
                      Red = "0xFF0000",
                      Green = "0x00FF00",
                      Blue = "0x0000FF"
                  }
                  function _main() {
                      const red = Color.Red;
                      const green = Color.Green;
                      const blue = Color.Blue;
                      ht_return([
                          ht_testResult(red, "0xFF0000"),
                          ht_testResult(green, "0x00FF00"),
                          ht_testResult(blue, "0x0000FF")
                      ]);
                  }
                  `
        ),
      ]);
    });

    it("Ensures 'set' method does not interfere with enums", async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
                  enum Action {
                      Start = "start",
                      Stop = "stop"
                  }
                  function _main() {
                      const actions = new Map();
                      actions.set("test", "not an enum");
                      const actionStart = Action.Start;
                      ht_return([
                        ht_testResult(actionStart, "start"),
                        ht_testResult(actions.get("test"), "not an enum")
                      ]);
                  }
                  `
        ),
      ]);
    });
    describe("Enum Handling with Various Types in BRS", async () => {

      it("Correctly retrieves integer enums", async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
                  enum StatusCode {
                      Success = 200,
                      NotFound = 404,
                      ServerError = 500
                  }
                  function _main() {
                      const success = StatusCode.Success;
                      const notFound = StatusCode.NotFound;
                      const serverError = StatusCode.ServerError;
                      ht_return([
                          ht_testResult(success, 200),
                          ht_testResult(notFound, 404),
                          ht_testResult(serverError, 500)
                      ]);
                  }
                  `
          ),
        ]);
      });

      it("Correctly retrieves enums with auto-incremented values", async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
                  enum Level {
                      Low,    // 0
                      Medium, // 1
                      High    // 2
                  }
                  function _main() {
                      const low = Level.Low;
                      const medium = Level.Medium;
                      const high = Level.High;
                      ht_return([
                          ht_testResult(low, 0),
                          ht_testResult(medium, 1),
                          ht_testResult(high, 2)
                      ]);
                  }
                  `
          ),
        ]);
      });

      it("Correctly handles enums within an array", async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
                  enum Priority {
                      Low = "low",
                      Medium = "medium",
                      High = "high"
                  }
                  function _main() {
                      const priorities = [Priority.Low, Priority.Medium, Priority.High];
                      ht_return([
                          ht_testResult(priorities[0], "low"),
                          ht_testResult(priorities[1], "medium"),
                          ht_testResult(priorities[2], "high")
                      ]);
                  }
                  `
          ),
        ]);
      });
    });
  });


  describe('IHsIdentifiable object comparisons', async () => {
    it('Handles comparing 2 IHsIdentifiable objects', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b: IHsIdentifiable = { id: "b", _hid: 'b' };
            const c: IHsIdentifiable = { id: "c", _hid: 'b' };
            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(b === a, false, 'b === a'),
              ht_testResult(a === c, false, 'a === c'),
              ht_testResult(c === a, false, 'c === a'),
              ht_testResult(c === b, true, 'c === b'),
              ht_testResult(b === c, true, 'b === c'),
            ]);
          }
        `),
      ]);
    });

    it('only needs IHsIdentifiable field to compare', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const b = { id: "b", _hid: 'b' };
            const c = { id: "c", _hid: 'b' };
            const a = { id: "a", _hid: 'a' };
            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(b === a, false, 'b === a'),
              ht_testResult(a === c, false, 'a === c'),
              ht_testResult(c === a, false, 'c === a'),
              ht_testResult(c === b, true, 'c === b'),
              ht_testResult(b === c, true, 'b === c'),
            ]);
          }
        `),
      ]);
    });

    it('can compare any hosanna declared class with IHsIdentifiable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const b: MyClass = new MyClass();
            const c: MyClass = new MyClass();
            const a: MyClass = new MyClass();
            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(b === a, false, 'b === a'),
              ht_testResult(a === c, false, 'a === c'),
              ht_testResult(c === a, false, 'c === a'),
              ht_testResult(a === a, true, 'a === a'),
              ht_testResult(b === b, true, 'c === c'),
              ht_testResult(c === c, true, 'c === c'),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
          }
          `),
      ]);
    });
    it('can compare any hosanna declared class with IHsIdentifiable, from array, via variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const classes: MyClass[] = [new MyClass(),new MyClass(), new MyClass()];
            const a: MyClass = classes[0];
            const b: MyClass = classes[1];
            const c: MyClass = classes[2];

            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(b === a, false, 'b === a'),
              ht_testResult(a === c, false, 'a === c'),
              ht_testResult(c === a, false, 'c === a'),
              ht_testResult(a === a, true, 'a === a'),
              ht_testResult(b === b, true, 'c === c'),
              ht_testResult(c === c, true, 'c === c'),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
          }
          `),
      ]);
    });
    it('can compare any hosanna declared class with IHsIdentifiable, from array, via implied typed variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const classes: MyClass[] = [new MyClass(),new MyClass(), new MyClass()];
            const a = classes[0];
            const b = classes[1];
            const c = classes[2];

            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(b === a, false, 'b === a'),
              ht_testResult(a === c, false, 'a === c'),
              ht_testResult(c === a, false, 'c === a'),
              ht_testResult(a === a, true, 'a === a'),
              ht_testResult(b === b, true, 'c === c'),
              ht_testResult(c === c, true, 'c === c'),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
          }
          `),
      ]);
    });
    it('can compare any hosanna declared class with IHsIdentifiable, from array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const classes: MyClass[] = [new MyClass(),new MyClass(), new MyClass()];

            ht_return([
              ht_testResult(classes[0] === classes[1], false, 'classes[0]=== classes[1]'),
              ht_testResult(classes[1] === classes[0], false, 'classes[1] === classes[0]'),
              ht_testResult(classes[0]=== classes[0], true, 'classes[0]=== classes[0]'),
              ht_testResult(classes[1] === classes[1], true, '1 === 1'),
            ]);
          }
        `),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
          }
          `),
      ]);
    });

    it('can pass class instances to a function and preserve identity', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }

          function checkSame(a: MyClass, b: MyClass): boolean {
            return a === b;
          }

          function _main(){
            const c1 = new MyClass();
            const c2 = new MyClass();

            ht_return([
              ht_testResult(checkSame(c1, c1), true, 'c1 === c1'),
              ht_testResult(checkSame(c1, c2), false, 'c1 !== c2'),
              ht_testResult(checkSame(c2, c1), false, 'c2 !== c1'),
              ht_testResult(checkSame(c2, c2), true, 'c2 === c2'),
            ]);
          }
          `
        ),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
          }
          `
        ),
      ]);
    });
    it('can pass class instances to This and preserve identity', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }

          function checkSame(a: MyClass, b: MyClass): boolean {
            return a === b;
          }

          function _main(){
            const c1 = new MyClass();
            const c2 = new MyClass();

            ht_return([
              ht_testResult(c1.checkEqual(c1), true, 'c1 === c1'),
              ht_testResult(c1.checkEqual(c2), false, 'c1 !== c2'),
              ht_testResult(c2.checkEqual(c1), false, 'c2 !== c1'),
              ht_testResult(c2.checkEqual(c2), true, 'c2 === c2'),
            ]);
          }
          `
        ),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
            checkEqual(other: MyClass) {
              return this === other;
            }
          }
          `
        ),
      ]);
    });
    it('can preserve identity for instances on a class field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import {MyClass} from './MyClass';
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }

          function checkSame(a: MyClass, b: MyClass): boolean {
            return a === b;
          }

          function _main(){
            const c1 = new MyClass();
            c1.a = new MyClass();
            c1.b = new MyClass();

            ht_return([
              ht_testResult(c1.a === c1.a, true, 'c1.a === c1.a'),
              ht_testResult(c1.a === c1.b, false, 'c1.a === c1.b'),
            ]);
          }
          `
        ),
        new HsTestFile('source/MyClass.ts',
          `
          export class MyClass {
            a!: MyClass;
            b!: MyClass;
          }
          `
        ),
      ]);
    });

    it('Handles comparing IHsIdentifiable objects with !==', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b: IHsIdentifiable = { id: "b", _hid: 'b' };
            const c: IHsIdentifiable = { id: "c", _hid: 'b' };
            ht_return([
              ht_testResult(a !== b, true, 'a !== b'),
              ht_testResult(b !== a, true, 'b !== a'),
              ht_testResult(a !== c, true, 'a !== c'),
              ht_testResult(c !== a, true, 'c !== a'),

              ht_testResult(c !== b, false, 'c !== b'),
              ht_testResult(b !== c, false, 'b !== c'),
            ]);
          }
        `),
      ]);
    });

    //END IHsIdentifiable object comparisons

    describe('throws error if comparing IHsIdentifiable to something else', async () => {
      it('Throws error if comparing IHsIdentifiable to string', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b = "b";
            ht_return([
              // @ts-expect-error
              ht_testResult(a === b, false, 'a === b'),
            ]);
          }
        `),
        ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
      });

      it('Throws error if comparing IHsIdentifiable to number', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b = 5;
            ht_return([
              // @ts-expect-error
              ht_testResult(a === b, false, 'a === b'),
            ]);
          }
        `),
        ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
      });

      it('Throws error if comparing IHsIdentifiable to boolean', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b = true;
            ht_return([
              // @ts-expect-error
              ht_testResult(a === b, false, 'a === b'),
            ]);
          }
        `),
        ], /OnlyBasicTypesSupportedForBinaryComparison.*/);
      });

      it('does not Throw error if comparing IHsIdentifiable to null', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
          interface IHsIdentifiable {
            id: string;
            _hid?: string;
          }
          function _main(){
            const a: IHsIdentifiable = { id: "a", _hid: 'a' };
            const b = null;
            let c = b;
            c = null;
            ht_return([
              ht_testResult(a === b, false, 'a === b'),
              ht_testResult(c === b, true, 'c === b'),
            ]);
          }
        `),
        ]);
      });
    });
    // END IHsIdentifiable object comparisons
  });


});
