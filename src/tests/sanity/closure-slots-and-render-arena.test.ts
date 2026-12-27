import { SourceMapConsumer } from 'source-map';
import { describe, expect, it } from 'vitest';
import { ProgramBuilder } from '../../ProgramBuilder.js';
import { HsTestFile } from '../../HsFile.js';
import type { HsConfig } from '../../HsConfig.js';
import {
  getBridgeFiles,
  transpileAndExpectBrsErrors,
  transpileAndExpectWarnings,
  transpileAndRunBrs,
} from '../../test-utils/test-utils.js';

const REUSE_CLOSURES_DECL = `
function reuseClosures(): ClassDecorator & MethodDecorator;
function reuseClosures<T extends abstract new (...args: never[]) => unknown>(target: T): T | void;
function reuseClosures(target: object, key: string, descriptor?: PropertyDescriptor): void;
function reuseClosures(target?: unknown): unknown {
  if (target === undefined) {
    return () => {};
  }
}
`;

const ASYNC_ON = { transpileOptions: { enableAsyncAwait: true } };

async function transpileMainResult(snippet: string, config: Partial<HsConfig> = {}): Promise<{ brs: string; diagnostics: Array<{ severity: number; code: unknown; message: string }> }> {
  const builder = new ProgramBuilder();
  await builder.runTestFiles([...getBridgeFiles(), new HsTestFile('source/main.ts', snippet)], false, config);
  const diagnostics = builder.program.getDiagnostics().map((d) => ({
    severity: d.severity,
    code: d.code,
    message: d.message,
  }));
  const mainHsFile = Object.values(builder.program.files).find(
    (f) => f.srcPath?.endsWith('main.ts') || f.srcPath?.includes('main.ts')
  );
  expect(mainHsFile, 'main.ts HsFile should exist').toBeDefined();
  return { brs: mainHsFile!.transpiledCode || '', diagnostics };
}

