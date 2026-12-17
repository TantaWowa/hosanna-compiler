import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

function getBrsFile(files: HsTestFile[], path: string): string {
  return files.find((file) => file.path === path)?.contents ?? '';
}

describe('aliased object parameter destructuring', () => {
  it('binds aliased exported function parameter to its source key without mutating input', async () => {
    const labelTs = ({ title: name }: { title: string }) => name;
    const tsInput = { title: 'One', name: 'Two' };
    const expectedFromTs = labelTs(tsInput);

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/label.ts',
        `export function label({ title: name }: { title: string }) {
  return name;
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { label } from './label';

function _main() {
  const input = { title: 'One', name: 'Two' };
  const result = label(input);

  ht_return([
    ht_testResult(result, '${expectedFromTs}'),
    ht_testResult(input.title, 'One'),
    ht_testResult(input.name, 'Two')
  ]);
}
`
      ),
    ]);

    const labelBrs = getBrsFile(suite.files, 'source/label.brs');
    expect(labelBrs).toMatch(/name = hs_tmp_\d+\.title/);
    expect(labelBrs).not.toMatch(/title = hs_tmp_\d+\.name/);
  });

  it('handles an ordinary unaliased parameter and two different aliases in the same parameter', async () => {
    const plainTs = ({ title }: { title: string }) => title;
    const pairTs = ({ title: heading, name: author }: { title: string; name: string }) => `${heading}:${author}`;
    const sample = { title: 'One', name: 'Two' };

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/helpers.ts',
        `export const title = 'Outer';

export function plain({ title }: { title: string }) {
  return title;
}

export function pair({ title: heading, name: author }: { title: string; name: string }) {
  return heading + ':' + author;
}

export function aliasedDefault({ title: name = 'Fallback' }: { title?: string }) {
  return name;
}

export class Formatter {
  label({ title: name }: { title: string }) {
    return name;
  }
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { plain, pair, aliasedDefault, Formatter } from './helpers';

function _main() {
  const input = { title: 'One', name: 'Two' };
  const formatter = new Formatter();

  ht_return([
    ht_testResult(plain(input), '${plainTs(sample)}'),
    ht_testResult(pair(input), '${pairTs(sample)}'),
    ht_testResult(aliasedDefault(input), 'One'),
    ht_testResult(aliasedDefault({}), 'Fallback'),
    ht_testResult(formatter.label(input), 'One'),
    ht_testResult(input.title, 'One'),
    ht_testResult(input.name, 'Two')
  ]);
}
`
      ),
    ]);

    const helpersBrs = getBrsFile(suite.files, 'source/helpers.brs');
    expect(helpersBrs).toMatch(/title = hs_tmp_\d+\.title/);
    expect(helpersBrs).toMatch(/heading = hs_tmp_\d+\.title/);
    expect(helpersBrs).toMatch(/author = hs_tmp_\d+\.name/);
    expect(helpersBrs).toMatch(/name = hs_coalesce\(hs_tmp_\d+\.title,\s*"Fallback"\)/);
  });

  it('binds aliased object parameters in arrow functions to their source keys', async () => {
    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
function _main() {
  const title = 'Outer';
  const input = { title: 'One', name: 'Two' };
  const arrowLabel = ({ title: name }: { title: string }) => name + ':' + title;
  const arrowPair = ({ title: heading, name: author }: { title: string; name: string }) => heading + ':' + author;

  ht_return([
    ht_testResult(arrowLabel(input), 'One:Outer'),
    ht_testResult(arrowPair(input), 'One:Two'),
    ht_testResult(input.title, 'One'),
    ht_testResult(input.name, 'Two')
  ]);
}
`
      ),
    ]);

    const mainBrs = getBrsFile(suite.files, 'source/main.brs');
    expect(mainBrs).toContain('arguments[0].title');
    expect(mainBrs).toContain('arguments[0].name');
  });
});
