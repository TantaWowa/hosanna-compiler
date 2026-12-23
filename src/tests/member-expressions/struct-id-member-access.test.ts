import { describe, it, expect } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndExpectWarnings, transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests that accessing .id on a ViewStruct (e.g. from Button({id: 'x'})) is transpiled
 * as hs_safe_get(structVar, "id"), which correctly reads from struct.state at runtime.
 * Emits VagueStructGetterAccess diagnostic so developers are aware this is compiler magic.
 */
function getViewsTestFile() {
  return new HsTestFile('source/View.ts', `
  export class View {
    @state enabled = true;
    @state backgroundColor = '#ffffff';
  }
  export class GroupView extends View {}
  export class ButtonView extends View {}
  export class LabelView extends View {
    @state text = '';
  }

  export function hs_struct(viewName: string, isGroup = false) {
    return function (target: any, key?: string): void {}
  }

  interface ViewState {
    id?: string;
    text?: string;
    visible?: boolean;
    includeInLayout?: boolean;
    onClick?: Function;
    isInitialFocus?: boolean;
  }

  @hs_struct("ViewStruct")
  export class ViewStruct {
    state: ViewState;
    _cacheKey = 'viewStruct';
    _children: ViewStruct[] = [];

    constructor(state: ViewState) {
      this.state = state;
    }

    /** id from state - exposed as getter for ergonomics (like hosanna-ui ViewStruct) */
    get id(): string {
      return this.state?.id ?? '';
    }

    eventHandlers: Record<string, Function> = {};
    getView(): View { return undefined!; }
    hidden(hidden: boolean) {
      this.state.visible = !hidden;
      this.state.includeInLayout = !hidden;
      return this;
    }
  }

  @hs_struct("GroupView", true)
  export class _Group extends ViewStruct {
    constructor(children: ViewStruct[]) {
      super({});
      this._children = children;
    }
    override getView(): GroupView { return new GroupView(); }
  }

  @hs_struct("ButtonView")
  export class _Button extends ViewStruct {
    override getView(): ButtonView { return new ButtonView(); }
    onClick(cb: Function): _Button {
      this.state['onClick'] = cb;
      return this;
    }
    text(text: string): _Button {
      this.state.text = text;
      return this;
    }
    isInitialFocus(v: boolean): _Button {
      this.state.isInitialFocus = v;
      return this;
    }
  }

  export function Group(children: ViewStruct[]) {
    return new _Group(children);
  }
  export function Button(state: ViewState) {
    return new _Button(state);
  }
  export function Label(state: ViewState) {
    return new _Label(state);
  }

  @hs_struct("LabelView")
  export class _Label extends ViewStruct {
    override getView(): LabelView { return new LabelView(); }
    text(text: string): _Label {
      this.state.text = text;
      return this;
    }
  }
`);
}

describe('ViewStruct .id member access (statefield resolution mismatch)', async () => {
  it('emits hs_safe_get for struct getter access and runs correctly at runtime', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { Button, Group } from './View';

        function _main() {
          const cancelButton = Button({
            id: 'cancelButton',
            text: 'Cancel',
          }).isInitialFocus(false);

          const okButton = Button({
            id: 'okButton',
            text: 'OK',
          }).isInitialFocus(true);

          const v = Group([cancelButton, okButton]);

          // Access .id on struct variables - ViewStruct exposes id via getter (from state)
          const cancelId = cancelButton.id;
          const okId = okButton.id;

          ht_return([
            ht_testResult(cancelId, 'cancelButton'),
            ht_testResult(okId, 'okButton'),
          ]);
        }
      `),
      getViewsTestFile(),
    ]);

    const mainSource = result.files.find((f) => f.path.endsWith('main.brs'))!.contents;

    // Struct getter access uses hs_safe_get (which reads from struct.state at runtime)
    expect(mainSource).toMatch(/hs_safe_get\s*\(\s*cancelButton\s*,\s*"id"\s*\)/);
    expect(mainSource).toMatch(/hs_safe_get\s*\(\s*okButton\s*,\s*"id"\s*\)/);

    // Should NOT emit get_id() - we use hs_safe_get for struct getters
    expect(mainSource).not.toMatch(/cancelButton\.get_id\s*\(/);
    expect(mainSource).not.toMatch(/okButton\.get_id\s*\(/);
  });

  it('emits VagueStructGetterAccess diagnostic for struct getter access', async () => {
    await transpileAndExpectWarnings(
      [
        new HsTestFile('source/main.ts', `
          // hs:no-module
          import { Button } from './View';

          function _main() {
            const btn = Button({ id: 'x' });
            const id = btn.id;
            ht_return([ht_testResult(id, 'x')]);
          }
        `),
        getViewsTestFile(),
      ],
      /VagueStructGetterAccess.*id.*_Button/
    );
  });
});
