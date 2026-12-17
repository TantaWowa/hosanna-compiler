import { describe, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Test string creation with problematic patterns to understand if the issue
 * is with string literal/template literal creation vs regex object creation
 */
describe('String creation with quote patterns (JS vs BrightScript)', async () => {

  describe('String literals containing [^"] patterns', () => {

    it('String literal with [^"] pattern - basic creation', async () => {
      // JS: const s = 'URI="([^"]+)"';
      // Test if we can even create this string
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'URI="([^"]+)"';
            // Just verify the string exists and has content
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('String literal with [^"] pattern - check content via indexOf', async () => {
      // JS: const s = 'URI="([^"]+)"';
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'URI="([^"]+)"';
            // Use JavaScript-compatible string methods
            const hasURI = pattern.indexOf('URI') >= 0;
            const hasBracket = pattern.indexOf('[') >= 0;
            const hasCaret = pattern.indexOf('^') >= 0;
            ht_return([
              ht_testResult(hasURI, true),
              ht_testResult(hasBracket, true),
              ht_testResult(hasCaret, true)
            ]);
          }
        `)
      ]);
    });

    it('String literal with [^\\"] pattern (backslash escaped)', async () => {
      // JS: const s = 'URI="([^\\"]+)"';
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'URI="([^\\\\"]+)"';
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('String literal with [^\\x22] pattern (hex escape)', async () => {
      // JS: const s = 'URI="([^\\x22]+)"';
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'URI="([^\\\\x22]+)"';
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('String literal with multiple quotes: [^\\s"\'<>] - test if this parses', async () => {
      // JS: const s = 'https?:\\/\\/[^\\s"'<>]+';
      // This pattern caused a Babel parse error - let's see if it still does
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'https?:\\\\/\\\\/[^\\\\s"\\'<>]+';
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('Template literals containing [^"] patterns', () => {

    it('Template literal with [^"] pattern', async () => {
      // JS: const s = \`URI="([^"]+)"\`;
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = \`URI="([^"]+)"\`;
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('Template literal with interpolation and [^"] pattern', async () => {
      // JS: const base = 'URI="([^'; const end = '+)"'; const s = \`\${base}"]\${end}\`;
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const base = 'URI="([^';
            const endBit = '+)"';
            const pattern = \`\${base}"]\${endBit}\`;
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('Template literal with pattern.source interpolation containing [^"]', async () => {
      // JS: const p = /jpg/; const s = \`https?:\\\\/\\\\/[^\\\\s"'<>]+?\${p.source}\`;
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const p = /jpg/;
            const pattern = \`https?:\\\\/\\\\/[^\\\\s"'<>]+?\${p.source}\`;
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('Extracting string patterns from regex objects', () => {

    it('Extract .source from regex literal with [^"] pattern', async () => {
      // JS: /URI="([^"]+)"/.source => 'URI="([^"]+)"'
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = /URI="([^"]+)"/;
            const source = regex.source;
            ht_return([
              ht_testResult(source !== null, true),
              ht_testResult(source !== undefined, true),
              ht_testResult(source.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('Extract .source from RegExp constructor with [^"] string', async () => {
      // JS: new RegExp('URI="([^"]+)"').source => 'URI="([^"]+)"'
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const regex = new RegExp('URI="([^"]+)"');
            const source = regex.source;
            ht_return([
              ht_testResult(source !== null, true),
              ht_testResult(source !== undefined, true),
              ht_testResult(source.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('Compare string literal vs regex.source for [^"] pattern', async () => {
      // Verify that creating a string directly vs extracting from regex both work
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const stringLiteral = 'URI="([^"]+)"';
            const regex = /URI="([^"]+)"/;
            const regexSource = regex.source;

            // Both should be strings
            ht_return([
              ht_testResult(stringLiteral.length > 0, true),
              ht_testResult(regexSource.length > 0, true)
            ]);
          }
        `)
      ]);
    });
  });

  describe('String operations on patterns with [^"]', () => {

    it('String concatenation with [^"] pattern', async () => {
      // JS: const s = 'URI="([^' + '"]+)"';
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const part1 = 'URI="([^';
            const part2 = '"]+)"';
            const pattern = part1 + part2;
            ht_return([
              ht_testResult(pattern !== null, true),
              ht_testResult(pattern.length > 0, true)
            ]);
          }
        `)
      ]);
    });

    it('String replace operations on [^"] pattern', async () => {
      // Test if we can manipulate strings containing [^"]
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `
          // hs:no-module
          function _main() {
            const pattern = 'URI="([^"]+)"';
            const replaced = pattern.replace('URI', 'URL');
            ht_return([
              ht_testResult(replaced !== null, true),
              ht_testResult(replaced.indexOf('URL') >= 0, true)
            ]);
          }
        `)
      ]);
    });
  });
});