describe('Sanity: Closure Slots and Double-Buffered Render Arena', () => {
  it('sanity: preserves selected methods, data and receiver mappings in reused and ordinary bindings', async () => {
    const file = new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}
class Panel {
  value = 12;
  onClick(n: number) { this.value += n; return this.value; }
  bindOnce() { return this.onClick.bind(this); }
  @reuseClosures
  getViews() { return [{ click: this.onClick.bind(this) }]; }
  release() {}
}
function _main() {
  const owner = new Panel();
  const other = new Panel();
  const callback = owner.bindOnce();
  const first = owner.getViews()[0].click;
  let scalar = 0;
  hs_native_roku(\`scalar = hs_closure_call(callback, invalid, 3)\`);
  const before = first(5);
  const fields = owner as unknown as Record<string, unknown>;
  const original = fields["onClick"];
  fields["onClick"] = (n: number) => n + 100;
  const held = first.call(other, 1);
  const second = owner.getViews()[0].click;
  const rebound = second.bind(other);
  let reused = false;
  hs_native_roku(\`reused = (first._hid = second._hid)\`);
  fields["onClick"] = original;
  const after = rebound(2);
  owner.release();
  let wiped = false;
  hs_native_roku(\`wiped = second.scope = invalid and second.func = invalid and second.context = invalid\`);
  ht_return([scalar, before, held, reused, after, owner.value, other.value, fields["__hsCall"], fields["__hsFunc"], wiped]);
}
`);
    await transpileAndRunBrs([file], [15, 20, 21, true, 102, 21, 12, null, null, true]);
    const emitted = file.hsFile.transpiledCode.split('\n');
    const source = file.contents.split('\n');
    await SourceMapConsumer.with(file.hsFile.sourceMap.toJSON(), null, map => {
      for (const [sourceText, helper] of [['bindOnce()', 'hs_closure_pool_acquire'], ['getViews()', 'hs_closure_slot_get']]) {
        const row = emitted.findIndex(line => line.includes(helper) && line.includes('m.onClick, m'));
        const original = source.findIndex(line => line.includes(sourceText));
        expect(row).toBeGreaterThanOrEqual(0);
        const anchor = emitted[row].indexOf('m.onClick, m');
        for (const [offset, column] of [
          [0, source[original].indexOf('this')],
          [2, source[original].indexOf('onClick')],
          ['m.onClick, '.length, source[original].lastIndexOf('this')],
        ]) {
          const position = map.originalPositionFor({ line: row + 1, column: anchor + offset });
          expect(position).toMatchObject({ line: original + 1, column });
        }
      }
    });
    expect(emitted.find(line => line.includes('hs_closure_slot_get'))).toContain('m.onClick, m, true, 19, "onClick")');
  });

  it('sanity: non-loop this-only closures and this.method.bind(this) in @reuseClosures and inherited methods reuse per-instance slots and wipe on release', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}

interface Widget {
  id: string;
  onClick?: () => string;
  onBound?: (suffix: string) => string;
  onNoop?: () => string;
}

class ParentView {
  tag = 'parent';
  clicks = 0;

  handleBound(suffix: string): string {
    return this.tag + ':' + suffix;
  }

  @reuseClosures
  getViews(): Widget[] {
    return [
      {
        id: 'parentBtn',
        onClick: () => {
          this.clicks += 1;
          return this.tag + '#' + this.clicks;
        },
        onBound: this.handleBound.bind(this),
        onNoop: () => 'static',
      },
    ];
  }

  release(): void {
    this.tag = 'released';
  }
}

class ChildView extends ParentView {
  childTag = 'child';

  @reuseClosures
  getExtraWidget(): Widget {
    return {
      id: 'extraBtn',
      onClick: () => this.childTag + ':' + this.clicks,
    };
  }

  @reuseClosures()
  getParenWidget(): Widget {
    return {
      id: 'parenBtn',
      onClick: () => this.childTag + '!paren',
    };
  }

  // Inherits @reuseClosures from ParentView.getViews() without repeating the decorator
  override getViews(): Widget[] {
    const parentWidgets = super.getViews();
    return [
      ...parentWidgets,
      {
        id: 'childBtn',
        onClick: () => this.childTag + '#' + this.clicks,
      },
      this.getExtraWidget(),
      this.getParenWidget(),
    ];
  }
}

function _main() {
  const v = new ChildView();
  const pass1 = v.getViews();
  const pass2 = v.getViews();
  const pass3 = v.getViews();

  let sameParentClick = false;
  let sameParentBound = false;
  let sameParentNoop = false;
  let sameChildClick = false;
  let sameExtraClick = false;
  let sameParenClick = false;
  let distinctParentAndChildSlots = false;
  let slotIdDeltaOnPass4 = -1;
  let idBeforePass4 = 0;
  let idAfterPass4 = 0;

  hs_native_roku(\`
    sameParentClick = pass1[0].onClick._hid = pass2[0].onClick._hid and pass2[0].onClick._hid = pass3[0].onClick._hid
    sameParentBound = pass1[0].onBound._hid = pass2[0].onBound._hid and pass2[0].onBound._hid = pass3[0].onBound._hid
    sameParentNoop = pass1[0].onNoop._hid = pass2[0].onNoop._hid
    sameChildClick = pass1[1].onClick._hid = pass2[1].onClick._hid
    sameExtraClick = pass1[2].onClick._hid = pass2[2].onClick._hid
    sameParenClick = pass1[3].onClick._hid = pass2[3].onClick._hid
    distinctParentAndChildSlots = pass1[0].onClick._hid <> pass1[1].onClick._hid
    idBeforePass4 = hs_getNextId().toInt()
  \`);

  const pass4 = v.getViews();

  hs_native_roku(\`
    idAfterPass4 = hs_getNextId().toInt()
    slotIdDeltaOnPass4 = idAfterPass4 - idBeforePass4 - 1
  \`);

  const r1 = pass4[0].onClick?.();
  const r2 = pass4[0].onBound?.('ok');
  const r3 = pass4[0].onNoop?.();
  const r4 = pass4[1].onClick?.();
  const r5 = pass4[2].onClick?.();
  const r6 = pass4[3].onClick?.();

  const savedParentClick = pass4[0].onClick;
  const savedExtraClick = pass4[2].onClick;

  v.release();

  let slotsDeleted = false;
  let savedSlotsWiped = false;
  hs_native_roku(\`
    slotsDeleted = not v.DoesExist("__hsClosureSlots")
    savedSlotsWiped = (savedParentClick.context = invalid and savedParentClick.func = invalid and savedExtraClick.context = invalid and savedExtraClick.func = invalid)
  \`);

  ht_return([
    ht_testResult(sameParentClick, true, 'parent @reuseClosures this-only closure reuses slot'),
    ht_testResult(sameParentBound, true, 'this.method.bind(this) reuses slot without re-binding'),
    ht_testResult(sameParentNoop, true, 'stateless non-loop closure reuses slot'),
    ht_testResult(sameChildClick, true, 'subclass override inherits @reuseClosures and reuses slot'),
    ht_testResult(sameExtraClick, true, '@reuseClosures method reuses slot'),
    ht_testResult(sameParenClick, true, '@reuseClosures() method reuses slot'),
    ht_testResult(distinctParentAndChildSlots, true, 'parent and child slots never collide'),
    ht_testResult(slotIdDeltaOnPass4, 0, 'steady-state re-render allocates zero new closure IDs'),
    ht_testResult(r1, 'parent#1', 'parent slot closure invokes with live this'),
    ht_testResult(r2, 'parent:ok', 'bound method slot invokes with live this and args'),
    ht_testResult(r3, 'static', 'stateless slot closure invokes'),
    ht_testResult(r4, 'child#1', 'child inherited slot closure sees updated state'),
    ht_testResult(r5, 'child:1', '@reuseClosures slot sees updated state'),
    ht_testResult(r6, 'child!paren', '@reuseClosures() slot invokes'),
    ht_testResult(slotsDeleted, true, 'release deletes __hsClosureSlots'),
    ht_testResult(savedSlotsWiped, true, 'release wipes context and func on cached slot closures'),
  ]);
}
      `),
    ]);
  });

  it('sanity: class-level @reuseClosures opts in instance methods, inherits to subclasses, skips static/async/getters, and wipes on release', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}

