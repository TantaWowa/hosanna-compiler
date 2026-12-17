import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('closure property names and lexical captures', () => {
  it.each(['item.verse', 'item?.verse'])('does not capture a skipped branch local for %s', async (propertyRead) => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/Reader.ts', `
        interface Row { verse: number; }
        export class Reader {
          restoreVerse?: number;
          selectedVerse = 2;

          readerSettled(rows: Row[]): number {
            if (this.restoreVerse !== undefined) {
              const verse = this.restoreVerse;
              this.restoreVerse = undefined;
              return rows.findIndex((item) => item.verse === verse);
            }
            return rows.findIndex((item) => ${propertyRead} === this.selectedVerse);
          }
        }
      `),
      new HsTestFile('source/main.ts', `// hs:no-module
        import { Reader } from './Reader';
        function _main() {
          const reader = new Reader();
          const rows = [{ verse: 1 }, { verse: 2 }];
          const first = reader.readerSettled(rows);
          reader.restoreVerse = 1;
          const restored = reader.readerSettled(rows);
          const subsequent = reader.readerSettled(rows);
          ht_return([
            ht_testResult(first, 1, 'skipped restore branch'),
            ht_testResult(restored, 0, 'taken restore branch captures its local'),
            ht_testResult(subsequent, 1, 'entry after restore')
          ]);
        }
      `),
    ]);
    // brs-engine tolerates an uninitialized capture that physical Roku rejects.
    // Only the restoration callback is allowed to read the block-local verse.
    const emitted = result.files.map(file => file.contents).join('\n');
    expect(emitted.match(/(?:\bverse:\s*verse\b|"verse",\s*verse\b)/g)).toHaveLength(1);
  });

  it('does not capture a skipped branch local for a later object property key', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function value(restore: boolean): number {
          if (restore) {
            const verse = 1;
            return verse;
          }
          const makeValue = () => ({ verse: 2 });
          return makeValue().verse;
        }
        function _main() {
          ht_return([
            ht_testResult(value(false), 2, 'literal object key is not a capture'),
            ht_testResult(value(true), 1, 'branch remains independent')
          ]);
        }
      `),
    ]);
  });

  it.each(['item[key]', 'item?.[key]'])('preserves real captures in %s', async (propertyRead) => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function findSelected(rows: { verse: number }[], selected: number): number {
          const key = 'verse';
          return rows.findIndex((item) => ${propertyRead} === selected);
        }
        function _main() {
          const rows = [{ verse: 1 }, { verse: 2 }];
          ht_return([
            ht_testResult(findSelected(rows, 2), 1, 'computed key and selected value are captured'),
            ht_testResult(findSelected(rows, 1), 0, 'new invocation has independent captures')
          ]);
        }
      `),
    ]);
  });

  it('preserves a real capture used as an object shorthand value', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
        function makeSelection(verse: number) {
          return () => ({ verse });
        }
        function _main() {
          const first = makeSelection(1);
          const second = makeSelection(2);
          ht_return([
            ht_testResult(first().verse, 1, 'first shorthand capture'),
            ht_testResult(second().verse, 2, 'second shorthand capture'),
            ht_testResult(first().verse, 1, 'retained first shorthand capture')
          ]);
        }
      `),
    ]);
  });
});
