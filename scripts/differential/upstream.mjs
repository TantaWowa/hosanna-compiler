import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { make } from './cases.mjs';
import { digest } from './compare.cjs';

const suites = JSON.parse(readFileSync(new URL('upstream.json', import.meta.url), 'utf8'));

function* values(source, offsets) {
  for (const offset of offsets) {
    const statement = source.statements.find(node => node.getStart() === offset);
    assert(statement && ts.isExpressionStatement(statement));
    const call = statement.expression;
    assert(ts.isCallExpression(call) && call.expression.getText() === 'assert.sameValue');
    const [arg, expected] = call.arguments;
    const result = ts.isStringLiteral(expected) ? expected.text : JSON.parse(expected.getText());
    assert(['number', 'boolean', 'string'].includes(typeof result));
    yield make('test262', ['value', offset, digest(arg.getText()).slice(0, 12)],
      `export function probe() { return ${arg.getText()}; }`, {}, { member: 'probe()', resultIfAccepted: result });
  }
}

export function* upstreamCases(root) {
  assert(root, 'Pass --upstream DIR with the four pinned source trees');
  for (const [suite, { directory, fixtures }] of Object.entries(suites)) {
    for (const [mode, file, hash, arg, resultIfAccepted] of fixtures) {
      const path = join(root, suite, directory, file);
      const bytes = readFileSync(path);
      assert.equal(digest(bytes), hash, `Wrong fixture version at ${path}`);
      const text = bytes.toString('utf8');
      const source = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true);
      const parts = [mode, hash.slice(0, 12)];
      if (mode === 'parse') {
        assert(source.parseDiagnostics.length, `Expected malformed TypeScript in ${file}`);
        yield make(suite, parts, text, {}, { expectedExit: 1, parseOnly: true });
      } else if (mode === 'value') {
        yield* values(source, arg);
      } else if (mode === 'field') {
        yield make(suite, parts, `${text}\nexport function probe() { return ${arg}; }`, {}, { member: 'probe()', resultIfAccepted });
      } else {
        assert(mode === 'private' || mode === 'types');
        if (mode === 'types') {
          assert(source.statements.every(node => ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)));
        }
        yield make(suite, parts, text, {}, { declarations: true });
      }
    }
  }
}
