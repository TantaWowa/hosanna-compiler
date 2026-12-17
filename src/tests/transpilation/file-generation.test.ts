import path from 'path';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { describe, expect, it } from 'vitest'
import { HsTestFile } from '../../HsFile';
import { transpileBrsToDisk } from '../../test-utils/test-file-generation-utils';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';

describe('File generating tests', async () => {
  it('transpiles multiple .ts files', async () => {
    await transpileBrsToDisk([
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
        function _main(){
          console.info("Hello, World!");
        }`),
      new HsTestFile('source/main_a_2.ts',
        `
        export function sayHi2(){
          console.info("Hello, World!");
        }`),
      new HsTestFile('source/main_a_3.ts',
        `
        export function sayHi3(){
          console.info("Hello, World!");
        }`),
    ]);

  });
  it('transpiles multiple .ts files and writes original source files', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true
    }
    await transpileBrsToDisk([
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
        function _main(){
          console.info("Hello, World!");
        }`),
      new HsTestFile('source/main_a_2.ts',
        `
        export function sayHi2(){
          console.info("Hello, World!");
        }`),
      new HsTestFile('source/main_a_3.ts',
        `
        export function sayHi3(){
          console.info("Hello, World!");
        }`),
    ], options);

  });
  it('writes supporting files to disk', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true
    }
    await transpileBrsToDisk([
      new HsTestFile('components/HosannaApp.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="HosannaApp">
            <interface>
                <field id="someAppField" type="string" />
            </interface>

            <!-- Hosanna script imports for the UI -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('components/AsyncManagerTask.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="AsyncManagerTask">
            <interface>
                <field id="command" type="assocarray" />
            </interface>

            <!-- Hosanna script imports for the TASK -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
    ], options);

  });

  it('does not rewrite virtual compiler bridge sources when preserving application sources', async () => {
    const bridgePaths = [
      path.resolve(__dirname, '../../hs_bridge_core.brs'),
      path.resolve(__dirname, '../../hs_bridge_data.brs'),
      path.resolve(__dirname, '../../hs_bridge_reflection.brs'),
    ];
    const before = bridgePaths.map(filePath => readFileSync(filePath, 'utf8'));

    await transpileBrsToDisk([
      new HsTestFile('source/main.ts', `// hs:no-module
        function _main() {
          console.log('source preservation');
        }`),
    ], { isWritingSourceFiles: true });

    for (let i = 0; i < bridgePaths.length; i++) {
      expect(readFileSync(bridgePaths[i], 'utf8')).toBe(before[i]);
    }
    expect(before[0]).toContain("' __HS_ASYNC_RUNTIME_START__");
  });

  it('uses binary mode for writing non-text files', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true
    }
    await transpileBrsToDisk([
      new HsTestFile('components/image.png',
        `NOISE NOISE NOISE`),
      new HsTestFile('components/image2.jpg',
        `NOISE NOISE NOISE`),
      new HsTestFile('components/sound.wav',
        `NOISE NOISE NOISE`),
      new HsTestFile('components/video.mp4',
        `NOISE NOISE NOISE`),
      new HsTestFile('components/audio.mp3',
        `NOISE NOISE NOISE`),
      new HsTestFile('components/HosannaApp.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
          <component name="HosannaApp">
              <interface>
                  <field id="someAppField" type="string" />
              </interface>

              <!-- Hosanna script imports for the UI -->
              <!-- HOSANNA_SCRIPT_IMPORTS -->
              <children>

              </children>
          </component>`),
      new HsTestFile('components/AsyncManagerTask.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="AsyncManagerTask">
            <interface>
                <field id="command" type="assocarray" />
            </interface>

            <!-- Hosanna script imports for the TASK -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
            function _main(){
              console.info("Hello, World!");
            }`),
      new HsTestFile('source/manifest',
        `// hs:no-module
            function _main(){
              console.info("Hello, World!");
            }`),
      new HsTestFile('source/config.json',
        `{}`),
      new HsTestFile('source/doc.md',
        `some text`),
      new HsTestFile('source/info.txt',
        `some text 2`),
      new HsTestFile('source/library.brs',
        `'brs code`),
      new HsTestFile('source/stylesheet.brs',
        `'brs code`),

    ], options);


  });
  it('writes supporting files to disk and imports script tags, when configured', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true
    }
    await transpileBrsToDisk([
      new HsTestFile('components/HosannaApp.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="HosannaApp">
            <interface>
                <field id="someAppField" type="string" />
            </interface>

            <!-- Hosanna script imports for the UI -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('components/AsyncManagerTask.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="AsyncManagerTask">
            <interface>
                <field id="command" type="assocarray" />
            </interface>

            <!-- Hosanna script imports for the TASK -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
          function _main(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/main_a_2.ts',
        `
          export function sayHi2(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/main_a_3.ts',
        `
          export function sayHi3(){
            console.info("Hello, World!");
          }`),
    ], options);

  });
  it('writes supporting files to disk and imports script tags, when configured - and imports codebehind files correctly', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true
    }
    await transpileBrsToDisk([
      new HsTestFile('components/HosannaApp.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="HosannaApp">
            <interface>
                <field id="someAppField" type="string" />
            </interface>

            <!-- Hosanna script imports for the UI -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('components/AsyncManagerTask.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="AsyncManagerTask">
            <interface>
                <field id="command" type="assocarray" />
            </interface>

            <!-- Hosanna script imports for the TASK -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('components/AsyncManagerTask.ts',
        `// hs:no-module
          // @ts-expect-error
            hs_native_roku(\`
            function _main()
              ? "this will not be collide, as @hs-codebehind will only import it into this one file's scope"
            end function
            \`);
          function TaskMain(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
          function _main(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/nested/main_a_2.ts',
        `
          export function sayHi2(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/nested/even/deeper/main_a_3.ts',
        `
          export function sayHi3(){
            console.info("Hello, World!");
          }`),
    ], options);

  });

  it('writes supporting files to disk and imports script tags, when configured and bundles them', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true,
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 80,
        maxKb: 100,
        bundlePath: 'components',
        bundleFileTemplate: 'source_${index}.brs',
      }
    }
    await transpileBrsToDisk([
      new HsTestFile('source/main.ts',
        `// hs:no-module
    import { Person, Cat } from './creatures';
    function _main(){
    const bob = new Person("bob");
    const cat = new Cat("smoky");
    console.info(bob.sayHello());
    }
      `),
      new HsTestFile('source/creatures.ts',
        `export function makePerson(name: string){
      // return new Person(name);
    }
    function _init(){
        console.info("made creatures module");
    }
      class Mammal{
      constructor(public name: string){
      this.name = name;
    }
      sayHello(){
      return "[Mammal]";
      }
    }
    export class Person extends Mammal{
      // constructor(public name: string){
      // super(name);
      // }
      someOtherFunc(arg: string) {
        return "hello";
      }
      sayHello(){
        return super.sayHello() + "Hello, my name is " + this.name;
      }
    }
    export class Cat extends Mammal{
      sayHello(){
        return "Meow";
        }
    }
    _init();
    `),
      new HsTestFile('source/things.ts',
        `
    function _init(){
        console.info("made creatures module");
    }
      class Mammal2{
      constructor(public name: string){
      this.name = name;
    }
      sayHello(){
      return "[Mammal]";
      }
    }
    export class Person2 extends Mammal2{
      // constructor(public name: string){
      // super(name);
      // }
      someOtherFunc(arg: string) {
        return "hello";
      }
      sayHello(){
        return super.sayHello() + "Hello, my name is " + this.name;
      }
    }
    export class Cat2 extends Mammal2{
      sayHello(){
        return "Meow";
        }
    }
    _init();
    `),
      new HsTestFile('source/things3.ts',
        `
    function _init(){
        console.info("made creatures module");
    }
      class Mammal3{
      constructor(public name: string){
      this.name = name;
    }
      sayHello(){
      return "[Mammal]";
      }
    }
    export class Person3 extends Mammal3{
      // constructor(public name: string){
      // super(name);
      // }
      someOtherFunc(arg: string) {
        return "hello";
      }
      sayHello(){
        return super.sayHello() + "Hello, my name is " + this.name;
      }
    }
    export class Cat3 extends Mammal3{
      sayHello(){
        return "Meow";
        }
    }
    _init();
    `),
      new HsTestFile('components/HosannaApp.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="HosannaApp">
            <interface>
                <field id="someAppField" type="string" />
            </interface>

            <!-- Hosanna script imports for the UI -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('components/AsyncManagerTask.xml',
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="AsyncManagerTask">
            <interface>
                <field id="command" type="assocarray" />
            </interface>

            <!-- Hosanna script imports for the TASK -->
            <!-- HOSANNA_SCRIPT_IMPORTS -->
            <children>

            </children>
        </component>`),
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
          function _main(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/main_a_2.ts',
        `
          export function sayHi2(){
            console.info("Hello, World!");
          }`),
      new HsTestFile('source/main_a_3.ts',
        `
          export function sayHi3(){
            console.info("Hello, World!");
          }`),
    ], options);

  });


  it('transpiles multiple .ts files with classes and writes original source files', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true,
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 80,
        maxKb: 100,
        bundlePath: 'components',
        bundleFileTemplate: 'source_${index}.brs',
      }
    }
    await transpileBrsToDisk([
      new HsTestFile('source/main.ts',
        `// hs:no-module
      import { Person, Cat } from './creatures';
      function _main(){
      const bob = new Person("bob");
      const cat = new Cat("smoky");
      console.info(bob.sayHello());
      }
        `),
      new HsTestFile('source/creatures.ts',
        `export function makePerson(name: string){
        // return new Person(name);
      }
      function _init(){
          console.info("made creatures module");
      }
        class Mammal{
        constructor(public name: string){
        this.name = name;
      }
        sayHello(){
        return "[Mammal]";
        }
      }
      export class Person extends Mammal{
        // constructor(public name: string){
        // super(name);
        // }
        someOtherFunc(arg: string) {
          return "hello";
        }
        sayHello(){
          return super.sayHello() + "Hello, my name is " + this.name;
        }
      }
      export class Cat extends Mammal{
        sayHello(){
          return "Meow";
          }
      }
      _init();
      `),
      new HsTestFile('source/things.ts',
        `
      function _init(){
          console.info("made creatures module");
      }
        class Mammal2{
        constructor(public name: string){
        this.name = name;
      }
        sayHello(){
        return "[Mammal]";
        }
      }
      export class Person2 extends Mammal2{
        // constructor(public name: string){
        // super(name);
        // }
        someOtherFunc(arg: string) {
          return "hello";
        }
        sayHello(){
          return super.sayHello() + "Hello, my name is " + this.name;
        }
      }
      export class Cat2 extends Mammal2{
        sayHello(){
          return "Meow";
          }
      }
      _init();
      `),
      new HsTestFile('source/things3.ts',
        `
      function _init(){
          console.info("made creatures module");
      }
        class Mammal3{
        constructor(public name: string){
        this.name = name;
      }
        sayHello(){
        return "[Mammal]";
        }
      }
      export class Person3 extends Mammal3{
        // constructor(public name: string){
        // super(name);
        // }
        someOtherFunc(arg: string) {
          return "hello";
        }
        sayHello(){
          return super.sayHello() + "Hello, my name is " + this.name;
        }
      }
      export class Cat3 extends Mammal3{
        sayHello(){
          return "Meow";
          }
      }
      _init();
      `),
    ], options);
    expect(true).toBe(true);
  });
  it('transpiles multiple .ts files into one sourcefile', async () => {
    const options: HsConfig = {
      isWritingSourceFiles: true,
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 1000,
        maxKb: 100,
        bundlePath: 'components',
        bundleFileTemplate: 'source_${index}.brs',
      }
    }
    await transpileBrsToDisk([
      new HsTestFile('source/main_a.ts',
        `// hs:no-module
      function _main(){
        console.info("Hello, World!");
      }`),
      new HsTestFile('source/nested/main_a_2.ts',
        `
      export function sayHi2(){
        console.info("Hello, World!");
      }`),
      new HsTestFile('source/nested/even/deeper/main_a_3.ts',
        `
      export function sayHi3(){
        console.info("Hello, World!");
      }`),
    ], options);
  });

  it('keeps individual files under configured source output paths', async () => {
    const builder = new ProgramBuilder();
    const options: HsConfig = {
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

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/game-main.ts',
        `export function hs_game_main(launchArgs: object) {
          console.log("game start");
        }`),
    ], options);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const outDir = builder.options.outDir;
    expect(existsSync(path.join(outDir, 'source/game-main.brs'))).toBe(true);
    expect(existsSync(path.join(outDir, 'components/game-main.brs'))).toBe(false);
  });

  it('honors files.dest when compiling real files into a sibling source output folder', async () => {
    const testRoot = mkdtempSync(path.join(tmpdir(), 'hsc-files-dest-'));

    try {
      const inputDir = path.join(testRoot, 'platforms/roku');
      mkdirSync(inputDir, { recursive: true });
      writeFileSync(
        path.join(inputDir, 'diagnostics.ts'),
        `// hs:no-module
        function hs_roku_diagnostics(): void {
          console.log("diagnostics");
        }`
      );
      writeFileSync(
        path.join(testRoot, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'es2021',
            module: 'CommonJS',
            strict: false,
            noResolve: true,
            types: [],
          },
          include: ['platforms/roku/**/*.ts'],
        })
      );

      const builder = new ProgramBuilder();
      await builder.run({
        cwd: testRoot,
        rootDir: '.',
        outDir: 'platforms/roku/src/components',
        files: [{ src: 'platforms/roku/diagnostics.ts', dest: '../source' }],
        isVirtualBuild: false,
        isWritingFiles: true,
        tsConfig: 'tsconfig.json',
        sourceGenerationOptions: {
          platform: 'roku',
          sourceMode: 'individual',
          maxLines: 20000,
          maxKb: 400,
          bundlePath: 'components',
          bundleFileTemplate: 'source_${index}.brs',
          xmlScriptTemplates: [],
        },
      });

      expect(builder.program.getDiagnostics().filter((diagnostic) => diagnostic.severity === 1)).toHaveLength(0);

      const sourceOutPath = path.join(testRoot, 'platforms/roku/src/source/diagnostics.brs');
      expect(existsSync(sourceOutPath)).toBe(true);
      expect(readFileSync(sourceOutPath, 'utf8')).toContain('function hs_roku_diagnostics');
      expect(existsSync(path.join(testRoot, 'platforms/roku/src/components/platforms/roku/diagnostics.brs'))).toBe(false);
    } finally {
      rmSync(testRoot, { recursive: true, force: true });
    }
  });

  it('does not touch source XML discovered outside the configured source tree', async () => {
    const testRoot = mkdtempSync(path.join(tmpdir(), 'hsc-source-xml-mtime-'));

    try {
      mkdirSync(path.join(testRoot, 'src'), { recursive: true });
      mkdirSync(path.join(testRoot, 'framework/src/framework/app-roku'), { recursive: true });
      symlinkSync('../framework/src/framework', path.join(testRoot, 'src/framework'), 'dir');

      writeFileSync(
        path.join(testRoot, 'src/main.ts'),
        `export function hs_app_start() {
          console.log("start");
        }`
      );

      const sourceXmlPath = path.join(testRoot, 'framework/src/framework/app-roku/FrameworkApp.xml');
      writeFileSync(
        sourceXmlPath,
        `<?xml version="1.0" encoding="UTF-8"?>
        <component name="FrameworkApp">
          <!-- HOSANNA_SCRIPT_IMPORTS -->
        </component>`
      );
      const oldDate = new Date('2000-01-01T00:00:00.000Z');
      utimesSync(sourceXmlPath, oldDate, oldDate);
      const beforeMtime = statSync(sourceXmlPath).mtimeMs;

      writeFileSync(
        path.join(testRoot, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'es2021',
            module: 'CommonJS',
            strict: false,
            rootDir: '.',
            types: [],
          },
          include: ['src/**/*.ts'],
        })
      );

      const builder = new ProgramBuilder();
      await builder.run({
        cwd: testRoot,
        rootDir: '.',
        outDir: 'out/components',
        files: ['src/**/*.ts', 'src/**/*.xml'],
        isVirtualBuild: false,
        isWritingFiles: true,
        tsConfig: 'tsconfig.json',
        sourceGenerationOptions: {
          platform: 'roku',
          sourceMode: 'bundle',
          maxLines: 20000,
          maxKb: 400,
          bundleFileTemplate: 'source_${index}.brs',
          xmlScriptTemplates: [],
        },
      });

      expect(statSync(sourceXmlPath).mtimeMs).toBe(beforeMtime);
    } finally {
      rmSync(testRoot, { recursive: true, force: true });
    }
  });

  it('defaults Roku bundled source output to pkg source, normalizes XML imports, and bundles main loop code', async () => {
    const testRoot = mkdtempSync(path.join(tmpdir(), 'hsc-roku-source-default-'));
    const builder = new ProgramBuilder();
    const options: HsConfig = {
      cwd: testRoot,
      outDir: 'out/components',
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 20000,
        maxKb: 400,
        bundleFileTemplate: 'source_${index}.brs',
        xmlScriptTemplates: [
          {
            path: 'components/HosannaApp.xml',
            scriptPlaceholder: '<!-- HOSANNA_SCRIPT_IMPORTS -->',
            scope: ['all'],
          },
        ],
      },
    };

    try {
      await builder.runTestFilesAndWriteToDisk([
        new HsTestFile('components/HosannaApp.xml',
          `<?xml version="1.0" encoding="UTF-8"?>
          <component name="HosannaApp">
            <!-- HOSANNA_SCRIPT_IMPORTS -->
          </component>`),
        new HsTestFile('source/main.ts',
          `export function hs_app_start() {
            console.log("start");
          }`),
        new HsTestFile('platforms/roku/main-loop.ts',
          `// hs:no-module
          function hs_run_main_loop(launchArgs: object): void {
            console.log("main loop");
          }`),
      ], options);

      expect(builder.program.getDiagnostics()).toHaveLength(0);

      const outDir = builder.options.outDir;
      const bundleOutPath = path.join(outDir, '../source/source_0.brs');
      expect(existsSync(bundleOutPath)).toBe(true);
      expect(existsSync(path.join(outDir, 'source_0.brs'))).toBe(false);
      expect(existsSync(path.join(outDir, 'platforms/roku/main-loop.brs'))).toBe(false);

      const bundle = readFileSync(bundleOutPath, 'utf8');
      expect(bundle).toContain('function hs_run_main_loop');

      const xml = readFileSync(path.join(outDir, 'components/HosannaApp.xml'), 'utf8');
      expect(xml).toContain('pkg:/source/source_0.brs');
      expect(xml).not.toContain('pkg:/components/../source/source_0.brs');
    } finally {
      rmSync(testRoot, { recursive: true, force: true });
    }
  });

  it('lets game builds write bundles and bridge files at the configured source root', async () => {
    const builder = new ProgramBuilder();
    const options: HsConfig = {
      outDir: 'out/source',
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 20000,
        maxKb: 400,
        bundlePath: '',
        bundleFileTemplate: 'source_${index}.brs',
        xmlScriptTemplates: [],
      },
    };

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/game-main.ts',
        `export function hs_game_main(launchArgs: object) {
          console.log("game start");
        }`),
    ], options);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const outDir = builder.options.outDir;
    expect(existsSync(path.join(outDir, 'source_0.brs'))).toBe(true);
    expect(existsSync(path.join(outDir, 'hs_bridge_core.brs'))).toBe(true);
    expect(existsSync(path.join(outDir, 'components/source_0.brs'))).toBe(false);
    expect(existsSync(path.join(outDir, 'components/hs_bridge_core.brs'))).toBe(false);
  });
});
