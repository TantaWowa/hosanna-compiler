import { describe, expect, it, vi } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { ModuleManager } from '../../emitter/ModuleManager';

describe('sanity: JSON imports', () => {
  it('reports the original error when module initialization fails at the program node', async () => {
    const builder = new ProgramBuilder();
    const failure = vi.spyOn(ModuleManager.prototype, 'createModuleInitializerFunction').mockImplementation(() => {
      throw new Error('Synthetic module initialization failure');
    });
    try {
      await builder.runTestFiles([new HsTestFile('source/client.ts', 'export const count = 1;')]);
      expect(builder.program.getDiagnostics().map(diagnostic => diagnostic.message).join('\n'))
        .toContain('Synthetic module initialization failure');
    } finally {
      failure.mockRestore();
      builder.program?.cleanup();
    }
  });

  it.each([false, true])('loads default JSON imports with hyphenated paths when async lowering is %s', async (enableAsyncAwait) => {
    const builder = new ProgramBuilder();
    const consumer = new HsTestFile('source/client.ts', `
        import first from './first/stub-names.json';
        import second from './second/stub-names.json';
        const joined = first.name + '/' + second.name;
        export function names(): string { return first.name + '/' + second.name + joined; }
      `);
    try {
      await builder.runTestFiles([
        consumer,
        new HsTestFile('source/first/stub-names.json', '{ "name": "client1" }'),
        new HsTestFile('source/second/stub-names.json', '{ "name": "client2" }'),
      ], false, { transpileOptions: { enableAsyncAwait } });
      expect(builder.program.getDiagnostics().filter(diagnostic => diagnostic.severity === 1)).toEqual([]);
      const output = consumer.hsFile.transpiledCode;
      const accessor = `__hs_m_${consumer.hsFile.moduleName}()`;
      expect(output).toContain('m.first = hs_core_loadJson("pkg:/source/first/stub-names.json")');
      expect(output).toContain('m.second = hs_core_loadJson("pkg:/source/second/stub-names.json")');
      expect(output).toContain('m.joined = m.first.name + "/" + m.second.name');
      expect(output).toContain(`${accessor}.first.name + "/" + ${accessor}.second.name`);
      expect(output).not.toMatch(/__hs_m_stub_names/);
    } finally {
      builder.program?.cleanup();
    }
  });

});
