import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile';
import { transpileAndRunBrs } from '../../test-utils/test-utils';

/**
 * Tests for IIFE identifier mismatch bug.
 *
 * When an arrow/function expression (a "function object") uses ?? or ternary
 * that triggers a synthetic IIFE, the identifiers inside that IIFE are emitted
 * as arguments[k] using the outer function's paramIndexMap. But the synthetic
 * IIFE has a different parameter list (prefixed with m, __hsCondition, etc.),
 * so arguments[0] inside the IIFE refers to the wrong slot.
 */
describe('IIFE identifier mismatch in closures', () => {

  describe('nullish coalescing (??) in closure', () => {

    it('?? with captured argument - uses argument value as fallback base', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const process = (response: any) => {
    // hs:disable-next-line HS-1163
    const status = response?.status ?? 0;
    // hs:disable-next-line HS-1163
    const text = response?.statusText ?? '';
    return { status, text };
  };

  const result1 = process({ status: 200, statusText: 'OK' });
  const result2 = process({ status: undefined, statusText: undefined });
  const result3 = process(undefined);

  ht_return([
    ht_testResult(result1.status, 200),
    ht_testResult(result1.text, 'OK'),
    ht_testResult(result2.status, 0),
    ht_testResult(result2.text, ''),
    ht_testResult(result3.status, 0),
    ht_testResult(result3.text, ''),
  ]);
}
`),
      ]);
    });

    it('?? with captured scope variable - uses scope variable as fallback base', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const defaults = { status: 0, text: '' };

  const process = (response: any) => {
    // hs:disable-next-line HS-1163
    const status = response?.status ?? defaults.status;
    // hs:disable-next-line HS-1163
    const text = response?.statusText ?? defaults.text;
    return { status, text };
  };

  const result1 = process({ status: 200, statusText: 'OK' });
  const result2 = process({ status: undefined, statusText: undefined });

  ht_return([
    ht_testResult(result1.status, 200),
    ht_testResult(result1.text, 'OK'),
    ht_testResult(result2.status, 0),
    ht_testResult(result2.text, ''),
  ]);
}
`),
      ]);
    });

  });

  describe('ternary (? :) in closure', () => {

    it('ternary with captured argument in object literal - consequent references test var (triggers IIFE)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const format = (response: any) => {
    const result = {
      // hs:disable-next-line HS-1163
      status: response?.ok ? response.status : -1,
      // hs:disable-next-line HS-1163
      text: response?.statusText ? response.statusText : 'none',
    };
    return result;
  };

  const result1 = format({ ok: true, status: 200, statusText: 'OK' });
  const result2 = format({ ok: false, status: 0, statusText: '' });
  const result3 = format(undefined);

  ht_return([
    ht_testResult(result1.status, 200),
    ht_testResult(result1.text, 'OK'),
    ht_testResult(result2.status, -1),
    ht_testResult(result2.text, 'none'),
    ht_testResult(result3.status, -1),
    ht_testResult(result3.text, 'none'),
  ]);
}
`),
      ]);
    });

    it('ternary with captured scope variable in object literal - consequent references test var (triggers IIFE)', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const prefix = '/img/';

  const getItem = (item: any) => {
    const result = {
      // hs:disable-next-line HS-1163
      path: item?.image ? prefix + item.image : '',
    };
    return result;
  };

  ht_return([
    ht_testResult(getItem({ image: 'logo.png' }).path, '/img/logo.png'),
    ht_testResult(getItem({ image: '' }).path, ''),
    ht_testResult(getItem(undefined).path, ''),
  ]);
}
`),
      ]);
    });

  });

  describe('optional member access (?.) in closure', () => {

    it('optional chaining with captured argument - reads correct value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const getName = (obj: any) => {
    // hs:disable-next-line HS-1163
    return obj?.name ?? 'unknown';
  };

  ht_return([
    ht_testResult(getName({ name: 'Alice' }), 'Alice'),
    ht_testResult(getName(undefined), 'unknown'),
    ht_testResult(getName({ name: undefined }), 'unknown'),
  ]);
}
`),
      ]);
    });

    it('optional chaining with captured scope variable - reads correct value', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const config = { defaultName: 'unknown' };

  const getName = (obj: any) => {
    // hs:disable-next-line HS-1163
    return obj?.name ?? config.defaultName;
  };

  ht_return([
    ht_testResult(getName({ name: 'Alice' }), 'Alice'),
    ht_testResult(getName(undefined), 'unknown'),
  ]);
}
`),
      ]);
    });

  });

  describe('getter/setter with ?? IIFE in closure', () => {

    it('?? IIFE slow-path with getter on argument inside object literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Config } from './Config';

function _main() {
  const build = (cfg: Config) => {
    const result = {
      label: cfg?.label ?? (cfg?.fallback ?? 'none'),
    };
    return result;
  };

  const c1 = new Config();
  c1.label = 'hello';
  c1.fallback = 'fb';

  const c2 = new Config();

  ht_return([
    ht_testResult(build(c1).label, 'hello'),
    ht_testResult(build(c2).label, 'default_fallback'),
  ]);
}
`),
        new HsTestFile('source/Config.ts', `
export class Config {
  private _label: string | undefined = undefined;
  private _fallback: string = 'default_fallback';

  get label(): string | undefined {
    return this._label;
  }
  set label(v: string | undefined) {
    this._label = v;
  }

  get fallback(): string {
    return this._fallback;
  }
  set fallback(v: string) {
    this._fallback = v;
  }
}
`),
      ]);
    });

    it('?? IIFE slow-path with getter on scope-captured variable inside object literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Config } from './Config';

function _main() {
  const defaults = new Config();

  const build = (input: any) => {
    const result = {
      // hs:disable-next-line HS-1163
      label: input?.label ?? (defaults?.fallback ?? 'none'),
    };
    return result;
  };

  ht_return([
    ht_testResult(build({ label: 'hello' }).label, 'hello'),
    ht_testResult(build({ label: undefined }).label, 'default_fallback'),
    ht_testResult(build(undefined).label, 'default_fallback'),
  ]);
}
`),
        new HsTestFile('source/Config.ts', `
export class Config {
  private _label: string | undefined = undefined;
  private _fallback: string = 'default_fallback';

  get label(): string | undefined {
    return this._label;
  }
  set label(v: string | undefined) {
    this._label = v;
  }

  get fallback(): string {
    return this._fallback;
  }
  set fallback(v: string) {
    this._fallback = v;
  }
}
`),
      ]);
    });

  });

  describe('getter/setter with ternary IIFE in closure', () => {

    it('ternary IIFE slow-path with getter on argument inside object literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Config } from './Config';

function _main() {
  const build = (cfg: Config) => {
    const result = {
      display: cfg?.label ? cfg.label : cfg?.fallback,
    };
    return result;
  };

  const c1 = new Config();
  c1.label = 'hello';

  const c2 = new Config();

  ht_return([
    ht_testResult(build(c1).display, 'hello'),
    ht_testResult(build(c2).display, 'default_fallback'),
  ]);
}
`),
        new HsTestFile('source/Config.ts', `
export class Config {
  private _label: string | undefined = undefined;
  private _fallback: string = 'default_fallback';

  get label(): string | undefined {
    return this._label;
  }
  set label(v: string | undefined) {
    this._label = v;
  }

  get fallback(): string {
    return this._fallback;
  }
  set fallback(v: string) {
    this._fallback = v;
  }
}
`),
      ]);
    });

    it('ternary IIFE slow-path with getter on scope-captured variable inside object literal', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Config } from './Config';

function _main() {
  const defaults = new Config();
  defaults.fallback = 'scope_fb';

  const build = (input: any) => {
    const result = {
      // hs:disable-next-line HS-1163
      display: input?.label ? input.label : defaults.fallback,
    };
    return result;
  };

  ht_return([
    ht_testResult(build({ label: 'hello' }).display, 'hello'),
    ht_testResult(build({ label: '' }).display, 'scope_fb'),
    ht_testResult(build(undefined).display, 'scope_fb'),
  ]);
}
`),
        new HsTestFile('source/Config.ts', `
export class Config {
  private _label: string | undefined = undefined;
  private _fallback: string = 'default_fallback';

  get label(): string | undefined {
    return this._label;
  }
  set label(v: string | undefined) {
    this._label = v;
  }

  get fallback(): string {
    return this._fallback;
  }
  set fallback(v: string) {
    this._fallback = v;
  }
}
`),
      ]);
    });

  });

  describe('setter mutation inside IIFE in closure', () => {

    it('setter assignment inside arrow with ?? IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const update = (c: Counter) => {
    const old = c?.count ?? 0;
    c.count = 99;
    return { old, updated: c.count };
  };

  const counter = new Counter();
  counter.count = 5;
  const result = update(counter);

  ht_return([
    ht_testResult(result.old, 5),
    ht_testResult(result.updated, 99),
    ht_testResult(counter.count, 99),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }
}
`),
      ]);
    });

    it('setter assignment inside arrow with ternary IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const update = (c: Counter) => {
    const result = {
      display: c?.count ? 'has count' : 'no count',
    };
    c.count = 42;
    return result;
  };

  const counter = new Counter();
  counter.count = 10;
  const result = update(counter);

  ht_return([
    ht_testResult(result.display, 'has count'),
    ht_testResult(counter.count, 42),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }
}
`),
      ]);
    });

  });

  describe('compound assignment (+=) on getter/setter inside IIFE in closure', () => {

    it('+= on getter/setter with ?? IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const bump = (c: Counter) => {
    const bonus = c?.bonus ?? 0;
    c.count += 10;
    return { bonus, count: c.count };
  };

  const counter = new Counter();
  counter.count = 5;
  counter.bonus = 3;
  const result = bump(counter);

  ht_return([
    ht_testResult(result.bonus, 3),
    ht_testResult(result.count, 15),
    ht_testResult(counter.count, 15),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;
  private _bonus: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }

  get bonus(): number {
    return this._bonus;
  }
  set bonus(v: number) {
    this._bonus = v;
  }
}
`),
      ]);
    });

    it('+= on getter/setter with ternary IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const bump = (c: Counter) => {
    const result = {
      label: c?.count ? 'has count' : 'no count',
    };
    c.count += 20;
    return result;
  };

  const counter = new Counter();
  counter.count = 5;
  const result = bump(counter);

  ht_return([
    ht_testResult(result.label, 'has count'),
    ht_testResult(counter.count, 25),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }
}
`),
      ]);
    });

    it('+= on getter/setter inside object literal with ?? IIFE slow-path', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const process = (c: Counter) => {
    c.count += 5;
    const result = {
      value: c?.count ?? (c?.bonus ?? 0),
    };
    return result;
  };

  const counter = new Counter();
  counter.count = 10;
  counter.bonus = 2;
  const result = process(counter);

  ht_return([
    ht_testResult(result.value, 15),
    ht_testResult(counter.count, 15),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;
  private _bonus: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }

  get bonus(): number {
    return this._bonus;
  }
  set bonus(v: number) {
    this._bonus = v;
  }
}
`),
      ]);
    });

    it('+= on getter/setter inside object literal with ternary IIFE slow-path', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { Counter } from './Counter';

function _main() {
  const process = (c: Counter) => {
    c.count += 7;
    const result = {
      display: c?.count ? 'count: ' + c.count : 'empty',
    };
    return result;
  };

  const counter = new Counter();
  counter.count = 3;
  const result = process(counter);

  ht_return([
    ht_testResult(result.display, 'count: 10'),
    ht_testResult(counter.count, 10),
  ]);
}
`),
        new HsTestFile('source/Counter.ts', `
export class Counter {
  private _count: number = 0;

  get count(): number {
    return this._count;
  }
  set count(v: number) {
    this._count = v;
  }
}
`),
      ]);
    });

  });

  describe('@state fields with ?? and ternary IIFE in closure', () => {

    const stateViewFile = new HsTestFile('source/StateView.ts', `
export function state(target: any, propertyKey: string): void {
}

export class StateView {
  state: Record<string, any> = {
    title: 'default',
    count: 0,
    active: false,
  };

  @state title: string = 'default';
  @state count: number = 0;
  @state active: boolean = false;

  getField(field: string) {
    return this.state[field];
  }
  setField(field: string, value: any) {
    this.state[field] = value;
  }
  makeDirty(field: string) {
  }
}
`);

    it('@state read with ?? IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const render = (view: StateView) => {
    const result = {
      label: view?.title ?? (view?.count ?? -1),
    };
    return result;
  };

  const v = new StateView();
  v.title = 'hello';
  const r1 = render(v);

  const v2 = new StateView();
  const r2 = render(v2);

  ht_return([
    ht_testResult(r1.label, 'hello'),
    ht_testResult(r2.label, 'default'),
  ]);
}
`),
        stateViewFile,
      ]);
    });

    it('@state write with ?? IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const update = (view: StateView) => {
    const old = view?.title ?? 'none';
    view.title = 'updated';
    return old;
  };

  const v = new StateView();
  v.title = 'original';
  const old = update(v);

  ht_return([
    ht_testResult(old, 'original'),
    ht_testResult(v.title, 'updated'),
  ]);
}
`),
        stateViewFile,
      ]);
    });

    it('@state += with ?? IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const bump = (view: StateView) => {
    const label = view?.title ?? (view?.active ? 'active' : 'inactive');
    view.count += 10;
    return { label, count: view.count };
  };

  const v = new StateView();
  v.title = 'hi';
  v.count = 5;
  const result = bump(v);

  ht_return([
    ht_testResult(result.label, 'hi'),
    ht_testResult(result.count, 15),
    ht_testResult(v.count, 15),
  ]);
}
`),
        stateViewFile,
      ]);
    });

    it('@state read with ternary IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const render = (view: StateView) => {
    const result = {
      display: view?.title ? view.title : 'fallback',
    };
    return result;
  };

  const v = new StateView();
  v.title = 'hello';
  const r1 = render(v);

  const v2 = new StateView();
  v2.title = '';
  const r2 = render(v2);

  ht_return([
    ht_testResult(r1.display, 'hello'),
    ht_testResult(r2.display, 'fallback'),
  ]);
}
`),
        stateViewFile,
      ]);
    });

    it('@state write with ternary IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const toggle = (view: StateView) => {
    const result = {
      was: view?.active ? 'active' : 'inactive',
    };
    view.active = !view.active;
    return result;
  };

  const v = new StateView();
  v.active = true;
  const r1 = toggle(v);

  ht_return([
    ht_testResult(r1.was, 'active'),
    ht_testResult(v.active, false),
  ]);
}
`),
        stateViewFile,
      ]);
    });

    it('@state += with ternary IIFE slow-path on argument', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
import { StateView } from './StateView';

function _main() {
  const increment = (view: StateView) => {
    const result = {
      label: view?.count ? 'count: ' + view.count : 'zero',
    };
    view.count += 7;
    return result;
  };

  const v = new StateView();
  v.count = 3;
  const result = increment(v);

  ht_return([
    ht_testResult(result.label, 'count: 3'),
    ht_testResult(v.count, 10),
  ]);
}
`),
        stateViewFile,
      ]);
    });

  });

  describe('complex real-world scenario', () => {

    it('reproduces the original fetch response pattern with ?? in arrow function', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const buildResponse = (response: any) => {
    const responseObj: any = {
      // hs:disable-next-line HS-1163
      ok: response?.ok ?? (response?.status >= 200 && response?.status < 300),
      // hs:disable-next-line HS-1163
      status: response?.status ?? 0,
      // hs:disable-next-line HS-1163
      statusText: response?.statusText ?? '',
    };
    return responseObj;
  };

  const r1 = buildResponse({ ok: true, status: 200, statusText: 'OK' });
  const r2 = buildResponse({ ok: undefined, status: 204, statusText: 'No Content' });
  const r3 = buildResponse(undefined);

  ht_return([
    // hs:disable-next-line HS-1163
    ht_testResult(r1.ok, true),
    // hs:disable-next-line HS-1163
    ht_testResult(r1.status, 200),
    // hs:disable-next-line HS-1163
    ht_testResult(r1.statusText, 'OK'),
    // hs:disable-next-line HS-1163
    ht_testResult(r2.ok, true),
    // hs:disable-next-line HS-1163
    ht_testResult(r2.status, 204),
    // hs:disable-next-line HS-1163
    ht_testResult(r2.statusText, 'No Content'),
    // hs:disable-next-line HS-1163
    ht_testResult(r3.ok, false),
    // hs:disable-next-line HS-1163
    ht_testResult(r3.status, 0),
    // hs:disable-next-line HS-1163
    ht_testResult(r3.statusText, ''),
  ]);
}
`),
      ]);
    });

  });

  describe('logical && inside ?? IIFE in closure', () => {

    it('?? with && fallback on argument - evaluates logical AND correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const checkStatus = (response: any) => {
    // hs:disable-next-line HS-1163
    const ok = response?.ok ?? (response?.status >= 200 && response?.status < 300);
    return ok;
  };

  ht_return([
    ht_testResult(checkStatus({ ok: true, status: 200 }), true),
    ht_testResult(checkStatus({ ok: false, status: 200 }), false),
    ht_testResult(checkStatus({ ok: undefined, status: 200 }), true),
    ht_testResult(checkStatus({ ok: undefined, status: 404 }), false),
    ht_testResult(checkStatus({ ok: undefined, status: 99 }), false),
    ht_testResult(checkStatus(undefined), false),
  ]);
}
`),
      ]);
    });

    it('?? with && fallback in object literal on argument - evaluates correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const buildResult = (response: any) => {
    const result = {
      // hs:disable-next-line HS-1163
      ok: response?.ok ?? (response?.status >= 200 && response?.status < 300),
      // hs:disable-next-line HS-1163
      status: response?.status ?? 0,
    };
    return result;
  };

  const r1 = buildResult({ ok: true, status: 200 });
  const r2 = buildResult({ ok: undefined, status: 204 });
  const r3 = buildResult({ ok: undefined, status: 404 });
  const r4 = buildResult(undefined);

  ht_return([
    ht_testResult(r1.ok, true),
    ht_testResult(r1.status, 200),
    ht_testResult(r2.ok, true),
    ht_testResult(r2.status, 204),
    ht_testResult(r3.ok, false),
    ht_testResult(r3.status, 404),
    ht_testResult(r4.ok, false),
    ht_testResult(r4.status, 0),
  ]);
}
`),
      ]);
    });

    it('?? with || fallback on argument - evaluates logical OR correctly', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const getLabel = (item: any) => {
    // hs:disable-next-line HS-1163
    const label = item?.title ?? (item?.name || 'anonymous');
    return label;
  };

  ht_return([
    ht_testResult(getLabel({ title: 'hello' }), 'hello'),
    ht_testResult(getLabel({ title: undefined, name: 'bob' }), 'bob'),
    ht_testResult(getLabel({ title: undefined, name: '' }), 'anonymous'),
    ht_testResult(getLabel(undefined), 'anonymous'),
  ]);
}
`),
      ]);
    });

  });

  describe('ternary with optional parameter indexing', () => {

    it('ternary on optional array param - does not crash when undefined', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
function _main() {
  const initializeWithDataSource = (restoreIndices?: [number, number]) => {
    const result = {
      restoreRow: restoreIndices ? restoreIndices[0] : -1,
      restoreCol: restoreIndices ? restoreIndices[1] : -1,
    };
    return result;
  };

  const r1 = initializeWithDataSource([5, 10]);
  const r2 = initializeWithDataSource(undefined);
  const r3 = initializeWithDataSource();

  ht_return([
    ht_testResult(r1.restoreRow, 5),
    ht_testResult(r1.restoreCol, 10),
    ht_testResult(r2.restoreRow, -1),
    ht_testResult(r2.restoreCol, -1),
    ht_testResult(r3.restoreRow, -1),
    ht_testResult(r3.restoreCol, -1),
  ]);
}
`),
      ]);
    });

    it('ternary on optional param in class method - does not crash when called without args', async () => {
      await transpileAndRunBrs([
        new HsTestFile('source/main.ts', `// hs:no-module
class DataSource {
  initializeWithDataSource(restoreIndices?: [number, number]) {
    const result = {
      restoreRow: restoreIndices ? restoreIndices[0] : -1,
      restoreCol: restoreIndices ? restoreIndices[1] : -1,
    };
    return result;
  }
}

function _main() {
  const ds = new DataSource();
  const r1 = ds.initializeWithDataSource([3, 7]);
  const r2 = ds.initializeWithDataSource(undefined);
  const r3 = ds.initializeWithDataSource();

  ht_return([
    ht_testResult(r1.restoreRow, 3),
    ht_testResult(r1.restoreCol, 7),
    ht_testResult(r2.restoreRow, -1),
    ht_testResult(r2.restoreCol, -1),
    ht_testResult(r3.restoreRow, -1),
    ht_testResult(r3.restoreCol, -1),
  ]);
}
`),
      ]);
    });

  });

});
