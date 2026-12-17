import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { HsConfig } from '../../HsConfig.js';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndExpectBrsErrors, transpileAndRunBrs } from '../../test-utils/test-utils.js';

const ASYNC_ON: Partial<HsConfig> = { transpileOptions: { enableAsyncAwait: true } };

function getBrsFile(files: HsTestFile[], filePath: string): string {
  return files.find((file) => file.path === filePath)?.contents ?? '';
}

function getPromisesCode() {
  const promisesStubPath = path.resolve(__dirname, '../closures/promises-stub.ts');
  const promisesStubCode = fs.readFileSync(promisesStubPath, 'utf-8');
  return new HsTestFile('source/promises.ts', promisesStubCode);
}

describe('captured calls named after string methods', () => {
  it('invokes captured match and repeat locals and parameters via closure dispatch on Roku', async () => {
    const runTs = () => {
      function choose(get: () => number) {
        const match = get;
        const read = () => match();
        return read();
      }

      function runSample() {
        const repeat = () => 42;
        const invoke = () => repeat();
        return invoke();
      }

      function viaParams(match: () => number, repeat: () => number) {
        const invoke = () => match() + repeat();
        return invoke();
      }

      const viaArrowParams = (match: () => number, repeat: () => number) => {
        const invoke = () => match() * 10 + repeat();
        return invoke();
      };

      function viaDestructuredParam({ match, repeat }: { match: () => number; repeat: () => number }) {
        const invoke = () => match() + repeat();
        return invoke();
      }

      function viaOptional(match?: () => number, repeat?: () => number) {
        const invoke = () => (match?.() ?? 0) + (repeat?.() ?? 0);
        return invoke();
      }

      function viaLiveBinding() {
        let match = () => 1;
        let repeat = () => 2;
        const invoke = () => match() + repeat();
        match = () => 10;
        repeat = () => 20;
        return invoke();
      }

      function viaNestedDecl(get: () => number) {
        const match = get;
        const repeat = () => 5;
        function read() {
          return match() + repeat();
        }
        return read();
      }

      class Runner {
        choose(get: () => number) {
          const match = get;
          const read = () => match();
          return read();
        }
        runRepeat(repeat: () => number) {
          const invoke = () => repeat();
          return invoke();
        }
      }

      const runner = new Runner();
      return [
        choose(() => 4),
        runSample(),
        viaParams(() => 3, () => 9),
        viaArrowParams(() => 2, () => 7),
        viaDestructuredParam({ match: () => 6, repeat: () => 8 }),
        viaOptional(() => 11, undefined),
        viaOptional(undefined, () => 13),
        viaLiveBinding(),
        viaNestedDecl(() => 15),
        runner.choose(() => 19),
        runner.runRepeat(() => 23),
      ].join('|');
    };

    const expectedFromTs = runTs();
    expect(expectedFromTs).toBe('4|42|12|27|14|11|13|30|20|19|23');

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/captured.ts',
        `export function choose(get: () => number) {
  const match = get;
  const read = () => match();
  return read();
}

export function runSample() {
  const repeat = () => 42;
  const invoke = () => repeat();
  return invoke();
}

export function viaParams(match: () => number, repeat: () => number) {
  const invoke = () => match() + repeat();
  return invoke();
}

export const viaArrowParams = (match: () => number, repeat: () => number) => {
  const invoke = () => match() * 10 + repeat();
  return invoke();
};

export function viaDestructuredParam({ match, repeat }: { match: () => number; repeat: () => number }) {
  const invoke = () => match() + repeat();
  return invoke();
}

export function viaOptional(match?: () => number, repeat?: () => number) {
  const invoke = () => (match?.() ?? 0) + (repeat?.() ?? 0);
  return invoke();
}

export function viaLiveBinding() {
  let match = () => 1;
  let repeat = () => 2;
  const invoke = () => match() + repeat();
  match = () => 10;
  repeat = () => 20;
  return invoke();
}

export function viaNestedDecl(get: () => number) {
  const match = get;
  const repeat = () => 5;
  function read() {
    return match() + repeat();
  }
  return read();
}

export class Runner {
  choose(get: () => number) {
    const match = get;
    const read = () => match();
    return read();
  }
  runRepeat(repeat: () => number) {
    const invoke = () => repeat();
    return invoke();
  }
}

export function runAll(): string {
  const runner = new Runner();
  return [
    choose(() => 4),
    runSample(),
    viaParams(() => 3, () => 9),
    viaArrowParams(() => 2, () => 7),
    viaDestructuredParam({ match: () => 6, repeat: () => 8 }),
    viaOptional(() => 11, undefined),
    viaOptional(undefined, () => 13),
    viaLiveBinding(),
    viaNestedDecl(() => 15),
    runner.choose(() => 19),
    runner.runRepeat(() => 23),
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { choose, runSample, runAll } from './captured';

function _main() {
  ht_return([
    ht_testResult(choose(() => 4), 4, 'choose(() => 4) returns 4'),
    ht_testResult(runSample(), 42, 'runSample() returns 42'),
    ht_testResult(runAll(), '${expectedFromTs}', 'all captured match/repeat patterns agree with TS'),
  ]);
}
`
      ),
    ]);

    const capturedBrs = getBrsFile(suite.files, 'source/captured.brs');
    expect(capturedBrs).not.toContain('hs_string_match');
    expect(capturedBrs).not.toContain('hs_string_repeat');
    expect(capturedBrs).toContain('hs_closure_call(__hsScope.vars["match"], invalid, invalid)');
    expect(capturedBrs).toContain('hs_closure_call(__hsScope.vars["repeat"], invalid, invalid)');
  });

  it('preserves other zero-argument captured calls named after string operations including toString and valueOf', async () => {
    const runTs = () => {
      function capturedLocals() {
        const at = () => 'at';
        const charAt = () => 'charAt';
        const charCodeAt = () => 'charCodeAt';
        const codePointAt = () => 'codePointAt';
        const concat = () => 'concat';
        const endsWith = () => 'endsWith';
        const includes = () => 'includes';
        const indexOf = () => 'indexOf';
        const lastIndexOf = () => 'lastIndexOf';
        const localeCompare = () => 'localeCompare';
        const match = () => 'match';
        const matchAll = () => 'matchAll';
        const normalize = () => 'normalize';
        const padEnd = () => 'padEnd';
        const padStart = () => 'padStart';
        const repeat = () => 'repeat';
        const replace = () => 'replace';
        const replaceAll = () => 'replaceAll';
        const search = () => 'search';
        const slice = () => 'slice';
        const split = () => 'split';
        const startsWith = () => 'startsWith';
        const sub = () => 'sub';
        const substr = () => 'substr';
        const substring = () => 'substring';
        const toLocaleLowerCase = () => 'toLocaleLowerCase';
        const toLocaleString = () => 'toLocaleString';
        const toLocaleUpperCase = () => 'toLocaleUpperCase';
        const toLowerCase = () => 'toLowerCase';
        const toString = () => 'toString';
        const toUpperCase = () => 'toUpperCase';
        const trim = () => 'trim';
        const trimEnd = () => 'trimEnd';
        const trimStart = () => 'trimStart';
        const valueOf = () => 'valueOf';
        const fromCharCode = () => 'fromCharCode';

        const invoke = () => [
          at(), charAt(), charCodeAt(), codePointAt(), concat(), endsWith(),
          includes(), indexOf(), lastIndexOf(), localeCompare(), match(), matchAll(),
          normalize(), padEnd(), padStart(), repeat(), replace(), replaceAll(),
          search(), slice(), split(), startsWith(), sub(), substr(), substring(),
          toLocaleLowerCase(), toLocaleString(), toLocaleUpperCase(), toLowerCase(),
          toString(), toUpperCase(), trim(), trimEnd(), trimStart(), valueOf(),
          fromCharCode(),
        ].join(',');
        return invoke();
      }

      function capturedProtoParams(
        toString: () => string,
        valueOf: () => string,
        toLocaleString: () => string
      ) {
        const invoke = () => `${toString()}:${valueOf()}:${toLocaleString()}`;
        return invoke();
      }

      const arrowProtoParams = (
        toString: () => string,
        valueOf: () => string,
        trim: () => string
      ) => {
        const invoke = () => `${toString()}:${valueOf()}:${trim()}`;
        return invoke();
      };

      const arrowLocalToString = () => {
        const toString = () => 'inner-local';
        const valueOf = () => 'inner-value';
        const invoke = () => `${toString()}:${valueOf()}`;
        return invoke();
      };

      return [
        capturedLocals(),
        capturedProtoParams(() => 'p1', () => 'p2', () => 'p3'),
        arrowProtoParams(() => 'a1', () => 'a2', () => 'a3'),
        arrowLocalToString(),
      ].join('|');
    };

    const expectedFromTs = runTs();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/string_ops.ts',
        `export function capturedLocals(): string {
  const at = () => 'at';
  const charAt = () => 'charAt';
  const charCodeAt = () => 'charCodeAt';
  const codePointAt = () => 'codePointAt';
  const concat = () => 'concat';
  const endsWith = () => 'endsWith';
  const includes = () => 'includes';
  const indexOf = () => 'indexOf';
  const lastIndexOf = () => 'lastIndexOf';
  const localeCompare = () => 'localeCompare';
  const match = () => 'match';
  const matchAll = () => 'matchAll';
  const normalize = () => 'normalize';
  const padEnd = () => 'padEnd';
  const padStart = () => 'padStart';
  const repeat = () => 'repeat';
  const replace = () => 'replace';
  const replaceAll = () => 'replaceAll';
  const search = () => 'search';
  const slice = () => 'slice';
  const split = () => 'split';
  const startsWith = () => 'startsWith';
  const sub = () => 'sub';
  const substr = () => 'substr';
  const substring = () => 'substring';
  const toLocaleLowerCase = () => 'toLocaleLowerCase';
  const toLocaleString = () => 'toLocaleString';
  const toLocaleUpperCase = () => 'toLocaleUpperCase';
  const toLowerCase = () => 'toLowerCase';
  const toString = () => 'toString';
  const toUpperCase = () => 'toUpperCase';
  const trim = () => 'trim';
  const trimEnd = () => 'trimEnd';
  const trimStart = () => 'trimStart';
  const valueOf = () => 'valueOf';
  const fromCharCode = () => 'fromCharCode';

  const invoke = () => [
    at(), charAt(), charCodeAt(), codePointAt(), concat(), endsWith(),
    includes(), indexOf(), lastIndexOf(), localeCompare(), match(), matchAll(),
    normalize(), padEnd(), padStart(), repeat(), replace(), replaceAll(),
    search(), slice(), split(), startsWith(), sub(), substr(), substring(),
    toLocaleLowerCase(), toLocaleString(), toLocaleUpperCase(), toLowerCase(),
    toString(), toUpperCase(), trim(), trimEnd(), trimStart(), valueOf(),
    fromCharCode(),
  ].join(',');
  return invoke();
}

export function capturedProtoParams(
  toString: () => string,
  valueOf: () => string,
  toLocaleString: () => string
): string {
  const invoke = () => \`\${toString()}:\${valueOf()}:\${toLocaleString()}\`;
  return invoke();
}

export const arrowProtoParams = (
  toString: () => string,
  valueOf: () => string,
  trim: () => string
): string => {
  const invoke = () => \`\${toString()}:\${valueOf()}:\${trim()}\`;
  return invoke();
};

export const arrowLocalToString = (): string => {
  const toString = () => 'inner-local';
  const valueOf = () => 'inner-value';
  const invoke = () => \`\${toString()}:\${valueOf()}\`;
  return invoke();
};

export function runStringOps(): string {
  return [
    capturedLocals(),
    capturedProtoParams(() => 'p1', () => 'p2', () => 'p3'),
    arrowProtoParams(() => 'a1', () => 'a2', () => 'a3'),
    arrowLocalToString(),
  ].join('|');
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runStringOps } from './string_ops';

function _main() {
  ht_return([
    ht_testResult(runStringOps(), '${expectedFromTs}', 'all zero-arg string-operation-named captured calls agree with TS'),
  ]);
}
`
      ),
    ]);

    const opsBrs = getBrsFile(suite.files, 'source/string_ops.brs');
    expect(opsBrs).not.toContain('hs_string_');
    expect(opsBrs).not.toContain('[native code]');
    expect(opsBrs).toContain('hs_closure_call(__hsScope.vars["toString"], invalid, invalid)');
    expect(opsBrs).toContain('hs_closure_call(__hsScope.vars["valueOf"], invalid, invalid)');
    expect(opsBrs).toContain('hs_closure_call(__hsScope.vars["toLocaleString"], invalid, invalid)');
  });

  it('preserves real string method calls alongside captured match, repeat, and toString callbacks', async () => {
    const runTs = () => {
      const match = () => 'ab';
      const repeat = () => 'cd';
      const toString = () => 'ef';
      const trim = () => 'gh';

      const invoke = () => {
        const s = '  hello world  ';
        const matched = 'item-42'.match(/\d+/)?.[0] ?? '';
        return [
          match(),
          repeat(),
          toString(),
          trim(),
          match().repeat(2),
          repeat().toUpperCase(),
          s.trim(),
          s.trimStart(),
          s.trimEnd(),
          'AbC'.toLowerCase(),
          'AbC'.toUpperCase(),
          'xyz'.repeat(3),
          matched,
          'plain'.toString(),
          'plain'.valueOf(),
          'a,b,c'.split(',').join('+'),
        ].join('|');
      };

      return invoke();
    };

    const expectedFromTs = runTs();

    const suite = await transpileAndRunBrs([
      new HsTestFile(
        'source/mixed_strings.ts',
        `export function runMixedStrings(): string {
  const match = () => 'ab';
  const repeat = () => 'cd';
  const toString = () => 'ef';
  const trim = () => 'gh';

  const invoke = () => {
    const s = '  hello world  ';
    const matched = 'item-42'.match(/\\d+/)?.[0] ?? '';
    return [
      match(),
      repeat(),
      toString(),
      trim(),
      match().repeat(2),
      repeat().toUpperCase(),
      s.trim(),
      s.trimStart(),
      s.trimEnd(),
      'AbC'.toLowerCase(),
      'AbC'.toUpperCase(),
      'xyz'.repeat(3),
      matched,
      'plain'.toString(),
      'plain'.valueOf(),
      'a,b,c'.split(',').join('+'),
    ].join('|');
  };

  return invoke();
}
`
      ),
      new HsTestFile(
        'source/main.ts',
        `// hs:no-module
import { runMixedStrings } from './mixed_strings';

function _main() {
  ht_return([
    ht_testResult(runMixedStrings(), '${expectedFromTs}', 'captured callbacks and real string methods coexist'),
  ]);
}
`
      ),
    ]);

    const mixedBrs = getBrsFile(suite.files, 'source/mixed_strings.brs');
    expect(mixedBrs).toContain('hs_string_match(');
    expect(mixedBrs).toContain('hs_string_repeat(');
    expect(mixedBrs).toContain('hs_closure_call(__hsScope.vars["match"], invalid, invalid)');
    expect(mixedBrs).toContain('hs_closure_call(__hsScope.vars["repeat"], invalid, invalid)');
    expect(mixedBrs).toContain('hs_closure_call(__hsScope.vars["toString"], invalid, invalid)');
  });

  it('preserves captured match, repeat, and toString callbacks in opt-in async functions', async () => {
    const runTs = async () => {
      async function asyncChoose(get: () => number): Promise<string> {
        const match = get;
        const repeat = () => 42;
        const toString = () => 'async-ok';
        const read = () => `${match()}|${repeat()}|${toString()}`;
        const waited = await Promise.resolve(read());
        return waited;
      }

      async function asyncParams(
        match: () => number,
        repeat: () => number,
        toString: () => string
      ): Promise<string> {
        const read = () => `${match()}|${repeat()}|${toString()}`;
        const waited = await Promise.resolve(read());
        return waited;
      }

      const first = await asyncChoose(() => 4);
      const second = await asyncParams(() => 7, () => 9, () => 'param-ok');
      return `${first}::${second}`;
    };

    const expectedFromTs = await runTs();
    expect(expectedFromTs).toBe('4|42|async-ok::7|9|param-ok');

    const suite = await transpileAndRunBrs(
      [
        getPromisesCode(),
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
import { HsPromise } from './promises';

async function asyncChoose(get: () => number) {
  const match = get;
  const repeat = () => 42;
  const toString = () => 'async-ok';
  const read = () => \`\${match()}|\${repeat()}|\${toString()}\`;
  const waited = await HsPromise.resolve(read());
  return waited;
}

async function asyncParams(
  match: () => number,
  repeat: () => number,
  toString: () => string
) {
  const read = () => \`\${match()}|\${repeat()}|\${toString()}\`;
  const waited = await HsPromise.resolve(read());
  return waited;
}

function _main() {
  const out = { first: '', second: '' };
  asyncChoose(() => 4).then((v) => { out.first = v; });
  asyncParams(() => 7, () => 9, () => 'param-ok').then((v) => { out.second = v; });
  ht_asyncDrain();
  ht_return([
    ht_testResult(\`\${out.first}::\${out.second}\`, '${expectedFromTs}', 'opt-in async captured calls agree with TS'),
  ]);
}
`
        ),
      ],
      undefined,
      true,
      undefined,
      false,
      ASYNC_ON
    );

    const items = suite.result.returnValue as any[];
    expect(Array.isArray(items)).toBe(true);
    for (const item of items) {
      expect(item.v, item.d).toEqual(item.e);
    }
    const mainBrs = getBrsFile(suite.files, 'source/main.brs');
    expect(mainBrs).not.toContain('[native code]');
    expect(mainBrs).not.toContain('hs_string_match');
    expect(mainBrs).not.toContain('hs_string_repeat');
  });

  it('emits a source diagnostic for unsupported zero-argument string calls matching Object.prototype names', async () => {
    await transpileAndExpectBrsErrors(
      [
        new HsTestFile(
          'source/main.ts',
          `// hs:no-module
function _main() {
  const s: string = 'plain';
  const result = s.toLocaleString();
  ht_return([ht_testResult(result, 'plain')]);
}
`
        ),
      ],
      /StringInstanceMethodNotSupported.*toLocaleString/
    );
  });
});
