import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';
import { findMeaningfulParentForType } from '../../TypeUtils';

describe('logical expressions use their nearest value consumer', () => {
  it('emits value chains for returns and string call arguments inside conditions', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/context.ts', `
          function hasText(value: string): boolean {
            return value.length > 0;
          }

          export function pick(flag: boolean, a: string, b: string): string {
            if (flag) return a || b;
            return '';
          }

          export function testArgument(a: string, b: string): boolean {
            if (hasText(a || b)) return true;
            return false;
          }
        `),
      ], false);

      const context = Object.values((builder.program as any).files)
        .find((file: any) => /context\.ts$/.test(file.srcPath));
      const brs: string = (context as any).transpiledCode;
      expect(brs, 'transpiled context.ts should have code').toBeTruthy();

      const pickStart = brs.indexOf('module.pick = function');
      const argumentStart = brs.indexOf('module.testArgument = function');
      expect(pickStart).toBeGreaterThan(-1);
      expect(argumentStart).toBeGreaterThan(pickStart);
      expect(brs.slice(pickStart, argumentStart)).toContain('return hs_logical_chain(');
      expect(brs.slice(argumentStart)).toMatch(/hasText\(hs_logical_chain\(/);
    } finally {
      if (builder.program && typeof builder.program.cleanup === 'function') {
        builder.program.cleanup();
      }
    }
  });

  it('preserves return values in braced and unbraced control-flow bodies', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function unbraced(flag: boolean, a: any, b: any): any {
          if (flag) return a || b;
          return 'miss';
        }

        function braced(flag: boolean, a: any, b: any): any {
          if (flag) {
            return a || b;
          }
          return 'miss';
        }

        function fromElseIf(mode: number, a: any, b: any): any {
          if (mode === 1) return 'one';
          else if (mode === 2) return a || b;
          return 'miss';
        }

        function nested(flag: boolean, inner: boolean, a: any, b: any): any {
          if (flag) {
            if (inner) return a || b;
          }
          return 'miss';
        }

        function _main() {
          const objectValue = { id: 'object' };
          ht_return([
            ht_testResult(unbraced(true, '', 'fallback'), 'fallback', 'unbraced string'),
            ht_testResult(braced(true, 0, 7), 7, 'braced number'),
            // hs:disable-next-line HS-1163
            ht_testResult(fromElseIf(2, undefined, objectValue).id, 'object', 'else-if object'),
            ht_testResult(nested(true, true, undefined, undefined), undefined, 'nested undefined'),
            ht_testResult(unbraced(false, 'ignored', 'ignored'), 'miss', 'control false')
          ]);
        }
      `),
    ]);
  });

  it('preserves return values in while, do, and for bodies while guarding their conditions', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function fromWhile(flag: any, a: any, b: any): any {
          while (flag) return a || b;
          return 'miss';
        }

        function fromDo(a: any, b: any): any {
          do return a || b;
          while (false);
        }

        function fromFor(flag: any, a: any, b: any): any {
          for (let index = 0; flag && index < 1; index += 1) {
            return a || b;
          }
          return 'miss';
        }

        function conditionGuard(a: any, b: any): string {
          let result = 'miss';
          while (a || b) {
            result = 'while';
            break;
          }
          do {
            if (!(a || b)) break;
            result += ':do';
          } while (false);
          for (let index = 0; (a || b) && index < 1; index += 1) {
            result += ':for';
            break;
          }
          return result;
        }

        function _main() {
          ht_return([
            ht_testResult(fromWhile(true, '', 'while-value'), 'while-value', 'while body return'),
            ht_testResult(fromDo(0, 9), 9, 'do body return'),
            ht_testResult(fromFor('go', false, 'for-value'), 'for-value', 'for body return'),
            ht_testResult(conditionGuard(undefined, 'go'), 'while:do:for', 'direct conditions stay Boolean'),
            ht_testResult(conditionGuard(undefined, undefined), 'miss', 'invalid conditions stay safe')
          ]);
        }
      `),
    ]);
  });

  it('uses call parameter types before an enclosing condition', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function isSelected(value: string): boolean {
          return value === 'selected';
        }

        function acceptsBoolean(value: boolean): boolean {
          return value;
        }

        function stringArgument(a: any, b: any): string {
          if (isSelected((a || b))) return a || b;
          return 'miss';
        }

        function booleanArgument(a: any, b: any): string {
          if (acceptsBoolean(a || b)) return 'truthy';
          return 'falsy';
        }

        function _main() {
          ht_return([
            ht_testResult(stringArgument('', 'selected'), 'selected', 'string argument keeps value'),
            ht_testResult(stringArgument('', 'other'), 'miss', 'string argument false condition'),
            ht_testResult(booleanArgument(undefined, 'yes'), 'truthy', 'Boolean parameter normalizes value'),
            ht_testResult(booleanArgument(undefined, ''), 'falsy', 'Boolean parameter normalizes falsy')
          ]);
        }
      `),
    ]);
  });

  it('keeps logical values when a property or element access consumes them', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        interface SelectedValue { flag: boolean; label: string; }

        function stringReceiver(a: string | undefined, b: string): string {
          if ((a || b).length) return a || b;
          return 'miss';
        }

        function propertyReceiver(a: SelectedValue | undefined, b: SelectedValue): string {
          if ((a || b).flag) return (a || b).label;
          return 'miss';
        }

        function elementReceiver(a: SelectedValue | undefined, b: SelectedValue): string {
          if ((a || b)['flag']) return (a || b)['label'];
          return 'miss';
        }

        function _main() {
          const selected = { flag: true, label: 'selected' };
          ht_return([
            ht_testResult(stringReceiver(undefined, 'fallback'), 'fallback', 'string member receiver'),
            ht_testResult(propertyReceiver(undefined, selected), 'selected', 'property receiver'),
            ht_testResult(elementReceiver(undefined, selected), 'selected', 'element receiver')
          ]);
        }
      `),
    ], undefined, true);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/len\(hs_logical_chain\(/);
    expect(mainSource).toMatch(/if hs_logical_chain\([^\n]+\)\.flag/);
    expect(mainSource).toMatch(/if \(true = hs_logical_chain\([^\n]+\)\["flag"\]\)/);
  });

  it('uses the element type of Boolean rest parameters', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function firstBoolean(...values: boolean[]): any {
          return values[0];
        }

        function throughRest(a: any, b: any): any {
          return firstBoolean(a || b);
        }

        function _main() {
          ht_return([
            ht_testResult(throughRest(undefined, 'yes'), true, 'truthy rest argument is Boolean'),
            ht_testResult(throughRest(undefined, ''), false, 'falsy rest argument is Boolean')
          ]);
        }
      `),
    ]);
  });

  it('uses each fixed tuple-rest element type for its matching argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function tupleValues(prefix: string, ...values: [boolean, string]): any[] {
          return values;
        }

        function throughTuple(a: any, b: any, c: any, d: any): any[] {
          return tupleValues('prefix', a || b, c || d);
        }

        function _main() {
          const values = throughTuple(undefined, 'yes', '', 'label');
          ht_return([
            ht_testResult(values[0], true, 'first tuple-rest argument is Boolean'),
            ht_testResult(values[1], 'label', 'second tuple-rest argument stays string')
          ]);
        }
      `),
    ]);
  });

  it('uses a variadic tuple tail type for every repeated rest argument', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function tupleTail(prefix: number, ...values: [string, boolean, ...boolean[]]): any[] {
          return values;
        }

        function throughTupleTail(a: any, b: any, c: any, d: any, e: any, f: any, g: any, h: any): any[] {
          return tupleTail(0, a || b, c || d, e || f, g || h);
        }

        function _main() {
          const values = throughTupleTail(undefined, 'label', undefined, 'yes', undefined, 'tail', undefined, '');
          ht_return([
            ht_testResult(values[0], 'label', 'fixed string tuple element stays a value'),
            ht_testResult(values[1], true, 'fixed Boolean tuple element normalizes'),
            ht_testResult(values[2], true, 'first variadic Boolean tail element normalizes'),
            ht_testResult(values[3], false, 'second variadic Boolean tail element normalizes')
          ]);
        }
      `),
    ]);
  });

  it('maps a variadic tuple middle and fixed suffix from opposite ends', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function tupleMiddle(prefix: string, ...values: [string, ...boolean[], number]): any[] {
          return values;
        }

        function throughTupleMiddle(
          a: any, b: any, c: any, d: any, e: any,
          f: any, g: any, h: any, i: any, j: any
        ): any[] {
          return tupleMiddle('prefix', a || b, c || d, e || f, g || h, i || j);
        }

        function _main() {
          const values = throughTupleMiddle(
            undefined, 'label', undefined, 'first', undefined,
            '', undefined, 'third', 0, 7
          );
          ht_return([
            ht_testResult(values[0], 'label', 'fixed tuple prefix stays string'),
            ht_testResult(values[1], true, 'first variadic Boolean normalizes'),
            ht_testResult(values[2], false, 'second variadic Boolean normalizes'),
            ht_testResult(values[3], true, 'third variadic Boolean normalizes'),
            ht_testResult(values[4], 7, 'fixed tuple suffix stays number')
          ]);
        }
      `),
    ]);
  });

  it('honors explicit Boolean parameter defaults without changing value defaults', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function booleanDefault(a: any, b: any, value: boolean = a || b): any {
          return value;
        }

        function stringDefault(a: any, b: any, value: string = a || b): any {
          return value;
        }

        function anyDefault(a: any, b: any, value: any = a || b): any {
          return value;
        }

        function inferredDefault(a: any, b: any, value = a || b): any {
          return value;
        }

        function _main() {
          ht_return([
            ht_testResult(booleanDefault(undefined, 'yes'), true, 'Boolean default normalizes'),
            ht_testResult(booleanDefault(undefined, ''), false, 'Boolean default normalizes falsy'),
            ht_testResult(stringDefault(undefined, 'yes'), 'yes', 'string default keeps value'),
            ht_testResult(anyDefault(undefined, 'yes'), 'yes', 'any default keeps value'),
            ht_testResult(inferredDefault(undefined, 'yes'), 'yes', 'inferred default keeps value')
          ]);
        }
      `),
    ]);
  });

  it('uses destructured binding leaf types for variable defaults', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function objectBoolean(a: any, b: any): any {
          const { value = a || b }: { value?: boolean } = {};
          return value;
        }

        function objectString(a: any, b: any): any {
          const { value = a || b }: { value?: string } = {};
          return value;
        }

        function arrayBoolean(a: any, b: any): any {
          const [value = a || b]: [boolean?] = [];
          return value;
        }

        function arrayAny(a: any, b: any): any {
          const [value = a || b]: [any?] = [];
          return value;
        }

        function _main() {
          ht_return([
            ht_testResult(objectBoolean(undefined, 'yes'), true, 'object Boolean binding normalizes'),
            ht_testResult(objectBoolean(undefined, ''), false, 'object Boolean binding normalizes falsy'),
            ht_testResult(objectString(undefined, 'yes'), 'yes', 'object string binding keeps value'),
            ht_testResult(arrayBoolean(undefined, 'yes'), true, 'array Boolean binding normalizes'),
            ht_testResult(arrayBoolean(undefined, ''), false, 'array Boolean binding normalizes falsy'),
            ht_testResult(arrayAny(undefined, 'yes'), 'yes', 'array any binding keeps value')
          ]);
        }
      `),
    ]);
  });

  it('keeps template interpolation operands in value context inside conditions', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function templateCondition(a: any, b: any): string {
          if (\`\${a || b}\`) return 'truthy';
          return 'falsy';
        }

        function _main() {
          ht_return([
            ht_testResult(templateCondition(undefined, ''), 'falsy', 'empty interpolation stays empty'),
            ht_testResult(templateCondition(undefined, 'yes'), 'truthy', 'value interpolation stays truthy')
          ]);
        }
      `),
    ], undefined, true);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toContain('if hs_truthy(hs_toString(hs_logical_chain(');
  });

  it('stops at value-producing receiver operations while keeping logical negation Boolean', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function firstBoolean(...values: boolean[]): boolean {
          return values[0];
        }

        function numericReceiver(a: number | undefined, b: number): string {
          if (~(a || b)) return 'truthy';
          return 'falsy';
        }

        function negatedReceiver(a: any, b: any): string {
          if (!(a || b)) return 'falsy';
          return 'truthy';
        }

        function spreadReceiver(a: boolean[] | undefined, b: boolean[]): string {
          if (firstBoolean(...(a || b))) return 'truthy';
          return 'falsy';
        }

        function typeOfReceiver(a: any, b: any): string {
          if (typeof (a || b)) return typeof (a || b);
          return 'miss';
        }

        function _main() {
          ht_return([
            ht_testResult(numericReceiver(undefined, -1), 'falsy', 'bitwise not receives selected number'),
            ht_testResult(numericReceiver(undefined, 2), 'truthy', 'bitwise not receives fallback number'),
            ht_testResult(negatedReceiver(undefined, ''), 'falsy', 'logical negation stays Boolean'),
            ht_testResult(spreadReceiver(undefined, [false]), 'falsy', 'spread receives selected array'),
            ht_testResult(spreadReceiver(undefined, [true]), 'truthy', 'spread truthy element'),
            ht_testResult(typeOfReceiver(undefined, 'yes'), 'string', 'typeof receives selected value')
          ]);
        }
      `),
    ], undefined, true);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    const numericStart = mainSource.indexOf('function numericReceiver');
    const negatedStart = mainSource.indexOf('function negatedReceiver');
    const spreadStart = mainSource.indexOf('function spreadReceiver');
    const typeOfStart = mainSource.indexOf('function typeOfReceiver');
    const mainStart = mainSource.indexOf('function _main');
    expect(mainSource.slice(numericStart, negatedStart)).toContain('hs_bitwise_not(hs_logical_chain(');
    expect(mainSource.slice(negatedStart, spreadStart)).toContain('not hs_truthy((hs_truthy(a) or hs_truthy(b)))');
    expect(mainSource.slice(negatedStart, spreadStart)).not.toContain('hs_logical_chain(');
    expect(mainSource.slice(spreadStart, typeOfStart)).toMatch(/hs_spread_array\(\[[^,\n]+, hs_logical_chain\(/);
    expect(mainSource.slice(typeOfStart, mainStart)).toContain('hs_typeof(hs_logical_chain(');
  });

  it('classifies skipped receiver operations as structural consumer boundaries', () => {
    const cases: Array<[string, ts.SyntaxKind]> = [
      ['function f(a: any, b: any) { if (`${a || b}`) return; }', ts.SyntaxKind.TemplateSpan],
      ['function f(a: any, b: any) { if (typeof (a || b)) return; }', ts.SyntaxKind.TypeOfExpression],
      ['function f(a: any, b: any) { if (+(a || b)) return; }', ts.SyntaxKind.PrefixUnaryExpression],
      ['async function f(a: any, b: any) { if (await (a || b)) return; }', ts.SyntaxKind.AwaitExpression],
      ['function* f(a: any, b: any) { if (yield (a || b)) return; }', ts.SyntaxKind.YieldExpression],
      ['function f(a: any[], b: any[]) { if ([...(a || b)]) return; }', ts.SyntaxKind.SpreadElement],
      ['function f(a: any, b: any) { if ({ ...(a || b) }) return; }', ts.SyntaxKind.SpreadAssignment],
    ];

    for (const [source, expectedKind] of cases) {
      const sourceFile = ts.createSourceFile('consumer.ts', source, ts.ScriptTarget.Latest, true);
      let logicalExpression: ts.BinaryExpression | undefined;
      const visit = (node: ts.Node) => {
        if (
          ts.isBinaryExpression(node) &&
          (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
            node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        ) {
          logicalExpression = node;
          return;
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);

      expect(logicalExpression, source).toBeDefined();
      expect(findMeaningfulParentForType(logicalExpression)?.kind, source).toBe(expectedKind);
    }
  });

  it('honors explicit Boolean return types on declarations, methods, and arrows', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        class BooleanReturner {
          select(a: any, b: any): boolean {
            return a || b;
          }
        }

        function declared(a: any, b: any): boolean {
          return a || b;
        }

        function _main() {
          const arrow = (a: any, b: any): boolean => a || b;
          const returner = new BooleanReturner();
          ht_return([
            ht_testResult(declared(undefined, 'yes'), true, 'function truthy return'),
            ht_testResult(declared(undefined, ''), false, 'function falsy return'),
            ht_testResult(returner.select(undefined, 'yes'), true, 'method truthy return'),
            ht_testResult(returner.select(undefined, ''), false, 'method falsy return'),
            ht_testResult(arrow(undefined, 'yes'), true, 'arrow truthy return'),
            ht_testResult(arrow(undefined, ''), false, 'arrow falsy return')
          ]);
        }
      `),
    ]);
  });

  it('keeps assignments, properties, and ternary branches in value context', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        interface Box { value: string; }

        function contexts(flag: boolean, a: any, b: any): any {
          let assigned: any = 'initial';
          if (flag) assigned = a || b;
          const holder: Box = { value: a || b };
          const branch = flag ? a || b : 'alternate';
          const test = (a || b) ? 'truthy' : 'falsy';
          return { assigned, holder, branch, test };
        }

        function _main() {
          const value = contexts(true, '', 'kept');
          const alternate = contexts(false, '', 'kept');
          ht_return([
            // hs:disable-next-line HS-1163
            ht_testResult(value.assigned, 'kept', 'assignment value'),
            // hs:disable-next-line HS-1163
            ht_testResult(value.holder.value, 'kept', 'property value'),
            // hs:disable-next-line HS-1163
            ht_testResult(value.branch, 'kept', 'ternary branch value'),
            // hs:disable-next-line HS-1163
            ht_testResult(value.test, 'truthy', 'ternary test Boolean'),
            // hs:disable-next-line HS-1163
            ht_testResult(alternate.branch, 'alternate', 'alternate branch')
          ]);
        }
      `),
    ]);
  });

  it('preserves short-circuit side effects in returned value chains', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function record(state: any, label: string, value: any): any {
          // hs:disable-next-line HS-1163
          state.log += label;
          return value;
        }

        function pick(flag: boolean, state: any): any {
          if (flag) return record(state, 'A', 'first') || record(state, 'B', 'second');
          return record(state, 'C', '') || record(state, 'D', 'fallback');
        }

        function _main() {
          const first = { log: '' };
          const fallback = { log: '' };
          ht_return([
            ht_testResult(pick(true, first), 'first', 'truthy first value'),
            ht_testResult(first.log, 'A', 'truthy first short-circuits'),
            ht_testResult(pick(false, fallback), 'fallback', 'fallback value'),
            ht_testResult(fallback.log, 'CD', 'falsy first evaluates second')
          ]);
        }
      `),
    ]);
  });
});
