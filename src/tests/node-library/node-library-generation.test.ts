import { existsSync, mkdtempSync, readFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { HsConfig } from '../../HsConfig';
import { ProgramBuilder } from '../../ProgramBuilder';
import { HsDiagnosticCode } from '../../DiagnosticMessages';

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

describe('Roku node library generation', () => {
  it('generates XML and BRS wrappers from the HsSGNode top interface', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/AnalyticsNode.ts', `
        import { node } from './decorators';

        interface ISGNode {
          id: string;
          observeField(fieldName: string, callback: Function): void;
          callFunc(functionName: string, args?: unknown): unknown;
        }

        abstract class HsSGNode<TTop extends ISGNode> {
          top: TTop;
        }

        interface IAnalyticsNode extends ISGNode {
          trackingId: string;
          enabled: boolean;
          lastEvent: Record<string, unknown>;
          trackEvent(name: string, properties?: Record<string, unknown>): void;
          onEvent(this: IAnalyticsNode, value: string): void;
        }

        @node('AnalyticsNode', 'Group')
        export class AnalyticsNode extends HsSGNode<IAnalyticsNode> {
          start() {
            this.onTrackingIdChanged(undefined);
          }

          private onTrackingIdChanged(_event: unknown) {}

          trackEvent(name: string, properties: Record<string, unknown> = {}) {
            this.top.lastEvent = { name, properties };
          }

          onEvent(value: string) {
            this.top.lastEvent = { value };
          }
        }
      `),
    ], generationOptions);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const outDir = builder.options.outDir;
    const xmlPath = path.join(outDir, 'hosanna/generated/AnalyticsNode.xml');
    const brsPath = path.join(outDir, 'hosanna/generated/AnalyticsNode.brs');

    expect(existsSync(xmlPath)).toBe(true);
    expect(existsSync(brsPath)).toBe(true);

    const xml = readFileSync(xmlPath, 'utf8');
    expect(xml).toContain('<component name="AnalyticsNode" extends="Group">');
    expect(xml).toContain('<field id="trackingId" type="string" />');
    expect(xml).toContain('<field id="enabled" type="boolean" />');
    expect(xml).toContain('<field id="lastEvent" type="assocarray" />');
    expect(xml).toContain('<function name="trackEvent" />');
    expect(xml).not.toContain('callFunc');
    expect(xml).not.toContain('observeField');
    expect(xml).toContain('pkg:/components/hosanna/generated/AnalyticsNode.brs');
    expect(xml).toContain('pkg:/components/source/AnalyticsNode.brs');
    expect(xml).toContain('pkg:/components/hs_bridge_core.brs');
    expect(xml).not.toContain('HOSANNA_SCRIPT_IMPORTS');

    const brs = readFileSync(brsPath, 'utf8');
    expect(brs).toContain('function init()');
    expect(brs).toContain('__AnalyticsNode_builder()');
    expect(brs).toContain('m.instance = __AnalyticsNode_builder()');
    expect(brs).toContain('m.instance.top = m.top');
    expect(brs).toContain('m.instance.start()');
    expect(brs).toContain('function trackEvent(name, properties = invalid)');
    expect(brs).toContain('m.instance.trackEvent(name, properties)');
    expect(brs).toContain('function onEvent(value)');
    expect(brs).toContain('m.instance.onEvent(value)');
    expect(brs).not.toContain('__hs_nodeLibrary_instance');
    expect(brs).not.toContain('top.trackEvent');
    expect(brs).not.toContain('observeField("trackingId"');
  });

  it('generates Task wrappers from the HsSGNode top interface', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function taskNode(_name: string, _extendsNode = 'Task') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/AnalyticsTask.ts', `
        import { taskNode } from './decorators';

        interface ISGNode {
          id: string;
        }

        abstract class HsSGNode<TTop extends ISGNode> {
          top: TTop;
        }

        interface IAnalyticsTask extends ISGNode {
          args: Record<string, unknown>;
          output: Record<string, unknown>;
        }

        @taskNode('AnalyticsTask', 'Task')
        export class AnalyticsTask extends HsSGNode<IAnalyticsTask> {
          run() {
            return this.top.args;
          }
        }
      `),
    ], generationOptions);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const outDir = builder.options.outDir;
    const xml = readFileSync(path.join(outDir, 'hosanna/generated/AnalyticsTask.xml'), 'utf8');
    const brs = readFileSync(path.join(outDir, 'hosanna/generated/AnalyticsTask.brs'), 'utf8');

    expect(xml).toContain('<component name="AnalyticsTask" extends="Task">');
    expect(xml).toContain('<field id="args" type="assocarray" />');
    expect(xml).toContain('<field id="output" type="assocarray" />');
    expect(xml).toContain('<function name="run" />');
    expect(xml).not.toContain('<function name="exec" />');

    expect(brs).toContain('m.instance = __AnalyticsTask_builder()');
    expect(brs).toContain('m.instance.top = m.top');
    expect(brs).toContain('m.top.functionName = "run"');
    expect(brs).toContain('function run()');
    expect(brs).toContain('__AnalyticsTask_builder()');
    expect(brs).toContain('result = m.instance.run()');
    expect(brs).toContain('m.top.hasField("output")');
    expect(brs).not.toContain('m.top.doesExist("output")');
    expect(brs).toContain('settled = __hs_nodelib_awaitSettled(result)');
    expect(brs).toContain('m.top.output = settled.value');
    expect(brs).toContain('__hs_nodelib_bootstrapScope()');
    expect(brs).toContain('while result.state = "pending"');
    expect(brs).toContain('timerService._tick(16)');
    expect(brs).toContain('hs_getClassByName("TimerService")');
    expect(brs).not.toContain('function exec()');
    expect(brs).not.toContain('start(m.top.args)');
  });

  it('uses source bundle linking through the generated XML script placeholder', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/BundledNode.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface IBundledNode extends ISGNode {
          title: string;
          refresh(): void;
        }

        @node('BundledNode', 'Group')
        export class BundledNode extends HsSGNode<IBundledNode> {
          refresh() {}
        }
      `),
    ], {
      sourceGenerationOptions: {
        platform: 'roku',
        sourceMode: 'bundle',
        maxLines: 20000,
        maxKb: 400,
        bundlePath: '',
        bundleFileTemplate: 'source_${index}.brs',
        xmlScriptTemplates: [],
      },
    });

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const xml = readFileSync(path.join(builder.options.outDir, 'hosanna/generated/BundledNode.xml'), 'utf8');
    expect(xml).toContain('pkg:/components/hosanna/generated/BundledNode.brs');
    expect(xml).toContain('pkg:/components/source_0.brs');
    expect(xml).not.toContain('pkg:/components/source/BundledNode.brs');
    expect(xml).not.toContain('HOSANNA_SCRIPT_IMPORTS');
  });

  it('links each wrapper brs only into its own XML (wrappers all define init())', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/TwoNodes.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface IAlphaNode extends ISGNode { mode: string; }
        interface IBetaNode extends ISGNode { mode: string; }

        @node('AlphaNode', 'Group')
        export class AlphaNode extends HsSGNode<IAlphaNode> {
        }

        @node('BetaNode', 'Group')
        export class BetaNode extends HsSGNode<IBetaNode> {
        }
      `),
    ], generationOptions);

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const alphaXml = readFileSync(path.join(builder.options.outDir, 'hosanna/generated/AlphaNode.xml'), 'utf8');
    expect(alphaXml).toContain('pkg:/components/hosanna/generated/AlphaNode.brs');
    expect(alphaXml).not.toContain('BetaNode.brs');

    const betaXml = readFileSync(path.join(builder.options.outDir, 'hosanna/generated/BetaNode.xml'), 'utf8');
    expect(betaXml).toContain('pkg:/components/hosanna/generated/BetaNode.brs');
    expect(betaXml).not.toContain('AlphaNode.brs');
  });

  it('emits a package manifest for standalone library builds', async () => {
    const builder = new ProgramBuilder();
    // the manifest is written one level above outDir (the components folder),
    // so pin outDir to a temp dir to keep it out of the repo root
    const outDir = mkdtempSync(path.join(os.tmpdir(), 'complib-out-')) + '/components';

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/VendorNode.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface IVendorNode extends ISGNode {
          mode: string;
        }

        @node('VendorNode', 'Group')
        export class VendorNode extends HsSGNode<IVendorNode> {
        }
      `),
    ], {
      ...generationOptions,
      outDir,
      libraryMode: 'standalone',
      libraryName: 'VendorLib',
      libraryVersion: '1.2.3',
    });

    expect(builder.program.getDiagnostics()).toHaveLength(0);

    const manifest = readFileSync(path.join(builder.options.outDir, '..', 'manifest'), 'utf8');
    expect(manifest).toContain('title=VendorLib');
    expect(manifest).toContain('major_version=1');
    expect(manifest).toContain('minor_version=2');
    expect(manifest).toContain('build_version=3');
    expect(manifest).toContain('rsg_version=1.2');
    // device-verified: the ComponentLibrary loader silently rejects packages
    // missing sg_component_libs_provided
    expect(manifest).toContain('sg_component_libs_provided=VendorLib');

    const xml = readFileSync(path.join(builder.options.outDir, 'hosanna/generated/VendorNode.xml'), 'utf8');
    expect(xml).toContain('pkg:/components/hosanna/generated/VendorNode.brs');
    expect(xml).not.toContain('HOSANNA_SCRIPT_IMPORTS');
  });

  it('rejects standalone library builds without a libraryName or any nodes', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/Plain.ts', `
        export class Plain {}
      `),
    ], {
      ...generationOptions,
      libraryMode: 'standalone',
      libraryName: 'EmptyLib',
    });

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('found no @node/@taskNode classes');
    // outDir is shared between tests in this file, so assert on the program
    expect(builder.program.files['manifest']).toBeUndefined();
  });

  it('reports invalid interface-driven node library contracts with HS-1134', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFiles([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
        export function taskNode(_name: string, _extendsNode = 'Task') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/Invalid.ts', `
        import { node, taskNode } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }

        interface UnsupportedFieldShape {
          value: string;
        }

        interface UnsupportedNode extends ISGNode {
          createdAt: UnsupportedFieldShape;
        }

        interface MissingMethodNode extends ISGNode {
          refresh(): void;
        }

        interface PrivateMethodNode extends ISGNode {
          publish(): void;
        }

        interface StaticMethodNode extends ISGNode {
          publish(): void;
        }

        interface MissingTaskRunTop extends ISGNode {}

        interface PrivateTaskRunTop extends ISGNode {}

        interface StaticTaskRunTop extends ISGNode {}

        @node('UnsupportedNode', 'Group')
        export class Unsupported extends HsSGNode<UnsupportedNode> {}

        @node('MissingMethodNode', 'Group')
        export class MissingMethod extends HsSGNode<MissingMethodNode> {}

        @node('PrivateMethodNode', 'Group')
        export class PrivateMethod extends HsSGNode<PrivateMethodNode> {
          private publish() {}
        }

        @node('StaticMethodNode', 'Group')
        export class StaticMethod extends HsSGNode<StaticMethodNode> {
          static publish() {}
        }

        @taskNode('BadTask', 'Group')
        export class BadTask extends HsSGNode<ISGNode> {}

        @taskNode('MissingTaskRun', 'Task')
        export class MissingTaskRun extends HsSGNode<MissingTaskRunTop> {}

        @taskNode('PrivateTaskRun', 'Task')
        export class PrivateTaskRun extends HsSGNode<PrivateTaskRunTop> {
          private run() {}
        }

        @taskNode('StaticTaskRun', 'Task')
        export class StaticTaskRun extends HsSGNode<StaticTaskRunTop> {
          static run() {}
        }
      `),
    ], false, generationOptions);

    const diagnostics = builder.program.getDiagnostics();
    expect(diagnostics.map(d => d.code)).toEqual([
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
    ]);
    const messages = diagnostics.map(d => d.message).join('\n');
    expect(messages).toContain('Unsupported XML field type "UnsupportedFieldShape" for UnsupportedNode.createdAt.');
    expect(messages).toContain('MissingMethodNode.refresh must be implemented by class MissingMethod.');
    expect(messages).toContain('PrivateMethodNode.publish must be a public instance method to be exposed as a node function.');
    expect(messages).toContain('StaticMethodNode.publish must be a public instance method to be exposed as a node function.');
    expect(messages).toContain('@taskNode("BadTask") must extend Task in the MVP.');
    expect(messages).not.toContain('BadTask must implement public instance run() for @taskNode.');
    expect(messages).toContain('MissingTaskRun must implement public instance run() for @taskNode.');
    expect(messages).toContain('PrivateTaskRun.run must be a public instance method for @taskNode.');
    expect(messages).toContain('StaticTaskRun.run must be a public instance method for @taskNode.');
  });

  it('does not generate wrappers for task nodes with non-Task extends', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function taskNode(_name: string, _extendsNode = 'Task') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/BadTask.ts', `
        import { taskNode } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }

        @taskNode('BadTask', 'Group')
        export class BadTask extends HsSGNode<ISGNode> {
          run() {}
        }
      `),
    ], generationOptions);

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('@taskNode("BadTask") must extend Task in the MVP.');
    expect(builder.program.files['components/hosanna/generated/BadTask.xml']).toBeUndefined();
    expect(builder.program.files['components/hosanna/generated/BadTask.brs']).toBeUndefined();
  });

  it('rejects top interfaces that declare reserved node member names', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/ReservedNode.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface IReservedNode extends ISGNode {
          visible: boolean;
          render(): void;
        }

        @node('ReservedNode', 'Group')
        export class ReservedNode extends HsSGNode<IReservedNode> {
          render() {}
        }
      `),
    ], generationOptions);

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('reserved node member name');
    expect(messages).toContain('visible');
    expect(messages).toContain('render');
    expect(builder.program.files['components/hosanna/generated/ReservedNode.xml']).toBeUndefined();
  });

  it('does not generate wrappers for nodes extending bases other than Node or Group', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFilesAndWriteToDisk([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
      `),
      new HsTestFile('source/BadBaseNode.ts', `
        import { node } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }

        @node('BadBaseNode', 'Poster')
        export class BadBaseNode extends HsSGNode<ISGNode> {
        }
      `),
    ], generationOptions);

    const messages = builder.program.getDiagnostics().map(d => d.message).join('\n');
    expect(messages).toContain('@node("BadBaseNode") must extend Node or Group in the MVP');
    expect(builder.program.files['components/hosanna/generated/BadBaseNode.xml']).toBeUndefined();
    expect(builder.program.files['components/hosanna/generated/BadBaseNode.brs']).toBeUndefined();
  });

  it('reports legacy node-library member decorators with HS-1134', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFiles([
      new HsTestFile('source/decorators.ts', `
        export function node(_name: string, _extendsNode = 'Node') {
          return function (_target: unknown) {}
        }
        export function field(_type: string) {
          return function (_target: unknown, _propertyKey: string) {}
        }
        export function nodeFunction() {
          return function (_target: unknown, _propertyKey: string, _descriptor: PropertyDescriptor) {}
        }
      `),
      new HsTestFile('source/Legacy.ts', `
        import { field, node, nodeFunction } from './decorators';

        interface ISGNode { id: string; }
        abstract class HsSGNode<TTop extends ISGNode> { top: TTop; }
        interface ILegacy extends ISGNode {
          title: string;
          refresh(): void;
        }

        @node('LegacyNode', 'Group')
        export class LegacyNode extends HsSGNode<ILegacy> {
          @field('string') title = '';

          @nodeFunction()
          refresh() {}
        }
      `),
    ], false, generationOptions);

    expect(builder.program.getDiagnostics().map(d => d.code)).toEqual([
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
      HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
    ]);
  });

  it('validates decorators on nested classes when inline classes only raise a warning', async () => {
    const builder = new ProgramBuilder();
    try {
      await builder.runTestFiles([
        new HsTestFile('source/factory.ts', `
          function sgTop(_target: unknown, _propertyKey: string) {}
          export function makeItem() {
            class LocalItem {
              @sgTop title = '';
            }
            return new LocalItem();
          }
        `),
      ], false, { ...generationOptions, diagnosticSeverityOverrides: { 'HS-1062': 'warn' } });
      const reports = builder.program.getDiagnostics();
      expect(reports.map(d => d.code)).toEqual([
        HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage,
        HsDiagnosticCode.InlineClassNotAllowed,
      ]);
      expect(reports[0].message).toContain('@sgTop');
    } finally {
      builder.program?.cleanup();
    }
  });

  it('reports invalid node library decorator usage with HS-1134', async () => {
    const builder = new ProgramBuilder();

    await builder.runTestFiles([
      new HsTestFile('source/decorators.ts', `
        export function sgTop(_target: unknown, _propertyKey: string) {}
      `),
      new HsTestFile('source/Plain.ts', `
        import { sgTop } from './decorators';

        export class Plain {
          @sgTop top: any;
        }
      `),
    ], false, generationOptions);

    expect(builder.program.getDiagnostics().map(d => d.code)).toContain(HsDiagnosticCode.InvalidNodeLibraryDecoratorUsage);
  });
});
