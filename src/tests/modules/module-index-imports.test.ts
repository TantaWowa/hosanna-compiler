import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

describe('module index imports', () => {
  it('imports functions and consts from a relative directory index barrel', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/math/sum.ts', `
        export function sum(a: number, b: number) {
          return a + b;
        }
      `),
      new HsTestFile('source/math/constants.ts', `
        export const OFFSET = 7;
      `),
      new HsTestFile('source/math/index.ts', `
        export * from './sum';
        export * from './constants';
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { OFFSET, sum } from './math';

        function _main() {
          ht_return([
            ht_testResult(sum(2, 3), 5),
            ht_testResult(OFFSET, 7)
          ]);
        }
      `)
    ]);
  });

  it('imports from an explicit index file path', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/tools/values.ts', `
        export const TOOL_NAME = 'hammer';
      `),
      new HsTestFile('source/tools/index.ts', `
        export * from './values';
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { TOOL_NAME } from './tools/index';

        function _main() {
          ht_return([
            ht_testResult(TOOL_NAME, 'hammer')
          ]);
        }
      `)
    ]);
  });

  it('resolves re-export chains through nested index barrels', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/lib/math/value.ts', `
        export const MAGIC_NUMBER = 42;
      `),
      new HsTestFile('source/lib/math/index.ts', `
        export * from './value';
      `),
      new HsTestFile('source/lib/index.ts', `
        export * from './math';
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { MAGIC_NUMBER } from './lib';

        function _main() {
          ht_return([
            ht_testResult(MAGIC_NUMBER, 42)
          ]);
        }
      `)
    ]);
  });

  it('imports from a tsconfig path alias that resolves to a directory index barrel', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/hosanna-ui/games/tile-map/TileMap.ts', `
        export const TILE_SIZE = 16;
        export function makeTileLabel(name: string) {
          return name + ':' + TILE_SIZE;
        }
      `),
      new HsTestFile('source/hosanna-ui/games/tile-map/index.ts', `
        export * from './TileMap';
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { TILE_SIZE, makeTileLabel } from '@hs-src/hosanna-ui/games/tile-map';

        function _main() {
          ht_return([
            ht_testResult(TILE_SIZE, 16),
            ht_testResult(makeTileLabel('grass'), 'grass:16')
          ]);
        }
      `)
    ], undefined, true, undefined, false, {
      tsCompilerOptions: {
        baseUrl: '.',
        paths: {
          '@hs-src/*': ['./source/*']
        }
      }
    });
  });

  it('constructs a class imported through an exact tsconfig path alias', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/platform/AppInitializer.ts', `
        export class PlatformAppInitializer {
          getName() {
            return 'roku';
          }
        }
      `),
      new HsTestFile('source/common/App.ts', `
        import { PlatformAppInitializer } from '@hs-platform/PlatformAppInitializer';

        export function createPlatformName() {
          const initializer = new PlatformAppInitializer();
          return initializer.getName();
        }
      `),
      new HsTestFile('source/main.ts', `
        // hs:no-module
        import { createPlatformName } from './common/App';

        function _main() {
          ht_return([
            ht_testResult(createPlatformName(), 'roku')
          ]);
        }
      `)
    ], undefined, true, undefined, false, {
      tsCompilerOptions: {
        baseUrl: '.',
        paths: {
          '@hs-platform/PlatformAppInitializer': ['./source/platform/AppInitializer.ts']
        }
      }
    });
  });
});
