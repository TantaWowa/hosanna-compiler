import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('sanity: type-only this parameters', () => {
  it('keeps the receiver and source locations of a one-argument event handler', async () => {
    const event = new HsTestFile('source/event.ts', `// hs:no-module
function onEvent(this: { prefix: string }, value: string): string {
  return this.prefix + value;
}
`);
    const caller = new HsTestFile('source/caller.brs', `
      function _main()
        m.prefix = "scene:"
        ht_return([ht_testResult(onEvent("ready"), "scene:ready")])
      end function
    `);
    caller.isPreTranspiled = true;
    await transpileAndRunBrs([event, caller]);

    const [signature, body] = event.hsFile.transpiledCode.split('\n');
    expect(signature).toBe('function onEvent(value)');
    expect(body).toContain('return m.prefix + value');
    const [, declaration, statement] = event.contents.split('\n');
    await SourceMapConsumer.with(event.hsFile.sourceMap.toJSON(), null, map => {
      expect(map.originalPositionFor({ line: 1, column: signature.indexOf('value') })).toMatchObject({
        source: event.path, line: 2, column: declaration.indexOf('value'),
      });
      expect(map.originalPositionFor({ line: 2, column: body.indexOf('m.prefix') })).toMatchObject({
        source: event.path, line: 3, column: statement.indexOf('this'),
      });
      expect(map.originalPositionFor({ line: 2, column: body.indexOf('value') })).toMatchObject({
        source: event.path, line: 3, column: statement.indexOf('value'),
      });
    });
  });

  it('keeps optional arguments, callbacks and rest tails in their runtime positions', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function empty(this: void) { return 'empty'; }
        function format(this: void, value: string, suffix?: string) {
          return value + (suffix ?? '!');
        }
        function collect(this: void, label: string, ...values: string[]) {
          return label + values.join(',');
        }
        function _main() {
          const callback = function(this: void, name: string, ...args: string[]) {
            return collect(name, ...args);
          };
          const pointer = collect;
          ht_return([
            ht_testResult(empty(), 'empty'),
            ht_testResult(format('a'), 'a!'),
            ht_testResult(format('a', '?'), 'a?'),
            ht_testResult(collect('b:'), 'b:'),
            ht_testResult(callback('c:', 'one', 'two'), 'c:one,two'),
            ht_testResult(pointer('d:', 'three', 'four'), 'd:three,four'),
          ]);
        }
      `),
    ]);
  });

  it('matches a typed receiver in a variadic interface and its implementing method', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        interface Handler {
          format(this: Handler, value: string, ...args: string[]): string;
        }
        class Scene implements Handler {
          prefix = 'scene:';
          format(this: Scene, value: string, ...args: string[]) {
            return this.prefix + value + args.join(',');
          }
        }
        function dispatch(scene: Handler) {
          return scene.format('ready', ...['!', '?']);
        }
        function _main() {
          const scene = new Scene();
          ht_return([
            ht_testResult(scene.format('ready'), 'scene:ready'),
            ht_testResult(dispatch(scene), 'scene:ready!,?'),
          ]);
        }
      `),
    ]);
  });

  it('unpacks a fixed-arity spread without adding a receiver slot', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function joinPair(this: void, left: string, right: string) {
          return left + right;
        }
        function _main() {
          const pair: [string, string] = ['a', 'b'];
          ht_return([ht_testResult(joinPair(...pair), 'ab')]);
        }
      `),
    ], undefined, true, undefined, false, { transpileOptions: { enableAsyncAwait: true } });
  });
});
