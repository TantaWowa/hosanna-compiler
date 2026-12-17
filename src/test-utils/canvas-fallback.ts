/**
 * Installs a lightweight canvas stub into Node's require cache so that
 * `brs-engine`’s Node bundle (which does `require("canvas")` at import time) can load
 * even when the native `canvas` package fails to compile.
 *
 * This is safe for the transpiler test suite because we never exercise
 * Roku 2D drawing APIs — only BrightScript control flow, closures, etc.
 *
 * The hook is idempotent: if the real `canvas` binary loads fine the
 * fallback is never activated.
 */

import { canvasMock } from './canvas-mock';

let installed = false;

export function installCanvasFallback(): void {
  if (installed) return;
  installed = true;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('canvas');
  } catch {
    // Native binary unavailable — inject mock into require cache
    // so every subsequent `require("canvas")` gets the stub.
    try {
      const resolvedPath = require.resolve('canvas');
      require.cache[resolvedPath] = {
        id: resolvedPath,
        filename: resolvedPath,
        loaded: true,
        exports: canvasMock,
        children: [],
        paths: [],
      } as any;

      console.warn(
        '[hs-test] Native canvas module unavailable — using stub. ' +
        '2D drawing APIs will be no-ops during tests.'
      );
    } catch (fallbackError) {
      console.error(
        '[hs-test] Failed to install canvas fallback:',
        (fallbackError as Error).message
      );
    }
  }
}
