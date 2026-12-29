import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

async function emit(source: string, strictNullChecks: boolean) {
  const suite = await transpileAndRunBrs(
    [new HsTestFile('source/main.ts', '// hs:no-module\n' + source)],
    undefined, false, undefined, false, { tsCompilerOptions: { strictNullChecks } }
  );
  return suite.files.find(file => file.path === 'source/main.brs')!.contents;
}

describe('ordinary number and string conversion', () => {
  for (const strict of [true, false]) {
    it(`specializes literals and guards local keys, strictNullChecks=${strict}`, async () => {
      const code = await emit(`
        function sample(cells: Record<string, number>) {
          const count = -3;
          const label = ' x ';
          const a = String(count);
          const b = label.toString();
          const c = String(1.25);
          const d = String(' y ');
          const e = \`\${label}:\${count}\`;
          for (const key in cells) delete cells[key];
          return [a, b, c, d, e];
        }
        function _main() {}
      `, strict);
      expect(code).toContain('a = hs_jsString(count)');
      expect(code).toContain('b = hs_toStringText(label)');
      expect(code).toContain('c = hs_numberToString(1.25)');
      expect(code).toContain('d = (" y ")');
      expect(code).toContain('e = hs_toStringText(label) + ":" + hs_toStringNumeric(count)');
      expect(code).toContain('hs_delete(cells, hs_toStringText(key))');
    });

    it(`guards runtime values and preserves non-ordinary calls, strictNullChecks=${strict}`, async () => {
      const code = await emit(`
        function sample(cells: Record<string, number>, n: number, s: string, x: unknown, opt?: number) {
          const a = n.toString();
          const b = String(s);
          const c = 'id_' + n;
          const d = cells[n];
          delete cells[n];
          const e = opt?.toString();
          const f = n.toString(16);
          const optional = String?.(n);
          const g = String(x);
          const h = String(x as number);
          const j = String([n, s]);
          let missing: string | undefined;
          const k = String(missing);
          return [a,b,c,d,e,f,g,h,j,k];
        }
        function _main() {}
      `, strict);
      expect(code).toContain('a = hs_toStringNumeric(n)');
      expect(code).toContain('b = hs_jsString(s)');
      expect(code).toContain('"id_" + hs_toStringNumeric(n)');
      expect(code).toContain('cells[hs_toStringNumeric(n)]');
      expect(code).toContain('hs_delete(cells, hs_toStringNumeric(n))');
      expect(code).toContain('hs_string_toString(opt)');
      expect(code).toContain('f = hs_toString(n');
      expect(code).toContain('optional = hs_jsString(n)');
      expect(code).toContain('g = hs_jsString(x)');
      expect(code).toContain('h = hs_jsString(x)');
      expect(code).toContain('j = hs_toString([');
      expect(code).toContain('k = hs_jsString(missing)');
    });
  }

  it('keeps dynamic type and exact text for mis-typed, missing, boxed and sentinel inputs', async () => {
    await transpileAndRunBrs([new HsTestFile('source/main.ts', `// hs:no-module
      function convertNumber(n: number) { return n.toString(); }
      function convertText(s: string) { return String(s); }
      function _main() {
        let same = true;
        hs_native_roku(\`
          circular = []
          circular.push(circular)
          values = [circular, [[1, 2], [3]], invalid, "", " 03 ", "ї", "NaN", true, false, 0, -1, -0.0, 1.25, 1.25#, 2147483647, 6000000000&, {}, [1,2]]
          for each item in values
            expected = hs_toString(item)
            numeric = convertNumber(item)
            textResult = convertText(item)
            if numeric <> expected or type(numeric) <> type(expected) then same = false
            if item = invalid then expected = "undefined"
            if textResult <> expected or type(textResult) <> type(expected) then same = false
          end for
          circular.clear()
        \`);
        ht_return([ht_testResult(same, true, 'runtime conversion')]);
      }
    `)]);
  });

  it('retains the generic call for native mutation, shadowed helpers, captures and unions', async () => {
    const code = await emit(`
      function shadow(n: number, HS_TOSTRINGNUMERIC: number) { return String(n); }
      function shadowText(s: string, HS_TOSTRINGTEXT: number) { return String(s); }
      function shadowNumber(hs_numberToString: number) { return String(123); }
      function inline() {
        const label = "text";
        hs_native_roku(\`label = invalid\`);
        return String(label);
      }
      function mixed(x: string | number) { return String(x); }
      function capture() {
        const local = 2;
        return () => String(local);
      }
      function _main() {}
    `, true);
    expect(code).toContain('return hs_toString(hs_coalesce(n, "undefined"))');
    expect(code).toContain('return hs_toString(hs_coalesce(label, "undefined"))');
    expect(code).toContain('return hs_toString(hs_coalesce(s, "undefined"))');
    expect(code).toContain('return hs_toString(123)');
    expect(code).toContain('return hs_jsString(x)');
    expect(code).not.toContain('hs_numberToString(');
  });

  it('retains evaluation order, optional behavior, string keys and one evaluation on side effects', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function recordIndex(log: number[]) { log.push(1); return 3; }
      function format(n: number, s: string) {
        const cells: Record<string, string> = { "03": "keep", "3": "drop" };
        const text = \`\${s}:\${n}\`;
        delete cells[n];
        return [text, cells["03"], cells["3"]];
      }
      function _main() {
        const log: number[] = [];
        const missing: { title?: string } = {};
        const first = String(recordIndex(log));
        const skip = false && String(recordIndex(log));
        ht_return([
          ht_testResult(format(3, " 03 "), [" 03 :3", "keep", undefined]),
          ht_testResult(first, "3"),
          ht_testResult(log.length, 1),
          ht_testResult(skip, false),
          ht_testResult(missing.title?.toString(), undefined),
          ht_testResult(String(missing.title), "undefined")
        ]);
      }
    `);
    await transpileAndRunBrs([file]);
    expect(file.hsFile.transpiledCode).toContain('hs_toStringText(s) + ":" + hs_toStringNumeric(n)');
  });

  it('preserves grouping when a string literal emits a BrightScript concatenation', async () => {
    const file = new HsTestFile('source/main.ts', `// hs:no-module
      function _main() {
        const label = String("  a\\nb  ").trim();
        const single = String(" ok ").trim();
        ht_return([ht_testResult(label.length, 3), ht_testResult(single, "ok")]);
      }
    `);
    await transpileAndRunBrs([file]);
  });

  it('uses the same conversion for computed entries, indexed updates and array keys', async () => {
    const code = await emit(`
      function typedKey(n: number, s: string, cells: Record<string, number>) {
        const one: Record<string, number> = { [n]: 1, [s]: 2 };
        const numbers = [1, 2, 3];
        for (const k in numbers) delete cells[k];
        const refs = [cells];
        refs[0][n]++;
        return one;
      }
      function _main() {}
    `, true);
    expect(code).toContain('[[hs_toStringNumeric(n), 1], [hs_toStringText(s), 2]]');
    expect(code).toContain('k = hs_numberToString(hs_tmp_');
    expect(code).toContain('[hs_toStringNumeric(n)] + 1');
    expect(code).not.toContain('hs_toString(');
  });
});
