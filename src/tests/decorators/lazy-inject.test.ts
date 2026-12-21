import { describe, expect, it } from 'vitest';
import { HsConfig } from '../../HsConfig';
import { HsTestFile } from '../../HsFile';
import { ProgramBuilder } from '../../ProgramBuilder';
import { getBridgeFiles, transpileAndRunBrs } from '../../test-utils/test-utils';

const LAZY_INJECT_CONFIG = {
  transpileOptions: { lazyInject: true }
} as Partial<HsConfig>;

const EAGER_INJECT_CONFIG = {
  transpileOptions: { lazyInject: false }
} as Partial<HsConfig>;

const INJECT_DECORATOR_DECL = `
export interface InjectOptions {
  eager?: boolean;
}
export function inject(serviceIdentifier?: string, options?: InjectOptions): (target: any, key?: string) => void;
export function inject(options: InjectOptions): (target: any, key?: string) => void;
export function inject(_serviceIdentifierOrOptions?: string | InjectOptions, _options?: InjectOptions) {
  return function (_target: any, _key?: string): void {};
}
`;

async function transpileWithDiagnostics(
  files: HsTestFile[],
  configOverrides: Partial<HsConfig> = {}
): Promise<{ brs: Record<string, string>; diagnostics: Array<{ code?: string | number; message?: string; severity?: number }> }> {
  const builder = new ProgramBuilder();
  try {
    await builder.runTestFiles([...files, ...getBridgeFiles()], false, configOverrides);
    const brs: Record<string, string> = {};
    for (const f of Object.values((builder.program as any).files) as any[]) {
      const base = String(f.srcPath).split('/').pop();
      brs[base] = f.transpiledCode || '';
    }
    const diagnostics = builder.program.getDiagnostics().map((d: any) => ({
      code: d.code,
      message: d.message,
      severity: d.severity
    }));
    return { brs, diagnostics };
  } finally {
    if (builder.program && typeof builder.program.cleanup === 'function') {
      builder.program.cleanup();
    }
  }
}

