import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('plain record equality', () => {
  it('sanity: replaces observable state when a record retains its id but changes its payload', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        class StateOwner {
          private state: Record<string, unknown> = {};
          writes = 0;
          setField(key: string, value: unknown): void {
            if (this.state[key] === value) return;
            this.state[key] = value;
            this.writes++;
          }
          title(): string {
            return (this.state['item'] as { title: string }).title;
          }
        }
        function _main() {
          const owner = new StateOwner();
          owner.setField('item', { id: 'client1', title: 'Before' });
          owner.setField('item', { id: 'client1', title: 'After' });
          owner.setField('item', { id: 'client1', title: 'After' });
          ht_return([
            ht_testResult(owner.title(), 'After'),
            ht_testResult(owner.writes, 2),
          ]);
        }
      `),
    ]);
  });

  it('sanity: compares all plain record fields even when their ids match', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          const original: unknown = { id: 'client1', title: 'Before', detail: { enabled: true }, tags: ['one'] };
          const identical: unknown = { id: 'client1', title: 'Before', detail: { enabled: true }, tags: ['one'] };
          const renamed: unknown = { id: 'client1', title: 'After', detail: { enabled: true }, tags: ['one'] };
          const changedDetail: unknown = { id: 'client1', title: 'Before', detail: { enabled: false }, tags: ['one'] };
          const changedTags: unknown = { id: 'client1', title: 'Before', detail: { enabled: true }, tags: ['two'] };
          const fewerFields: unknown = { id: 'client1', title: 'Before' };
          ht_return([
            ht_testResult(original === original, true),
            ht_testResult(original === identical, true),
            ht_testResult(original === renamed, false),
            ht_testResult(original !== changedDetail, true),
            ht_testResult(original !== changedTags, true),
            ht_testResult(original === fewerFields, false),
          ]);
        }
      `),
    ]);
  });

  it('sanity: preserves class identity and explicit framework identity for unknown values', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        class Item {
          id = 'client1';
          title = 'Before';
        }
        function _main() {
          const first: unknown = new Item();
          const same: unknown = first;
          const second: unknown = new Item();
          const identified: unknown = { _hid: 'instance1', id: 'client1', title: 'Before' };
          const sameIdentity: unknown = { _hid: 'instance1', id: 'client2', title: 'After' };
          ht_return([
            ht_testResult(first === same, true),
            ht_testResult(first === second, false),
            ht_testResult(identified === sameIdentity, true),
          ]);
        }
      `),
    ]);
  });
});
