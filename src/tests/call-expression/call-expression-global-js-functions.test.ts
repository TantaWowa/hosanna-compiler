import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('Call expressions', async () => {
  describe('global type', async () => {

    it('transpiles encodeURIComponent', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const text = '&Hello world';
              const encodedText = encodeURIComponent(text);
              ht_return([
                ht_testResult(encodedText, '%26Hello%20world'),
              ]);
            }
          `),
      ]);
    });

    it('transpiles decodeURIComponent', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const text = '%26Hello%20world';
                const decodedText = decodeURIComponent(text);
                ht_return([
                  ht_testResult(decodedText, '&Hello world'),
                ]);
              }
            `),
      ]);
    });

    it('transpiles escape', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const text = '&Hello world';
                const escapedText = escape(text);
                ht_return([
                  ht_testResult(escapedText, '%26Hello%20world'),
                ]);
              }
            `),
      ]);
    });

    it('transpiles unescape', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const text = '%26Hello%20world';
                const unescapedText = unescape(text);
                ht_return([
                  ht_testResult(unescapedText, '&Hello world'),
                ]);
              }
            `),
      ]);
    });

    it('transpiles encodeURI', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const text = '&Hello world';
                const encodedText = encodeURI(text);
                ht_return([
                  ht_testResult(encodedText, '&Hello%20world'),
                ]);
              }
            `),
      ]);
    });

    it('transpiles decodeURI', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                const text = '&Hello%20world';
                const decodedText = decodeURI(text);
                ht_return([
                  ht_testResult(decodedText, '&Hello world'),
                ]);
              }
            `),
      ]);
    });

  });

  describe('hs_func type', async () => {
    describe('isNaN', async () => {

      it('transpiles isNaN', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const value = 'Hello';
                ht_return([
                  ht_testResult(isNaN(value as any), true, 'value as any'),
                  ht_testResult(isNaN(1 as any), false, '1 as any'),
                  ht_testResult(isNaN('1' as any), false, 'String 1'),
                  ht_testResult(isNaN('1.1' as any), false, 'String 1.1'),
                  ht_testResult(isNaN('1,1' as any), true, 'String 1,1'),
                  ht_testResult(isNaN(undefined as any), true, 'undefined'),
                  ht_testResult(isNaN([] as any), false, 'empty array'),
                  ht_testResult(isNaN({} as any), true, 'empty object'),
                  //NaN is not supported
                  // ht_testResult(isNaN(NaN as any), true, 'NaN'),
                  //Note we do not have undefined vs null
                  ht_testResult(isNaN(null as any), true, 'null'),
                  ht_testResult(isNaN(undefined as any), true, 'null'),
                  ht_testResult(isNaN(true as any), false, 'true'),
                  ht_testResult(isNaN(false as any), false, 'false'),
                  ht_testResult(isNaN(JSON.parse('1751259600000')), false, '1751259600000'),
                  //Infinity is not supported
                  // ht_testResult(isNaN(Infinity as any), false, 'Infinity'),
                  // ht_testResult(isNaN(-Infinity as any), false, '-Infinity')
                ]);
              }
            `),
        ]);
      });

      describe('transpiles isNaN', async () => {

        it('isNaN on string (non-numeric)', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            const value = 'Hello';
            ht_return([
              ht_testResult(isNaN(value as any), true, 'value as any'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on number', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN(1 as any), false, '1 as any'),
            ]);
          }
        `
            )
          ]);
        });
        it('isNaN on long', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            const long = JSON.parse('1751259600000') as number;
            ht_return([
              ht_testResult(isNaN(long as any), false, '1751259600000'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on numeric string', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN('1' as any), false, 'String 1'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on decimal string', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN('1.1' as any), false, 'String 1.1'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on invalid number format string', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN('1,1' as any), true, 'String 1,1'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on undefined', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN(undefined as any), true, 'undefined'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on empty array', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN([] as any), false, 'empty array'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on empty object', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN({} as any), true, 'empty object'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on null', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
            //On brs, we expect this as nan
              ht_testResult(isNaN(null as any), true, 'null'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on true', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN(true as any), false, 'true'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on false', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN(false as any), false, 'false'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on array with one item (numeric)', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN([123] as any), false, 'array with 1 numeric'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on array with one item (non-numeric)', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN(['abc'] as any), true, 'array with 1 non-numeric'),
            ]);
          }
        `
            )
          ]);
        });

        it('isNaN on array with two items', async () => {
          await transpileAndRunBrs([
            new HsTestFile('source/main.ts',
              `// hs:no-module
          function _main() {
            ht_return([
              ht_testResult(isNaN([1, 2] as any), true, 'array with two items'),
            ]);
          }
        `
            )
          ]);
        });

      });


      it('transpiles isNaN in if statement', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
                function _main() {
                  const value = 'Hello';
                  if (isNaN(value as any)) {
                    ht_return([
                      ht_testResult(true, true, 'value as any'),
                    ]);
                  } else {
                    ht_return([
                      ht_testResult(false, true, 'value as any'),
                    ]);
                  }
                }
              `),
        ]);
      });

      it('transpiles isNan in binary expression', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
                function _main() {
                  const value = 'Hello';
                  let y = 0;
                  ht_return([
                    ht_testResult(isNaN(y) || y === undefined, false, 'value as any'),
                  ]);
                }
              `),
        ]);
      });

      //END isNaN
    });

    describe('isFinite', async () => {
      it('transpiles isFinite', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const value = 'Hello';
                ht_return([
                  ht_testResult(isFinite(value as any), false, 'value as any'),
                  ht_testResult(isFinite(1 as any), true, '1 as any'),
                  ht_testResult(isFinite('1' as any), true, 'String 1'),
                  ht_testResult(isFinite('1.1' as any), true, 'String 1.1'),
                  ht_testResult(isFinite('1,1' as any), false, 'String 1,1'),
                  ht_testResult(isFinite(undefined as any), false, 'undefined'),
                  ht_testResult(isFinite([] as any), false, 'empty array'),
                  ht_testResult(isFinite({} as any), false, 'empty object'),
                  // //NaN is not supported
                  // // ht_testResult(isFinite(NaN as any), false, 'NaN'),
                  // //Note we do not have undefined vs null
                  ht_testResult(isFinite(null as any), false, 'null'),
                  ht_testResult(isFinite(true as any), true, 'true'),
                  ht_testResult(isFinite(false as any), true, 'false'),
                  // //Infinity is not supported
                  // // ht_testResult(isFinite(Infinity as any), true, 'Infinity'),
                  // // ht_testResult(isFinite(-Infinity as any), true, '-Infinity')
                ]);
              }
            `),
        ]);
      });


      it('returns false for string (non-numeric)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite('Hello' as any), false, 'value as any'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns true for number 1', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite(1 as any), true, '1 as any'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns true for numeric string "1"', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite('1' as any), true, 'String 1'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns true for numeric string "1.1"', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite('1.1' as any), true, 'String 1.1'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns false for invalid numeric string "1,1"', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite('1,1' as any), false, 'String 1,1'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns false for undefined', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite(undefined as any), false, 'undefined'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns false for empty array', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite([] as any), false, 'empty array'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns false for empty object', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite({} as any), false, 'empty object'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns false for null', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite(null as any), false, 'null'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns true for true', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite(true as any), true, 'true'),
          ]);
        }
        `
          )
        ]);
      });

      it('returns true for false', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
        function _main() {
          ht_return([
            ht_testResult(isFinite(false as any), true, 'false'),
          ]);
        }
        `
          )
        ]);
      });

      //END isFinite
    });

    it('transpiles parseFloat', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                ht_return([
                  ht_testResult(parseFloat('3.14') ?? 0, 3.14, '3.14'),
                  ht_testResult(parseFloat('3.14.15') ?? 0, 3.14, '3.14.15'),
                  // hs:disable-next-line HS-1105
                  ht_testResult(parseFloat('Hello'), undefined, 'Hello'),
                  ht_testResult(parseFloat('3.14Hello') ?? 0, 3.14, '3.14Hello'),
                  // hs:disable-next-line HS-1105
                  ht_testResult(parseFloat('Hello3.14'), undefined, 'Hello3.14'),
                  ht_testResult(parseFloat('3.14e2') ?? 0, 314, '3.14e2'),
                  ht_testResult(parseFloat('3.14e-2') ?? 0, 0.0314, '3.14e-2'),
                  ht_testResult(parseFloat('3.14e+2') ?? 0, 314, '3.14e+2'),
                  ht_testResult(parseFloat('3.14e') ?? 0, 3.14, '3.14e'),
                  ht_testResult(parseFloat('3.14e-') ?? 0, 3.14, '3.14e-'),
                  ht_testResult(parseFloat('3.14e+') ?? 0, 3.14, '3.14e+'),
                  ht_testResult(parseFloat('3.14e2Hello') ?? 0, 314, '3.14e2Hello'),
                  ht_testResult(parseFloat('3.14e-2Hello') ?? 0, 0.0314, '3.14e-2Hello'),
                  ht_testResult(parseFloat('3.14e+2Hello') ?? 0, 314, '3.14e+2Hello'),
                  ht_testResult(parseFloat('3.14eHello') ?? 0, 3.14, '3.14eHello'),
                  ht_testResult(parseFloat('3.14e-Hello') ?? 0, 3.14, '3.14e-Hello'),
                  ht_testResult(parseFloat('3.14e+Hello') ?? 0, 3.14, '3.14e+Hello'),
                ]);
              }
            `),
      ]);
    });

    it('transpiles parseInt', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                ht_return([
                    ht_testResult(parseInt('3.14') ?? 0, 3, '3.14'),
                    ht_testResult(parseInt('3.14.15') ?? 0, 3, '3.14.15'),
                    // hs:disable-next-line HS-1105
                    ht_testResult(parseInt('Hello'), undefined, 'Hello'),
                    ht_testResult(parseInt('3.14Hello') ?? 0, 3, '3.14Hello'),
                    // hs:disable-next-line HS-1105
                    ht_testResult(parseInt('Hello3.14'), undefined, 'Hello3.14'),
                    ht_testResult(parseInt('42') ?? 0, 42, '42'),
                    ht_testResult(parseInt('  42  ') ?? 0, 42, '  42  '),
                    ht_testResult(parseInt('-42') ?? 0, -42, '-42'),
                    ht_testResult(parseInt('10', 2) ?? 0, 2, '10 in base 2'),
                    ht_testResult(parseInt('10', 8) ?? 0, 8, '10 in base 8'),
                    ht_testResult(parseInt('10', 10) ?? 0, 10, '10 in base 10'),
                    ht_testResult(parseInt('10', 16) ?? 0, 16, '10 in base 16'),
                    // hs:disable-next-line HS-1105
                    ht_testResult(parseInt(''), undefined, 'empty string'),
                    // hs:disable-next-line HS-1105
                    ht_testResult(parseInt(' '), undefined, 'space string'),
                    ht_testResult(parseInt('123abc') ?? 0, 123, '123abc'),
                    // hs:disable-next-line HS-1105
                    ht_testResult(parseInt('abc123'), undefined, 'abc123')

                    //UNSUPPORTED
                    // ht_testResult(parseInt('0x10'), 16, '0x10'),
                    // ht_testResult(parseInt('010'), 10, '010'),
                  ]);
              }
            `),
      ]);
    });

    it('transpiles Number', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {
                ht_return([
                //FLOAT STRINGS NEED FIXING
                  // ht_testResult(Number('3.14'), 3.14, '3.14'),
                  ht_testResult(Number('42') ?? 0, 42, '42'),
                  ht_testResult(Number('  42  ') ?? 0, 42, '  42  '),
                  ht_testResult(Number('-42') ?? 0, -42, '-42'),
                  ht_testResult(Number('10') ?? 0, 10, '10'),
                  ht_testResult(Number('') ?? 0, 0, 'empty string'),
                  ht_testResult(Number(' ') ?? 0, 0, 'space string'),
                  ht_testResult(isNaN(Number(' sdfdfs ')), true, 'NaN string'),

                ]);
              }
            `),
      ]);
    });

  });

  describe('node functions', async () => {
    describe('structuredClone', async () => {
      it('transpiles structuredClone', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { a: 1, b: { c: 2 } };
                const clonedObj = structuredClone(obj);
                obj.a = 3; // Change original object to verify clone is independent
                ht_return([
                  ht_testResult(clonedObj.a, 1, 'clonedObj.a'),
                  ht_testResult(clonedObj.b.c, 2, 'clonedObj.b.c'),
                  ht_testResult(clonedObj.a !== obj.a, true, 'clonedObj is not the same reference as obj'),
                ]);
              }
            `),
        ]);
      });
      it('transpiles structuredClone with nested objects', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { a: 1, b: { c: 2, d: { e: 3 } } };
                const clonedObj = structuredClone(obj);
                obj.a = 4; // Change original object to verify clone is independent
                ht_return([
                  ht_testResult(clonedObj.a, 1, 'clonedObj.a'),
                  ht_testResult(clonedObj.b.c, 2, 'clonedObj.b.c'),
                  ht_testResult(clonedObj.b.d.e, 3, 'clonedObj.b.d.e'),
                  ht_testResult(clonedObj.a !== obj.a, true, 'clonedObj is not the same reference as obj'),
                ]);
              }
            `),
        ]);
      });
      it('does not collide with dotted get functions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { CloneThing } from './CloneThing';
              function _main() {
                let t = new CloneThing();
                ht_return([
                  ht_testResult(t.structuredClone('clone'), 'clone'),
                ]);
              }
            `),
          new HsTestFile('source/CloneThing.ts',
            `export class CloneThing {
              structuredClone(name: string) {
                return name;
              }
            }
            `),
        ]);
      });
    });
  });

  describe('time functions', async () => {
    describe('setInterval', async () => {
      it('sets an interval', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { TimerService } from './TimerService';
              function _main() {
                // @ts-expect-error
                // hs:disable-next-line HS-1163
                this.__hs_container = {
                  timerService: new TimerService
                }
                let counter = {
                  count: 0
                };
                const intervalId = setInterval(() => {
                  // counter.count++;
                  counter.count = counter.count + 1;
                    }, 100);
                ht_return([
                  ht_testResult(intervalId !== undefined, true)
                ]);
              }
            `),
          getTimerServiceFile()
        ]);
      });

      it('does not collide with dotted get functions', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { TimeThing } from './TimeThing';
              function _main() {
                let t = new TimeThing();
                ht_return([
                  ht_testResult(t.setInterval('interval'), 'interval'),
                  ht_testResult(t.setTimeout('timeout'), 'timeout'),
                  ht_testResult(t.clearInterval('clearInterval'), 'clearInterval'),
                  ht_testResult(t.clearTimeout('clearTimeout'), 'clearTimeout'),
                ]);
              }
            `),
          new HsTestFile('source/TimeThing.ts',
            `export class TimeThing {
              setInterval(name: string) {
                return name;
              }
              setTimeout(name: string) {
                return name;
              }
              clearInterval(name: string) {
                return name;
              }
              clearTimeout(name: string) {
                return name;
              }
            }
            `),
          getTimerServiceFile()
        ]);
      });

      it('does not transpile StaticClass.getSomething().clearInterval', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
            import { StaticClass } from './StaticClass';
              function _main() {
                let t = StaticClass.getSomething();
                ht_return([
                  ht_testResult(t, 'thing'),
                  ht_testResult(StaticClass.getSomething(), 'thing'),
                ]);
              }
            `),
          new HsTestFile('source/StaticClass.ts',
            `export class StaticClass {
              static getSomething() {
                return StaticClass.getThing().clearInterval('thing');
              }

              clearInterval(name: string) {
                return name;
              }
              static getThing(): StaticClass{
                return new StaticClass();
              }
            }
            `),
          getTimerServiceFile()
        ]);
      });
      //END setInterval
    });
    //END time functions
  });

  describe('typeof', async () => {
    it('transpiles typeof', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
              function _main() {

                // @ts-expect-error
                hs_core_init();

                let x = 5;
                let y = 'Hello';
                let z = true;
                let a = undefined;
                let b = null;
                let c = {};
                let d = [];
                let e = () => {};
                ht_return([
                  ht_testResult(typeof x, 'number', 'x'),
                  ht_testResult(typeof y, 'string', 'y'),
                  ht_testResult(typeof z, 'boolean', 'z'),
                  ht_testResult(typeof a, 'undefined', 'a'),
                  ht_testResult(typeof b, 'undefined', 'b'),
                  ht_testResult(typeof c, 'object', 'c'),
                  ht_testResult(typeof d, 'object', 'd'),
                  ht_testResult(typeof e, 'function', 'e'),
                  ht_testResult(typeof main, 'function', 'e'),
                ]);
              }
            `),
      ]);
    });

    it('typeof exported function does not wrap function reference', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/utils.ts', `
          export function sum(a: number, b: number): number {
            return a + b;
          }
        `),
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { sum } from './utils';

          function _main() {
            // typeof should return "function" without wrapping sum in a closure
            const typeOfSum = typeof sum;
            // Verify the function still works correctly (not wrapped)
            const result = sum(5, 3);
            ht_return([
              ht_testResult(typeOfSum, 'function', 'typeof sum returns "function"'),
              ht_testResult(result, 8, 'sum function works correctly'),
            ]);
          }
        `),
      ]);
    });

    it('typeof object method does not wrap function reference', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          class TestClass {
            value: number = 10;

            add(x: number): number {
              return this.value + x;
            }
          }

          function _main() {
            const obj = new TestClass();
            // typeof should return "function" without wrapping obj.add in a closure
            const typeOfMethod = typeof obj.add;
            // Verify the method still works correctly (not wrapped)
            const result = obj.add(5);
            ht_return([
              ht_testResult(typeOfMethod, 'function', 'typeof obj.add returns "function"'),
              ht_testResult(result, 15, 'obj.add method works correctly'),
            ]);
          }
        `),
      ]);
    });

    it('typeof local function does not wrap function reference', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function localFunc(x: number): number {
            return x * 2;
          }

          function _main() {
            // typeof should return "function" without wrapping localFunc in a closure
            const typeOfLocal = typeof localFunc;
            // Verify the function still works correctly (not wrapped)
            const result = localFunc(7);
            ht_return([
              ht_testResult(typeOfLocal, 'function', 'typeof localFunc returns "function"'),
              ht_testResult(result, 14, 'localFunc function works correctly'),
            ]);
          }
        `),
      ]);
    });

    it('typeof function property does not wrap function reference', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          interface TestObj {
            func: (x: number) => number;
          }

          function addOne(x: number): number {
            return x + 1;
          }

          function _main() {
            const obj: TestObj = { func: addOne };
            // typeof should return "function" without wrapping obj.func in a closure
            const typeOfProp = typeof obj.func;
            // After typeof check, obj.func should still be accessible (even if wrapped when called)
            // The key is that typeof itself doesn't cause wrapping
            ht_return([
              ht_testResult(typeOfProp, 'function', 'typeof obj.func returns "function"'),
            ]);
          }
        `),
      ]);
    });
  });

  describe('delete', async () => {
    it('transpiles delete operator with simple, $-prefixed, and complex properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            // @ts-expect-error
            hs_core_init();

            // Define an object with some properties
            let obj = {
              property: 42,
              $special: 'secret',
              dynamic: true
            };

            // Test 1: Delete a simple property
            delete obj.property;

            // Test 2: Delete a $-prefixed property
            delete obj.$special;

            // Test 3: Delete a complex computed property
            const key = 'dynamic';
            delete obj[key + '']; // Forces a computed expression: obj["dynamic"]

            ht_return([
              ht_testResult(obj.property === undefined, true, 'simple property deleted'),
              ht_testResult(obj.$special === undefined, true, '$special property deleted'),
              ht_testResult(obj.dynamic === undefined, true, 'computed property deleted'),
            ]);
          }
          `),
      ]);
    });

    it('transpiles delete operator with simple, $-prefixed, and complex properties2', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            // @ts-expect-error
            hs_core_init();

            // Define an object with some properties
            let obj = {
              property: 42,
              $special: 'secret',
              dynamic: true
            };

            // Test 1: Delete a simple property (dot notation)
            delete obj.property;

            // Test 2: Delete a $-prefixed property (dot notation)
            delete obj.$special;

            // Test 3: Delete a complex computed property (bracket notation)
            const key = 'dynamic';
            delete obj[key + '']; // Forces a computed expression: obj["dynamic"]

            ht_return([
              ht_testResult(obj.property === undefined, true, 'simple property deleted'),
              ht_testResult(obj.$special === undefined, true, '$special property deleted'),
              ht_testResult(obj.dynamic === undefined, true, 'computed property deleted'),
            ]);
          }
          `),
      ]);
    });

    it('will convert int index into string, when used in delete', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          function _main() {
            // @ts-expect-error
            hs_core_init();

            let obj = {
              '0': 'a',
              '1': 'b',
              '2': 'c',
            };

            delete obj[1];

            ht_return([
              ht_testResult(obj[1], undefined, 'index 1 deleted'),
            ]);
          }
          `),
      ]);
    });

  });
});

function getTimerServiceFile(): HsTestFile {
  return new HsTestFile('source/TimerService.ts',
    `export class TimerService {
      constructor() {
      }
      setInterval(callback: () => void, interval: number) {
        return 1;
      }
      setTimeout(callback: () => void, timeout: number) {
        return 2;
      }
      clearInterval(intervalId: number) {
        return 3;
      }
      clearTimeout(timeoutId: number) {
        return 4;
      }
    }
    `);
}
