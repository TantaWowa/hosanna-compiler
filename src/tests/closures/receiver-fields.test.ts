import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const probe = `
function inspectReceiver(receiver)
  copy = {}
  keys = []
  for each key in receiver
    copy[key] = receiver[key]
    keys.push(key)
  end for
  keys.sort()
  return [receiver.count(), keys, copy.count(), hs_isFunction(copy["__hsCall"]), hs_isFunction(copy["__hsFunc"]), copy.doesExist("delete") and hs_isFunction(copy["Delete"])]
end function
`;

function receiverFiles(main: string) {
  const native = new HsTestFile('source/probe.brs', probe);
  native.isPreTranspiled = true;
  return [native, new HsTestFile('source/main.ts', `// hs:no-module
declare function inspectReceiver(receiver: object): unknown;
${main}`)];
}

function snapshot(receiver: object) {
  const copy = { ...receiver };
  const keys = Object.keys(receiver).sort();
  return [keys.length, keys, Object.keys(copy).length, false, false, false];
}

describe('receiver fields', () => {
  it('preserves raw fields and receiver identity during borrowed, replaced and owner calls', async () => {
    const other = { value: 1 };
    const own = { value: 1, read: () => 0 };
    const collisions = { value: 1, __hscall: 'first', __hscall_: 'second', __hsfunc: 'third', delete: 'keep' };
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = { value: 1 };
  hs_native_roku(\`
    owner.read = function()
      m.value++
      return [inspectReceiver(m), hs_strict_equal(m, getGlobalAA().alias), getGlobalAA().alias.value]
    end function
    m.alias = owner
  \`);
  const read = owner['read'] as () => unknown;
  const same = read.call(owner);
  const other = { value: 1 };
  hs_native_roku(\`m.alias = other\`);
  const borrowed = read.call(other);
  hs_native_roku(\`
    m.alias = owner
    owner.read = function()
      return 42
    end function
  \`);
  const replaced = read.call(owner);
  const current = (owner['read'] as () => number)();
  const collisions = { value: 1, __hscall: 'first', __hscall_: 'second', __hsfunc: 'third', delete: 'keep' };
  hs_native_roku(\`m.alias = collisions\`);
  const collision = read.call(collisions);
  ht_return([same, borrowed, inspectReceiver(other), replaced, current, collision, collisions]);
}`), [[snapshot(own), true, 2], [snapshot(other), true, 2], snapshot(other), [snapshot(own), true, 3], 42,
      [snapshot(collisions), true, 2], { ...collisions, value: 2 }]);
  });

  it('preserves mutations through nested raw calls and exceptions', async () => {
    const before = snapshot({ value: 0, delete: 'keep' });
    await transpileAndRunBrs(receiverFiles(`
function invokeInner(target: object, amount: number) {
  const owner: Record<string, unknown> = {};
  hs_native_roku(\`
    owner.change = function(amount)
      getGlobalAA().inside = inspectReceiver(m)
      m.value += amount
      m["delete"] = "changed"
      throw "receiver failure"
    end function
  \`);
  const change = owner['change'] as (amount: number) => void;
  change.call(target, amount);
}
function _main() {
  const owner: Record<string, unknown> = {};
  hs_native_roku(\`
    owner.outer = function(amount)
      getGlobalAA().outside = inspectReceiver(m)
      invokeInner(m, amount)
    end function
  \`);
  const outer = owner['outer'] as (amount: number) => void;
  const target = { value: 0, delete: 'keep' };
  let caught = false;
  try { outer.call(target, 3); } catch (e) { caught = true; }
  hs_native_roku(\`ht_return([caught, m.outside, m.inside, target])\`);
}`), [true, before, before, { value: 3, delete: 'changed' }]);
  });

  it.each([
    [0, '', '', 1],
    [1, 'scope', 'scope.delta + ', 3],
    [2, 'arguments', 'arguments[0] + ', 4],
    [3, 'scope, arguments', 'scope.delta + arguments[0] + ', 6],
  ] as const)('keeps raw closure mode %i transparent on return and throw', async (mode, params, increment, expected) => {
    const fields = snapshot({ value: 0, __hsfunc: 'existing', fail: false });
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  hs_native_roku(\`
    target = { value: 0, __hsfunc: "existing", fail: false }
    fn = hs_function_create(function(${params})
      m.value += ${increment}1
      getGlobalAA().inside = inspectReceiver(m)
      if m.fail then throw "receiver failure"
      return m
    end function, {}, invalid, false, { delta: 2 }, false, ${mode})
    result = hs_closure_call(fn, target, [3])
    same = hs_strict_equal(result, target)
    success = [m.inside, inspectReceiver(target), same, target.value]
    target.fail = true
    caughtIt = false
    try
      hs_closure_call(fn, target, [3])
    catch e
      caughtIt = true
    end try
    ht_return([success, m.inside, inspectReceiver(target), caughtIt, target.value, hs_isString(target.__hsfunc)])
  \`);
}`), [[fields, fields, true, expected], fields, fields, true, expected * 2, true]);
  });

  it('keeps compiled closures transparent across lexical, bound and nested callbacks', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 1;
  read() { return inspectReceiver(this); }
  exercise(delta: number) {
    const zero = () => inspectReceiver(this);
    const scope = () => { this.value += delta; return zero(); };
    const argument = (n: number) => { this.value += n; return inspectReceiver(this); };
    const both = (n: number) => { this.value += n + delta; return scope(); };
    const bound = this.read.bind(this);
    const fail = () => { this.value++; throw new Error('failure'); };
    const before = this.read();
    const reads = [zero.call({}), scope(), [2].map(argument)[0], both(3), bound()];
    let caught = false;
    try { fail(); } catch (e) { caught = true; }
    return [reads.every(value => JSON.stringify(value) === JSON.stringify(before)), caught, this.value, JSON.stringify(before) === JSON.stringify(this.read())];
  }
}
function _main() {
  const owner = new Owner();
  ht_return(owner.exercise(2));
}`), [true, true, 13, true]);
  });

  it('keeps the observer owner unchanged while handling position, duration and state events', async () => {
    await transpileAndRunBrs(receiverFiles(`
