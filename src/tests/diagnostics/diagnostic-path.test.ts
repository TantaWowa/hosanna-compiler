import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { sanitizeDisplayPath } from '../../diagnostic-path.js';
import { normalizeConfig } from '../../config-utils.js';

describe('diagnostic output', () => {
  it('supports project-relative and absolute paths, including files outside the project', () => {
    const cwd = resolve('project');
    const filePath = resolve(cwd, 'src/main.ts');
    expect(sanitizeDisplayPath(filePath, cwd)).toBe('src/main.ts');
    expect(sanitizeDisplayPath(filePath, cwd, true)).toBe(filePath);
    expect(sanitizeDisplayPath(resolve(cwd, '../shared/main.ts'), cwd)).toBe('../shared/main.ts');
    expect(sanitizeDisplayPath('main.ts', cwd, false, resolve(cwd, 'src'))).toBe('src/main.ts');
    expect(sanitizeDisplayPath('__project', cwd)).toBe('__project');
  });

  it('allows compiler debug and trace output', () => {
    expect(normalizeConfig({ logLevel: 'debug' }).logLevel).toBe(4);
    expect(normalizeConfig({ logLevel: 'trace' }).logLevel).toBe(5);
  });
});
