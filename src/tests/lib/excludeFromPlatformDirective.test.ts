import { describe, it, expect } from 'vitest';
import { hasExcludeFromPlatformRokuDirective } from '../../lib/excludeFromPlatformDirective.js';

describe('hasExcludeFromPlatformRokuDirective', () => {
  describe('file-level (directive in comment-only prefix)', () => {
    it('returns true when directive is first line', () => {
      const content = `// hs:exclude-from-platform roku
function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });

    it('returns true when directive is after other comments', () => {
      const content = `// hs:no-module
// some lint thing
// hs:exclude-from-platform roku
function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });

    it('returns true when directive is inside multi-line comment block', () => {
      const content = `/*
 * hs:exclude-from-platform roku
 * more comments
 */
function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });

    it('returns true when directive is after multi-line comment', () => {
      const content = `/* header comment */
// hs:exclude-from-platform roku
function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });

    it('returns true with mixed comment styles before code', () => {
      const content = `// hs:no-module
/* config
   block */
// hs:exclude-from-platform roku
function _main() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });
  });

  describe('line-level (directive after code - NOT file-level)', () => {
    it('returns false when directive is inside function body', () => {
      const content = `// hs:no-module
function _main() {
  let v = 0;
  // hs:exclude-from-platform roku
  v = 1;
  ht_return([ht_testResult(v, 0)]);
}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });

    it('returns false when directive is after first code line', () => {
      const content = `const x = 1;
// hs:exclude-from-platform roku
const y = 2;
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });

    it('returns false when directive is after function declaration', () => {
      const content = `function foo() {}
// hs:exclude-from-platform roku
export const bar = 1;
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });

    it('returns false when code and directive on same line (code first)', () => {
      const content = `const x = 1; // hs:exclude-from-platform roku
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('returns false when directive is not present', () => {
      const content = `// hs:no-module
function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });

    it('returns false for empty content', () => {
      expect(hasExcludeFromPlatformRokuDirective('')).toBe(false);
    });

    it('returns true when directive is only content', () => {
      const content = `// hs:exclude-from-platform roku
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });

    it('handles block comment with code on same line', () => {
      const content = `/* comment */ function foo() {}
`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(false);
    });

    it('handles Windows line endings', () => {
      const content = `// hs:exclude-from-platform roku\r\nfunction foo() {}\r\n`;
      expect(hasExcludeFromPlatformRokuDirective(content)).toBe(true);
    });
  });
});
