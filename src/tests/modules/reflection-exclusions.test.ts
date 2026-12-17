import { describe, it, expect } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles } from '../../test-utils/test-utils';

describe('Reflection file exclusions', () => {
  it('should not include interface-only files in reflection modules', async () => {
    const builder = new ProgramBuilder();
    const testFiles = [
      ...getBridgeFiles(),
      new HsTestFile('source/ValidModule.ts',
        `export class ValidClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
      new HsTestFile('source/InterfacesOnly.ts',
        `export interface IMyInterface {
          prop: string;
        }

        export interface IAnotherInterface {
          value: number;
        }
      `),
    ];

    await builder.runTestFiles(testFiles, true);

    const reflectionContent = builder.program?.reflectionFile?.transpiledCode || '';

    // Extract modules dictionary from reflection file
    const modulesMatch = reflectionContent.match(/"modules":\s*\{([^}]*)\}/);
    expect(modulesMatch).not.toBeNull();

    const modulesContent = modulesMatch![1];

    // ValidModule should be present
    expect(modulesContent).toContain('"ValidModule"');
    expect(modulesContent).toContain('__hs_m_ValidModule_');

    // InterfacesOnly should NOT be present (interface-only files don't produce modules)
    expect(modulesContent).not.toContain('"InterfacesOnly"');
    expect(modulesContent).not.toContain('__hs_m_InterfacesOnly_');
  });

  it('should not include files with hs:exclude-from-platform roku in reflection modules', async () => {
    const builder = new ProgramBuilder();
    const testFiles = [
      ...getBridgeFiles(),
      new HsTestFile('source/ValidModule.ts',
        `export class ValidClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
      new HsTestFile('source/ExcludedModule.ts',
        `// hs:exclude-from-platform roku
        export class ExcludedClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
    ];

    await builder.runTestFiles(testFiles, true);

    const reflectionContent = builder.program?.reflectionFile?.transpiledCode || '';

    // Extract modules dictionary from reflection file
    const modulesMatch = reflectionContent.match(/"modules":\s*\{([^}]*)\}/);
    expect(modulesMatch).not.toBeNull();

    const modulesContent = modulesMatch![1];

    // ValidModule should be present
    expect(modulesContent).toContain('"ValidModule"');
    expect(modulesContent).toContain('__hs_m_ValidModule_');

    // ExcludedModule should NOT be present (excluded from platform)
    expect(modulesContent).not.toContain('"ExcludedModule"');
    expect(modulesContent).not.toContain('__hs_m_ExcludedModule_');
  });

  it('should handle both interface-only and excluded files together', async () => {
    const builder = new ProgramBuilder();
    const testFiles = [
      ...getBridgeFiles(),
      new HsTestFile('source/ValidModule.ts',
        `export class ValidClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
      new HsTestFile('source/InterfacesOnly.ts',
        `export interface IMyInterface {
          prop: string;
        }
      `),
      new HsTestFile('source/ExcludedModule.ts',
        `// hs:exclude-from-platform roku
        export class ExcludedClass {
          public value: string;
          constructor(value: string) {
            this.value = value;
          }
        }
      `),
    ];

    await builder.runTestFiles(testFiles, true);

    const reflectionContent = builder.program?.reflectionFile?.transpiledCode || '';

    // Extract modules dictionary from reflection file
    const modulesMatch = reflectionContent.match(/"modules":\s*\{([^}]*)\}/);
    expect(modulesMatch).not.toBeNull();

    const modulesContent = modulesMatch![1];

    // ValidModule should be present
    expect(modulesContent).toContain('"ValidModule"');
    expect(modulesContent).toContain('__hs_m_ValidModule_');

    // InterfacesOnly should NOT be present
    expect(modulesContent).not.toContain('"InterfacesOnly"');
    expect(modulesContent).not.toContain('__hs_m_InterfacesOnly_');

    // ExcludedModule should NOT be present
    expect(modulesContent).not.toContain('"ExcludedModule"');
    expect(modulesContent).not.toContain('__hs_m_ExcludedModule_');
  });
});