@reuseClosures
class BasePanel {
  title = 'panel';

  static makeStatic(): () => string {
    return () => 'static';
  }

  get label(): string {
    return this.title;
  }

  buildHeader(): () => string {
    return () => 'hdr:' + this.title;
  }

  dispose(): void {}
}

class SubPanel extends BasePanel {
  sub = 'sub';

  buildItems(items: string[]): Array<() => string> {
    return items.map((item, idx) => () => this.sub + ':' + item + ':' + idx);
  }
}

function _main() {
  const panel = new SubPanel();
  const h1 = panel.buildHeader();
  const h2 = panel.buildHeader();
  let sameHeaderSlot = false;
  hs_native_roku(\`sameHeaderSlot = (h1._hid = h2._hid)\`);

  const list1 = panel.buildItems(['a', 'b']);
  const out1 = list1.map((f) => f()).join('|');
  const list2 = panel.buildItems(['c', 'd']);
  let list1Wiped = false;
  hs_native_roku(\`list1Wiped = (list1[0].func = invalid and list1[0].scope = invalid)\`);
  const out2 = list2.map((f) => f()).join('|');

  let idBeforePass3 = 0;
  let idAfterPass3 = 0;
  hs_native_roku(\`idBeforePass3 = hs_getNextId().toInt()\`);
  const list3 = panel.buildItems(['e', 'f']);
  hs_native_roku(\`idAfterPass3 = hs_getNextId().toInt()\`);
  const pass3AllocDelta = idAfterPass3 - idBeforePass3 - 1;
  const out3 = list3.map((f) => f()).join('|');

  const headerRes = h2();

  panel.dispose();
  let cleanedOnDispose = false;
  hs_native_roku(\`
    cleanedOnDispose = (not panel.DoesExist("__hsClosureSlots")) and (not panel.DoesExist("__hsRenderArena")) and (h1.context = invalid) and (list3[0].scope = invalid)
  \`);

  ht_return([
    ht_testResult(sameHeaderSlot, true, 'class-level @reuseClosures slots instance method'),
    ht_testResult(headerRes, 'hdr:panel', 'class-level slot invokes with live this'),
    ht_testResult(panel.label, 'panel', 'getter silently skipped by class-level @reuseClosures'),
    ht_testResult(out1, 'sub:a:0|sub:b:1', 'subclass inherits class-level @reuseClosures for arena loops'),
    ht_testResult(list1Wiped, true, 'previous arena buffer wiped on pass 2'),
    ht_testResult(out2, 'sub:c:0|sub:d:1', 'pass 2 closures stay live'),
    ht_testResult(pass3AllocDelta, 0, 'pass 3 reuses arena shells with zero closure/scope allocations'),
    ht_testResult(out3, 'sub:e:0|sub:f:1', 'pass 3 closures evaluate updated loop captures'),
    ht_testResult(cleanedOnDispose, true, 'dispose() wipes both slots and arena on subclass'),
  ]);
}
      `),
    ]);
  });

  it('sanity: loop and local-capturing closures use double-buffered render arena with zero cross-iteration clobbering, zero steady-state AA allocations, and full wipe on commit/abort/release', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}

