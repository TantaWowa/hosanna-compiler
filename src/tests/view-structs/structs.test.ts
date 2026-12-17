import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/*******************************************************************
 * Utils
 *******************************************************************/


function getViewsTestFile() {
  return new HsTestFile('source/View.ts',
    `
  export class View{
    @state enabled = true;
    @state backgroundColor = '#ffffff';

  }
  export class GroupView extends View {
  }

  export class ButtonView extends View {
  }

  export class LabelView extends View {
    @state text = '';
  }

  export function hs_struct(viewName: string, isGroup = false) {
    return function (target: any, key?: string): void {
    }
  }
  @hs_struct("ViewStruct")
  export class ViewStruct {
    state: any;
    _cacheKey = 'viewStruct';
    _hid: string;
    parentId?: string;

     _children: ViewStruct[] = [];

    constructor(state: any) {
      this.state = state;
    }
     // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
     eventHandlers: Record<string, Function> = {};

     getView(): View {
      return undefined!;
    }
    onFocus(f: () => {}) {
      this.eventHandlers['onFocus'] = f;
      return this;
    }
    onFocusedChildChange(f: () => {}) {
      this.eventHandlers['onFocusedChildChange'] = f;
      return this;
    }

    onFindNextFocusable(f: () => {}) {
      this.eventHandlers['onFindNextFocusable'] = f;
      return this;
    }

    onKeyEvent(f: () => {}) {
      this.eventHandlers['onKeyEvent'] = f;
      return this;
    }

    onRestoreFocus(f: () => {}) {
      this.eventHandlers['onRestoreFocus'] = f;
      return this;
    }

    onBlur(f: () => {}) {
      this.eventHandlers['onBlur'] = f;
      return this;
    }

    onResize(f: () => {}) {
      this.eventHandlers['onResize'] = f;
      return this;
    }

    size(w: number, height: number) {
      this.state.width = w;
      this.state.height = height;
      return this;
    }

    position(x: number, y: number) {
      this.state.translation = [x, y];
      return this;
    }

    hidden(hidden: boolean) {
      this.state.visible = !hidden;
      this.state.includeInLayout = !hidden;
      return this;
    }
  }

  @hs_struct("GroupView", true)
  export class _Group extends ViewStruct{

    constructor(children : ViewStruct[]) {
      super({});
      this._children = children;
    }

    override getView(): GroupView {
      return new GroupView();
    }
  }

  @hs_struct("ButtonView")
  export class _Button extends ViewStruct{
    override getView(): ButtonView {
      return new ButtonView();
    }

      onClick(cb: Function): _Button {
        this.state['onClick'] = cb;
        return this;
      }
    color(color: string): _Button {
          this.state.color = color;
          return this;
        }
    backgroundColor(backgroundColor: string): _Button {
          this.state.backgroundColor = backgroundColor;
          return this;
        }
      text(text: string): _Button {
          this.state.text = text;
          return this;
        }
      enabled(enabled: boolean): _Button {
          this.state.enabled = enabled;
          return this;
        }
  }

  @hs_struct("LabelView")
  export class _Label extends ViewStruct{
    override getView(): LabelView {
      return new LabelView();
      }

      backgroundColor(backgroundColor: string): _Label {
        this.state.backgroundColor = backgroundColor;
          return this;
        }
      text(text: string): _Label {
        this.state.text = text;
          return this;
        }
      enabled(enabled: boolean): _Label {
        this.state.enabled = enabled;
          return this;
        }
      }

  export function Group(children: ViewStruct[]) {
    return new _Group(children);
    }

  export function Button(state: any) {
    return new _Button(state);
    }

  export function Label(state: any) {
    return new _Label(state);
  }
  `
  );
}

/*******************************************************************
 * Tests
 *******************************************************************/