interface ISGISGNodeField {
  observeFieldScoped(field: string, callback: () => void): void;
}
class Overlay {
  playheadChanges = 0;
  stateChanges = 0;
  wire(video: ISGISGNodeField) {
    video.observeFieldScoped('position', () => this.updatePlayhead());
    video.observeFieldScoped('duration', () => this.updatePlayhead());
    video.observeFieldScoped('state', () => this.updateState());
  }
  updatePlayhead() { this.playheadChanges++; }
  updateState() { this.stateChanges++; }
}
function _main() {
  const overlay = new Overlay();
  let video: ISGISGNodeField;
  hs_native_roku(\`
    video = { __oid: "video", observeFieldScoped: function(field, callback)
      return true
    end function }
    initial = overlay.count()
  \`);
  overlay.wire(video);
  hs_native_roku(\`
    event = {
      getRoSGNode: function()
        return m.video
      end function
      getField: function()
        return m.field
      end function
      video: video
    }
    changes = []
    for each field in ["position", "duration", "state"]
      event.field = field
      hs_core_observer_observeFieldCallback(event)
      changes.push(overlay.count() - initial)
    end for
    ht_return([overlay.playheadChanges, overlay.stateChanges, changes, overlay.doesExist("__hsFunc")])
  \`);
}`), [2, 1, [0, 0, 0], false]);
  });

  it('borrows a generated zero-argument method selected through an untyped index', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  read() { return inspectReceiver(this); }
}
function _main() {
  const owner = new Owner();
  const record = owner as unknown as Record<string, unknown>;
  const target = { value: 7 };
  const read = record["read"] as () => unknown;
  ht_return([read.call(target), inspectReceiver(target)]);
}`), [snapshot({ value: 7 }), snapshot({ value: 7 })]);
  });

  it('retains a typed method binding across replacement, extraction, borrowing and rebinding', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  read() { return this.value; }
}
function _main() {
  const owner = new Owner();
  const target = { value: 7 };
  const read = owner.read;
  const saved = read.bind(target);
  const owned = read.call(owner);
  const fields = owner as unknown as Record<string, unknown>;
  fields['read'] = 32;
  ht_return([owned, read.call(target), read.call(owner), saved(), fields['read']]);
}`), [9, 7, 9, 7, 32]);
  });

  it('binds an already-replaced method without changing the existing closure', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Handler {
  value = 5;
  read() { return this.value; }
}
function _main() {
  const original = new Handler();
  const current = new Handler();
  current.value = 13;
  const replacement = original.read;
  const methods = current as unknown as Record<string, unknown>;
  methods["read"] = replacement;
  const bound = current.read.bind(current);
  ht_return([bound(), replacement(), original.value, current.value]);
}`), [13, 5, 5, 13]);
  });

  it('avoids using real arguments as the generated receiver parameter through a wider alias', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  read() { const __hsMethods = 1; const _r = 0; return this.value + __hsMethods + _r; }
}
function _main() {
  const owner = new Owner();
  const fields = owner as unknown as Record<string, unknown>;
  const target = { value: 7 };
  const read = fields["read"] as (ignored?: number) => number;
  ht_return([read.call(target, 8), read.call(owner, 9), owner.read()]);
}`), [8, 10, 10]);
  });

  it.each([
    'alias.read(decoy)',
    'alias?.read(decoy)',
    'alias.read?.(decoy)',
    'fields[key](decoy)',
    '(fields["read"] as (ignored?: Handler) => number)(decoy)',
    'alias.read(replace())',
    'fields[key](replace())',
  ])('keeps the selected receiver and method in %s', async call => {
    await transpileAndRunBrs(receiverFiles(`
interface Wider { read(ignored?: Handler): number; }
class Handler {
  value = 9;
  read() { this.value++; return this.value; }
}
function _main() {
  const item = new Handler();
  const decoy = new Handler();
  decoy.value = 70;
  const alias: Wider = item;
  const fields = item as unknown as Record<string, (ignored?: Handler) => number>;
  const key = "read";
  const replace = () => { fields[key] = () => 2; return decoy; };
  const result = ${call};
  ht_return([result, item.value, decoy.value]);
}`), [10, 10, 70]);
  });

  it('keeps explicit binding across call, apply and subsequent method replacement', async () => {
    await transpileAndRunBrs(receiverFiles(`
interface Wider { read(ignored?: Handler): number; }
class Handler {
  value = 9;
  read() { this.value++; return this.value; }
  own() { return this.read.bind(this); }
  choose(other: Handler) { return this.read.bind(other); }
}
function _main() {
  const item = new Handler();
  const other = new Handler();
  other.value = 45;
  const decoy = new Handler();
  decoy.value = 70;
  const alias: Wider = item;
  const read = alias.read;
  const fields = item as unknown as Record<string, (ignored?: Handler) => number>;
  const key = "read";
  const own = item.own();
  const choose = item.choose(other);
  const bound = fields[key].bind(other);
  fields[key] = () => 1;
  ht_return([own.call(decoy), choose.call(decoy), bound.call(decoy),
    read.call(other, decoy), read.apply(other, [decoy]), item.value, other.value, decoy.value]);
}`), [10, 46, 47, 48, 49, 10, 49, 70]);
  });

  it.each(['this.read', 'this.read.bind(this)', 'this.read.bind({ value: 77 })'])(
    'preserves a replacement arrow captured by %s',
    async expression => {
      await transpileAndRunBrs(receiverFiles(`
class Handler {
  value = 9;
  read() { return this.value; }
  extract() { return ${expression}; }
}
function _main() {
  const item = new Handler();
  const fields = item as unknown as Record<string, unknown>;
  const owned = { value: 23 };
  const arrow = () => owned.value;
  fields["read"] = arrow;
  const read = item.extract();
  fields["read"] = 32;
  ht_return([read(), read.call({ value: 13 }), arrow(), fields["read"]]);
}`), [23, 23, 23, 32]);
    },
  );

  it('evaluates the owner exactly once when capturing a typed method', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Handler {
  value = 9;
  read() { return this.value + 1; }
}
function getHandler(stat: { count: number }) { stat.count++; return new Handler(); }
function _main() {
  const stat = { count: 0 };
  const read = getHandler(stat).read;
  const other = { value: 8 };
  ht_return([read(), read.call(other), stat.count]);
}`), [10, 9, 1]);
  });

  it.each([1, 2, 3])('restores raw fields before an arity error with %i arguments', async count => {
    const args = Array.from({ length: count }, (_, i) => i + 3);
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = {};
  const target = { Delete: "keep", value: 19 };
  hs_native_roku(\`
    owner.read = function(i,j,k,n) : m.value = -1 : end function
  \`);
  const read = owner["read"] as (${args.map(i => 'a' + i + ': number').join(', ')}) => number;
  let caught = false;
  try { read.call(target, ${args.join(', ')}); } catch (e) { caught = true; }
  ht_return([caught, target]);
}`), [true, { Delete: 'keep', value: 19 }]);
  });

  it('leaves a receiver-independent typed method callable after extraction', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  constant() { return 19; }
}
function _main() {
  const owner = new Owner();
  const detached = owner.constant;
  ht_return([detached(), detached.call({})]);
}`), [19, 19]);
  });

  it('specializes a plain field read but preserves a user-defined getter and its writes', async () => {
    const suite = await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  reads = 0;
  get computed() { this.reads++; return this.value + 2; }
  read() { return this.value; }
  readComputed() { return this.computed; }
}
function _main() {
  const other = new Owner();
  const owner = new Owner();
  other.value = 11;
  const source = owner as unknown as Record<string, unknown>;
  const read = source["read"] as () => number;
  const readComputed = source["readComputed"] as () => number;
  ht_return([read.call(other), readComputed.call(other), other.reads, owner.reads, owner.read()]);
}`), [11, 13, 1, 0, 9]);
    const code = suite.files.find(file => file.path === 'source/main.brs').contents;
    expect(code).toMatch(/hs_receiver_register\("\w+", \["value", 0\], \[\s*function\(\)/);
  });

  it('borrows a compiled method with default and optional parameters', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  read(amount = this.value, suffix?: string) { return [inspectReceiver(this), amount, suffix ?? 'empty']; }
}
function _main() {
  const owner = new Owner();
  const record = owner as unknown as Record<string, unknown>;
  const target = { value: 7 };
  const read = record["read"] as (amount?: number, suffix?: string) => unknown;
  ht_return([read.call(target), read.call(target, 12, 'ok')]);
}`), [[snapshot({ value: 7 }), 7, 'empty'], [snapshot({ value: 7 }), 12, 'ok']]);
  });

  it('lets an omitted native optional argument keep its default', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = {};
  hs_native_roku(\`
    owner.read = function(n = 5 as integer)
      return [inspectReceiver(m), n]
    end function
  \`);
  const read = owner["read"] as (n?: number) => unknown;
  ht_return([read.call({}), read.call({}, 3)]);
}`), [[snapshot({}), 5], [snapshot({}), 3]]);
  });

  it('distinguishes quoted defaults from receiver parameters', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = { value: 5 };
  hs_native_roku(\`
    owner.read = function(s = "arg, m = none")
      return [m.value, s]
    end function
  \`);
  const read = owner["read"] as () => unknown;
  ht_return([read.call(owner), read.call({ value: 9 })]);
}`), [[5, "arg, m = none"], [9, "arg, m = none"]]);
  });

  it('clears cached method names when bound callbacks are recycled and respects re-binding', async () => {
    await transpileAndRunBrs(receiverFiles(`
class ReaderImpl {
  value = 7;
  read() { return this.value; }
  doubled() { return this.value * 2; }
}
function _main() {
  const owner = new ReaderImpl();
  const other = new ReaderImpl();
  other.value = 23;
  const read = owner.read.bind(owner);
  const boundAgain = read.bind(other);
  const result = boundAgain.call(other);
  let cleared = false;
  hs_native_roku(\`
    cleared = hs_closure_recycle(read) and read.scope = invalid and read.context = invalid and read.func = invalid
  \`);
  const doubled = other.doubled.bind(other);
  ht_return([result, cleared, doubled.call(owner), boundAgain()]);
}`), [7, true, 46, 7]);
  });

  it('binds one-parameter methods once and keeps the selected callback across replacement', async () => {
    const files = receiverFiles(`
class ReaderImpl {
  value = 5;
  optional(n = this.value) { return this.value + n; }
  required(n: number) { return this.value * n; }
  captureOptional() { return this.optional.bind(this); }
  captureRequired() { return this.required.bind(this); }
}
function _main() {
  const owner = new ReaderImpl();
  const optional = owner.captureOptional();
  const required = owner.captureRequired();
  const before = [optional(), optional(2), required(3)];
  owner.optional = () => 44;
  owner.required = () => 55;
  const other = new ReaderImpl();
  other.value = 71;
  ht_return([before, optional.call(other), optional(8), required.call(other, 4)]);
}`);
    await transpileAndRunBrs(files, [[10, 7, 15], 10, 13, 20]);
    const emitted = files[1].hsFile.transpiledCode;
    expect(emitted).toContain('hs_closure_pool_acquire(m.optional, m, invalid, "optional", true, 10)');
    expect(emitted).toContain('hs_closure_pool_acquire(m.required, m, invalid, "required", true, 19)');
  });

  it('pads only required callback arguments without changing the apply array or an optional default', async () => {
    await transpileAndRunBrs(receiverFiles(`
class ReaderImpl {
  value = 7;
  read(value: void, n = this.value) { return value === undefined ? n : -1; }
}
function _main() {
  const owner = new ReaderImpl();
  const read = owner.read;
  const bound = owner.read.bind(owner);
  const empty = [] as unknown as [void];
  const other = new ReaderImpl();
  other.value = 15;
  ht_return([bound(), read.apply(other, empty), empty.length, bound.apply(other, empty), empty.length]);
}`), [7, 15, 0, 7, 0]);
  });

  it('checks method presence in either order without allocating closures or evaluating an owner twice', async () => {
    const files = receiverFiles(`
interface Row { index?(n: number): number; }
class Item {
  index(n: number) { return n; }
}
function getRow(row: Row, count: { calls: number }): Row {
  count.calls++;
  return row;
}
function present(row: Row) {
  const count = { calls: 0 };
  const missing = getRow(row, count).index === undefined;
  const found = undefined !== getRow(row, count).index;
  return [missing, found, count.calls];
}
function _main() {
  ht_return([present({}), present(new Item())]);
}`);
    await transpileAndRunBrs(files, [[true, false, 2], [false, true, 2]]);
    expect(files[1].hsFile.transpiledCode).not.toContain('hs_receiver_extract(');
  });

  it('limits work to one item when the nested source lacks its optional batch method', async () => {
    const files = receiverFiles(`
interface Source { fetchBatch?(start: number, count: number, retries: number): number; }
class BatchSource {
  fetchBatch(start: number, count: number, retries: number) { return count; }
}
class Queue {
  constructor(public source: Source) {}
  take() { return this.source.fetchBatch !== undefined ? 8 : 1; }
}
function _main() {
  ht_return([new Queue({}).take(), new Queue(new BatchSource()).take()]);
}`);
    await transpileAndRunBrs(files, [1, 8]);
    expect(files[1].hsFile.transpiledCode).not.toContain('hs_receiver_extract(');
  });

  it.each(['target', '{ value: 17 }'])('does not bind an absent optional getter to %s', async expression => {
    await transpileAndRunBrs(receiverFiles(`
interface Descriptor { get?(): number; }
function lookup(descriptor: Descriptor) {
  const target = { value: 17 };
  const getter = descriptor.get?.bind(${expression});
  return getter ? getter() : -1;
}
class ReaderImpl {
  value = 9;
  get() { return this.value; }
}
function _main() {
  ht_return([lookup({}), lookup(new ReaderImpl())]);
}`), [-1, 17]);
  });

  it('preserves bare associative array keys while resolving the receiver inside a native default', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = { value: 5 };
  hs_native_roku(\`
    owner.read = function(options = {m: 7}) : return options.m : end function
    owner.current = function(options = {m: m.value}) : return options.m : end function
  \`);
  const read = owner["read"] as () => number;
  const current = owner["current"] as () => number;
  const other = { value: 17 };
  ht_return([read.call(owner), read.call(other), current.call(owner), current.call(other)]);
}`), [7, 7, 5, 17]);
  });

  it('keeps punctuation inside quoted native defaults out of the receiver prologue', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = { value: 5 };
  hs_native_roku(\`
    owner.read = function(s = "ok):next") : return s : end function
    owner.write = function(s = "quoted ""m"", m = ignored):next")
      return [m.value, s]
    end function
  \`);
  const read = owner["read"] as () => string;
  const write = owner["write"] as () => unknown;
  ht_return([read.call(owner), read.call({ value: 7 }), write.call({ value: 8 })]);
}`), ["ok):next", "ok):next", [8, 'quoted "m", m = ignored):next']]);
  });

  it.each(['', ': Reader'])('captures the selected optional method before replacement on a reader%s', async type => {
    await transpileAndRunBrs(receiverFiles(`
interface Reader { read(n?: number): number; }
class ReaderImpl {
  value = 9;
  read(n = this.value) { return this.value + n; }
}
function _main() {
  const owner${type} = new ReaderImpl();
  const other = new ReaderImpl();
  other.value = 7;
  const read = owner.read;
  const bound = owner.read.bind(owner);
  const mapped = [1, 2].map(owner.read, other);
  owner.read = () => 99;
  ht_return([mapped, [1, 2].map(read, other), [1, 2].map(bound), read.call(other), bound()]);
}`), [[8, 9], [8, 9], [10, 11], 14, 18]);
  });

  it.each(['', ': Reader'])('forwards exactly the declared arguments of a required method on a reader%s', async type => {
    await transpileAndRunBrs(receiverFiles(`
interface Reader { read(n: number): number; }
class ReaderImpl {
  value = 9;
  read(n: number) { return this.value + n; }
}
function _main() {
  const owner${type} = new ReaderImpl();
  const other = new ReaderImpl();
  other.value = 7;
  const read = owner.read;
  const bound = owner.read.bind(other);
  owner.read = () => 99;
  ht_return([[1, 2].map(read, other), [1, 2].map(bound), read.call(other, 1), bound.call(owner, 2)]);
}`), [[8, 9], [8, 9], 8, 9]);
  });

  it('uses the borrowed receiver in a raw optional default expression', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const owner: Record<string, unknown> = { value: 5 };
  hs_native_roku(\`
    owner.read = function(n = m.value)
      return [inspectReceiver(m), n]
    end function
  \`);
  const read = owner["read"] as (n?: number) => unknown;
  ht_return([read.call(owner), read.call({ value: 9 })]);
}`), [[snapshot({ value: 5, read: () => 0 }), 5], [snapshot({ value: 9 }), 9]]);
  });

  it('uses the original implementation across subclasses, separate instances and replacement', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Base {
  value = 8;
  read() { return this.value + 1; }
  original() { return this.value + 1; }
}
class Derived extends Base {
  read() { return this.value + 10; }
}
function _main() {
  const first = new Derived();
  const second = new Derived();
  const plain = new Base();
  const methods = second as unknown as Record<string, unknown>;
  const read = methods["read"] as () => number;
  const firstMethods = first as unknown as Record<string, unknown>;
  firstMethods["read"] = 32;
  const target = { value: 29 };
  ht_return([first.original(), second.read(), plain.read(), read.call(target), read.call(first), firstMethods["read"], read.call(plain)]);
}`), [9, 18, 9, 39, 18, 32, 18]);
  });

  it('preserves receiver-independent and padded generated methods across erasure', async () => {
    await transpileAndRunBrs(receiverFiles(`
interface Reader {
  read(extra: string): unknown;
}
class Owner implements Reader {
  value = 9;
  read() { return inspectReceiver(this); }
  constant() { return 53; }
}
function _main() {
  const owner = new Owner();
  const fields = owner as unknown as Record<string, unknown>;
  const read = fields["read"] as () => unknown;
  const constant = fields["constant"] as () => number;
  const target = { value: 4 };
  ht_return([constant.call(target), read.call(target)]);
}`), [53, snapshot({ value: 4 })]);
  });

  it('keeps compiler-reserved names and the user receiver alias distinct without touching getters', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _M() { return 7; }
function _m_() { return 9; }
class Holder {
  value = 1;
  read() { return this.value + _M() + _m_(); }
  get result() { return this.value; }
}
function _main() {
  const owner = new Holder();
  const fields = owner as unknown as Record<string, unknown>;
  const read = fields["read"] as () => number;
  ht_return([owner.read(), owner.result, read.call({ value: 3 })]);
}`), [17, 1, 19]);
  });

  it('rejects opaque zero-argument borrows and replacements before the native body runs', async () => {
    const library = new HsTestFile('source/legacy.brs', `
function legacyFactory(value)
  return { value: value, read: function(n = 1)
    getGlobalAA().entries++
    m.value += n
    return [m.value, inspectReceiver(m)]
  end function }
end function
function __hs_rz_legacy_0()
  getGlobalAA().entries++
  throw "user failure"
end function
`);
    library.isPreTranspiled = true;
    const target = { value: 7, delete: 'kept', __hscall: 'kept' };
    const owner = snapshot({ value: 1, read: () => 0 });
    await transpileAndRunBrs([library, ...receiverFiles(`
declare function legacyFactory(value: number): Record<string, unknown>;
function _main() {
  const first = legacyFactory(1);
  const second = legacyFactory(2);
  const target = { value: 7, delete: 'kept', __hscall: 'kept' };
  hs_native_roku(\`m.entries = 0\`);
  const read = first['read'] as (n?: number) => unknown;
  const same = read.call(first);
  const secondRead = second['read'] as () => unknown;
  const other = secondRead.call(second);
  const supplied = read.call(target, 3);
  hs_native_roku(\`
    first.read = __hs_rz_legacy_0
    errors = []
  \`);
  try { read.call(target); } catch (e) { hs_native_roku(\`errors.push(true)\`); }
  try { read.call(first); } catch (e) { hs_native_roku(\`errors.push(true)\`); }
  const spoof = first['read'] as () => unknown;
  try { spoof.call(target); } catch (e) { hs_native_roku(\`errors.push(true)\`); }
  hs_native_roku(\`
    message = ""
    try
      hs_closure_call(hs_function_create(__hs_rz_legacy_0, target, invalid, false, invalid, false, 0), invalid)
    catch fail
      message = fail.message
    end try
    ht_return([same, other, supplied, m.entries, errors, first.value, target, message])
  \`);
}`)], [[2, owner], [3, owner], [10, snapshot(target)], 3, [true, true, true], 2, { ...target, value: 10 },
      'Cannot borrow a zero-argument BrightScript method. Call it on its owner, pass the receiver explicitly, or rebuild the library and host with the same compiler.']);
  });

  it('calls receiver-independent non-arrow functions with call, bind and map contexts', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const target = { value: 11 };
  const zero = function() { return 7; };
  const bound = zero.bind(target);
  const delta = 2;
  const captured = function() { return delta; };
  const mapped = [1, 2].map(function(n: number) { return n + delta; }, target);
  ht_return([zero.call(target), bound(), captured.call(target), mapped, inspectReceiver(target)]);
}`), [7, 7, 2, [3, 4], snapshot({ value: 11 })]);
  });

  it('retains writes on the same receiver through nested zero-argument borrows and throws', async () => {
    await transpileAndRunBrs(receiverFiles(`
