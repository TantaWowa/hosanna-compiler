import path from 'path';
import { rmSync } from 'fs';
import { randomUUID } from 'crypto';
import { HsTestFile } from './HsFile.js';
import { FinalizedHsConfig, HsConfig } from './HsConfig.js';
import { Program } from './Program.js';
import { normalizeConfig, normalizeAndResolveConfig } from './config-utils.js';
import { loadVirtualFiles } from './typescript/im-memory-compiler-host.js';
import { TestProgram } from './TestProgram.js';
import { getTestTmpFolder } from './utils.js';

// Disable console.debug output
console.debug = () => { };


export class ProgramBuilder {
  config!: HsConfig;
  public program!: Program;
  public options: FinalizedHsConfig;
  private isRunning = false;
  throwErroWhenErrorDetected = false

  constructor(throwErroWhenErrorDetected = false) {
    this.throwErroWhenErrorDetected = throwErroWhenErrorDetected;
  }

  public async runTestFiles(files: HsTestFile[], _legacyReflectionFlag?: boolean, configOverrides: Partial<HsConfig> = {}) {

    // Generate unique directory for this test run to avoid race conditions
    const uniqueId = `${process.pid}-${randomUUID()}`;
    const testOutputDir = `${getTestTmpFolder()}/hosanna-files-${uniqueId}`;

    rmSync(testOutputDir, { recursive: true, force: true });
    this.options = normalizeConfig({
      isVirtualBuild: true,
      files: files,
      isWritingFiles: false,
      sourceOutputFolder: testOutputDir, // Use unique directory
      tsConfig: path.join(process.cwd(), './tsconfig.json'),
      ignoreErrorCodes: configOverrides.ignoreErrorCodes ?? [],
      tsCompilerOptions: (configOverrides as any).tsCompilerOptions,
      ...configOverrides
      //TODO cwd should be whatever we gave it in the conmfig
      // cwd: '/tmp/hossana-files',
    });
    loadVirtualFiles(this.options.rootDir, files);
    try {
      await this.run(this.options);
    } finally {
      // DON'T cleanup here - diagnostics need to be collected by the test runner first
      // Cleanup will be called manually after diagnostics are collected
      // if (this.program && typeof this.program.cleanup === 'function') {
      //   this.program.cleanup();
      // }
    }
  }

  public async runTestFilesAndWriteToDisk(files: HsTestFile[], options: HsConfig = {}) {

    // Generate unique directory for this test run to avoid race conditions
    const uniqueId = `${process.pid}-${randomUUID()}`;
    const testOutputDir = `${getTestTmpFolder()}/hosanna-files-${uniqueId}`;

    rmSync(testOutputDir, { recursive: true, force: true });
    this.options = normalizeConfig({
      isVirtualBuild: true,
      isWritingFiles: true,
      rootDir: 'src',
      outDir: 'out',
      files: files,
      sourceOutputFolder: testOutputDir, // Use unique directory
      tsConfig: path.join(process.cwd(), './tsconfig.json'),
      cwd: process.cwd(),
      // cwd: '/tmp/hossana-files',
      transpileOptions: {
        indent: true,
        generateIndividualSourceWhenBundling: true,
        includeComments: false
      },
      ...options
    });

    loadVirtualFiles(this.options.rootDir, files);
    try {
      await this.run(this.options);
    } finally {
      // Always cleanup to prevent memory leaks
      if (this.program && typeof this.program.cleanup === 'function') {
        this.program.cleanup();
      }
    }
  }

  public async run(options: HsConfig) {
    if (this.isRunning) {
      throw new Error('Server is already running');
    }
    this.isRunning = true;
    try {
      this.options = normalizeAndResolveConfig(options);
    } catch (e: any) {
      if (e?.file && e.message && e.code) {
        //this is a diagnostic error, so we can add it to the diagnostics
      } else {
        //if this is not a diagnostic, something else is wrong...
        throw e;
      }

      //we added diagnostics, so hopefully that draws attention to the underlying issues.
      //For now, just use a default options object so we have a functioning program
      this.options = normalizeConfig({});
    }

    this.createProgram();
    try {
      await this.program.run();
    } finally {
      // DON'T cleanup here for test builds - diagnostics need to be collected first
      if (!this.options.isVirtualBuild && this.program && typeof this.program.cleanup === 'function') {
        this.program.cleanup();
      }
      this.isRunning = false;
    }
  }

  protected createProgram() {
    if (this.options.isVirtualBuild) {
      this.program = new TestProgram(this.options);
    } else {
      this.program = new Program(this.options);
    }
    this.program.throwErroWhenErrorDetected = this.throwErroWhenErrorDetected;
    return this.program;
  }


}
