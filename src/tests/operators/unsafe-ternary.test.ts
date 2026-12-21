import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndExpectWarnings, transpileAndRunBrs, getBridgeFiles } from '../../test-utils/test-utils';

/**
 * Tests for unsafe ternary: when the consequent (or alternate) references the test variable,
 * hs_ternary eagerly evaluates both branches before the call. That causes errors when the
 * consequent does path + s.logoImage and s.logoImage is invalid - we'd evaluate string+invalid.
 * The fix: use IIFE form when consequent/alternate references test identifiers.
 *
 * Note: processOptimizedConditionalExpression only applies to VariableDeclarator/AssignmentExpression.
 * When the ternary is in an ObjectProperty (e.g. logoImage: s.logoImage ? path + s.logoImage : ''),
 * we fall through to hs_ternary - which eagerly evaluates both branches and fails.
 */
describe('unsafe ternary - consequent uses test variable', () => {
  it('sanity: keeps guarded this.session reads lazy inside a nested object spread', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
interface Session {
  account: { id: string; viewerKind: string };
}
function guestAccount() { return { id: 'guest' }; }
class SessionOwner {
  session: Session | undefined = undefined;
  getSnapshot() {
    const registered = this.session?.account.viewerKind === 'REGISTERED'
      ? this.session.account
      : undefined;
    return {
      account: registered
        ? { id: registered.id }
        : { ...guestAccount(), id: this.session?.account.viewerKind === 'GUEST' ? this.session.account.id : 'guest' }
    };
  }
}
function _main() {
  const owner = new SessionOwner();
  const absent = owner.getSnapshot();
  owner.session = { account: { id: 'guest-42', viewerKind: 'GUEST' } };
  const guest = owner.getSnapshot();
  owner.session = { account: { id: 'other-42', viewerKind: 'OTHER' } };
  const other = owner.getSnapshot();
  owner.session = { account: { id: 'account-42', viewerKind: 'REGISTERED' } };
  const registered = owner.getSnapshot();
  ht_return([
    ht_testResult(absent.account.id, 'guest'),
    ht_testResult(guest.account.id, 'guest-42'),
    ht_testResult(other.account.id, 'guest'),
    ht_testResult(registered.account.id, 'account-42')
  ]);
}
`)
    ], undefined, false);

    const source = result.files.map(file => file.contents).join('\n');
    expect(source).toMatch(/function\s*\(__hsCondition, m(?:,|\))/);
    expect(source).toMatch(/return m\.session\.account\.id/);
    expect(source).not.toMatch(/hs_ternary\([^\n]*m\.session\.account\.id/);
    expect(source).not.toMatch(/function\([^\n)]*\bthis\b/);
  });

  it('keeps a guarded this.session read lazy in the alternate branch', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
class SessionOwner {
  session: { account: { id: string } } | undefined = undefined;
  getSnapshot() {
    return { id: this.session === undefined ? 'guest' : this.session.account.id };
  }
}
function _main() {
  const owner = new SessionOwner();
  const absent = owner.getSnapshot();
  owner.session = { account: { id: 'account-42' } };
  ht_return([
    ht_testResult(absent.id, 'guest'),
    ht_testResult(owner.getSnapshot().id, 'account-42')
  ]);
}
`)
    ]);
  });

  it('returns empty string when ternary in object literal - test falsy (path+s.logoImage must not be evaluated)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const path = "https://example.com/";
  const s = { logoImage: undefined };
  const item = {
    // hs:disable-next-line HS-1163
    logoImage: s.logoImage ? path + s.logoImage : ''
  };
  ht_return([
    ht_testResult(item.logoImage, '')
  ]);
}
`)
    ]);
  });

  it('returns path+value when ternary in object literal - test truthy', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const path = "https://example.com/";
  const s = { logoImage: "thumb.png" };
  const item = {
    logoImage: s.logoImage ? path + s.logoImage : ''
  };
  ht_return([
    ht_testResult(item.logoImage, 'https://example.com/thumb.png')
  ]);
}
`)
    ]);
  });

  it('getProgress: returns 0 when duration is 0 without division-by-zero (progress/duration must not be evaluated)', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function getProgress(progress: number, duration: number): number {
  return duration > 0 ? progress / duration : 0;
}
function _main() {
  const a = getProgress(10, 5);
  const b = getProgress(10, 0);
  ht_return([
    ht_testResult(a, 2),
    ht_testResult(b, 0)
  ]);
}
`)
    ]);
  });

  it('emits IIFE not hs_ternary when consequent references test variable (object literal context)', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const path = "x/";
  const s = { logoImage: undefined };
  // hs:disable-next-line HS-1163
  const item = { logoImage: s.logoImage ? path + s.logoImage : '' };
  ht_return([ht_testResult(item.logoImage, '')]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // Should use IIFE for short-circuit (function with __hsCondition), NOT hs_ternary
    expect(mainSource).toMatch(/function\s*\([^)]*__hsCondition/);
    expect(mainSource).not.toMatch(/hs_ternary\s*\([^)]*s\.logoImage/);
  });

  it('emits TernaryIifeSlowPath diagnostic when using IIFE for unsafe ternary', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const s = { logoImage: undefined };
  const path = "x/";
  const item = { logoImage: s.logoImage ? path + s.logoImage : '' };
  ht_return([ht_testResult(item.logoImage, '')]);
}
`)
    ], /TernaryIifeSlowPath/);
  });

  it('emits NullishCoalescingIifeSlowPath diagnostic when using IIFE for ?? with function call in right', async () => {
    await transpileAndExpectWarnings([
      new HsTestFile('source/main.ts', `// hs:no-module
function getDefault() { return "default"; }
function _main() {
  const x: string | undefined = undefined;
  const item = { value: x ?? getDefault() };
  ht_return([ht_testResult(item.value, "default")]);
}
`)
    ], /NullishCoalescingIifeSlowPath/);
  });

  it('suppresses TernaryIifeSlowPath via eslint-disable-next-line no-ternary-iife-slow-path', async () => {
    const testFiles = [
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const s = { logoImage: undefined };
  const path = "x/";
  // eslint-disable-next-line no-ternary-iife-slow-path
  const item = { logoImage: s.logoImage ? path + s.logoImage : '' };
  ht_return([ht_testResult(item.logoImage, '')]);
}
`),
    ];
    const builder = new ProgramBuilder();
    testFiles.push(...getBridgeFiles());
    await builder.runTestFiles(testFiles, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const ternaryWarnings = diagnostics.filter(d => /TernaryIifeSlowPath/i.test(d.message));
    expect(ternaryWarnings).toHaveLength(0);
  });

  it('suppresses NullishCoalescingIifeSlowPath via eslint-disable-next-line no-nullish-coalescing-iife-slow-path', async () => {
    const testFiles = [
      new HsTestFile('source/main.ts', `// hs:no-module
function getDefault() { return "default"; }
function _main() {
  const x: string | undefined = undefined;
  // eslint-disable-next-line no-nullish-coalescing-iife-slow-path
  const item = { value: x ?? getDefault() };
  ht_return([ht_testResult(item.value, "default")]);
}
`),
    ];
    const builder = new ProgramBuilder();
    testFiles.push(...getBridgeFiles());
    await builder.runTestFiles(testFiles, false, {});
    const diagnostics = builder.program.getDiagnostics();
    const nullishWarnings = diagnostics.filter(d => /NullishCoalescingIifeSlowPath/i.test(d.message));
    expect(nullishWarnings).toHaveLength(0);
  });

  it('s.logoImage != null ? s.logoImage : default still uses IIFE when branch references checked variable', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const s = { logoImage: undefined };
  const item = { logoImage: s.logoImage != null ? s.logoImage : '' };
  ht_return([ht_testResult(item.logoImage, '')]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/function\s*\([^)]*__hsCondition/);
  });

});

describe('enum-style ternary - uses hs_ternary not IIFE', () => {
  it('nested ternary in assignment uses hs_ternary for inner ternaries', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
enum ViewStatus {
  Focused = "focused",
  FocusSelected = "focusSelected",
  Selected = "selected",
  Normal = "normal"
}
function _main() {
  const isChecked = true;
  const activeViewStatus = ViewStatus.Focused;
  const viewStatus = isChecked
    ? activeViewStatus === ViewStatus.Focused ? ViewStatus.FocusSelected : ViewStatus.Selected
    : activeViewStatus === ViewStatus.Focused ? ViewStatus.Focused : ViewStatus.Normal;
  ht_return([ht_testResult(viewStatus, "focusSelected")]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_ternary\s*\(/);
    expect(mainSource).not.toMatch(/function\s*\([^)]*__hsCondition/);
  });

  it('simple enum comparison ternary in object literal uses hs_ternary', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
enum ViewStatus {
  Focused = "focused",
  FocusSelected = "focusSelected",
  Selected = "selected"
}
function _main() {
  const x = ViewStatus.Focused;
  const item = { status: x === ViewStatus.Focused ? ViewStatus.FocusSelected : ViewStatus.Selected };
  ht_return([ht_testResult(item.status, "focusSelected")]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_ternary\s*\(/);
    expect(mainSource).not.toMatch(/function\s*\([^)]*__hsCondition/);
  });

  it('yoda style enum comparison uses hs_ternary', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
enum ViewStatus {
  Focused = "focused",
  FocusSelected = "focusSelected",
  Selected = "selected"
}
function _main() {
  const x = ViewStatus.Focused;
  const item = { status: ViewStatus.Focused === x ? ViewStatus.FocusSelected : ViewStatus.Selected };
  ht_return([ht_testResult(item.status, "focusSelected")]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_ternary\s*\(/);
    expect(mainSource).not.toMatch(/function\s*\([^)]*__hsCondition/);
  });

  it('ternary with enum === string variable must NOT mistranspile to (true = state = "value")', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
enum SlideShowBlockStateEnum {
  None = 'none',
  ShowingImage = 'showingImage',
  PlayingVideo = 'playingVideo',
  FadingVideoOut = 'fadingVideoOut',
}
function setState(opts: { opacity: number }) { return opts.opacity; }
function checkState(state: SlideShowBlockStateEnum) {
  return setState({ opacity: state === SlideShowBlockStateEnum.PlayingVideo ? 1 : 0 });
}
function _main() {
  const opacity = checkState(SlideShowBlockStateEnum.PlayingVideo);
  ht_return([ht_testResult(opacity, 1)]);
}
`)
    ], undefined, false);

    const mainSource = result.files.find(f => f.path.endsWith('main.brs'))?.contents ?? '';
    // Must NOT mistranspile to boolean marshalling shortcut (true = ...) when the condition is equality
    expect(mainSource).not.toMatch(/\(true\s*=\s*state\s*=\s*["']playingVideo["']\)/);
    // Should use plain equality comparison (state = "playingVideo" in BrightScript)
    expect(mainSource).toMatch(/state\s*=\s*["']playingVideo["']/);
  });

  it('getSubView?.setState with state === enum ternary must NOT mistranspile to (true = state = "value")', async () => {
    // Reproduces: this.getSubView('slideshowVideoPlayer', true)?.setState({ opacity: this.state === SlideShowBlockStateEnum.PlayingVideo ? 1 : 0 })
    // Bug: transpiler emits (true = m.state = "playingVideo") instead of m.state = "playingVideo"
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
import { SlideShowBlock } from './SlideShowBlock';

function _main() {
  const block = new SlideShowBlock();
  block.updateVideoOpacity();
  const opacity = block.lastOpacity;
  ht_return([ht_testResult(opacity, 1)]);
}
`),
      new HsTestFile('source/SlideShowBlock.ts', `
export enum SlideShowBlockStateEnum {
  None = 'none',
  ShowingImage = 'showingImage',
  PlayingVideo = 'playingVideo',
  FadingVideoOut = 'fadingVideoOut',
}

export class VideoPlayerView {
  setState(opts: { opacity: number }) {
    return opts.opacity;
  }
}

export class SlideShowBlock {
  state: SlideShowBlockStateEnum = SlideShowBlockStateEnum.PlayingVideo;
  lastOpacity = 0;
  videoPlayer: VideoPlayerView | undefined = new VideoPlayerView();

  getSubView(_id: string, _isDeep = false): VideoPlayerView | undefined {
    return this.videoPlayer;
  }

  updateVideoOpacity() {
    const opacity = this.getSubView('slideshowVideoPlayer', true)?.setState({
      opacity: this.state === SlideShowBlockStateEnum.PlayingVideo ? 1 : 0
    });
    this.lastOpacity = opacity ?? 0;
  }
}
`)
    ], undefined, false);

    const sourceFiles = result.files.filter(f =>
      f.path.includes('SlideShowBlock') || f.path.includes('main.brs')
    );
    const allSource = sourceFiles.map(f => f.contents).join('\n');
    // Must NOT mistranspile: equality should be m.state = "playingVideo", not (true = m.state = "playingVideo")
    expect(allSource).not.toMatch(/\(true\s*=\s*m\.state\s*=\s*["']playingVideo["']\)/);
    // Should use plain equality (m.state = "playingVideo" in BrightScript)
    expect(allSource).toMatch(/m\.state\s*=\s*["']playingVideo["']/);
  });

});