function inner(target: object) {
  const source: Record<string, unknown> = {};
  hs_native_roku(\`
    source.run = function()
      getGlobalAA().inside = inspectReceiver(m)
      m["__hsCall"] = "written"
      m["Delete"] = "new"
      m.value++
      throw "failure"
    end function
  \`);
  const run = source['run'] as () => void;
  run.call(target);
}
function _main() {
  const target = { value: 3, __hscall: 'keep', delete: 'old' };
  const source: Record<string, unknown> = {};
  hs_native_roku(\`
    source.run = function()
      getGlobalAA().outside = inspectReceiver(m)
      inner(m)
    end function
  \`);
  const run = source['run'] as () => void;
  let failed = false;
  try { run.call(target); } catch (e) { failed = true; }
  hs_native_roku(\`ht_return([failed, m.outside, m.inside, target.value, target["Delete"], target["__hsCall"], target.count()])\`);
}`), [true, ...Array(2).fill(snapshot({ value: 3, __hscall: 'keep', delete: 'old' })), 4, 'new', 'written', 3]);
  });

  it('preserves the exact argument list and receiver fields across raw arities', async () => {
    const cases = Array.from({ length: 8 }, (_, i) => Array.from({ length: i + 1 }, (_v, index) => index + 1));
    const methods = cases.map(args => {
      const params = args.map(n => 'v' + n).join(', ');
      return `source.read${args.length} = function(${params})
        return [inspectReceiver(m), [${params}]]
      end function`;
    });
    const calls = cases.map(args =>
      `(source["read${args.length}"] as (${args.map(n => 'v' + n + ': number').join(', ')}) => unknown).call(target, ${args.join(', ')})`);
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const source: Record<string, unknown> = {};
  const target = { value: 2, __hscall: 'keep', delete: 'old' };
  hs_native_roku(\`${methods.join('\n')}\`);
  ht_return([${calls.join(',\n')}]);
}`), cases.map(args => [snapshot({ value: 2, __hscall: 'keep', delete: 'old' }), args]));
  });

  it('preserves native string contents, unrelated identifiers and nested literal scopes', async () => {
    await transpileAndRunBrs(receiverFiles(`
function _main() {
  const source: Record<string, unknown> = {};
  hs_native_roku(\`
    sample = "function() : return ""sub()"" : end function"
    source.read = function() as dynamic
      nested = function()
        return "end function"
      end function
      return [inspectReceiver(m), nested()]
    end function
  \`);
  const read = source["read"] as () => unknown;
  const result = read.call({});
  hs_native_roku(\`ht_return([sample, result])\`);
}`), ['function() : return "sub()" : end function', [snapshot({}), 'end function']]);
  });

  it('maps a borrowed method, a nested callback and the following statement back to the original sources', async () => {
    const owner = new HsTestFile('source/Owner.ts', `
export class Owner {
  amount = 11;
  read() { return this.amount + 17; }
  callback() { return () => this.amount + 19; }
}`);
    const [raw, main] = receiverFiles(`
import { Owner } from './Owner';
function _main() {
  const owner = new Owner();
  const fields = owner as unknown as Record<string, unknown>;
  const read = fields['read'] as () => number;
  const borrowed = read.call({ amount: 5 });
  const cb = owner.callback();
  const later = 23;
  ht_return([borrowed, cb(), later]);
}`);
    await transpileAndRunBrs([owner, raw, main], [22, 30, 23]);
    for (const [file, tokens] of [[owner, ['17', '19']], [main, ['23']]] as const) {
      const emitted = file.hsFile.transpiledCode.split('\n');
      const source = file.contents.split('\n');
      await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
        for (const token of tokens) {
          const row = emitted.findIndex(line => line.includes(token));
          const original = source.findIndex(line => line.includes(token));
          expect(row).toBeGreaterThanOrEqual(0);
          const position = map.originalPositionFor({ line: row + 1, column: emitted[row].indexOf(token) });
          expect(position).toMatchObject({ line: original + 1, column: source[original].indexOf(token) });
        }
      });
    }
  });

  it('checks the function identity and refreshes its field metadata on a cached name collision', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Handler {
  value = 5;
  read() { return this.value; }
  add() { return this.value + 2; }
}
function _main() {
  const fields = new Handler() as unknown as Record<string, () => number>;
  const add = fields["add"];
  const read = fields["read"];
  const target = { value: 7 };
  const first = read.call(target);
  hs_native_roku(\`
    token = add.toStr()
    m.__hs_receiverMethods[token] = read
    m.__hs_receiverFields[token] = "value"
    m.__hs_receiverMiss[token] = true
  \`);
  ht_return([first, add.call(target), read.call(target), target]);
}`), [7, 9, 7, { value: 7 }]);
  });

  it('resolves mixed methods from large classes independently of anonymous names and prior raw misses', async () => {
    const indices = [0, 1, 2, 15, 16, 31, 32, 63, 64, 95];
    const offsets = [0, 100, 200, 300];
    const classes = offsets.map(offset => `
class Group${offset} {
  value = 4;
  ${Array.from({ length: 96 }, (_, i) => {
    const expression = i % 3 === 0 ? String(offset + i) : i % 3 === 1 ? 'this.value' : `this.value + ${offset + i}`;
    return `read${i}() { return ${expression}; }`;
  }).join('\n  ')}
}`);
    const calls = offsets.map(offset => indices.map(i =>
      `(fields${offset}["read${i}"] as () => number).call(target)`).join(', '));
    const expected = offsets.flatMap(offset => indices.map(i =>
      i % 3 === 0 ? offset + i : i % 3 === 1 ? 7 : 7 + offset + i));
    await transpileAndRunBrs(receiverFiles(`
${classes.join('\n')}
function _main() {
  const fields0 = new Group0() as unknown as Record<string, unknown>;
  const target = { value: 7 };
  const raw: Record<string, unknown> = {};
  hs_native_roku(\`
    raw.one = function(n) : return m.value + n : end function
    raw.two = function(n) : return m.value - n : end function
  \`);
  const plus = raw['one'] as (n: number) => number;
  const minus = raw['two'] as (n: number) => number;
  const mixed = [plus.call(target, 1), minus.call(target, 3), plus.call(target, 4), minus.call(target, 6)];
  hs_native_roku(\`before = m.__hs_receiverMiss.count()\`);
  ${offsets.slice(1).map(offset => `const fields${offset} = new Group${offset}() as unknown as Record<string, unknown>;`).join('\n')}
  hs_native_roku(\`after = m.__hs_receiverMiss.count()\`);
  const output = [${calls.join(', ')}];
  hs_native_roku(\`ht_return([mixed, before, after, output, target])\`);
}`), [[8, 4, 11, 1], 2, 0, expected, { value: 7 }]);
  });

  it('keeps detached raw calls independent from typed owner callbacks', async () => {
    await transpileAndRunBrs(receiverFiles(`
class Owner {
  value = 9;
  read() { return this.value; }
}
function _main() {
  const owner = new Owner();
  const fields = owner as unknown as Record<string, unknown>;
  const callback = owner.read;
  const raw = fields['read'] as () => number;
  hs_native_roku(\`m.value = 71\`);
  ht_return([callback(), raw(), raw.call({ value: 11 }), callback(), raw()]);
}`), [9, 71, 11, 9, 71]);
  });

  it('avoids receiver binding collisions with unrelated declarations', async () => {
    await transpileAndRunBrs(receiverFiles(`
function __hsReceiver() { return 7; }
class Owner {
  value = 1;
  run() {
    const arrow = () => this.value + __hsReceiver();
    return arrow();
  }
}
function _main() {
  const owner = new Owner();
  ht_return([owner.run()]);
}`), [8]);
  });
});