//NOTE: View struct optimization is disabled - turns out it is SLOWER
describe.skip('View structs', async () => {
  describe('convert struct to AA', async () => {

    it('sanity test', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v = Group([
                Button({}),
                Label({}),
              ])
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('will convert a struct declaration with {} args to an AA', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v = Group([
                Button({
                  text: 'button1',
                  color: 'red',
                  enabled: false
                }),
                Label({
                  text: 'clickMe',
                  color: 'blue'
                }),
              ])
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);


    });

    it('converts size and position into width and height and translation in the json', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v = Group([
                Button({
                })
                .size(1, 2)
                .position(3, 4)
                .hidden(true)
                ,
              ])
                const b = v._children[0].state;
              ht_return([
                ht_testResult(b.visible, false, 'visible'),
                ht_testResult(b.includeInLayout, false, 'includeInLayout'),
                ht_testResult(b.width, 1, 'width'),
                ht_testResult(b.height, 2, 'height'),
                ht_testResult(b.translation, [3,4], 'translation'),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });
    //END conver struct to AA
  });

  describe('call expressions on structs', async () => {

    //This case is not yet working.. it needs resolving
    it('will updates call expressions on vars which are struct types, mixed with regular definitions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
                const myButton = Button({
                  text: 'button1',
                  color: 'red'
                })
                  .onClick(() => {
                  console.info('hello')
        })
                  .backgroundColor('grey')
                  .text('button2')
                  .enabled(true);

              myButton.text('hello');
              myButton.backgroundColor('red');
              myButton.onClick(() => {
                console.info('hello')
                });
              myButton.onFocus(() => {
                console.info('hello')
                });
              const otherVar = myButton;
              otherVar.enabled(true);
              otherVar.onFocus(() => {
                console.info('hello')
                });

              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('child call expressions on vars which are struct types, mixed with regular definitions', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
            const group = Group([
              Button({
                  text: 'button1',
                  color: 'red'
                })
                  .onClick(() => {
                    console.info('hello')
                  })
                  .backgroundColor('grey')
              ]);

              const myButton = group._children[0];
              myButton.text('changed');
              const otherVar = myButton;
              otherVar.enabled(true);
              // group._children[0].text('updated');
              const items = [1, 2, 3];
              items.forEach((item) => {
                myButton.text('updated');
              });

              const buttons = [myButton];
              buttons.forEach((button) => {
                button.text('updated');
              });

              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('sets many values with calls and props on a child graph', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
                const v = Group([
                  Button({
                    text: 'button1',
                    color: 'red'
                  })
                    .onClick(() => {
                      console.info('onClick fired')
                    })
                    .onFocus(() => {
                      console.info('onFocus fired')
                    })
                    .backgroundColor('grey')
                    .text('button2')
                    .enabled(true),

                  Label({
                    text: 'clickMe',
                    color: 'blue'
                  })
                    .onBlur(() => {
                      console.info('onBlur fired')
                    })
                    .onResize(() => {
                      console.info('onResize fired')
                    })
                    .backgroundColor('yellow')
                    .text('button3')
                    .enabled(false),
                ]);

                const myButton = v._children[0];

                ht_return([
                  ht_testResult(myButton.state.text, 'button2', 'Button text should be button2'),
                  ht_testResult(myButton.state.color, 'red', 'Button color should be red'),
                  ht_testResult(myButton.state.backgroundColor, 'grey', 'Button backgroundColor should be grey'),
                  ht_testResult(myButton.state.enabled, true, 'Button enabled should be true'),
                  ht_testResult(typeof myButton.state['onClick'], 'function', 'onClick is a function'),
                  ht_testResult(typeof myButton.eventHandlers['onFocus'], 'function', 'onFocus is a function'),

                  ht_testResult(v._children[1].state.text, 'button3', 'Label text should be button3'),
                  ht_testResult(v._children[1].state.color, 'blue', 'Label color should be blue'),
                  ht_testResult(v._children[1].state.backgroundColor, 'yellow', 'Label backgroundColor should be yellow'),
                  ht_testResult(v._children[1].state.enabled, false, 'Label enabled should be false'),
                  ht_testResult(typeof v._children[1].eventHandlers['onBlur'], 'function', 'onBlur is a function'),
                  ht_testResult(typeof v._children[1].eventHandlers['onResize'], 'function', 'onResize is a function'),
                ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });


    it('handles all event handler types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
                // @ts-expect-error
                hs_core_init();

              const v = Button({
                    text: 'button1',
                  })
                  .onFocus(() => {
                    console.info('onFocus fired')
                  })
                  .onBlur(() => {
                    console.info('onBlur fired')
                  })
                  .onFindNextFocusable(() => {
                    console.info('onFindNextFocusable fired')
                  })
                  .onRestoreFocus(() => {
                    console.info('onRestoreFocus fired')
                  })
                  .onKeyEvent(() => {
                    console.info('onKeyEvent fired')
                  })
                  .onFocusedChildChange(() => {
                    console.info('onFocusedChildChange fired')
                  })
                  .onResize(() => {
                    console.info('onResize fired')
                  });

              ht_return([
                ht_testResult(v.state.text, 'button1'),
                ht_testResult(v.eventHandlers['onFocus'] !== undefined, true, 'onFocus exists'),
                ht_testResult(v.eventHandlers['onBlur'] !== undefined, true, 'onBlur exists'),
                ht_testResult(v.eventHandlers['onFindNextFocusable'] !== undefined, true, 'onFindNextFocusable exists'),
                ht_testResult(v.eventHandlers['onRestoreFocus'] !== undefined, true, 'onRestoreFocus exists'),
                ht_testResult(v.eventHandlers['onKeyEvent'] !== undefined, true, 'onKeyEvent exists'),
                ht_testResult(v.eventHandlers['onFocusedChildChange'] !== undefined, true, 'onFocusedChildChange exists'),
                ht_testResult(v.eventHandlers['onResize'] !== undefined, true, 'onResize exists'),
                ht_testResult(typeof v.eventHandlers['onFocus'], 'function', 'onFocus is a function'),
                ht_testResult(typeof v.eventHandlers['onBlur'], 'function', 'onBlur is a function'),
                ht_testResult(typeof v.eventHandlers['onFindNextFocusable'], 'function', 'onFindNextFocusable is a function'),
                ht_testResult(typeof v.eventHandlers['onRestoreFocus'], 'function', 'onRestoreFocus is a function'),
                ht_testResult(typeof v.eventHandlers['onKeyEvent'], 'function', 'onKeyEvent is a function'),
                ht_testResult(typeof v.eventHandlers['onFocusedChildChange'], 'function', 'onFocusedChildChange is a function'),
                ht_testResult(typeof v.eventHandlers['onResize'], 'function', 'onResize is a function'),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('will convert a struct declaration with {} and .method() args to an AA', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v = Group([
                Button({
                  text: 'button1',
                  color: 'red'
                  })
                  .enabled(true)
                  .onClick(() => {
                  console.info('hello')
                })
                  .backgroundColor('grey')
                  .text('button2')
                  .enabled(true)
                  ,
                Label({
                  text: 'clickMe',
                  color: 'blue'
                })
                  .backgroundColor('yellow')
                  .text('button3')
                  .enabled(false),
              ])
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });
    it('will assign base events to eventHandlers', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v =  Button({
                    text: 'button1',
                  })
                  .onFocus(() => {
                    console.info('hello')
                    })
                  .onClick(() => {
                    console.info('hello')
                    })
                    .color('red')
                  .enabled(true);
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });
    it('handles event handlers with no other property', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
                // @ts-expect-error
                hs_core_init();

              const v =  Button({
                    text: 'button1',
                  })
                  .onFocus(() => {
                    console.info('hello')
                    })
                  .onClick(() => {
                    console.info('hello')
                    });
              ht_return([
                ht_testResult(v.state.text, 'button1'),
                ht_testResult(v.state['onClick'] !== undefined, true, 'onClick'),
                ht_testResult(v.eventHandlers['onFocus'] !== undefined, true, 'onFocus'),
                ht_testResult(typeof v.state['onClick'], 'function', 'onClick'),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });
    it('handles no chain', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v =  Button({
                    text: 'button1',
                  })
              ht_return([
                ht_testResult(v.state.text, 'button1'),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('handles no properties', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const v =  Button({
                  }).color('red')
              ht_return([
                ht_testResult(v.state.color, 'red'),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });


    it('will convert a simple struct declaration with {} and .method() args to an AA', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const b = [Button({
                })
                  .enabled(true)
                  .text('red')]
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    it('will updates call expressions on vars which are struct types', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
          import { Button, Group, Label } from './View';
            function _main() {
              const myButton = Button({});
              myButton.text('hello');
              myButton.backgroundColor('red');
              myButton.enabled(true);
              myButton.onClick(() => {
                console.info('hello')
              });
              ht_return([
                ht_testResult(true, true),
              ]);
            }
          `),
        getViewsTestFile(),
      ]);
    });

    //END call expressions on structs
  });


  describe('inter-mixing with regular code', async () => {
    it('allows function to return children to a group', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { Button, Group, Label } from './View';
          function _main() {
            const v = Group(
              getContents()
            )
            ht_return([
              ht_testResult(true, true),
            ]);
          }

          function getContents() {
            return [
              Button({}),
              Label({}),
            ];
          }
        `),
        getViewsTestFile(),
      ]);
    });
    it('allows constructor arg to be a call that takes a struct argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { Button, Group, Label } from './View';
          function _main() {
            const v = Group(
              getContents([
                Button({}),
                Label({}),
              ])
            )
            ht_return([
              ht_testResult(true, true),
            ]);
          }

          function getContents(items: any[] = []) {
            return items;
          }
        `),
        getViewsTestFile(),
      ]);
    });
    it('supports ternary operator with structs', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { Button, Group, Label } from './View';
          function _main() {
            const v = Group(
              true ? [
                Button({id:'button1'}),
                Label({id:'label1'}),
              ] : [
                Button({id:'button2'}),
                Label({id:'label2'}),
              ]
            )
            ht_return([
              ht_testResult(true, true),
            ]);
          }
        `),
        getViewsTestFile(),
      ]);
    });

    it('supports pushing a view from a click handler', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { Button, Group, Label } from './View';
          function _main() {
            const v = Group([
              Button({id:'button1'})
                .onClick(() => {
                  pushView(Label({id:'label1'}))
                })
            ])
            ht_return([
              ht_testResult(true, true),
            ]);
          }

          function pushView(v: any){
          }
        `),
        getViewsTestFile(),
      ]);
    });

    it('supports returning map as children', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts',
          `// hs:no-module
        import { Button, Group, Label } from './View';
          function _main() {
            const items = [{id: 'a'}, {id: 'b'}];
            const v = Group(
              items.map((item) => {
                return Button({id: item.id})
              })
            )
            ht_return([
              ht_testResult(true, true),
            ]);
          }
        `),
        getViewsTestFile(),
      ]);
    });
    //END inter-mixing with regular code
  });

  //END tests
});