interface ActionItem {
  id: string;
  onClick: () => string;
}

class ListView {
  prefix = 'v1';
  items: string[] = ['a', 'b', 'c'];

  @reuseClosures
  buildMappedButtons(): ActionItem[] {
    const p = this.prefix;
    return this.items.map((item, idx) => ({
      id: item,
      onClick: () => p + ':' + item + ':' + idx + ':' + this.prefix,
    }));
  }

  @reuseClosures
  getViews(): ActionItem[] {
    const localTag = this.prefix + '_local';
    const out: ActionItem[] = [
      {
        id: 'header',
        onClick: () => 'hdr:' + localTag,
      },
    ];
    for (let i = 0; i < this.items.length; i++) {
      const entry = this.items[i];
      out.push({
        id: 'for_' + i,
        onClick: () => 'for:' + entry + ':' + i,
      });
    }
    const mapped = this.buildMappedButtons();
    for (let j = 0; j < mapped.length; j++) {
      out.push(mapped[j]);
    }
    return out;
  }

  release(): void {}
}

function _main() {
  const view = new ListView();

  const pass1 = view.getViews();
  const p1Results = pass1.map((w) => w.onClick()).join('|');

  view.prefix = 'v2';
  view.items = ['x', 'y', 'z'];

  let oldStillAliveDuringReconcile = false;
  let newAliveDuringReconcile = false;
  let pass2: ActionItem[] = [];
  hs_native_roku(\`hs_closure_arena_begin(view)\`);
  pass2 = view.getViews();
  oldStillAliveDuringReconcile = pass1[1].onClick() === 'for:a:0' && pass1[5].onClick() === 'v1:b:1:v2';
  newAliveDuringReconcile = pass2[1].onClick() === 'for:x:0' && pass2[5].onClick() === 'v2:y:1:v2';
  hs_native_roku(\`hs_closure_arena_commit(view)\`);

  let pass1WipedAfterCommit = false;
  hs_native_roku(\`
    pass1WipedAfterCommit = (pass1[0].onClick.context = invalid and pass1[0].onClick.func = invalid and pass1[0].onClick.scope = invalid and pass1[0].onClick._hsArenaScope.vars.count() = 0 and pass1[1].onClick.context = invalid and pass1[1].onClick.scope = invalid and pass1[4].onClick.context = invalid and pass1[4].onClick.scope = invalid)
  \`);
  const p2Results = pass2.map((w) => w.onClick()).join('|');

  view.prefix = 'v3';
  view.items = ['p', 'q', 'r'];
  let idBeforePass3 = 0;
  let idAfterPass3 = 0;
  hs_native_roku(\`idBeforePass3 = hs_getNextId().toInt()\`);
  const pass3 = view.getViews();
  hs_native_roku(\`idAfterPass3 = hs_getNextId().toInt()\`);
  const pass3AllocDelta = idAfterPass3 - idBeforePass3 - 1;
  const p3Results = pass3.map((w) => w.onClick()).join('|');

  view.prefix = 'v4';
  view.items = ['m', 'n', 'o'];
  hs_native_roku(\`hs_closure_arena_begin(view)\`);
  const abortedPass = view.getViews();
  hs_native_roku(\`hs_closure_arena_abort(view)\`);

  let abortedStagingWiped = false;
  hs_native_roku(\`
    abortedStagingWiped = (abortedPass[1].onClick.func = invalid and abortedPass[1].onClick.scope = invalid)
  \`);
  const p3AfterAbort = pass3[1].onClick() + ',' + pass3[4].onClick();

  view.release();
  let arenaClearedOnRelease = false;
  let pass3WipedOnRelease = false;
  hs_native_roku(\`
    arenaClearedOnRelease = (not view.DoesExist("__hsRenderArena")) and (not view.DoesExist("__hsRenderArenaDepth"))
    pass3WipedOnRelease = (pass3[0].onClick.context = invalid and pass3[0].onClick.func = invalid and pass3[0].onClick.scope = invalid and pass3[0].onClick._hsArenaScope = invalid)
  \`);

  ht_return([
    ht_testResult(
      p1Results,
      'hdr:v1_local|for:a:0|for:b:1|for:c:2|v1:a:0:v1|v1:b:1:v1|v1:c:2:v1',
      'pass 1 loop and local closures keep distinct captures per iteration'
    ),
    ht_testResult(oldStillAliveDuringReconcile, true, 'previous active buffer stays alive during reconciliation'),
    ht_testResult(newAliveDuringReconcile, true, 'staging buffer closures work during reconciliation'),
    ht_testResult(pass1WipedAfterCommit, true, 'commit wipes previous buffer context, func, and scope vars'),
    ht_testResult(
      p2Results,
      'hdr:v2_local|for:x:0|for:y:1|for:z:2|v2:x:0:v2|v2:y:1:v2|v2:z:2:v2',
      'pass 2 closures stay live after commit'
    ),
    ht_testResult(pass3AllocDelta, 0, 'pass 3 reuses buffer shells with zero new closure/scope AA allocations'),
    ht_testResult(
      p3Results,
      'hdr:v3_local|for:p:0|for:q:1|for:r:2|v3:p:0:v3|v3:q:1:v3|v3:r:2:v3',
      'pass 3 reused shells evaluate with updated loop/local captures'
    ),
    ht_testResult(abortedStagingWiped, true, 'abort wipes staging buffer'),
    ht_testResult(p3AfterAbort, 'for:p:0,v3:p:0:v4', 'abort leaves active buffer untouched'),
    ht_testResult(arenaClearedOnRelease, true, 'release deletes __hsRenderArena and depth'),
    ht_testResult(pass3WipedOnRelease, true, 'release wipes active closures and arena scope shells'),
  ]);
}
      `),
    ]);
  });

  it('sanity: borrowing render and release preserves the arena lifecycle on the actual receiver', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `
      // hs:no-module
      ${REUSE_CLOSURES_DECL}
      class View {
        value = 1;
        @reuseClosures
        render() {
          const amount = this.value;
          return () => amount + this.value;
        }
        release() { this.value = 0; }
      }
      function _main() {
        const owner = new View();
        const methods = owner as unknown as Record<string, unknown>;
        const render = methods["render"] as () => (() => number);
        const release = methods["release"] as () => void;
        const target = { value: 9 };
        const callback = render.call(target);
        const result = callback();
        const active = Object.keys(target).includes('__hsRenderArena');
        release.call(target);
        ht_return([result, active, owner.value, target.value, Object.keys(target)]);
      }
    `)], [18, true, 1, 0, ['value']]);
  });

  it('sanity: escaping closures nested inside event handlers do not touch the render arena', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}

