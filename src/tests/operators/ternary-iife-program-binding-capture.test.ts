import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * A ternary slow-path IIFE must capture function-local values, but never
 * program-scope bindings. Global functions and imported/module constants are
 * already emitted through their BrightScript global/module access paths;
 * passing their bare identifiers as IIFE arguments is invalid BrightScript.
 */
describe('ternary IIFE program-scope binding capture', () => {
  it('does not pass a no-module global fallback function into a class-method IIFE', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function hs_game_get_screen_width(): number { return 1920; }

interface IBrsNode {}
interface ISGROScreen extends IBrsNode {
  GetWidth(): number;
}

class ScreenWrapper {
  constructor(private readonly screen: ISGROScreen) {}

  GetWidth(): number {
    return this.screen.GetWidth ? this.screen.GetWidth() : hs_game_get_screen_width();
  }
}

class FakeScreen implements ISGROScreen {
  GetWidth(): number { return 1280; }
}

function _main() {
  const wrapper = new ScreenWrapper(new FakeScreen());
  ht_return([ht_testResult(wrapper.GetWidth(), 1280)]);
}
`),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toContain('return hs_game_get_screen_width()');
    const helperName = mainSource.match(/(hs_tmp_\d+) = function\(/)?.[1];
    expect(helperName).toBeTruthy();
    expect(mainSource).toContain(`return ${helperName}(true, m)`);
    expect(mainSource).not.toContain('hs_truthy(m.screen.GetWidth)');
    expect(mainSource).not.toMatch(/end function\)\s*\(/);
    expect(mainSource).not.toMatch(/function\([^)]*hs_game_get_screen_width/);
    expect(mainSource).not.toMatch(/end function\)\([^)]*hs_game_get_screen_width/);
    expect(mainSource).not.toMatch(new RegExp(`${helperName} = function\\([^)]*(?:__hsScope|arguments)`));
    expect(mainSource).not.toMatch(new RegExp(`return ${helperName}\\([^)]*(?:__hsScope|arguments)`));
  });

  it('keeps the runtime guard for optional native methods', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
interface IBrsNode {}
interface IOptionalScreen extends IBrsNode {
  GetWidth?(): number;
}

class OptionalScreenWrapper {
  constructor(private readonly screen: IOptionalScreen) {}

  GetWidth(): number {
    return this.screen.GetWidth ? this.screen.GetWidth() : 1920;
  }
}

function _main() {
  const wrapper = new OptionalScreenWrapper({});
  ht_return([ht_testResult(wrapper.GetWidth(), 1920)]);
}
`),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toContain('hs_truthy(m.screen.GetWidth)');
  });

  it('keeps the runtime guard for optional native receivers', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
interface IBrsNode {}
interface ISGROScreen extends IBrsNode {
  GetWidth(): number;
}

class OptionalReceiverWrapper {
  constructor(private readonly screen?: ISGROScreen) {}

  GetWidth(): number {
    return this.screen?.GetWidth ? this.screen.GetWidth() : 1920;
  }
}

function _main() {
  const wrapper = new OptionalReceiverWrapper(undefined);
  ht_return([ht_testResult(wrapper.GetWidth(), 1920)]);
}
`),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    expect(mainSource).toMatch(/hs_truthy\([^)]*GetWidth/);
    expect(mainSource).not.toMatch(/hs_tmp_\d+\(true, m/);
  });

  it('does not pass an imported module constant into a ternary IIFE', async () => {
    const result = await transpileAndRunBrs([
      new HsTestFile('source/defaults.ts', `
export const DEFAULT_WIDTH = 1920;
`),
      new HsTestFile('source/main.ts', `// hs:no-module
import { DEFAULT_WIDTH } from './defaults';

function chooseWidth(width: number | undefined): number {
  return width && width > 0 ? width : DEFAULT_WIDTH;
}

function _main() {
  ht_return([
    ht_testResult(chooseWidth(1280), 1280),
    ht_testResult(chooseWidth(undefined), 1920),
  ]);
}
`),
    ], undefined, false);

    const mainSource = result.files.find(file => file.path.endsWith('main.brs'))?.contents ?? '';
    // The module const may be emitted through its accessor or compile-time
    // inlined; either is valid. The bare capture argument is never valid.
    expect(mainSource).toMatch(/return (?:__hs_m_defaults_\d+\(\)\.DEFAULT_WIDTH|1920)/);
    expect(mainSource).not.toMatch(/function\([^)]*DEFAULT_WIDTH/);
    expect(mainSource).not.toMatch(/end function\)\([^)]*DEFAULT_WIDTH/);
  });
});
