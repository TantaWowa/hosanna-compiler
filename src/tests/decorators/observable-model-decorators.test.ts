import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * `@observable([...])` on a class that is not a view: an observable model
 * that observes another observable model. The emitted contract is the same
 * as for views (`hs_core_setObservable`, `setObservableStateField`,
 * `getField`), so a model base class only has to implement those members.
 */
describe('Observable model decorators', async () => {
  it('sanity: observes listed fields of another model, across reassignment', async () => {
    const result = await transpileAndRunBrs([
      getModelTestFile(),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { Player, Screen } from './Models';
          function _main() {
            const first = new Player();
            const second = new Player();
            const screen = new Screen();

            screen.attach(first);
            first.position = 10;
            first.volume = 3;
            first.title = 'updated';

            screen.attach(second);
            first.position = 11;
            second.position = 20;

            ht_return([
              ht_testResult(screen.updates, ['player.position', 'player.title', 'player.position'], 'updates'),
              ht_testResult(screen.nowPlaying, 'none @ 20', 'nowPlaying'),
              ht_testResult(screen.registered, ['position', 'title'], 'registered fields'),
            ]);
          }
        `),
    ]);
    const modelSource = result.files.find(f => f.path.endsWith('Models.brs')).contents;
    expect(modelSource).toContain('hs_core_setObservable(m, invalid, "player"');
    expect(modelSource).toContain('setObservableStateField("player"');
    expect(modelSource).toContain('m.getField("player")');
  });

  it('observes a model created by the field initializer, and cascades through a chain', async () => {
    await transpileAndRunBrs([
      getModelTestFile(),
      new HsTestFile('source/main.ts',
        `// hs:no-module
        import { Player, Shell } from './Models';
          function _main() {
            const player = new Player();
            const shell = new Shell();

            shell.screen.attach(player);
            player.position = 42;

            ht_return([
              ht_testResult(shell.seen, ['none @ 0', 'none @ 42'], 'seen'),
            ]);
          }
        `),
    ]);
  });
});

function getModelTestFile(): HsTestFile {
  return new HsTestFile('source/Models.ts',
    `
    export function observable(fields?: string[]) {
      return function (target: any, key?: string): void {
      }
    }
    export function observableField(target: any, key: string): void {
    }

    type Handler = (key: string) => void;

    export class Model {
      _hid!: string;
      _state: Record<string, any> = {};
      handlers: Record<string, Record<string, Handler>> = {};
      observed: Record<string, Model> = {};
      filters: Record<string, string[]> = {};

      addObserver(key: string, owner: Model, handler: Handler) {
        if (!this.handlers[key]) {
          this.handlers[key] = {};
        }
        this.handlers[key][owner._hid] = handler;
      }

      removeObservers(owner: Model) {
        for (const key in this.handlers) {
          delete this.handlers[key][owner._hid];
        }
      }

      setField(key: string, value: any) {
        this._state[key] = value;
        const handlers = this.handlers[key];
        if (handlers) {
          for (const handlerKey in handlers) {
            handlers[handlerKey](key);
          }
        }
      }

      getField(key: string) {
        if (this._state.hasOwnProperty(key)) {
          return this._state[key];
        }
        return (this as Record<string, any>)[key];
      }

      registerObservableField(field: string, fields: string[]) {
        this.filters[field] = fields;
      }

      updateObservable(name: string, value?: Model) {
        const previous = this.observed[name];
        if (previous) {
          previous.removeObservers(this);
        }
        if (value) {
          for (const field of this.filters[name]) {
            value.addObserver(field, this, (changed: string) => {
              this.onObservableFieldUpdated(name, changed);
            });
          }
          this.observed[name] = value;
        } else {
          delete this.observed[name];
        }
        return value;
      }

      setObservableStateField(key: string, value: any) {
        this.updateObservable(key, value);
        this.setField(key, value);
      }

      onObservableFieldUpdated(name: string, field: string) {
      }
    }

    export class Player extends Model {
      @observableField position = 0;
      @observableField title = 'none';
      @observableField volume = 1;
    }

    export class Screen extends Model {
      @observable(['position', 'title']) player?: Player;
      @observableField nowPlaying = '';
      updates: string[] = [];

      get registered(): string[] {
        return this.filters['player'];
      }

      attach(player: Player) {
        this.player = player;
        this.refresh();
      }

      override onObservableFieldUpdated(name: string, field: string) {
        this.updates.push(name + '.' + field);
        this.refresh();
      }

      private refresh() {
        const player = this.player;
        if (player) {
          this.nowPlaying = 'none @ ' + player.position.toString();
        }
      }
    }

    export class Shell extends Model {
      @observable(['nowPlaying']) screen: Screen = new Screen();
      seen: string[] = [];

      override onObservableFieldUpdated(name: string, field: string) {
        this.seen.push(this.screen.nowPlaying);
      }
    }
    `);
}
