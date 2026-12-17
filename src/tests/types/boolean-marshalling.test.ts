//see unsupported-and-limitations.md, "Type philosophy" for more details
import { describe, it, expect } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

// const a: boolean = someTrueValue; //this might need to be null safe - have to check in AssignmentExpression
//       callMyFunc(someTrueValue); //might need to be null safe - have to check args in CallExpression
//       trueValues: (boolean | string)[] = [
//         (someTrueValue || otherValue && thisValue), true //might need to be null safe - have to check value in ArrayExpression
//       ]
describe('boolean marshalling', async () => {

  describe('aa', async () => {
    it('will assign when it is a boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const v: Record<string, boolean> = {
        a: true
      };
      ht_return([
        ht_testResult(v.a, true),
      ]);
    }
  `),
      ]);
    });
    it('will assign, when it is a boolean value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const yes = true;
      const v: Record<string, boolean> = {
        a: yes
      };
      ht_return([
        ht_testResult(v.a, true),
      ]);
    }
  `),
      ]);
    });
    it('will marshal aa value to boolean, when it is a non boolean value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const json : Record<string, any> = {
        b: 'sayHello'
      };

      let maybeTrue: boolean | undefined = undefined;
      const v: Record<string, boolean> = {
        // a: 'yes'
        a: json.b,
        b: true,
        c: maybeTrue
      };
      ht_return([
        ht_testResult(v.a, true),
      ]);
    }
  `),
      ]);
    });
    //END aa
  });

  describe('assignment', async () => {
    it('will transpile and evaluate complex conditional expressions correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const focusedChildToContainerRelativeShifts = [10];
      const containerTranslation = [5];
      const viewportOriginPosition = [0];
      const viewportWidth = 50;
      const focusTargetWidth = 20;

      const condition: boolean = focusedChildToContainerRelativeShifts[0] > -containerTranslation[0] + viewportOriginPosition[0] &&
                        focusedChildToContainerRelativeShifts[0] < -containerTranslation[0] + viewportOriginPosition[0] + viewportWidth - focusTargetWidth;

      ht_return([
        ht_testResult(condition, true),
      ]);
    }
  `),
      ]);
    });


    it('will transpile and evaluate assignments with optional boolean properties correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const profile: { isGuest?: boolean } = { isGuest: undefined };
      const isEditable = true;
      const isButtonFocused = false;

      let hidden = false;
      hidden = hidden || profile.isGuest || !isEditable || !isButtonFocused;

      ht_return([
        ht_testResult(hidden, true),
      ]);
    }
  `),
      ]);
    });
    //END assignment
  });

  describe('if statement', async () => {
    it('preserves numeric comparison grouping inside an optional observer callback', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
    interface ProfileSource {
      subscribe?: (listener: () => void) => void;
    }
    class AccountScreen {
      private lastWidth = -1;
      rows = 0;
      observe(source: ProfileSource, width: number) {
        this.lastWidth = width;
        source.subscribe?.(() => {
          if (this.lastWidth > 0) this.rows++;
        });
      }
    }
    function _main() {
      const screen = new AccountScreen();
      const source: ProfileSource = { subscribe: (listener: () => void) => listener() };
      screen.observe(source, 1280);
      const positive = screen.rows;
      screen.observe(source, 0);
      screen.observe(source, -1);
      screen.observe({}, 1280);
      ht_return([
        ht_testResult(positive, 1),
        ht_testResult(screen.rows, 1),
      ]);
    }
`),
      ]);
      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toContain('(true = (m.lastWidth > 0))');
    });

    it('preserves relational true and false boundaries inside optional calls', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
    function compare(value: number): string {
      const source: { run?: (callback: () => void) => void } = { run: (callback: () => void) => callback() };
      const result = { value: '' };
      source.run?.(() => {
        if (value > 0) result.value += 'gt';
        if (value >= 0) result.value += 'ge';
        if (value < 0) result.value += 'lt';
        if (value <= 0) result.value += 'le';
      });
      return result.value;
    }
    function _main() {
      ht_return([
        ht_testResult(compare(1), 'gtge'),
        ht_testResult(compare(0), 'gele'),
        ht_testResult(compare(-1), 'ltle'),
      ]);
    }
`),
      ]);
    });

    it('will transpile and evaluate complex conditional expressions correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const focusedChildToContainerRelativeShifts = [10];
      const containerTranslation = [5];
      const viewportOriginPosition = [0];
      const viewportWidth = 50;
      const focusTargetWidth = 20;

      let r = false;
      if(focusedChildToContainerRelativeShifts[0] > -containerTranslation[0] + viewportOriginPosition[0] &&
                        focusedChildToContainerRelativeShifts[0] < -containerTranslation[0] + viewportOriginPosition[0] + viewportWidth - focusTargetWidth){
        r = true;
      }

      ht_return([
        ht_testResult(r, true),
      ]);
    }
  `),
      ]);
    });

    it('will wrap Record boolean element access with = true in if condition', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const map: Record<string, boolean> = {};
      const key = "test";
      let r = "none";
      if (map[key]) {
        r = "found";
      }
      map[key] = true;
      let r2 = "none";
      if (map[key]) {
        r2 = "found";
      }
      ht_return([
        ht_testResult(r, "none"),
        ht_testResult(r2, "found"),
      ]);
    }
  `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Record element access in if condition must be wrapped with (true = ...) for invalid handling
      expect(mainSource).toMatch(/\(true = map\[key\]\)/);
    });

    it('will wrap Record boolean element access in class context with this', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class BatchTracker {
      private releasedStructsThisBatch: Record<string, boolean> | undefined = undefined;

      checkReleased(key: string): boolean {
        if (!this.releasedStructsThisBatch) {
          this.releasedStructsThisBatch = {};
        }
        if (this.releasedStructsThisBatch[key]) {
          return true;
        }
        this.releasedStructsThisBatch[key] = true;
        return false;
      }
    }

    function _main(){
      const tracker = new BatchTracker();
      const first = tracker.checkReleased("a");
      const second = tracker.checkReleased("a");
      ht_return([
        ht_testResult(first, false),
        ht_testResult(second, true),
      ]);
    }
  `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/\(true = m\.releasedStructsThisBatch\[key\]\)/);
    });

    it('will wrap Record element access when key is missing or false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const map: Record<string, boolean> = { a: true, b: false };
      let r1 = "none";
      if (map["missing"]) r1 = "found";
      let r2 = "none";
      if (map["b"]) r2 = "found";
      let r3 = "none";
      if (map["a"]) r3 = "found";
      ht_return([
        ht_testResult(r1, "none"),
        ht_testResult(r2, "none"),
        ht_testResult(r3, "found"),
      ]);
    }
  `),
      ]);
    });

    it('will wrap Record element access with method-call key (e.g. supportedTypes[args.mediaType.trim()]) in if condition', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const supportedTypes: Record<string, boolean> = { Season: true, Movie: true, ShortForm: true };
      const args = { mediaType: "  Movie  ", contentId: "123" };
      let r = "none";
      if (supportedTypes[args.mediaType.trim()]) {
        r = "found";
      }
      const args2 = { mediaType: "Unknown", contentId: "456" };
      let r2 = "none";
      if (supportedTypes[args2.mediaType.trim()]) {
        r2 = "found";
      }
      ht_return([
        ht_testResult(r, "found"),
        ht_testResult(r2, "none"),
      ]);
    }
  `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/\(true = supportedTypes\[args\.mediaType\.(Trim|trim)\(\)\]\)/);
    });

    it('will wrap array boolean element access in if condition', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const arr: boolean[] = [true, false];
      let r1 = "none";
      if (arr[0]) r1 = "found";
      let r2 = "none";
      if (arr[1]) r2 = "found";
      let r3 = "none";
      if (arr[99]) r3 = "found";
      ht_return([
        ht_testResult(r1, "found"),
        ht_testResult(r2, "none"),
        ht_testResult(r3, "none"),
      ]);
    }
  `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      expect(mainSource).toMatch(/\(true = arr\[/);
    });

    //END if statement
  });

  describe('Record and array element access in other boolean contexts', async () => {
    it('will assign Record element access to boolean variable correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const map: Record<string, boolean> = { x: true };
      const key = "x";
      const flag: boolean = map[key];
      ht_return([ht_testResult(flag, true)]);
    }
  `),
      ]);
    });

    it('will wrap Record element access when passed as call argument', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function takeBool(b: boolean) { return b; }
    function _main(){
      const map: Record<string, boolean> = { k: true };
      const v = takeBool(map["k"]);
      ht_return([ht_testResult(v, true)]);
    }
  `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;
      // Call argument context uses shouldRenderAsEqualsTrue -> EqualsTrue wrap
      expect(mainSource).toMatch(/takeBool\s*\(\s*\(true = map\[/);
    });

    it('will evaluate Record element access in logical expression correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const map: Record<string, boolean> = { a: true };
      const ok = true && map["a"];
      ht_return([ht_testResult(ok, true)]);
    }
  `),
      ]);
    });
  });

  describe('function calls', async () => {
    it('optional-chained call: strict equality and boolean args must NOT use (true = ...) boolean marshalling', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
enum StringEnum {
  Member = 'Value',
}
function fn(x: boolean) { return x; }
function _main() {
  let optionalFn: ((b: boolean) => void) | undefined = undefined;
  const a = StringEnum.Member;
  const b = StringEnum.Member;
  const someBoolean = true;
  optionalFn?.(a === StringEnum.Member);
  optionalFn?.(a === 'Value');
  optionalFn?.(a === b);
  optionalFn?.(someBoolean);
  fn(a === StringEnum.Member);
  ht_return([ht_testResult(true, true)]);
}
`),
      ], undefined, false);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
      // Regression: (true = ...) breaks BRS precedence for === lowered to =
      expect(mainSource).not.toMatch(/\[true\s*=\s*a\s*=/);
      expect(mainSource).toMatch(/\[a\s*=\s*["']Value["']\]/);
      expect(mainSource).not.toMatch(/\[true\s*=\s*someBoolean/);
      expect(mainSource).not.toMatch(/fn\s*\(\s*\(true\s*=\s*a\s*=/);
    });

    it('will transpile and evaluate function calls with optional boolean properties correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const profile: { isGuest?: boolean } = { isGuest: undefined };
      const isEditable = true;
      const isButtonFocused = false;

      let hidden = false;
      const v = doBoolThing(hidden || profile.isGuest || !isEditable || !isButtonFocused);

      ht_return([
        ht_testResult(v, true),
      ]);
    }

    function doBoolThing(v: boolean) {
      return v;
    }
  `),
      ]);
    });
    it('will transpile and evaluate function calls with any value as part of hcain properties correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const profile: { isGuest?: any } = { isGuest: undefined };
      const isEditable = true;
      const isButtonFocused = false;

      let hidden = false;
      const v = doBoolThing(hidden || profile.isGuest || !isEditable || !isButtonFocused);

      ht_return([
        ht_testResult(v, true),
      ]);
    }

    function doBoolThing(v: boolean) {
      return v;
    }
  `),
      ]);
    });
    it('will transpile and evaluate function calls with any type property, correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const profile: { isGuest: any } = { isGuest: undefined };
      const v = doBoolThing(profile.isGuest);

      ht_return([
        ht_testResult(v, false),
      ]);
    }

    function doBoolThing(v: boolean) {
      return v;
    }
  `),
      ]);
    });
    it('will transpile and evaluate function calls with optional boolean property, correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const profile: { isGuest?: boolean } = { };
      const v = doBoolThing(profile.isGuest, profile !== undefined);

      ht_return([
        ht_testResult(v, false),
      ]);
    }

    function doBoolThing(v: boolean, v2: boolean) {
      return v;
    }
  `),
      ]);
    });
    it('will preserve invalid for default parameter when nullable argument passed to boolean param with default true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const maybeUndefined: boolean | undefined = undefined;
      const result = setEnabled(maybeUndefined);
      ht_return([
        ht_testResult(result, true),
      ]);
    }

    function setEnabled(enabled: boolean = true) {
      return enabled;
    }
  `),
      ]);
    });
    it('will preserve invalid for default parameter when nullable argument passed to boolean param with default false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const maybeUndefined: boolean | undefined = undefined;
      const result = setDisabled(maybeUndefined);
      ht_return([
        ht_testResult(result, false),
      ]);
    }

    function setDisabled(disabled: boolean = false) {
      return disabled;
    }
  `),
      ]);
    });
    it('will use regular truthy conversion when nullable argument passed to boolean param without default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const maybeUndefined: boolean | undefined = undefined;
      const result = doBoolThing(maybeUndefined);
      ht_return([
        ht_testResult(result, false),
      ]);
    }

    function doBoolThing(v: boolean) {
      return v;
    }
  `),
      ]);
    });
    it('will use regular truthy conversion when non-nullable argument passed to boolean param with default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const value: any = "truthy";
      const result = setEnabled(value);
      ht_return([
        ht_testResult(result, true),
      ]);
    }

    function setEnabled(enabled: boolean = true) {
      return enabled;
    }
  `),
      ]);
    });
    it('will use AsIs when strictly boolean argument passed to boolean param with default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const boolValue: boolean = false;
      const result = setEnabled(boolValue);
      ht_return([
        ht_testResult(result, false),
      ]);
    }

    function setEnabled(enabled: boolean = true) {
      return enabled;
    }
  `),
      ]);
    });
    it('will preserve invalid for optional parameter (?: syntax) when nullable argument passed', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function _main(){
      const options: { animated?: boolean } | undefined = undefined;
      const result = doAction(options?.animated);
      ht_return([
        ht_testResult(result, true),
      ]);
    }

    function doAction(animated?: boolean) {
      // If animated is undefined/invalid, default to true
      if (animated === undefined) {
        return true;
      }
      return animated;
    }
  `),
      ]);
    });
    //END function calls
  });

  describe('method calls', async () => {
    it('will preserve invalid for default parameter when nullable argument passed to class method with boolean param with default true', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean = true) {
        return authenticated;
      }
    }

    function _main(){
      const client = new ApiClient();
      const maybeUndefined: boolean | undefined = undefined;
      const result = client.getStandardHeaders(maybeUndefined);
      ht_return([
        ht_testResult(result, true),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for default parameter when nullable argument passed to class method with boolean param with default false', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(isMiddlewareToken: boolean = false) {
        return isMiddlewareToken;
      }
    }

    function _main(){
      const client = new ApiClient();
      const maybeUndefined: boolean | undefined = undefined;
      const result = client.getStandardHeaders(maybeUndefined);
      ht_return([
        ht_testResult(result, false),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for default parameters when multiple nullable arguments passed to class method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean = true, isMiddlewareToken: boolean = false) {
        return { authenticated, isMiddlewareToken };
      }
    }

    function _main(){
      const client = new ApiClient();
      const args: { authenticated?: boolean; isMiddlewareToken?: boolean } = {};
      const headers = client.getStandardHeaders(args.authenticated, args.isMiddlewareToken);
      ht_return([
        ht_testResult(headers.authenticated, true),
        ht_testResult(headers.isMiddlewareToken, false),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for default parameters when nullable variables passed to class method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean = true, isMiddlewareToken: boolean = false) {
        return { authenticated, isMiddlewareToken };
      }
    }

    function _main(){
      const client = new ApiClient();
      // Test with separate nullable variables (simulating extracted values)
      const authenticated: boolean | undefined = undefined;
      const isMiddlewareToken: boolean | undefined = undefined;
      const headers = client.getStandardHeaders(authenticated, isMiddlewareToken);
      ht_return([
        ht_testResult(headers.authenticated, true),
        ht_testResult(headers.isMiddlewareToken, false),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for default parameters when bracket notation property access passed to class method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    type JsonData = Record<string, any>;

    class ApiClient {
      getStandardHeaders(authenticated: boolean = true, isMiddlewareToken: boolean = false) {
        return { authenticated, isMiddlewareToken };
      }
    }

    function _main(){
      const client = new ApiClient();
      // This matches production scenario: JsonData (Record<string, any>) forces bracket notation
      const args: JsonData = {};
      // args.authenticated becomes args["authenticated"] in BrightScript due to JsonData type
      const headers = client.getStandardHeaders(args.authenticated, args.isMiddlewareToken);
      ht_return([
        ht_testResult(headers.authenticated, true),
        ht_testResult(headers.isMiddlewareToken, false),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for optional parameter (?: syntax) when nullable argument passed to class method', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ActionHandler {
      doAction(animated?: boolean) {
        // If animated is undefined/invalid, default to true
        if (animated === undefined) {
          return true;
        }
        return animated;
      }
    }

    function _main(){
      const handler = new ActionHandler();
      const options: { animated?: boolean } | undefined = undefined;
      const result = handler.doAction(options?.animated);
      ht_return([
        ht_testResult(result, true),
      ]);
    }
  `),
      ]);
    });

    it('will use regular truthy conversion when nullable argument passed to class method without default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean) {
        return authenticated;
      }
    }

    function _main(){
      const client = new ApiClient();
      const maybeUndefined: boolean | undefined = undefined;
      const result = client.getStandardHeaders(maybeUndefined);
      ht_return([
        ht_testResult(result, false),
      ]);
    }
  `),
      ]);
    });

    it('will preserve invalid for default parameters when non-boolean non-nullable argument passed to boolean param with default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    function setEnabled(enabled: boolean = true) {
      return enabled;
    }

    function _main(){
      // Test case: argument is NOT strictly boolean, NOT nullable (per our detection),
      // NOT any, but parameter has default
      // This tests the missing case: when parameter has default and argument is not strictly boolean,
      // we should use hs_truthy_preserve_invalid instead of hs_truthy
      // This ensures defaults work even when argument type is not detected as nullable
      const obj: Record<string, string> = {};
      // Access non-existent property - runtime value is invalid
      // TypeScript sees this as string | undefined, but if we use a type assertion
      // to force it to string, it won't be detected as nullable
      const value: string = obj["missing"] as string; // Type assertion to string
      // Now value is typed as string (not nullable), but runtime value is invalid
      // Current code would wrap with hs_truthy() which converts invalid -> false, breaking defaults
      // We need hs_truthy_preserve_invalid to preserve invalid so defaults work
      const result = setEnabled(value as any); // Use any to test the any case, but the fix should handle non-any too
      ht_return([
        ht_testResult(result, true), // Should use default value true, not false from hs_truthy(invalid)
      ]);
    }
  `),
      ]);
    });

    it('will NOT wrap boolean literals with hs_truthy_preserve_invalid when passed to boolean param with default', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      function setEnabled(enabled: boolean = true) {
        return enabled;
      }

      function setDisabled(disabled: boolean = false) {
        return disabled;
      }

      function _main(){
        // Pass boolean literals directly - they should NOT be wrapped
        const result1 = setEnabled(true);
        const result2 = setEnabled(false);
        const result3 = setDisabled(true);
        const result4 = setDisabled(false);
        ht_return([
          ht_testResult(result1, true),
          ht_testResult(result2, false),
          ht_testResult(result3, true),
          ht_testResult(result4, false),
        ]);
      }
    `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;

      // Boolean literals should be passed as-is, NOT wrapped with hs_truthy_preserve_invalid
      expect(mainSource).not.toMatch(/hs_truthy_preserve_invalid\(true\)/);
      expect(mainSource).not.toMatch(/hs_truthy_preserve_invalid\(false\)/);

      // They should appear directly in the function call
      expect(mainSource).toMatch(/setEnabled\(true\)/);
      expect(mainSource).toMatch(/setEnabled\(false\)/);
      expect(mainSource).toMatch(/setDisabled\(true\)/);
      expect(mainSource).toMatch(/setDisabled\(false\)/);
    });

    it('will NOT wrap boolean literals when passed to method with optional boolean parameter', async () => {
      const result = await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
      class TestClass {
        getSubView(id: string, isDeepSearch = false): string {
          return id + (isDeepSearch ? "_deep" : "_shallow");
        }
      }

      function _main(){
        const obj = new TestClass();
        // Pass boolean literal to method with optional boolean parameter
        // This matches the production scenario: getSubView("id", true)
        const result1 = obj.getSubView("test", true);
        const result2 = obj.getSubView("test", false);
        ht_return([
          ht_testResult(result1, "test_deep"),
          ht_testResult(result2, "test_shallow"),
        ]);
      }
    `),
      ]);

      const mainSource = result.files.find(f => f.path.endsWith('main.brs')).contents;

      // Boolean literals should NOT be wrapped when passed to methods
      expect(mainSource).not.toMatch(/hs_truthy_preserve_invalid\(true\)/);
      expect(mainSource).not.toMatch(/hs_truthy_preserve_invalid\(false\)/);

      // They should appear directly in the method call
      expect(mainSource).toMatch(/getSubView\("test", true\)/);
      expect(mainSource).toMatch(/getSubView\("test", false\)/);
    });

    it('will preserve invalid when first argument is defined and second is nullable with default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean, isMiddlewareToken: boolean = false) {
        return { authenticated, isMiddlewareToken };
      }
    }

    function _main(){
      const client = new ApiClient();
      const args: { authenticated: boolean; isMiddlewareToken?: boolean } = {
        authenticated: true,
        isMiddlewareToken: undefined
      };
      const headers = client.getStandardHeaders(args.authenticated, args.isMiddlewareToken);
      ht_return([
        ht_testResult(headers.authenticated, true),
        ht_testResult(headers.isMiddlewareToken, false),
      ]);
    }
  `),
      ]);
    });


    it('will use AsIs when strictly boolean argument passed to class method with default', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
    class ApiClient {
      getStandardHeaders(authenticated: boolean = true) {
        return authenticated;
      }
    }

    function _main(){
      const client = new ApiClient();
      const boolValue: boolean = false;
      const result = client.getStandardHeaders(boolValue);
      ht_return([
        ht_testResult(result, false),
      ]);
    }
  `),
      ]);
    });
    //END method calls
  });

  describe('state fields', async () => {
    it('handles if statement with optional boolean state field', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { View, IProfile } from './View';
            function _main() {
              const v = new View();
              console.info(v.getField('profile'));
              console.info(v.getField('profile').isEnabled);

              let r = false;
              if (v.profile.isEnabled && !v.profile.isDisabled) {
                r = true;
              }
              ht_return([
                ht_testResult(r, true),
              ]);
            }
          `),
        new HsTestFile('source/View.ts',
          `
          export function state(target: any, propertyKey: string): void {
            // This decorator intentionally does nothing at runtime
          }
          export interface IProfile {
            isEnabled?: boolean;
            isDisabled?: boolean;
          }
          export class View {
            state = {
              profile: {
                isEnabled: true
              }
            };

            @state profile!: IProfile;

            getField(field: string) {
              return this.state[field];
            }
            setLayoutField(field: string, value: any) {
              this.state[field] = value;
            }

            makeDirty(field: string) {
            }
          }
          `)
      ]);
    });
    //END @state fields
  });

  describe('array', async () => {
    it('will assign when it is a boolean literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const v: boolean[] = [true, false];
    ht_return([
      ht_testResult(v[0], true),
      ht_testResult(v[1], false)
    ]);
  }
  `),
      ]);
    });

    it('will assign when it is a boolean variable', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const yes = true;
    const no = false;
    const v: boolean[] = [yes, no];
    ht_return([
      ht_testResult(v[0], true),
      ht_testResult(v[1], false)
    ]);
  }
  `),
      ]);
    });

    it('will marshal a non-boolean value to boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const json: Record<string, any> = {
      b: 'sayHello'
    };
    const v: boolean[] = [json.b];
    ht_return([
      ht_testResult(v[0], true)
    ]);
  }
  `),
      ]);
    });

    it('will marshal undefined to boolean', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    let maybeTrue: boolean | undefined = undefined;
    const v: boolean[] = [maybeTrue];
    ht_return([
      ht_testResult(v[0], false)
    ]);
  }
  `),
      ]);
    });

    it('will marshal mixed non-boolean values to booleans', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const json: Record<string, any> = {
      b: 'sayHello',
      c: 42
    };
    const empty = '';
    const v: boolean[] = [json.b, json.c, empty];
    ht_return([
      ht_testResult(v[0], true),
      ht_testResult(v[1], true),
      ht_testResult(v[2], false)
    ]);
  }
  `),
      ]);
    });

    it('will handle an empty array', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const v: boolean[] = [];
    ht_return([
      ht_testResult(v.length, 0)
    ]);
  }
  `),
      ]);
    });

    it('will marshal any to boolean in a function call', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
  function _main(){
    const s:any = 'yes';
    const b: boolean = s;
    const c: boolean = b;
    ht_return([
      ht_testResult(takeBool(s), true),
      ht_testResult(takeBool(b), true),
      ht_testResult(takeBool(c), true),
      ht_testResult(takeBool(true), true),
      ht_testResult(takeBool(false), false)
    ]);
  }
    function takeBool(v: boolean){ return v;}
  `),
      ]);
    });

    //END array
  });

  describe('Boolean class', () => {
    it('Can create a Boolean instance', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const num = new Boolean(true);
            ht_return([
              ht_testResult(num.valueOf(), true)
            ]);
          }
        `)
      ]);
    });
  });

});