describe('transpileOptions.lazyInject', () => {
  describe('default and eager @inject parity', () => {
    it('emits unchanged eager BrightScript when lazyInject is unset or false and treats eager flags as no-ops', async () => {
      const plainFiles = () => [
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export interface IServiceOwner {
            service: Service;
          }
          export class Service { name = 'svc'; }
          export class View implements IServiceOwner {
            @inject() service!: Service;
            @inject('authService') auth!: Service;
            read() {
              return this.service.name + ':' + this.auth.name;
            }
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, IServiceOwner, Service } from './View';
          function _main() {
            const owner: IServiceOwner = new View();
            const s = owner.service;
            owner.service = new Service();
            const dyn = owner['service'];
            owner['service'] = s;
            ht_return([ht_testResult(dyn !== undefined, true)]);
          }
        `)
      ];

      const eagerFlagFiles = () => [
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export interface IServiceOwner {
            service: Service;
          }
          export class Service { name = 'svc'; }
          export class View implements IServiceOwner {
            @inject({ eager: true }) service!: Service;
            @inject('authService', { eager: true }) auth!: Service;
            read() {
              return this.service.name + ':' + this.auth.name;
            }
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, IServiceOwner, Service } from './View';
          function _main() {
            const owner: IServiceOwner = new View();
            const s = owner.service;
            owner.service = new Service();
            const dyn = owner['service'];
            owner['service'] = s;
            ht_return([ht_testResult(dyn !== undefined, true)]);
          }
        `)
      ];

      const unsetRes = await transpileWithDiagnostics(plainFiles());
      const falseRes = await transpileWithDiagnostics(plainFiles(), EAGER_INJECT_CONFIG);
      const eagerUnsetRes = await transpileWithDiagnostics(eagerFlagFiles());
      const eagerFalseRes = await transpileWithDiagnostics(eagerFlagFiles(), EAGER_INJECT_CONFIG);

      for (const res of [unsetRes, falseRes, eagerUnsetRes, eagerFalseRes]) {
        expect(res.brs['View.ts']).toContain('instance.service = hs_core_ioc_inject("service")');
        expect(res.brs['View.ts']).toContain('instance.auth = hs_core_ioc_inject("authService")');
        expect(res.brs['View.ts']).not.toContain('get_service');
        expect(res.brs['View.ts']).not.toContain('__hs_inj_');
        expect(res.brs['View.ts']).not.toContain('__hs_read_');
        expect(res.brs['main.ts']).not.toContain('hs_safe_get');
        expect(res.brs['main.ts']).not.toContain('hs_safe_set');
        expect(res.brs['main.ts']).not.toContain('hs_read_interface_field');
        expect(res.diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage') || d.message?.includes('VagueComputedAccess'))).toEqual([]);
      }

      expect(falseRes.brs['View.ts']).toBe(unsetRes.brs['View.ts']);
      expect(eagerUnsetRes.brs['View.ts']).toBe(unsetRes.brs['View.ts']);
      expect(eagerFalseRes.brs['View.ts']).toBe(unsetRes.brs['View.ts']);
      expect(eagerFalseRes.brs['main.ts']).toBe(unsetRes.brs['main.ts']);

      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, Service } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const s1 = new Service('one');
            const s2 = new Service('two');
            // @ts-expect-error
            hs_core_ioc_register("service", s1);
            // @ts-expect-error
            hs_core_ioc_register("authService", s2);
            const v = new View();
            const s3 = new Service('three');
            // @ts-expect-error
            hs_core_ioc_register("service", s3);
            ht_return([
              ht_testResult(v.service.name, 'one'),
              ht_testResult(v.auth.name, 'two'),
              ht_testResult(v.read(), 'one:two'),
            ]);
          }
        `),
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class Service {
            constructor(public name: string) {}
          }
          export class View {
            @inject({ eager: true }) service!: Service;
            @inject('authService', { eager: false }) auth!: Service;
            read() {
              return this.service.name + ':' + this.auth.name;
            }
          }
        `)
      ]);
    });

    it('preserves eager direct field injection and zero vague overhead for eager: true under lazyInject: true', async () => {
      const { brs, diagnostics } = await transpileWithDiagnostics([
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class Service { name = 'svc'; }
          export interface IEagerOwner {
            eagerDefault: Service;
            eagerKeyed: Service;
          }
          export class EagerOnlyView implements IEagerOwner {
            @inject({ eager: true }) eagerDefault!: Service;
            @inject('eagerKey', { eager: true }) eagerKeyed!: Service;
          }
          export class MixedView {
            @inject({ eager: true }) eagerDefault!: Service;
            @inject('eagerKey', { eager: true }) eagerKeyed!: Service;
            @inject() lazyDefault!: Service;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { EagerOnlyView, IEagerOwner, Service } from './View';
          function _main() {
            const owner: IEagerOwner = new EagerOnlyView();
            const a = owner.eagerDefault;
            owner.eagerDefault = new Service();
            const b = owner['eagerKeyed'];
            owner['eagerKeyed'] = a;
            ht_return([ht_testResult(b !== undefined, true)]);
          }
        `)
      ], LAZY_INJECT_CONFIG);

      expect(brs['View.ts']).toContain('instance.eagerDefault = hs_core_ioc_inject("eagerDefault")');
      expect(brs['View.ts']).toContain('instance.eagerKeyed = hs_core_ioc_inject("eagerKey")');
      expect(brs['View.ts']).not.toContain('get_eagerDefault');
      expect(brs['View.ts']).not.toContain('get_eagerKeyed');
      expect(brs['View.ts']).toContain('instance.get_lazyDefault = function()');
      expect(brs['main.ts']).not.toContain('hs_safe_get');
      expect(brs['main.ts']).not.toContain('hs_safe_set');
      expect(brs['main.ts']).not.toContain('hs_read_interface_field');
      expect(diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage') || d.message?.includes('VagueComputedAccess'))).toEqual([]);

      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          import { MixedView, MissingEagerView, Service, EmptyIoc } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const g = GetGlobalAA();
            g.__hs_ioc = new EmptyIoc();

            let threwOnMissingEagerCtor = false;
            let errorMessage = '';
            try {
              const _bad = new MissingEagerView();
            } catch (e: any) {
              threwOnMissingEagerCtor = true;
              errorMessage = (e as Error).message;
            }

            // @ts-expect-error
            hs_core_ioc_register("eagerDefault", new Service('eager1'));
            // @ts-expect-error
            hs_core_ioc_register("eagerKey", new Service('eagerKey1'));

            const mixed = new MixedView();

            // @ts-expect-error
            hs_core_ioc_register("eagerDefault", new Service('eager2'));
            // @ts-expect-error
            hs_core_ioc_register("eagerKey", new Service('eagerKey2'));
            // @ts-expect-error
            hs_core_ioc_register("lazyDefault", new Service('lazyLate'));

            ht_return([
              ht_testResult(threwOnMissingEagerCtor, true),
              ht_testResult(errorMessage.indexOf('missing') >= 0, true),
              ht_testResult(mixed.eagerDefault.name, 'eager1'),
              ht_testResult(mixed.eagerKeyed.name, 'eagerKey1'),
              ht_testResult(mixed.lazyDefault.name, 'lazyLate'),
            ]);
          }
        `),
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class EmptyIoc {
            resolve(_key: string) {
              return undefined;
            }
          }
          export class Service {
            constructor(public name: string) {}
          }
          export class MissingEagerView {
            @inject({ eager: true }) missing!: Service;
          }
          export class MixedView {
            @inject({ eager: true }) eagerDefault!: Service;
            @inject('eagerKey', { eager: true }) eagerKeyed!: Service;
            @inject() lazyDefault!: Service;
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });
  });

  describe('lazy resolution, caching, assignment, and error deferral', () => {
    it('resolves lazily on first read and caches locally per instance when lazyInject is true', async () => {
      const { brs, diagnostics } = await transpileWithDiagnostics([
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class Service { name = 'svc'; }
          export class View {
            @inject() service!: Service;
            @inject('authService') auth!: Service;
            @inject({ eager: false }) explicitLazy!: Service;
            @inject('explicitKey', { eager: false }) explicitKeyLazy!: Service;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View } from './View';
          function _main() {
            const v = new View();
            const a = v.service;
            ht_return([ht_testResult(a !== undefined, true)]);
          }
        `)
      ], LAZY_INJECT_CONFIG);

      expect(brs['View.ts']).toContain('instance.get_service = function()');
      expect(brs['View.ts']).toContain('m.__hs_inj_service = hs_core_ioc_inject("service")');
      expect(brs['View.ts']).toContain('instance.set_service = function(value)');
      expect(brs['View.ts']).toContain('m.__hs_inj_auth = hs_core_ioc_inject("authService")');
      expect(brs['View.ts']).toContain('m.__hs_inj_explicitLazy = hs_core_ioc_inject("explicitLazy")');
      expect(brs['View.ts']).toContain('m.__hs_inj_explicitKeyLazy = hs_core_ioc_inject("explicitKey")');
      expect(brs['main.ts']).toContain('a = v.get_service()');
      expect(diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage') || d.message?.includes('VagueComputedAccess'))).toEqual([]);

      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, Service, MockIoc } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const ioc = new MockIoc();
            const g = GetGlobalAA();
            g.__hs_ioc = ioc;

            const v1 = new View();
            const v2 = new View();
            const callsAfterConstruct = ioc.resolveCalls;

            const first = new Service('first');
            const authFirst = new Service('authFirst');
            ioc.register('service', first);
            ioc.register('authService', authFirst);

            const firstRead = v1.service.name;
            const callsAfterFirstRead = ioc.resolveCalls;

            const second = new Service('second');
            ioc.register('service', second);

            const cachedRead = v1.service.name;
            const callsAfterCachedRead = ioc.resolveCalls;
            const v2Read = v2.service.name;
            const authRead = v1.auth.name;

            ht_return([
              ht_testResult(callsAfterConstruct, 0),
              ht_testResult(firstRead, 'first'),
              ht_testResult(callsAfterFirstRead, 1),
              ht_testResult(cachedRead, 'first'),
              ht_testResult(callsAfterCachedRead, 1),
              ht_testResult(v2Read, 'second'),
              ht_testResult(authRead, 'authFirst'),
            ]);
          }
        `),
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class MockIoc {
            resolveCalls = 0;
            registered: Record<string, any> = {};
            register(key: string, value: any) {
              this.registered[key] = value;
            }
            resolve(key: string) {
              this.resolveCalls = this.resolveCalls + 1;
              return this.registered[key];
            }
          }
          export class Service {
            constructor(public name: string) {}
          }
          export class View {
            @inject() service!: Service;
            @inject('authService') auth!: Service;
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('allows direct assignment before first read without touching the IoC container', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, PreAssignedView, Service, MockIoc } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const ioc = new MockIoc();
            const g = GetGlobalAA();
            g.__hs_ioc = ioc;

            const v = new View();
            const manual = new Service('manual');
            v.service = manual;
            const read1 = v.getServiceName();

            const replacement = new Service('replaced');
            v.service = replacement;
            const read2 = v.service.name;

            const pre = new PreAssignedView(new Service('ctor'));
            const preRead = pre.service.name;

            ht_return([
              ht_testResult(read1, 'manual'),
              ht_testResult(read2, 'replaced'),
              ht_testResult(preRead, 'ctor'),
              ht_testResult(ioc.resolveCalls, 0),
            ]);
          }
        `),
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class MockIoc {
            resolveCalls = 0;
            resolve(_key: string) {
              this.resolveCalls = this.resolveCalls + 1;
              return undefined;
            }
          }
          export class Service {
            constructor(public name: string) {}
          }
          export class View {
            @inject() service!: Service;
            getServiceName() {
              return this.service.name;
            }
          }
          export class PreAssignedView {
            @inject() service!: Service;
            constructor(initial: Service) {
              this.service = initial;
            }
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('does not throw during construction for a missing service until the field is read', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
          import { View, Service, EmptyIoc } from './View';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const g = GetGlobalAA();
            g.__hs_ioc = new EmptyIoc();

            const v = new View();
            const constructed = true;
            let threwOnRead = false;
            let errorMessage = '';
            try {
              const _ignored = v.missingService;
            } catch (e: any) {
              threwOnRead = true;
              errorMessage = (e as Error).message;
            }

            const late = new Service('late');
            // @ts-expect-error
            hs_core_ioc_register("missingService", late);
            const resolvedAfterRegister = v.missingService.name;

            ht_return([
              ht_testResult(constructed, true),
              ht_testResult(threwOnRead, true),
              ht_testResult(errorMessage.indexOf('missingService') >= 0, true),
              ht_testResult(resolvedAfterRegister, 'late'),
            ]);
          }
        `),
        new HsTestFile('source/View.ts', `
          ${INJECT_DECORATOR_DECL}
          export class EmptyIoc {
            resolve(_key: string) {
              return undefined;
            }
          }
          export class Service {
            constructor(public name: string) {}
          }
          export class View {
            @inject() missingService!: Service;
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });
  });

  describe('vague interface and computed access (mirrored from vague-field-usage)', () => {
    it('warns and routes interface reads and writes through hs_safe_get and hs_safe_set', async () => {
      const files = () => [
        new HsTestFile('source/IServiceOwner.ts', `
          export class Service {
            constructor(public name: string) {}
            getName() { return this.name; }
          }
          export interface IServiceOwner {
            service: Service;
          }
        `),
        new HsTestFile('source/LazyHolder.ts', `
          import { IServiceOwner, Service } from './IServiceOwner';
          ${INJECT_DECORATOR_DECL}
          export class MockIoc {
            resolveCalls = 0;
            resolve(_key: string) {
              this.resolveCalls = this.resolveCalls + 1;
              return undefined;
            }
          }
          export class LazyHolder implements IServiceOwner {
            @inject('svcKey') service!: Service;
          }
          export class EagerHolder implements IServiceOwner {
            @inject('svcKey', { eager: true }) service!: Service;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { IServiceOwner, Service } from './IServiceOwner';
          import { LazyHolder, EagerHolder, MockIoc } from './LazyHolder';

          function readViaInterface(owner: IServiceOwner): string {
            return owner.service.getName();
          }
          function readOptionalViaInterface(owner?: IServiceOwner): string | undefined {
            return owner?.service.getName();
          }
          function writeViaInterface(owner: IServiceOwner, replacement: Service): void {
            owner.service = replacement;
          }

          function _main() {
            // @ts-expect-error
            hs_core_init();
            const ioc = new MockIoc();
            const g = GetGlobalAA();
            g.__hs_ioc = ioc;

            // Write through interface BEFORE first read and BEFORE registration
            const preWritten = new LazyHolder();
            writeViaInterface(preWritten, new Service('preWritten'));
            const preWrittenViaIface = readViaInterface(preWritten);
            const preWrittenViaClass = preWritten.service.getName();
            const callsAfterPreWrite = ioc.resolveCalls;

            // Lazy resolve through interface after registration
            const lazy = new LazyHolder();
            // @ts-expect-error
            hs_core_ioc_register("svcKey", new Service('registered'));
            const eager = new EagerHolder();
            const plain: IServiceOwner = { service: new Service('plain') };

            const lazyInitial = readViaInterface(lazy);
            const eagerInitial = readViaInterface(eager);
            const plainInitial = readViaInterface(plain);

            // Reassign through interface AFTER first read
            writeViaInterface(lazy, new Service('updatedLazy'));
            writeViaInterface(plain, new Service('updatedPlain'));

            ht_return([
              ht_testResult(preWrittenViaIface, 'preWritten'),
              ht_testResult(preWrittenViaClass, 'preWritten'),
              ht_testResult(callsAfterPreWrite, 0),
              ht_testResult(lazyInitial, 'registered'),
              ht_testResult(eagerInitial, 'registered'),
              ht_testResult(plainInitial, 'plain'),
              ht_testResult(lazy.service.getName(), 'updatedLazy'),
              ht_testResult(readViaInterface(lazy), 'updatedLazy'),
              ht_testResult(readViaInterface(plain), 'updatedPlain'),
              ht_testResult(readOptionalViaInterface(lazy), 'updatedLazy'),
              ht_testResult(readOptionalViaInterface(undefined), undefined),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.some(d => d.message?.includes('VagueStateFieldUsage'))).toBe(true);
      expect(brs['main.ts']).toContain('hs_safe_get(owner, "service")');
      expect(brs['main.ts']).toContain('hs_safe_set(owner, "service", replacement)');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('warns and routes computed [] reads and writes on interfaces, classes, and subclasses through hs_safe_get/hs_safe_set', async () => {
      const files = () => [
        new HsTestFile('source/IInjectable.ts', `
          export class Service {
            constructor(public name: string) {}
          }
          export interface IInjectable {
            service: Service;
          }
        `),
        new HsTestFile('source/Classes.ts', `
          import { IInjectable, Service } from './IInjectable';
          ${INJECT_DECORATOR_DECL}
          export class EmptyIoc {
            resolve(_key: string) { return undefined; }
          }
          export class BaseInjectable implements IInjectable {
            @inject('svcKey') service!: Service;
          }
          export class SubInjectable extends BaseInjectable {
            tag = 'sub';
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { IInjectable, Service } from './IInjectable';
          import { BaseInjectable, SubInjectable, EmptyIoc } from './Classes';

          function _main() {
            // @ts-expect-error
            hs_core_init();
            const g = GetGlobalAA();
            g.__hs_ioc = new EmptyIoc();

            const fieldName = 'service';

            // Pre-assign via computed interface write before registration
            const ifaceTarget: IInjectable = new BaseInjectable();
            ifaceTarget['service'] = new Service('ifaceLiteral');
            const ifaceLiteralRead = ifaceTarget['service'].name;
            ifaceTarget[fieldName] = new Service('ifaceDynamic');
            const ifaceDynamicRead = ifaceTarget[fieldName].name;

            // Concrete class & subclass computed access after registration
            // @ts-expect-error
            hs_core_ioc_register("svcKey", new Service('fromIoc'));
            const base = new BaseInjectable();
            const baseComputedRead = base['service'].name;
            base[fieldName] = new Service('baseUpdated');
            const baseDirectAfterComputedWrite = base.service.name;

            const subView = new SubInjectable();
            const subComputedRead = subView[fieldName].name;
            subView['service'] = new Service('subUpdated');
            const subDirectAfterComputedWrite = subView.service.name;

            ht_return([
              ht_testResult(ifaceLiteralRead, 'ifaceLiteral'),
              ht_testResult(ifaceDynamicRead, 'ifaceDynamic'),
              ht_testResult(baseComputedRead, 'fromIoc'),
              ht_testResult(baseDirectAfterComputedWrite, 'baseUpdated'),
              ht_testResult(subComputedRead, 'fromIoc'),
              ht_testResult(subDirectAfterComputedWrite, 'subUpdated'),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.some(d => d.message?.includes('VagueComputedAccess'))).toBe(true);
      expect(brs['main.ts']).toContain('hs_safe_set(ifaceTarget, "service",');
      expect(brs['main.ts']).toContain('hs_safe_get(ifaceTarget, "service")');
      expect(brs['main.ts']).toContain('hs_safe_set(ifaceTarget, fieldName,');
      expect(brs['main.ts']).toContain('hs_safe_get(ifaceTarget, fieldName)');
      expect(brs['main.ts']).toContain('hs_safe_get(base, "service")');
      expect(brs['main.ts']).toContain('hs_safe_set(base, fieldName,');
      expect(brs['main.ts']).toContain('hs_safe_get(subView, fieldName)');
      expect(brs['main.ts']).toContain('hs_safe_set(subView, "service",');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('supports compound, logical, and unary updates on lazy @inject via class, interface, and computed access', async () => {
      const files = () => [
        new HsTestFile('source/ICounter.ts', `
          export interface ICounter {
            count: number;
            label?: string;
          }
        `),
        new HsTestFile('source/CounterHolder.ts', `
          import { ICounter } from './ICounter';
          ${INJECT_DECORATOR_DECL}
          export class CounterHolder implements ICounter {
            @inject('countKey') count!: number;
            @inject('labelKey') label?: string;

            bumpOwn() {
              this.count += 5;
              this.count++;
              this.count *= 2;
            }
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { ICounter } from './ICounter';
          import { CounterHolder } from './CounterHolder';

          function _main() {
            // @ts-expect-error
            hs_core_init();
            // @ts-expect-error
            hs_core_ioc_register("countKey", 10);
            // @ts-expect-error
            hs_core_ioc_register("labelKey", "initial");

            const direct = new CounterHolder();
            direct.bumpOwn(); // ((10 + 5) + 1) * 2 = 32
            direct.count += 8; // 40
            direct.count++; // 41
            direct.label ??= 'fallback';

            const viaIface: ICounter = new CounterHolder();
            viaIface.count++; // 11
            viaIface.count += 4; // 15
            viaIface['count']++; // 16
            viaIface['count'] += 4; // 20

            ht_return([
              ht_testResult(direct.count, 41),
              ht_testResult(direct.label, 'initial'),
              ht_testResult(viaIface.count, 20),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.some(d => d.message?.includes('VagueStateFieldUsage'))).toBe(true);
      expect(diagnostics.some(d => d.message?.includes('VagueComputedAccess'))).toBe(true);
      expect(brs['main.ts']).toContain('hs_safe_set(viaIface, "count", hs_value_operation(hs_safe_get(viaIface, "count"),"++"))');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('warns and routes child interfaces extending parent interfaces (single and multi-level)', async () => {
      const files = () => [
        new HsTestFile('source/IProfileData.ts', `
          export class Service {
            constructor(public name: string) {}
          }
          export interface IProfileData {
            service: Service;
          }
        `),
        new HsTestFile('source/IProfile.ts', `
          import { IProfileData } from './IProfileData';
          export interface IProfile extends IProfileData {}
          export interface IDeepProfile extends IProfile {
            tag: string;
          }
        `),
        new HsTestFile('source/SharedProfile.ts', `
          import { IDeepProfile } from './IProfile';
          import { Service } from './IProfileData';
          ${INJECT_DECORATOR_DECL}
          export class SharedProfile implements IDeepProfile {
            tag = 'deep';
            @inject('profileSvc') service!: Service;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { IDeepProfile } from './IProfile';
          import { Service } from './IProfileData';
          import { SharedProfile } from './SharedProfile';

          function _main() {
            // @ts-expect-error
            hs_core_init();
            // @ts-expect-error
            hs_core_ioc_register("profileSvc", new Service('profile'));

            const instance: IDeepProfile = new SharedProfile();
            const first = instance.service.name;
            instance.service = new Service('rebound');
            const second = instance.service.name;

            ht_return([
              ht_testResult(first, 'profile'),
              ht_testResult(second, 'rebound'),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.some(d => d.message?.includes('VagueStateFieldUsage'))).toBe(true);
      expect(brs['main.ts']).toContain('hs_safe_get(instance, "service")');
      expect(brs['main.ts']).toContain('hs_safe_set(instance, "service",');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('narrows sub-interfaces without false vague warnings or safe-access overhead when no lazy @inject class implements the sub-interface', async () => {
      const narrowFiles = () => [
        new HsTestFile('source/IBase.ts', `
          export class Service {
            constructor(public name: string) {}
          }
          export interface IBase {
            service: Service;
          }
        `),
        new HsTestFile('source/ISub.ts', `
          import { IBase } from './IBase';
          export interface ISimpleItem extends IBase {
            label: string;
          }
          export interface IDeepSimpleItem extends ISimpleItem {
            channel: string;
          }
        `),
        new HsTestFile('source/BaseHolder.ts', `
          import { IBase, Service } from './IBase';
          ${INJECT_DECORATOR_DECL}
          export class BaseHolder implements IBase {
            @inject('svcKey') service!: Service;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { Service } from './IBase';
          import { ISimpleItem, IDeepSimpleItem } from './ISub';
          import { BaseHolder } from './BaseHolder';

          function _main() {
            const _keep = BaseHolder;
            const simple: ISimpleItem = { service: new Service('simple'), label: 'a' };
            const deep: IDeepSimpleItem = { service: new Service('deep'), label: 'b', channel: 'c' };
            simple.service = new Service('simple2');
            ht_return([
              ht_testResult(simple.service.name, 'simple2'),
              ht_testResult(deep.service.name, 'deep'),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(narrowFiles(), LAZY_INJECT_CONFIG);
      expect(diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage') || d.message?.includes('VagueComputedAccess'))).toEqual([]);
      expect(brs['main.ts']).not.toContain('hs_safe_get');
      expect(brs['main.ts']).not.toContain('hs_safe_set');
      expect(brs['main.ts']).not.toContain('hs_read_interface_field');

      await transpileAndRunBrs(narrowFiles(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);

      // When a subclass extending BaseHolder DOES implement ISimpleItem, ISimpleItem becomes vague
      const implementedSubFiles = () => [
        new HsTestFile('source/IBase.ts', `
          export class Service {
            constructor(public name: string) {}
          }
          export interface IBase {
            service: Service;
          }
        `),
        new HsTestFile('source/ISub.ts', `
          import { IBase } from './IBase';
          export interface ISimpleItem extends IBase {
            label: string;
          }
        `),
        new HsTestFile('source/Holders.ts', `
          import { IBase, Service } from './IBase';
          import { ISimpleItem } from './ISub';
          ${INJECT_DECORATOR_DECL}
          export class BaseHolder implements IBase {
            @inject('svcKey') service!: Service;
          }
          export class SubItemHolder extends BaseHolder implements ISimpleItem {
            label = 'sub';
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { Service } from './IBase';
          import { ISimpleItem } from './ISub';
          import { SubItemHolder } from './Holders';

          function _main() {
            // @ts-expect-error
            hs_core_init();
            // @ts-expect-error
            hs_core_ioc_register("svcKey", new Service('inherited'));
            const item: ISimpleItem = new SubItemHolder();
            const first = item.service.name;
            item.service = new Service('reassigned');
            ht_return([
              ht_testResult(first, 'inherited'),
              ht_testResult(item.service.name, 'reassigned'),
            ]);
          }
        `)
      ];

      const subRes = await transpileWithDiagnostics(implementedSubFiles(), LAZY_INJECT_CONFIG);
      expect(subRes.diagnostics.some(d => d.message?.includes('VagueStateFieldUsage'))).toBe(true);
      expect(subRes.brs['main.ts']).toContain('hs_safe_get(item, "service")');
      expect(subRes.brs['main.ts']).toContain('hs_safe_set(item, "service",');

      await transpileAndRunBrs(implementedSubFiles(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('supports structural (non-implements) interface reads via __hs_read_<prop> function ref (not boolean getField)', async () => {
      const files = () => [
        new HsTestFile('source/Models.ts', `
          ${INJECT_DECORATOR_DECL}
          export class Service {
            constructor(public name: string) {}
          }
          export interface IStructuralOwner {
            readonly service: Service;
          }
          export class BaseStructural {
            @inject('structKey') service!: Service;
            getField(_key: string) {
              return new Service('WRONG_GETFIELD');
            }
          }
          export class SubStructural extends BaseStructural {}
          export class EagerStructural {
            @inject('structKey', { eager: true }) service!: Service;
          }
          export function readStructural(owner: IStructuralOwner): string {
            return owner.service.name;
          }
          export function readOptionalStructural(owner?: IStructuralOwner): string | undefined {
            return owner?.service.name;
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { BaseStructural, SubStructural, EagerStructural, Service, readStructural, readOptionalStructural } from './Models';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const lazyBase = new BaseStructural();
            const lazySub = new SubStructural();
            // @ts-expect-error
            hs_core_ioc_register("structKey", new Service('resolved'));
            const eager = new EagerStructural();
            ht_return([
              ht_testResult(readStructural(lazyBase), 'resolved'),
              ht_testResult(readStructural(lazySub), 'resolved'),
              ht_testResult(readStructural(eager), 'resolved'),
              ht_testResult(readStructural({ service: new Service('plain') }), 'plain'),
              ht_testResult(readOptionalStructural(lazySub), 'resolved'),
              ht_testResult(readOptionalStructural(undefined), undefined),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage'))).toEqual([]);
      expect(brs['Models.ts']).toContain('instance.__hs_read_service = instance.get_service');
      expect(brs['Models.ts']).not.toContain('instance.__hs_read_service = true');
      expect(brs['Models.ts']).toContain('hs_read_interface_field(owner, "service")');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });
  });

  describe('getter/setter expressions, cross-file ancestry, and view-model interaction (mirrored from class-getters & observable-view-model)', () => {
    it('supports method calls, property mutation, closures, and conditional/optional access on lazy @inject fields', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/Service.ts', `
          export class CounterService {
            count = 10;
            label = 'svc';
            getLabel() {
              return this.label + ':' + this.count;
            }
          }
        `),
        new HsTestFile('source/Consumer.ts', `
          import { CounterService } from './Service';
          ${INJECT_DECORATOR_DECL}
          export class Consumer {
            @inject('counterSvc') counter!: CounterService;

            exercise() {
              let snapshot = '';
              if (this.counter) {
                this.counter.count = 20;
                this.counter.count += 10;
                this.counter.count++;
                this.counter.count *= 2;
                snapshot = this.counter.getLabel();
              }
              const opt = this?.counter?.getLabel();
              const readFromClosure = () => this.counter.getLabel();
              return [snapshot, opt, readFromClosure()];
            }
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { CounterService } from './Service';
          import { Consumer } from './Consumer';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const c = new Consumer();
            // @ts-expect-error
            hs_core_ioc_register("counterSvc", new CounterService());
            const results = c.exercise();
            (c.counter as CounterService).label = 'mutated';
            ht_return([
              ht_testResult(results, ['svc:62', 'svc:62', 'svc:62']),
              ht_testResult(c.counter.getLabel(), 'mutated:62'),
              ht_testResult(c?.counter?.getLabel(), 'mutated:62'),
            ]);
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('preserves lazy @inject dispatch across multi-file class ancestry, siblings, and external callers', async () => {
      const files = () => [
        new HsTestFile('source/Base.ts', `
          ${INJECT_DECORATOR_DECL}
          export class Service {
            constructor(public name: string) {}
          }
          export class BaseModel {
            @inject('baseKey') baseService!: Service;
            readBase() {
              return this.baseService.name;
            }
          }
        `),
        new HsTestFile('source/Children.ts', `
          import { BaseModel, Service, inject } from './Base';
          export class LeftChild extends BaseModel {
            @inject('leftKey') ownService!: Service;
            readAll() {
              return this.baseService.name + ':' + this.ownService.name;
            }
          }
          export class RightChild extends BaseModel {
            @inject('rightKey') ownService!: Service;
            readAll() {
              return this.baseService.name + ':' + this.ownService.name;
            }
          }
          export class GrandChild extends LeftChild {
            readGrand() {
              return this.baseService.name + ':' + this.ownService.name;
            }
          }
        `),
        new HsTestFile('source/Caller.ts', `
          import { BaseModel, Service } from './Base';
          import { GrandChild } from './Children';
          export function swapAndRead(base: BaseModel, child: GrandChild, replacement: Service) {
            const before = base.baseService.name;
            base.baseService = replacement;
            return [before, base.baseService.name, child.baseService.name, child.ownService.name];
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { Service } from './Base';
          import { LeftChild, RightChild, GrandChild } from './Children';
          import { swapAndRead } from './Caller';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const left = new LeftChild();
            const right = new RightChild();
            const grand = new GrandChild();

            // @ts-expect-error
            hs_core_ioc_register("baseKey", new Service('base'));
            // @ts-expect-error
            hs_core_ioc_register("leftKey", new Service('left'));
            // @ts-expect-error
            hs_core_ioc_register("rightKey", new Service('right'));

            const swapped = swapAndRead(grand, grand, new Service('swappedBase'));
            ht_return([
              ht_testResult(left.readAll(), 'base:left'),
              ht_testResult(right.readAll(), 'base:right'),
              ht_testResult(grand.readGrand(), 'swappedBase:left'),
              ht_testResult(swapped, ['base', 'swappedBase', 'swappedBase', 'left']),
            ]);
          }
        `)
      ];

      const { brs, diagnostics } = await transpileWithDiagnostics(files(), LAZY_INJECT_CONFIG);
      expect(diagnostics.filter(d => d.message?.includes('VagueStateFieldUsage') || d.message?.includes('VagueComputedAccess'))).toEqual([]);
      expect(brs['Caller.ts']).toContain('base.get_baseService()');
      expect(brs['Caller.ts']).toContain('base.set_baseService(replacement)');
      expect(brs['Caller.ts']).toContain('child.get_baseService()');
      expect(brs['Caller.ts']).toContain('child.get_ownService()');

      await transpileAndRunBrs(files(), undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });

    it('dispatches lazy @inject ahead of getField/setField on observable view-model classes accessed through interfaces', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/ViewModel.ts', `
          ${INJECT_DECORATOR_DECL}
          export function observableField(target: any, propertyKey: string): void {}
          export class Service {
            constructor(public name: string) {}
          }
          export interface IViewModel {
            service: Service;
            title: string;
          }
          export class ViewModel implements IViewModel {
            private state: Record<string, any> = {};
            @inject('vmSvc') service!: Service;
            @observableField title = 'initial';

            getField(key: string) {
              return this.state[key];
            }
            setField(key: string, value: any) {
              this.state[key] = value;
            }
          }
        `),
        new HsTestFile('source/main.ts', `// hs:no-module
          import { IViewModel, ViewModel, Service } from './ViewModel';
          function _main() {
            // @ts-expect-error
            hs_core_init();
            const vm = new ViewModel();
            // @ts-expect-error
            hs_core_ioc_register("vmSvc", new Service('vmResolved'));

            const iface: IViewModel = vm;
            iface.title = 'hello';
            const resolved = iface.service.name;
            iface.service = new Service('vmSwapped');

            ht_return([
              ht_testResult(resolved, 'vmResolved'),
              ht_testResult(vm.service.name, 'vmSwapped'),
              ht_testResult(iface.service.name, 'vmSwapped'),
              ht_testResult(iface.title, 'hello'),
              ht_testResult(vm.getField('service'), undefined),
            ]);
          }
        `)
      ], undefined, true, undefined, false, LAZY_INJECT_CONFIG);
    });
  });
});
