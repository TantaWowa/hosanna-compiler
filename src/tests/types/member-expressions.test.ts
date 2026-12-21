import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('member expressions', async () => {
  describe('computed access', async () => {
    describe('literal properties', async () => {
      it('accesses object with numeric literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { "42": "value" };
                const result = obj[42];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });

      it('accesses array with numeric literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr[1];
                ht_return([ht_testResult(result, "b")]);
              }
            `),
        ]);
      });

      it('accesses object with string literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { "key": "value" };
                const result = obj["key"];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });


      it('accesses object with int with toString()', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { "0": "value" };
                const key = 0;
                const result = obj[key.toString()];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });

      it('accesses array with numeric string literal (should warn and convert)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr["1"];
                ht_return([ht_testResult(result, "b")]);
              }
            `),
        ], /SubOptimalArrayAccesss_ArrayWithStringKey.*Accessing array with string key/);
      });

      it('accesses RegExp match result with numeric string literal (should warn and convert)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const regex = /(\\w+)/;
                const text = "hello";
                const match = regex.exec(text);
                if (match !== null) {
                  const fullMatch = match["0"];
                  const group = match["1"];
                  ht_return([
                    ht_testResult(fullMatch, "hello"),
                    ht_testResult(group, "hello")
                  ]);
                } else {
                  ht_return([ht_testResult(false, true)]);
                }
              }
            `),
        ], /SubOptimalArrayAccesss_ArrayWithStringKey.*Accessing array with string key/);
      });

      it('accesses RegExpExecArray with non-numeric string literal (should error)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const regex = /(\\w+)/;
                const text = "hello";
                const match = regex.exec(text);
                if (match !== null) {
                  const matchItem: RegExpExecArray = match;
                  const fullMatch = matchItem['nonNumericKey'];
                  ht_return([ht_testResult(fullMatch, undefined)]);
                } else {
                  ht_return([ht_testResult(false, true)]);
                }
              }
            `),
        ], /ArrayAccessWithNonNumericStringLiteral.*Cannot access array with non-numeric string literal/);
      });

      it('accesses RegExpExecArray from matches array with non-numeric string literal (should error)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const template = "hello {{name}} world {{value}}";
                const regex = /\\{\\{(\\w+)\\}\\}/g;

                // Collect all matches first
                const matches: RegExpExecArray[] = [];
                let match = regex.exec(template);
                while (match !== null) {
                  matches.push(match);
                  match = regex.exec(template);
                }

                // Process each match - this should error on 'nonNumericKey'
                for (let i = 0; i < matches.length; i++) {
                  const matchItem = matches[i];
                  const fullMatch = matchItem['nonNumericKey']; // Should error - non-numeric string literal on array
                  const expression = matchItem[1]; // This is fine - numeric index
                }
                ht_return([ht_testResult(true, true)]);
              }
            `),
        ], /ArrayAccessWithNonNumericStringLiteral.*Cannot access array with non-numeric string literal/);
      });

      it('accesses any type with string literal (should NOT error - any could be object)', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj: any = { __hs_container: { nodePool: "test" } };
                // hs:disable-next-line HS-1163
                const result = obj.__hs_container['nodePool'];
                ht_return([ht_testResult(result, "test")]);
              }
            `),
        ]);
      });

      it('accesses RegExp match result with multiple numeric string literals', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const regex = /\\{\\{([^}]*)\\}\\}/g;
                const template = "{{name}} and {{value}}";
                const matches = [];
                let match = regex.exec(template);
                while (match !== null) {
                  matches.push(match["0"]);
                  match = regex.exec(template);
                }
                ht_return([
                  ht_testResult(matches.length, 2),
                  ht_testResult(matches[0], "{{name}}"),
                  ht_testResult(matches[1], "{{value}}")
                ]);
              }
            `),
        ], /SubOptimalArrayAccesss_ArrayWithStringKey.*Accessing array with string key/);
      });

      it('accesses array with non-numeric string literal (should error)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr["abc"];
                ht_return([ht_testResult(result, undefined)]);
              }
            `),
        ], /ArrayAccessWithNonNumericStringLiteral.*Cannot access array with non-numeric string literal/);
      });

      it('accesses array with string literal exceeding MAX_ROKU_SAFE_INT (should warn)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr["2147483648"]; // Exceeds MAX_ROKU_SAFE_INT (2147483647) but is numeric
                ht_return([ht_testResult(result, undefined)]);
              }
            `),
        ], /SubOptimalArrayAccesss_ArrayWithStringKey.*Accessing array with string key/);
      });

      it('accesses array with string literal with leading zeros (should error)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr["01"]; // Leading zero
                ht_return([ht_testResult(result, undefined)]);
              }
            `),
        ], /ArrayAccessWithNonNumericStringLiteral.*Cannot access array with non-numeric string literal/);
      });

      it('accesses array with empty string literal (should error)', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr[""];
                ht_return([ht_testResult(result, undefined)]);
              }
            `),
        ], /ArrayAccessWithNonNumericStringLiteral.*Cannot access array with non-numeric string literal/);
      });
    });

    describe('array-like objects', async () => {
      it('accesses array with number variable', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const index: number = 1;
                const result = arr[index];
                ht_return([ht_testResult(result, "b")]);
              }
            `),
        ]);
      });

      it('accesses array with string variable', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const index: string = "1";
                const result = arr[index];
                ht_return([ht_testResult(result, "b")]);
              }
            `),
        ], /SubOptimalArrayAccesss_ArrayWithStringKey.*Accessing array with string key/);
      });

      it('accesses array with unknown type property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const index = getUnknownIndex(); // Assume this returns any
                const result = arr[index];
                ht_return([ht_testResult(result, "b")]);
              }
              function getUnknownIndex(): any { return 1; }
            `),
        ], /SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access/);
      });
    });

    describe('object-like objects', async () => {
      it('accesses object with string variable', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { a: "value" };
                const key: string = "a";
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });

      it('accesses object with number variable', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { "1": "value" };
                const key: number = 1;
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ], /SubOptimalArrayAccesss_UncommonAccess.*Accessing object with numeric key/);
      });

      it('accesses object with unknown type property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { a: "value" };
                const key = getUnknownKey(); // Assume this returns any
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
              function getUnknownKey(): any { return "a"; }
            `),
        ], /SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access/);
      });
    });

    describe('unknown or any types', async () => {
      it('accesses unknown type object with string property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj: unknown = { a: "value" };
                const key = "a";
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ], /.*SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access.*/);
      });

      it('accesses any type object with number property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj: any = { "1": "value" };
                const key = 1;
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ], /SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access/);
      });

      it('accesses any type object with unknown property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj: any = { a: "value" };
                const key = getUnknownKey(); // Assume this returns any
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
              function getUnknownKey(): any { return "a"; }
            `),
        ], /SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access/);
      });
    });

    describe('optional chaining', async () => {
      it('accesses object with optional computed property', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { a: "value" };
                const key: string = "a";
                const result = obj?.[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });

      it('accesses undefined object with optional computed property', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = undefined;
                const key: string = "a";
                // hs:disable-next-line HS-1163
                const result = obj?.[key];
                ht_return([ht_testResult(result, undefined)]);
              }
            `),
        ]);
      });
    });

    describe('edge cases', async () => {
      it('accesses union type with string property', async () => {
        await transpileAndExpectBrsErrors([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                let obj: { a: string } | string[];
                // const obj: { a: string } | string[] = { a: "value" };
                const key = "a";
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ], /SubOptimalArrayAccesss_AmbiguousAccess.*Ambiguous member access/);
      });

      it('accesses array with numeric string literal', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const arr = ["a", "b", "c"];
                const result = arr["1"];
                ht_return([ht_testResult(result, "b")]);
              }
            `),
        ]);
      });

      it('accesses object with numeric string variable', async () => {
        await transpileAndRunBrs([
          new HsTestFile('source/main.ts',
            `// hs:no-module
              function _main() {
                const obj = { "1": "value" };
                const key = "1";
                const result = obj[key];
                ht_return([ht_testResult(result, "value")]);
              }
            `),
        ]);
      });

      it('accesses union of keyed object types with string variable (no AmbiguousAccess warning)', async () => {
        const { ProgramBuilder } = await import('../../ProgramBuilder.js');
        const { getBridgeFiles } = await import('../../test-utils/test-utils.js');
        const builder = new ProgramBuilder();
        const files = [
          new HsTestFile('source/main.ts',
            `// hs:no-module
              interface IStyleDictionary { [key: string]: string }
              type SectionA = { [key: string]: IStyleDictionary };
              type SectionB = { [key: string]: IStyleDictionary };
              type SectionC = { [key: string]: IStyleDictionary };
              type SectionData = SectionA | SectionB | SectionC;
              function _main() {
                const dataMap: Record<string, SectionData> = {
                  s1: { foo: { bar: "value" } },
                  s2: { baz: { qux: "other" } }
                };
                const sections = ["s1", "s2"];
                const mappedKey = "foo";
                for (const section of sections) {
                  const sectionData = dataMap[section];
                  if (!sectionData) continue;
                  const viewMapping = sectionData[mappedKey];
                  if (viewMapping) {
                    ht_return([ht_testResult(viewMapping.bar ?? viewMapping.qux, "value")]);
                  }
                }
                ht_return([ht_testResult("fallback", "fallback")]);
              }
            `),
          ...getBridgeFiles()
        ];
        await builder.runTestFiles(files, false, {});
        const diagnostics = builder.program.getDiagnostics();
        const ambiguousAccess = diagnostics.find(
          d => d.message?.includes('SubOptimalArrayAccesss_AmbiguousAccess') || d.code === 'HS-1044'
        );
        expect(ambiguousAccess).toBeUndefined();
      });
    });
  });

  describe('number instance methods', async () => {
    it('supports number.toFixed with integer digits', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const n = 12.3456;
              ht_return([
                // hs:disable-next-line HS-1105
                ht_testResult(n.toFixed(0), '12', 'toFixed(0)'),
                // hs:disable-next-line HS-1105
                ht_testResult(n.toFixed(1), '12.3', 'toFixed(1)'),
                // hs:disable-next-line HS-1105
                ht_testResult(n.toFixed(3), '12.346', 'toFixed(3)')
              ]);
            }
          `),
      ]);
    });

    it('supports number.toFixed clamping digits and negatives', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              ht_return([
                // hs:disable-next-line HS-1105
                ht_testResult((-1.2345).toFixed(2), "-1.23", 'toFixed(2)'),
                // hs:disable-next-line HS-1105
                ht_testResult((1.2).toFixed(25), "1.2000000000000000000000000", 'toFixed(25) long-path')
              ]);
            }
          `),
      ]);
    });

    it('toFixed throws RangeError when digits < 0', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let error: any;
              try {
                // hs:disable-next-line HS-1105
                const a = (1.2).toFixed(-1);
              } catch (e) {
                error = e;
                }
              ht_return([ht_testResult(e?.message, "RangeError: toFixed() digits argument must be between 0 and 100")]);
            }
          `),
      ]);
    });

    it('toFixed throws RangeError when digits > 100', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              let error: any;
              try {
                // hs:disable-next-line HS-1105
                const a = (1.2).toFixed(200);
              } catch (e) {
                error = e;
              }
              ht_return([ht_testResult(e?.message, "RangeError: toFixed() digits argument must be between 0 and 100")]);
            }
          `),
      ]);
    });

    it('supports optional chaining on number.toFixed', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const maybe = undefined as number | undefined;
              // hs:disable-next-line HS-1105
              const r = maybe?.toFixed(2);
              ht_return([ht_testResult(r, undefined)]);
            }
          `),
      ]);
    });

    it('toFixed returns "NaN" for NaN-like values without crashing (uses hs_isNaN)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              // hs:disable-next-line HS-1105
              const w = Number("invalid") as number;
              // hs:disable-next-line HS-1105
              const h = Number("x") as number;
              ht_return([
                // hs:disable-next-line HS-1105
                ht_testResult(w.toFixed(0), "NaN", 'toFixed on Number("invalid")'),
                // hs:disable-next-line HS-1105
                ht_testResult(h.toFixed(0), "NaN", 'toFixed on Number("x")')
              ]);
            }
          `),
      ]);
    });
  });

  describe('access in for-in loop', async () => {
    it('accesses array with for-in loop', async () => {
      await transpileAndExpectBrsErrors([
        new HsTestFile('source/main.ts',
          `// hs:no-module
            function _main() {
              const pluginIds = ["a", "b", "c"];

              let ids = [];

              for (const id in pluginIds) {
                const pluginId = pluginIds[id];
                ids.push(pluginId);
              }

              ht_return([ht_testResult(ids, ["a", "b", "c"])]);
            }
          `),
      ], [/ForInOnArray.*/, /SubOptimalArrayAccesss_ArrayWithStringKey.*/]);
    });
  });
});