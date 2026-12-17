import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../build-flags.js';
import { getTranspilerBuildIdentity } from '../build-cache.js';

const nodeRequire = createRequire(__filename);
const packageJson = nodeRequire('../../package.json');

describe('sanity: installed compiler metadata', () => {
  it('uses the package version for CLI metadata and project compatibility checks', () => {
    expect(VERSION).toBe(packageJson.version);
    expect(getTranspilerBuildIdentity().version).toBe(packageJson.version);
  });
});