class ModalHostView {
  saved = '';
  presentedDismiss?: () => string;

  @reuseClosures
  getViews(): Array<() => void> {
    const label = 'dialog_' + this.saved;
    return [
      () => {
        this.presentedDismiss = () => {
          this.saved = 'closed:' + label;
          return this.saved;
        };
      },
    ];
  }

  release(): void {}
}

function _main() {
  const v = new ModalHostView();
  const handlers1 = v.getViews();
  handlers1[0]();
  const dismiss = v.presentedDismiss!;

  v.saved = 'rerender1';
  v.getViews();
  v.saved = 'rerender2';
  v.getViews();

  const result = dismiss();
  v.release();

  ht_return([
    ht_testResult(result, 'closed:dialog_', 'escaping nested closure survives subsequent render arena swaps'),
  ]);
}
      `),
    ]);
  });

  it('sanity: emits warning and falls back to standard closure allocation when @reuseClosures lacks deterministic release teardown', async () => {
    const snippet = `
// hs:no-module
${REUSE_CLOSURES_DECL}

class MissingReleaseMethod {
  x = 1;

  @reuseClosures
  render() {
    return () => this.x;
  }
}

@reuseClosures()
class MissingReleaseClass {
  x = 2;

  render() {
    return () => this.x;
  }
}

