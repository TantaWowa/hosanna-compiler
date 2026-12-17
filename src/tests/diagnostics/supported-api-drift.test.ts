import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  SUPPORTED_ARRAY_INSTANCE_METHODS,
  SUPPORTED_ARRAY_STATIC_METHODS,
} from '@tantawowa/hosanna-supported-apis';

describe('supported API metadata drift', () => {
  it('keeps array method allowlists aligned with hs_bridge_core helpers', () => {
    const bridgeCore = readFileSync(join(process.cwd(), 'src/hs_bridge_core.brs'), 'utf8');
    const instanceHelpers = getHelperNames(bridgeCore, /function\s+hs_array_(\w+)\s*\(/g);
    const staticHelpers = getHelperNames(bridgeCore, /function\s+hs_staticArray_(\w+)\s*\(/g);
    const staticHelperSet = new Set(staticHelpers);
    const nativeInstanceMethods = new Set(['SortBy', 'pop', 'shift']);
    const supportedInstance = new Set(SUPPORTED_ARRAY_INSTANCE_METHODS as readonly string[]);
    const supportedStatic = new Set(SUPPORTED_ARRAY_STATIC_METHODS as readonly string[]);

    const instanceHelpersMissingFromMetadata = instanceHelpers.filter(
      method => !staticHelperSet.has(method) && !supportedInstance.has(method)
    );
    const metadataInstanceMissingImplementation = [...supportedInstance].filter(
      method => !instanceHelpers.includes(method) && !nativeInstanceMethods.has(method)
    );
    const staticHelpersMissingFromMetadata = staticHelpers.filter(method => !supportedStatic.has(method));
    const metadataStaticMissingImplementation = [...supportedStatic].filter(method => !staticHelpers.includes(method));

    expect(instanceHelpersMissingFromMetadata).toEqual([]);
    expect(metadataInstanceMissingImplementation).toEqual([]);
    expect(staticHelpersMissingFromMetadata).toEqual([]);
    expect(metadataStaticMissingImplementation).toEqual([]);
  });
});

function getHelperNames(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map(match => match[1]).sort();
}
