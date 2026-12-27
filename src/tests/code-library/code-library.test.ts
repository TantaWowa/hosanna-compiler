import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

const generationOptions: HsConfig = {
  sourceGenerationOptions: {
    platform: 'roku',
    sourceMode: 'individual',
    maxLines: 20000,
    maxKb: 400,
    bundlePath: '',
    bundleFileTemplate: 'source_${index}.brs',
    xmlScriptTemplates: [],
  },
};

const SAMPLE = `
  export class GreetingService {
    private greetings: string[] = [];

    addGreeting(name: string): string {
      const message = "hello " + name;
      this.greetings.push(message);
      return message;
    }

    count(): number {
      return this.greetings.length;
    }
  }
`;

describe('code library mode', () => {
  it('prefixes module names, emits lib init instead of global reflection, writes README', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/GreetingService.ts', SAMPLE),
    ], {
      ...generationOptions,
      libraryMode: 'code',
      libraryName: 'MyLib',
    });

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const outDir = builder.options.outDir;
    const sampleBrs = readFileSync(path.join(outDir, 'source', 'GreetingService.brs'), 'utf8');
    // module names (and accessor functions) are library-prefixed
    expect(sampleBrs).toContain('hs_core_module_create("MyLib_GreetingService_');
    expect(sampleBrs).toContain('__hs_m_MyLib_GreetingService_');
    expect(sampleBrs).not.toMatch(/hs_core_module_create\("GreetingService_/);

    // reflection payload is push-registered via the lib init function
    const initPath = path.join(outDir, 'MyLib_lib_init.brs');
    expect(existsSync(initPath)).toBe(true);
    const init = readFileSync(initPath, 'utf8');
    expect(init).toContain('function MyLib_hs_lib_init() as boolean');
    expect(init).toContain('hs_registerReflectionData("MyLib"');
    expect(init).toContain('"GreetingService"');
    // modules dict keys must be prefixed (and sanitized) so
    // hs_getModuleByName's strip-counter fallback finds them in the
    // consumer's scope
    expect(init).toMatch(/"MyLib_GreetingService": __hs_m_MyLib_GreetingService_\d+/);
    expect(init).not.toContain('function hs_getReflectionData()');

    // the global build-data function must not be defined (it would collide
    // with the host app's copy in the shared scope) — code mode emits a stub
    const bridgeData = readFileSync(path.join(outDir, 'hs_bridge_data.brs'), 'utf8');
    expect(bridgeData).not.toContain('function hs_getBuildData()');
    expect(bridgeData).toContain('provided by the host app');

    // consumer-facing README
    expect(existsSync(path.join(outDir, 'CODE_LIBRARY_README.md'))).toBe(true);
    const readme = readFileSync(path.join(outDir, 'CODE_LIBRARY_README.md'), 'utf8');
    expect(readme).toContain('MyLib_hs_lib_init()');
    expect(readme).toContain('hs_bridge_core.brs');
  });

  it.each([
    ['read(n: number) { return this.value + n; }', false],
    ['read() { return this.value; }', true],
    ['read(n: number) { return () => this.value + n; }', true],
  ] as const)('checks the host core before registering a library declaring %s', async (method, useReceiver) => {
    await transpileAndRunBrs([
      new HsTestFile('source/Reader.ts', `
export class Reader {
  value = 1;
  ${method}
}
`),
      new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  hs_native_roku(\`
    version = m.__hs_core_abi
    m.__hs_core_abi = 1
    tooOld = false
    try
      ReaderLib_hs_lib_init()
    catch caught
      tooOld = instr(1, caught.message, "requires Hosanna core ABI 2") > 0
    end try
    unregistered = m.__hs_class_constructors.Reader = invalid
    m.__hs_core_abi = version
    ht_return([tooOld, unregistered, ReaderLib_hs_lib_init(), ReaderLib_hs_lib_init()])
  \`);
}
`),
    ], [useReceiver, useReceiver, true, true], true, undefined, false, { libraryMode: 'code', libraryName: 'ReaderLib' });
  });

  it('rejects @node/@taskNode entry points in code mode', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/BadNode.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface IBadNode extends ISGNode { mode: string; }

        @node('BadNode', 'Group')
        export class BadNode extends HsSGNode<IBadNode> {
        }
      `),
    ], {
      ...generationOptions,
      libraryMode: 'code',
      libraryName: 'MyLib',
    });

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('does not generate SceneGraph wrappers');
    expect(messages).toContain('BadNode');
  });

  it('requires libraryName in code mode', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/Plain.ts', 'export class Plain {}'),
    ], {
      ...generationOptions,
      libraryMode: 'code',
    });

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('libraryMode "code" requires libraryName');
  });

  it('default builds still emit the global reflection function (regression)', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/GreetingService.ts', SAMPLE),
    ], generationOptions);

    const outDir = builder.options.outDir;
    const reflection = readFileSync(path.join(outDir, 'hs_bridge_reflection.brs'), 'utf8');
    expect(reflection).toContain('function hs_getReflectionData()');
    const sampleBrs = readFileSync(path.join(outDir, 'source', 'GreetingService.brs'), 'utf8');
    expect(sampleBrs).toMatch(/hs_core_module_create\("GreetingService_/);
  });
});
