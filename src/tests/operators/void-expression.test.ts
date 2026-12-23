import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsDiagnosticCode } from '../../DiagnosticMessages';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

async function transpileMain(source: string) {
  const builder = new ProgramBuilder();
  await builder.runTestFiles(
    [
      ...getBridgeFiles(),
      new HsTestFile('source/main.ts', source),
    ],
    false
  );
  const mainFile = Object.values(builder.program.files).find((file) => file.srcPath?.endsWith('main.ts'));
  expect(mainFile).toBeDefined();
  return {
    brs: mainFile!.transpiledCode || '',
    diagnostics: builder.program.getDiagnostics(),
  };
}

describe('void expressions', () => {
  function expectNoVoidExpressionDiagnostics(diagnostics: Array<{ code?: string | number }>) {
    const codes = diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).not.toContain(HsDiagnosticCode.StatementVoidExpressionErased);
    expect(codes).not.toContain(HsDiagnosticCode.UnaryOperatorOnInvalidType);
  }

  it('erases statement-position void and emits the operand call', async () => {
    const { brs, diagnostics } = await transpileMain(`// hs:no-module
function mark(stateObj: any) {
  stateObj.value = true;
  return 123;
}

function _main() {
  const stateObj = { value: false };
  void mark(stateObj);
  ht_return([ht_testResult(stateObj.value, true)]);
}
`);

    expect(brs).toMatch(/mark\(\s*stateObj\s*\)/);
    expect(brs).not.toMatch(/\bvoid\s+mark/);
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      HsDiagnosticCode.StatementVoidExpressionErased
    );
    expect(diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      HsDiagnosticCode.UnaryOperatorOnInvalidType
    );
  });

  it('runs statement-position void calls for side effects', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
function mark(stateObj: any) {
  // hs:disable-next-line HS-1163
  stateObj.value = true;
  return 123;
}

function _main() {
  const stateObj = { value: false };
  void mark(stateObj);
  ht_return([ht_testResult(stateObj.value, true)]);
}
`),
    ]);
  });

  it('erases statement-position void on a side-effect-free identifier', async () => {
    const { brs } = await transpileMain(`// hs:no-module
function _main() {
  const event = { value: 1 };
  void event;
  ht_return([ht_testResult(event.value, 1)]);
}
`);

    expect(brs).toMatch(/event = /);
    expect(brs).toMatch(/event\.value/);
    expect(brs).not.toMatch(/^\s*event\s*$/m);
  });

  it('erases statement-position void on side-effect-free member access', async () => {
    const { brs } = await transpileMain(`
class VoidExpressionScreen {
  someField: any;

  run() {
    void this.someField;
  }
}
`);

    expect(brs).not.toMatch(/^\s*m\.someField\s*$/m);
  });

  it('erases statement-position void on side-effect-free literals', async () => {
    const { brs } = await transpileMain(`// hs:no-module
function _main() {
  void "literal";
  ht_return([ht_testResult(true, true)]);
}
`);

    expect(brs).not.toContain('"literal"');
  });

  it('lowers this.member.method calls like a normal expression statement', async () => {
    const { brs } = await transpileMain(`
class VoidExpressionScreen {
  videoPlayerState: any;
  typedVideoPlayerState: { openCastPicker(): void };

  run() {
    // hs:disable-next-line HS-1163
    void this.videoPlayerState.openCastPicker();
    void this.typedVideoPlayerState.openCastPicker();
  }
}
`);

    expect(brs).toContain('hs_dynamic_invoke(m.videoPlayerState, "openCastPicker"');
    expect(brs).toContain('m.typedVideoPlayerState.openCastPicker()');
    expect(brs).not.toMatch(/\bvoid\b/);
  });

  it('keeps value-position void on the existing unsupported unary path', async () => {
    const { diagnostics } = await transpileMain(`// hs:no-module
function _main() {
  const result = void "value";
  ht_return([ht_testResult(result, undefined)]);
}
`);

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      HsDiagnosticCode.UnaryOperatorOnInvalidType
    );
    expect(diagnostics.map((diagnostic) => diagnostic.code)).not.toContain(
      HsDiagnosticCode.StatementVoidExpressionErased
    );
  });

  it('does not treat void return type annotations as void expressions', async () => {
    const { brs, diagnostics } = await transpileMain(`// hs:no-module
function setValue(stateObj: any, value: number): void {
  stateObj.value = value;
  return;
}

function _main(): void {
  const stateObj = { value: 0 };
  setValue(stateObj, 7);
  ht_return([ht_testResult(stateObj.value, 7)]);
}
`);

    expect(brs).toMatch(/function setValue\(stateObj, value/);
    expect(brs).toMatch(/function _main\(\)/);
    expect(brs).not.toMatch(/\bvoid\b/);
    expectNoVoidExpressionDiagnostics(diagnostics);
  });

  it('does not treat callback void type annotations as void expressions', async () => {
    const { brs, diagnostics } = await transpileMain(`// hs:no-module
type VoidCallback = (value: number) => void;

function runCallback(callback: VoidCallback): void {
  callback(11);
}

function _main(): void {
  const stateObj = { value: 0 };
  const callback: VoidCallback = (value: number): void => {
    stateObj.value = value;
    return;
  };
  runCallback(callback);
  ht_return([ht_testResult(stateObj.value, 11)]);
}
`);

    expect(brs).toMatch(/runCallback\(callback\)/);
    expect(brs).not.toMatch(/\bvoid\b/);
    expectNoVoidExpressionDiagnostics(diagnostics);
  });

  it('does not treat Promise<void> annotations as void expressions', async () => {
    const { brs, diagnostics } = await transpileMain(`// hs:no-module
function _main(): void {
  const pending: Promise<void>[] = [];
  ht_return([ht_testResult(pending.length, 0)]);
}
`);

    expect(brs).toMatch(/pending = \[\s*\]/);
    expect(brs).not.toMatch(/\bvoid\b/);
    expectNoVoidExpressionDiagnostics(diagnostics);
  });

  it('runs existing void type annotation patterns unchanged', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `// hs:no-module
type VoidCallback = (value: number) => void;

function runCallback(callback: VoidCallback): void {
  callback(13);
  return;
}

function _main(): void {
  const stateObj = { value: 0 };
  const pending: Promise<void>[] = [];
  const callback: VoidCallback = (value: number): void => {
    stateObj.value = value + pending.length;
    return;
  };
  runCallback(callback);
  ht_return([ht_testResult(stateObj.value, 13)]);
}
`),
    ]);
  });
});