class AsyncReleaseOnly {
  x = 3;

  @reuseClosures
  render() {
    return () => this.x;
  }

  async release() {}
}

class PropertyReleaseOnly {
  x = 4;
  release = () => {};

  @reuseClosures
  render() {
    return () => this.x;
  }
}
`;

    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', snippet),
    ], [
      /ReuseClosuresRequiresRelease.*MissingReleaseMethod\.render/,
      /ReuseClosuresRequiresRelease.*MissingReleaseClass/,
      /ReuseClosuresRequiresRelease.*AsyncReleaseOnly\.render/,
      /ReuseClosuresRequiresRelease.*PropertyReleaseOnly\.render/,
    ], false, ASYNC_ON);

    const { brs, diagnostics } = await transpileMainResult(snippet, ASYNC_ON);
    const errors = diagnostics.filter((d) => d.severity === 1);
    expect(errors).toHaveLength(0);
    expect(brs).not.toContain('hs_closure_slot_get');
    expect(brs).not.toContain('hs_closure_arena_alloc');
    expect(brs).toContain('hs_function_create');
  });

  it('sanity: rejects direct @reuseClosures on static, async, or property members with HS-1159', async () => {
    await transpileAndExpectBrsErrors([
      new HsTestFile('source/main.ts', `
${REUSE_CLOSURES_DECL}

class BadModifiers {
  x = 1;

  @reuseClosures
  handlerProp = () => this.x;

  @reuseClosures
  static makeStatic() {
    return () => 42;
  }

  @reuseClosures()
  async loadAsync() {
    return () => this.x;
  }

  release() {}
}
      `),
    ], [
      /ReuseClosuresInvalidMethod.*BadModifiers\.handlerProp/,
      /ReuseClosuresInvalidMethod.*BadModifiers\.makeStatic/,
      /ReuseClosuresInvalidMethod.*BadModifiers\.loadAsync/,
    ], false, ASYNC_ON);
  });

  it('sanity: non-annotated getViews() is not special-cased; annotated methods emit slot, arena, and elided bind helpers', async () => {
    const { brs: unannotatedBrs, diagnostics: unannotatedDiags } = await transpileMainResult(`
// hs:no-module
class PlainView {
  count = 0;
  getViews() {
    return () => this.count;
  }
  release() {}
}
    `);
    expect(unannotatedDiags.filter((d) => d.severity === 1)).toHaveLength(0);
    expect(unannotatedBrs).not.toContain('hs_closure_slot_get');
    expect(unannotatedBrs).not.toContain('hs_closure_arena_alloc');
    expect(unannotatedBrs).toContain('hs_function_create');

    const { brs, diagnostics } = await transpileMainResult(`
// hs:no-module
${REUSE_CLOSURES_DECL}

class SampleBase {
  @reuseClosures
  getViews(): unknown {
    return undefined;
  }
  release() {}
}

class SampleView extends SampleBase {
  count = 0;
  items = ['a', 'b'];

  onTap(): number {
    return this.count;
  }

  override getViews() {
    const tag = 'k';
    return {
      slotArrow: () => this.count,
      slotBind: this.onTap.bind(this),
      localCapture: () => tag,
      loopHandlers: this.items.map((it, idx) => () => it + idx),
    };
  }
}
    `);

    expect(diagnostics.filter((d) => d.severity === 1)).toHaveLength(0);
    expect(brs).toContain('hs_closure_slot_get(m, "SampleView_getViews_0"');
    expect(brs).toContain('hs_closure_slot_get(m, "SampleView_getViews_1"');
    expect(brs).not.toContain('.rebind(m)');
    expect(brs).not.toContain('.bind(m)');
    expect(brs).toContain('hs_closure_arena_alloc1(m,');
    expect(brs).toContain('hs_closure_arena_alloc2(m,');
    expect(brs).toContain('hs_closure_arena_begin(m)');
    expect(brs).toContain('hs_closure_arena_commit(m)');
    expect(brs).toContain('hs_closure_arena_abort(m)');
    expect(brs).toContain('hs_closure_release(m)');

    const { brs: classLevelBrs, diagnostics: classLevelDiags } = await transpileMainResult(`
