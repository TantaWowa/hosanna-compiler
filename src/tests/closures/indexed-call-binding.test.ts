import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

describe('BRS indexed member call m-binding (hs_callable_invoke invariant)', async () => {
  it('binds m to the target for obj[name](args) calls', async () => {
    const rawFile = new HsTestFile('source/raw.brs', `
        function hs_scratch_makeObj()
          o = {}
          o.value = 10
          o.getVal = function(x)
            return m.value + x
          end function
          return o
        end function
        function hs_scratch_checkIndexedCall()
          o = hs_scratch_makeObj()
          name = "getVal"
          return o[name](5)
        end function
      `);
    rawFile.isPreTranspiled = true;
    await transpileAndRunBrs([
      rawFile,
      new HsTestFile('source/main.ts', `
        // hs:no-module
        declare function hs_scratch_checkIndexedCall(): number;
        function _main() {
          ht_return([
            ht_testResult(hs_scratch_checkIndexedCall(), 15, 'obj[name](x) binds m to obj'),
          ]);
        }
      `)
    ]);
  });
});

describe('indexed method receivers', () => {
  it.each([
    ['asserted indexed call', `// hs:no-module
function invoke(owner: Record<string, unknown>, method: string, value: string): string {
  if (typeof owner[method] !== 'function') throw new Error('Not callable');
  return (owner[method] as (arg: string) => string)(value);
}`],
    ['explicit call', `// hs:no-module
function invoke(owner: Record<string, unknown>, method: string, value: string): string {
  const handler = owner[method];
  if (typeof handler !== 'function') throw new Error('Not callable');
  return handler.call(owner, value);
}`],
    ['typed indexed call', `// hs:no-module
function invoke(owner: { prefix: string; receive(arg: string): string }, method: "receive", value: string): string {
  if (typeof owner[method] !== 'function') throw new Error('Not callable');
  return owner[method](value);
}`],
  ])('keeps the owner for %s', async (_, source) => {
    const file = new HsTestFile('source/main.ts', `${source}
function _main() {
  hs_native_roku(\`
    m.prefix = "global:"
    owner = {prefix: "owner:", receive: function(value)
      return m.prefix + value
    end function}
    ht_return([invoke(owner, "receive", "ok")])
  \`);
}`);
    await transpileAndRunBrs([file], ['owner:ok']);

    const lines = file.hsFile.transpiledCode.split('\n');
    const row = lines.findIndex(line => line.trimStart().startsWith('return '));
    const sourceLines = source.split('\n');
    const original = sourceLines.findIndex(line => line.includes('return '));
    await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
      for (const token of ['owner', source.includes('handler.call') ? 'handler' : 'method', 'value']) {
        const generated = { line: row + 1, column: lines[row].indexOf(token) };
        expect(map.originalPositionFor(generated)).toMatchObject({
          line: original + 1, column: sourceLines[original].indexOf(token),
        });
      }
    });
  });

  it('selects the method before evaluating arguments, with each operand evaluated once', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
class Probe {
  trace = '';
  receiver(owner: Record<string, unknown>) { this.trace += 'r'; return owner; }
  key() { this.trace += 'k'; return 'receive'; }
  argument(owner: Record<string, unknown>) {
    this.trace += 'a';
    owner.receive = (value: string) => 'new:' + value;
    return 'ok';
  }
}
function _main() {
  const probe = new Probe();
  const owner: Record<string, unknown> = { prefix: 'owner:' };
  hs_native_roku(\`
    m.prefix = "global:"
    owner.receive = function(value)
      return m.prefix + value
    end function
  \`);
  const first = (probe.receiver(owner)[probe.key()] as (v: string) => string)(probe.argument(owner));
  const second = (owner['receive'] as (v: string) => string)('ok');
  ht_return([first, probe.trace, second]);
}`)], ['owner:ok', 'rka', 'new:ok']);
  });

  it('uses the supplied receiver for an extracted method and leaves detached calls alone', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const owner: Record<string, unknown> = { prefix: 'owner:' };
  hs_native_roku(\`
    m.prefix = "global:"
    owner.receive = function(value)
      if value = "fail" then throw "fail"
      m.prefix += value
      return m.prefix
    end function
    owner.size = function()
      return m.count()
    end function
  \`);
  const size = owner['size'] as () => number;
  const handler = owner['receive'] as (v: string) => string;
  const target = { prefix: 'target:', __hsCall: 'keep' };
  const result = handler.call(target, 'ok');
  let caught = false;
  try { handler.call(target, 'fail'); } catch (e) { caught = true; }
  const other = { prefix: 'other:', Delete: 'preserved' };
  const borrowed = handler.call(other, 'ok');
  let otherCaught = false;
  try { handler.call(other, 'fail'); } catch (e) { otherCaught = true; }
  ht_return([
    result, target.prefix, target.__hsCall, Object.keys(target).length, caught, handler('ok'), size.call(owner),
    borrowed, other.Delete, Object.keys(other).length, otherCaught
  ]);
}`)], ['target:ok', 'target:ok', 'keep', 2, true, 'global:ok', 3, 'other:ok', 'preserved', 2, true]);
  });

  it('keeps lexical arrows bound and skips arguments for missing asserted methods', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
class Sender {
  prefix = 'lexical:';
  receive = (value: string) => this.prefix + value;
}
function _main() {
  const receiver: Record<string, unknown> = { prefix: 'owner:' };
  const sender = new Sender();
  const key = 'receive';
  let calls = 0;
  type Handler = (v: string) => string;
  const read = () => { calls++; return 'ok'; };
  const missing = (receiver[key] as Handler | undefined)?.(read());
  receiver[key] = sender.receive;
  const present = (receiver[key] as Handler | undefined)?.(read());
  const called = sender.receive.call(receiver, 'ok');
  ht_return([missing === undefined, present, called, calls]);
}`)], [true, 'lexical:ok', 'lexical:ok', 1]);
  });

  it('shares one helper per file and cleans up nested calls on the same receiver', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile('source/inner.ts', `// hs:no-module
function invokeInner(target: object, value: string) {
  const source: Record<string, unknown> = {};
  hs_native_roku(\`
    source.receive = function(value)
      if value = "fail" then throw "fail"
      return m.prefix + value
    end function
  \`);
  const inner = source['receive'] as (v: string) => string;
  return inner.call(target, value);
}`),
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const source: Record<string, unknown> = {};
  hs_native_roku(\`
    source.receive = function(value)
      return invokeInner(m, value)
    end function
  \`);
  const outer = source['receive'] as (v: string) => string;
  const target = { prefix: 'nested:', __hsCall: 'keep' };
  let caught = false;
  try { outer.call(target, 'fail'); } catch (e) { caught = true; }
  ht_return([caught, outer.call(target, 'ok'), target.__hsCall, Object.keys(target).length]);
}`),
    ], [true, 'nested:ok', 'keep', 2]);
    const names = suite.files.flatMap(file => file.contents.match(/function __hs_invoke_\w+/g) ?? []);
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  });

  it('keeps the dual-dispatch warning on asserted interface properties', async () => {
    await transpileAndExpectWarnings([new HsTestFile('source/main.ts', `
type Callback = (v: string) => string;
export function read(owner: { receive: Callback }, value: string) {
  return (owner['receive'] as Callback)(value);
}`)], [/InterfaceFunctionPropertyDualDispatch/]);
  });
});