// hs:no-module
${REUSE_CLOSURES_DECL}

@reuseClosures
class ClassOptInSample {
  x = 1;
  static makeStatic() {
    return () => 42;
  }
  get getterFn() {
    return () => this.x;
  }
  render() {
    return () => this.x;
  }
  release() {}
}
    `);
    expect(classLevelDiags.filter((d) => d.severity === 1)).toHaveLength(0);
    expect(classLevelBrs).toContain('hs_closure_slot_get(m, "ClassOptInSample_render_0"');
    expect(classLevelBrs).not.toContain('ClassOptInSample_makeStatic');
    expect(classLevelBrs).not.toContain('ClassOptInSample_getterFn');
  });

  it('sanity: subclass overriding release() without super and multi-helper @reuseClosures preserve all closures and wipe on release', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
${REUSE_CLOSURES_DECL}

class BasePresenter {
  tag = 'base';

  @reuseClosures
  buildRow(label: string): () => string {
    return () => this.tag + ':' + label;
  }

  @reuseClosures
  buildAll(rows: string[]): Array<() => string> {
    return [this.buildRow(rows[0]), this.buildRow(rows[1])];
  }

  release(): void {}
}

class ChildPresenter extends BasePresenter {
  childReleased = false;

  override release(): void {
    this.childReleased = true;
  }
}

function _main() {
  const p = new ChildPresenter();
  const fns = p.buildAll(['first', 'second']);
  const res0 = fns[0]();
  const res1 = fns[1]();

  p.release();
  let arenaCleared = false;
  let fnsWiped = false;
  hs_native_roku(\`
    arenaCleared = (not p.DoesExist("__hsRenderArena")) and (not p.DoesExist("__hsClosureSlots"))
    fnsWiped = (fns[0].func = invalid and fns[0].scope = invalid and fns[1].func = invalid and fns[1].scope = invalid)
  \`);

  ht_return([
    ht_testResult(res0, 'base:first', 'first helper closure stays alive when outer calls helper twice'),
    ht_testResult(res1, 'base:second', 'second helper closure stays alive'),
    ht_testResult(p.childReleased, true, 'subclass release override runs'),
    ht_testResult(arenaCleared, true, 'subclass release override wipes arena even without super.release()'),
    ht_testResult(fnsWiped, true, 'subclass release override wipes active closures'),
  ]);
}
      `),
    ]);
  });

  it('sanity: handles 5+ captured locals (allocN), shrinking/growing lists, cross-file @reuseClosures & release inheritance, and non-mutating bind on slots', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/BaseCard.ts', `
${REUSE_CLOSURES_DECL}

export class BaseCard {
  released = false;

  @reuseClosures
  getViews(): Array<() => string> {
    return [];
  }

  release(): void {
    this.released = true;
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { BaseCard } from './BaseCard';
${REUSE_CLOSURES_DECL}

class OtherTarget {
  label = 'other';
  getLabel(): string {
    return this.label;
  }
}

class GridCard extends BaseCard {
  label = 'card';

  getLabel(): string {
    return this.label;
  }

  @reuseClosures
  buildGrid(rows: string[]): Array<() => string> {
    const a = 'A';
    const b = 'B';
    const c = 'C';
    const d = 'D';
    return rows.map((row, idx) => () => a + b + c + d + ':' + row + ':' + idx + ':' + this.label);
  }

  // Inherits @reuseClosures from cross-file BaseCard.getViews()
  override getViews(): Array<() => string> {
    return [this.getLabel];
  }
}

function _main() {
  const card = new GridCard();

  const r1 = card.buildGrid(['r0', 'r1', 'r2', 'r3']);
  const out1 = r1.map((fn) => fn()).join('|');

  const r2 = card.buildGrid(['only']);
  let allFourFromPass1Wiped = false;
  hs_native_roku(\`
    allFourFromPass1Wiped = (r1[0].scope = invalid and r1[1].scope = invalid and r1[2].scope = invalid and r1[3].scope = invalid)
  \`);
  const out2 = r2[0]();

  const r3 = card.buildGrid(['g0', 'g1', 'g2']);
  const out3 = r3.map((fn) => fn()).join('|');

  const slotFn = card.getViews()[0];
  const slotFn2 = card.getViews()[0];
  let crossFileInheritedSlotReused = false;
  hs_native_roku(\`crossFileInheritedSlotReused = (slotFn._hid = slotFn2._hid)\`);

  const other = new OtherTarget();
  const rebound = slotFn.bind(other);
  const reboundResult = rebound();
  const slotStillCard = slotFn();

  card.release();
  let releasedClean = false;
  hs_native_roku(\`
    releasedClean = (not card.DoesExist("__hsRenderArena")) and (not card.DoesExist("__hsClosureSlots"))
  \`);

  ht_return([
    ht_testResult(out1, 'ABCD:r0:0:card|ABCD:r1:1:card|ABCD:r2:2:card|ABCD:r3:3:card', 'allocN captures 6 vars cleanly per iteration'),
    ht_testResult(allFourFromPass1Wiped, true, 'shrinking pass wipes all previous pass entries'),
    ht_testResult(out2, 'ABCD:only:0:card', 'shrunk pass evaluates cleanly'),
    ht_testResult(out3, 'ABCD:g0:0:card|ABCD:g1:1:card|ABCD:g2:2:card', 'growing pass reuses slots cleanly'),
    ht_testResult(crossFileInheritedSlotReused, true, 'cross-file inherited @reuseClosures method reuses slot'),
    ht_testResult(reboundResult, 'other', 'bind(other) on slotted closure binds to other'),
    ht_testResult(slotStillCard, 'card', 'bind(other) does not mutate cached slot context'),
    ht_testResult(card.released, true, 'cross-file inherited release() executes'),
    ht_testResult(releasedClean, true, 'cross-file inherited release() wipes slots and arena'),
  ]);
}
      `),
    ]);
  });

  it('sanity: base @reuseClosures outer method calling overridden subclass arena helpers and reverse-order cross-file calls preserve all closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/ChildFirst.ts', `
import { BaseLater } from './BaseLater';
${REUSE_CLOSURES_DECL}

export class ChildFirst extends BaseLater {
  tag = 'child';

  override buildPart(label: string): () => string {
    return () => this.tag + ':' + label;
  }

  @reuseClosures
  buildFromBaseTwice(a: string, b: string): Array<() => string> {
    return [this.buildBasePart(a), this.buildBasePart(b)];
  }
}
      `),
      new HsTestFile('source/BaseLater.ts', `
${REUSE_CLOSURES_DECL}

export class BaseLater {
  baseTag = 'base';

  @reuseClosures
  buildPart(_label: string): () => string {
    return () => this.baseTag;
  }

  @reuseClosures
  buildBasePart(label: string): () => string {
    return () => this.baseTag + ':' + label;
  }

  @reuseClosures
  renderBoth(a: string, b: string): Array<() => string> {
    return [this.buildPart(a), this.buildPart(b)];
  }

  release(): void {}
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { ChildFirst } from './ChildFirst';

function _main() {
  const c = new ChildFirst();
  const overridden = c.renderBoth('one', 'two');
  const o0 = overridden[0]();
  const o1 = overridden[1]();

  const fromBase = c.buildFromBaseTwice('x', 'y');
  const b0 = fromBase[0]();
  const b1 = fromBase[1]();

  c.release();
  let wiped = false;
  hs_native_roku(\`wiped = (not c.DoesExist("__hsRenderArena"))\`);

  ht_return([
    ht_testResult(o0, 'child:one', 'base outer @reuseClosures keeps first overridden subclass arena closure alive'),
    ht_testResult(o1, 'child:two', 'base outer @reuseClosures keeps second overridden subclass arena closure alive'),
    ht_testResult(b0, 'base:x', 'child transpiled before base keeps first base arena closure alive'),
    ht_testResult(b1, 'base:y', 'child transpiled before base keeps second base arena closure alive'),
    ht_testResult(wiped, true, 'release clears arena cleanly'),
  ]);
}
      `),
    ]);
  });
});
