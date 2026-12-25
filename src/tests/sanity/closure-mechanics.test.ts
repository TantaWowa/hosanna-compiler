import { describe, it } from 'vitest';
import { HsTestFile } from '../../HsFile.js';
import { transpileAndRunBrs } from '../../test-utils/test-utils.js';

describe('Sanity: Closure Mechanics', async () => {

  it('sanity: keeps method receivers through selection, assignment, callbacks and bind', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/HandlerOwner.ts', `
export class HandlerOwner {
  value = 7;
  increase(n: number) { return this.value + n; }
  decrease(n: number) { return this.value - n; }
}
`),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { HandlerOwner } from './HandlerOwner';

function invoke(action: (n: number) => number) {
  return action(2);
}

function choose(owner: HandlerOwner, flag: boolean) {
  let selected: (n: number) => number;
  selected = flag ? owner.increase : owner.decrease;
  return selected(3);
}

function _main() {
  const owner = new HandlerOwner();
  const stored = (owner.increase!);
  const bound = owner.decrease.bind(owner);
  ht_return([
    ht_testResult(invoke(owner.increase), 9),
    ht_testResult(choose(owner, true), 10),
    ht_testResult(choose(owner, false), 4),
    ht_testResult(stored(4), 11),
    ht_testResult(bound(4), 3)
  ]);
}
`)
    ]);
  });

  it('sanity: basic closure functionality', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/ClosureUtils.ts', `
export function sum(a: number, b: number): number {
  return a + b;
}

export function add2(v: number): number {
  return v + 2;
}

export class TestClass {
  private value: number = 10;

  constructor() {
    const adder = () => {
      this.value += 15;
    };
    adder();
  }

  getValue(): number {
    return this.value;
  }

  createClosure(): () => number {
    const captured = 42;
    return () => captured;
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { sum, add2, TestClass } from './ClosureUtils';

function _main(){
  // Scenario 1: Basic function creation and parameter capture
  const cap = 2;
  const myFunc = function(v: number) {
    return v * 2 + sum(1, 2) + cap;
  };
  const result1 = myFunc(1); // Should be 7

  // Scenario 2: Passing functions as parameters
  const result2 = doPlus2(myFunc, 5); // Should be 15

  // Scenario 3: Capturing parameters
  const capturedFunc = createCapturer(5);
  const result3 = capturedFunc(); // Should be 5

  // Scenario 4: Modifying captured object properties (allowed)
  const modifier = createModifier();
  modifier();
  const result4 = modifier(); // Should be 22 (2 + 10 + 10)

  // Scenario 5: Block scope handling
  const blockResult = testBlockScope();
  const result5 = blockResult(); // Should return 40, not 42

  // Scenario 6: Arrow functions
  const arrowClosure = createArrowClosure(10);
  const result6 = arrowClosure(5); // Should be 15

  // Scenario 7: Class instance with closure in constructor
  const instance = new TestClass();
  const result7 = instance.getValue(); // Should be 25

  // Scenario 8: Class method returning closure
  const classClosure = instance.createClosure();
  const result8 = classClosure(); // Should be 42

  ht_return([
    ht_testResult(result1, 7),
    ht_testResult(result2, 15),
    ht_testResult(result3, 5),
    ht_testResult(result4, 22),
    ht_testResult(result5, 40),
    ht_testResult(result6, 15),
    ht_testResult(result7, 25),
    ht_testResult(result8, 42)
  ]);
}

function doPlus2(func: Function, v: number): number {
  return func(v);
}

function createCapturer(value: number): () => number {
  return () => value;
}

function createModifier() {
  const scope = { counter: 2 };
  return () => {
    scope.counter += 10;
    return scope.counter;
  };
}

function testBlockScope(): () => number {
  let result = 40;
  if (true) {
    const blockResult = 2; // Block scoped
    // blockResult = 42; // This would be block scoped
  }
  return () => result; // Should return 40
}

function createArrowClosure(base: number): (add: number) => number {
  return (add: number) => base + add;
}
      `)
    ]);
  });

  it('sanity: advanced closure patterns', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/AdvancedClosures.ts', `
export function createFunctionArray(): Array<(v: number) => number> {
  const multiplier = 2;
  return [
    (v: number) => v * multiplier,
    (v: number) => v + multiplier,
    (v: number) => v - multiplier
  ];
}

export class ClosureContainer {
  private data: number[] = [];

  addProcessor(): (value: number) => number {
    const base = this.data.length;
    return (value: number) => {
      this.data.push(value);
      return value + base;
    };
  }

  getDataLength(): number {
    return this.data.length;
  }

  getFirstData(): number | undefined {
    return this.data[0];
  }
}

export function processWithFunctions(funcs: Array<(v: number) => number>, value: number): number[] {
  return funcs.map(func => func(value));
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import { createFunctionArray, ClosureContainer, processWithFunctions } from './AdvancedClosures';

function _main(){
  // Scenario 1: Array of functions
  const funcArray = createFunctionArray();
  const result1 = funcArray[0](5); // 5 * 2 = 10
  const result2 = funcArray[1](5); // 5 + 2 = 7
  const result3 = funcArray[2](5); // 5 - 2 = 3

  // Scenario 2: Processing with function arrays
  const processed = processWithFunctions(funcArray, 10);
  const result4 = processed[0]; // 10 * 2 = 20
  const result5 = processed[1]; // 10 + 2 = 12
  const result6 = processed[2]; // 10 - 2 = 8

  // Scenario 3: Class with closure capturing this
  const container = new ClosureContainer();
  const processor = container.addProcessor();
  const result7 = processor(100); // Should add to data and return 100 + 0 = 100
  const processor2 = container.addProcessor(); // Create second processor after first call
  const result8 = processor2(200); // Should add to data and return 200 + 1 = 201
  const dataLength = container.getDataLength(); // Should be 2
  const firstData = container.getFirstData(); // Should be 100

  ht_return([
    ht_testResult(result1, 10),
    ht_testResult(result2, 7),
    ht_testResult(result3, 3),
    ht_testResult(result4, 20),
    ht_testResult(result5, 12),
    ht_testResult(result6, 8),
    ht_testResult(result7, 100),
    ht_testResult(result8, 201),
    ht_testResult(dataLength, 2),
    ht_testResult(firstData, 100)
  ]);
}
      `)
    ]);
  });

  it('sanity: closure calls leave no closure back-reference on objects or modules after return or throw', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/ClosureBackrefTarget.ts', `
export class ReceiverTarget {
  private base: number = 10;

  runReturning(): number {
    const fn = () => this.base + 5;
    return fn();
  }

  runNested(): number {
    const inner = () => this.base * 2;
    const outer = () => inner() + 1;
    return outer();
  }

  runThrowing(): number {
    const failing = () => {
      throw new Error('receiver failure');
    };
    return failing();
  }

  getBase(): number {
    return this.base;
  }

  throwFromMethod(): number {
    throw new Error('bound method failure');
  }
}

export function runModuleReturning(seed: number): number {
  const captured = { value: seed + 3 };
  const fn = () => captured.value;
  return fn();
}

export function runModuleNested(seed: number): number {
  const inner = () => seed + 1;
  const outer = () => inner() * 2;
  return outer();
}

export function runModuleThrowing(): number {
  const failing = () => {
    throw new Error('module failure');
  };
  return failing();
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import {
  ReceiverTarget,
  runModuleReturning,
  runModuleNested,
  runModuleThrowing,
} from './ClosureBackrefTarget';

function _main() {
  const target = new ReceiverTarget();
  const objReturnVal = target.runReturning();
  const objNestedVal = target.runNested();
  let objThrew = false;
  try {
    target.runThrowing();
  } catch (e) {
    objThrew = true;
  }

  const boundMethod = target.getBase.bind(target);
  const boundReturnVal = boundMethod();
  const boundThrow = target.throwFromMethod.bind(target);
  let boundThrew = false;
  try {
    boundThrow();
  } catch (e) {
    boundThrew = true;
  }

  const modReturnVal = runModuleReturning(4);
  const modNestedVal = runModuleNested(6);
  let modThrew = false;
  try {
    runModuleThrowing();
  } catch (e) {
    modThrew = true;
  }

  let objHasBackref = true;
  let modHasBackref = true;
  hs_native_roku(\`
    objHasBackref = target.DoesExist("__hsClosureInstance")
    targetMod = hs_getModuleByName("ClosureBackrefTarget")
    modHasBackref = (targetMod = invalid) or targetMod.DoesExist("__hsClosureInstance")
  \`);

  ht_return([
    ht_testResult(objReturnVal, 15, 'object closure returns value'),
    ht_testResult(objNestedVal, 21, 'nested object closures return value'),
    ht_testResult(objThrew, true, 'throwing object closure propagates error'),
    ht_testResult(boundReturnVal, 10, 'bound method returns value'),
    ht_testResult(boundThrew, true, 'throwing bound method propagates error'),
    ht_testResult(objHasBackref, false, 'target object retains no __hsClosureInstance key'),
    ht_testResult(modReturnVal, 7, 'module closure returns value'),
    ht_testResult(modNestedVal, 14, 'nested module closures return value'),
    ht_testResult(modThrew, true, 'throwing module closure propagates error'),
    ht_testResult(modHasBackref, false, 'target module retains no __hsClosureInstance key'),
  ]);
}
      `),
    ]);
  });

  it('sanity: stateless closures allocate no scope and capture no unused this', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/ClosureCaptureTarget.ts', `
const MODULE_FACTOR = 3;

export const moduleStateless = (a: number, b: number): number => a + b;
export const moduleUsingOwnConst = (n: number): number => n * MODULE_FACTOR;
export function callModuleStateless(a: number, b: number): number {
  return moduleStateless(a, b);
}
export function callModuleUsingOwnConst(n: number): number {
  return moduleUsingOwnConst(n);
}
export function moduleDouble(n: number): number {
  return n * 2;
}

export class ClosureCaptureHost {
  base: number = 10;
  keyExtractor = (x: number): number => x * 2;
  helperRef: (n: number) => number;

  constructor() {
    this.helperRef = moduleDouble;
  }

  makeStatelessArrow(): (x: number) => number {
    return (x: number) => x + 1;
  }

  makeStatelessFuncExpr(): (x: number) => number {
    return function (x: number) {
      return x + 2;
    };
  }

  makeLocalOnlyArrow(offset: number): (x: number) => number {
    return (x: number) => x + offset;
  }

  makeThisOnlyArrow(): () => number {
    return () => this.base + 5;
  }

  makeNestedThisArrow(): () => () => number {
    return () => () => this.base + 7;
  }

  makeMutatingHolderArrow(): { holder: { n: number }; inc: () => number } {
    const holder = { n: 1 };
    const inc = () => {
      holder.n += 1;
      return holder.n;
    };
    return { holder, inc };
  }
}
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import {
  ClosureCaptureHost,
  callModuleStateless,
  callModuleUsingOwnConst,
} from './ClosureCaptureTarget';

function _main() {
  const host = new ClosureCaptureHost();
  const statelessArrow = host.makeStatelessArrow();
  const statelessFunc = host.makeStatelessFuncExpr();
  const localOnly = host.makeLocalOnlyArrow(4);
  const thisOnly = host.makeThisOnlyArrow();
  const nestedThisOuter = host.makeNestedThisArrow();
  const nestedThisInner = nestedThisOuter();
  const { holder, inc } = host.makeMutatingHolderArrow();

  let statelessArrowNoCtx = false;
  let statelessArrowNoScope = false;
  let statelessFieldNoCtx = false;
  let statelessFieldNoScope = false;
  let helperRefNoCtx = false;
  let helperRefNoScope = false;
  let statelessFuncNoCtx = false;
  let statelessFuncNoScope = false;
  let localOnlyNoCtx = false;
  let localOnlyNoThisInVars = false;
  let localOnlyNoParent = false;
  let thisOnlyHasCtx = false;
  let thisOnlyNoScope = false;
  let nestedThisInnerNoScope = false;
  let modStatelessNoCtx = false;
  let modStatelessNoScope = false;

  hs_native_roku(\`
    statelessArrowNoCtx = (statelessArrow.context = invalid)
    statelessArrowNoScope = (statelessArrow.scope = invalid)
    statelessFieldNoCtx = (host.keyExtractor.context = invalid)
    statelessFieldNoScope = (host.keyExtractor.scope = invalid)
    helperRefNoCtx = (host.helperRef.context = invalid)
    helperRefNoScope = (host.helperRef.scope = invalid)
    statelessFuncNoCtx = (statelessFunc.context = invalid)
    statelessFuncNoScope = (statelessFunc.scope = invalid)
    localOnlyNoCtx = (localOnly.context = invalid)
    localOnlyNoThisInVars = (localOnly.scope <> invalid) and (not localOnly.scope.vars.DoesExist("this"))
    localOnlyNoParent = (localOnly.scope <> invalid) and (localOnly.scope.parent = invalid)
    thisOnlyHasCtx = (thisOnly.context <> invalid)
    thisOnlyNoScope = (thisOnly.scope = invalid)
    nestedThisInnerNoScope = (nestedThisInner.scope = invalid)
    targetMod = hs_getModuleByName("ClosureCaptureTarget")
    modStatelessNoCtx = (targetMod.moduleStateless.context = invalid)
    modStatelessNoScope = (targetMod.moduleStateless.scope = invalid)
  \`);

  ht_return([
    ht_testResult(statelessArrow(5), 6, 'stateless arrow executes'),
    ht_testResult(statelessArrowNoCtx, true, 'stateless arrow captures no this'),
    ht_testResult(statelessArrowNoScope, true, 'stateless arrow allocates no scope'),
    ht_testResult(host.keyExtractor(6), 12, 'stateless class field arrow executes'),
    ht_testResult(statelessFieldNoCtx, true, 'stateless class field arrow captures no this'),
    ht_testResult(statelessFieldNoScope, true, 'stateless class field arrow allocates no scope'),
    ht_testResult(host.helperRef(7), 14, 'module function ref on class executes'),
    ht_testResult(helperRefNoCtx, true, 'module function ref captures no this'),
    ht_testResult(helperRefNoScope, true, 'module function ref allocates no scope'),
    ht_testResult(statelessFunc(5), 7, 'stateless function expression executes'),
    ht_testResult(statelessFuncNoCtx, true, 'stateless function expression captures no this'),
    ht_testResult(statelessFuncNoScope, true, 'stateless function expression allocates no scope'),
    ht_testResult(localOnly(3), 7, 'local-only arrow executes'),
    ht_testResult(localOnlyNoCtx, true, 'local-only arrow captures no this'),
    ht_testResult(localOnlyNoThisInVars, true, 'local-only scope vars omit this'),
    ht_testResult(localOnlyNoParent, true, 'local-only scope has no parent'),
    ht_testResult(thisOnly(), 15, 'this-only arrow reads instance field'),
    ht_testResult(thisOnlyHasCtx, true, 'this-only arrow keeps context'),
    ht_testResult(thisOnlyNoScope, true, 'this-only arrow allocates no scope'),
    ht_testResult(nestedThisInner(), 17, 'nested arrow preserves lexical this'),
    ht_testResult(nestedThisInnerNoScope, true, 'nested this-only arrow allocates no scope'),
    ht_testResult(inc(), 2, 'captured object mutation returns incremented value'),
    ht_testResult(holder.n, 2, 'captured object mutation visible to outer scope'),
    ht_testResult(callModuleStateless(3, 4), 7, 'module stateless arrow executes'),
    ht_testResult(modStatelessNoCtx, true, 'module stateless arrow captures no module m'),
    ht_testResult(modStatelessNoScope, true, 'module stateless arrow allocates no scope'),
    ht_testResult(callModuleUsingOwnConst(5), 15, 'module arrow using own const preserves module access'),
  ]);
}
      `),
    ]);
  });

  it('sanity: nested read-only closures do not retain parent scope objects', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function makeNestedClosures(seed: number) {
  const bigPayload = { tag: 'heavy', items: [1, 2, 3] };
  const sharedCounter = { count: 0 };

  const outer = (midVal: number) => {
    const payloadLen = bigPayload.items.length;
    const innerRead = () => seed + midVal;
    const innerStateless = (x: number) => x * 3;
    const innerMutateObj = () => {
      sharedCounter.count += 1;
      return sharedCounter.count + seed;
    };
    const deep = () => {
      const localDeep = 100;
      return () => seed + midVal + localDeep;
    };
    return { payloadLen, innerRead, innerStateless, innerMutateObj, deepFn: deep() };
  };

  return { outer, sharedCounter };
}

function makeShadowedNested() {
  const x = 1;
  const readOuter = () => x;
  const mid = () => {
    const x = 20;
    return () => x;
  };
  return { readOuter, mid, inner: mid() };
}

function _main() {
  const { outer, sharedCounter } = makeNestedClosures(5);
  const res = outer(10);
  const shadowed = makeShadowedNested();

  let innerReadNoParent = false;
  let innerReadNoBigPayload = false;
  let innerReadNoCtx = false;
  let innerStatelessNoScope = false;
  let innerStatelessNoCtx = false;
  let deepNoParent = false;
  let deepNoBigPayload = false;
  let shadowMidNoScope = false;
  let shadowInnerNoParent = false;

  hs_native_roku(\`
    innerReadNoParent = (res.innerRead.scope <> invalid) and (res.innerRead.scope.parent = invalid)
    innerReadNoBigPayload = (res.innerRead.scope <> invalid) and (not res.innerRead.scope.vars.DoesExist("bigPayload")) and (not res.innerRead.scope.vars.DoesExist("this"))
    innerReadNoCtx = (res.innerRead.context = invalid)
    innerStatelessNoScope = (res.innerStateless.scope = invalid)
    innerStatelessNoCtx = (res.innerStateless.context = invalid)
    deepNoParent = (res.deepFn.scope <> invalid) and (res.deepFn.scope.parent = invalid)
    deepNoBigPayload = (res.deepFn.scope <> invalid) and (not res.deepFn.scope.vars.DoesExist("bigPayload"))
    shadowMidNoScope = (shadowed.mid.scope = invalid)
    shadowInnerNoParent = (shadowed.inner.scope <> invalid) and (shadowed.inner.scope.parent = invalid)
  \`);

  ht_return([
    ht_testResult(res.payloadLen, 3, 'outer closure uses bigPayload'),
    ht_testResult(res.innerRead(), 15, 'nested closure reads grandparent and parent values'),
    ht_testResult(innerReadNoParent, true, 'nested read-only closure retains no parent scope'),
    ht_testResult(innerReadNoBigPayload, true, 'nested read-only closure excludes unused outer vars'),
    ht_testResult(innerReadNoCtx, true, 'nested read-only closure captures no this'),
    ht_testResult(res.innerStateless(4), 12, 'nested stateless closure executes'),
    ht_testResult(innerStatelessNoScope, true, 'nested stateless closure allocates no scope'),
    ht_testResult(innerStatelessNoCtx, true, 'nested stateless closure captures no this'),
    ht_testResult(res.innerMutateObj(), 6, 'nested closure mutates shared object reference'),
    ht_testResult(sharedCounter.count, 1, 'shared object mutation visible outside'),
    ht_testResult(res.deepFn(), 115, '3-level nested closure reads all ancestor values'),
    ht_testResult(deepNoParent, true, '3-level nested closure retains no parent scope'),
    ht_testResult(deepNoBigPayload, true, '3-level nested closure excludes unused outer vars'),
    ht_testResult(shadowed.readOuter(), 1, 'sibling closure reads outer x'),
    ht_testResult(shadowed.inner(), 20, 'shadowed nested closure reads inner x'),
    ht_testResult(shadowMidNoScope, true, 'middle closure with shadowed local does not capture outer var'),
    ht_testResult(shadowInnerNoParent, true, 'shadowed nested closure retains no parent scope'),
  ]);
}
      `),
    ]);
  });

  it('sanity: @onNotification handlers create zero self-cycles before subscribing and after unsubscribing', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/NotificationClient.ts', `
export function onNotification(notificationName: string) {
  return function (_target: any, _propertyKey: string) {
    // compile-time decorator
  };
}

export enum TestNotification {
  ProfileChanged = 'test.profileChanged',
  ListUpdated = 'test.listUpdated',
}

export interface ITestNotification {
  name: string;
  data: string;
}

export class BaseNotifiedClient {
  received: string[] = [];

  @onNotification(TestNotification.ProfileChanged)
  onProfileChanged(notification: ITestNotification): void {
    this.received.push('profile:' + notification.data);
  }
}

export class SubNotifiedClient extends BaseNotifiedClient {
  @onNotification(TestNotification.ListUpdated)
  onListUpdated(notification: ITestNotification): void {
    this.received.push('list:' + notification.data);
  }
}

// Exercise the generated dynamic handler registry, including its bound closures.
// hs:disable HS-1163
export function toggleSubscription(
  target: any,
  active: boolean,
  registry: Record<string, ((n: ITestNotification) => void)[]>
): void {
  if (!target.notificationHandlers) {
    return;
  }
  for (const { name, handler } of target.notificationHandlers) {
    const key = '__handler' + name;
    if (active) {
      const existing = target[key];
      if (existing && registry[name]) {
        registry[name] = registry[name].filter((h) => h !== existing);
        delete target[key];
      }
      const bound = handler.bind(target);
      target[key] = bound;
      if (!registry[name]) {
        registry[name] = [];
      }
      registry[name].push(bound);
    } else {
      const existing = target[key];
      if (existing) {
        if (registry[name]) {
          registry[name] = registry[name].filter((h) => h !== existing);
        }
        delete target[key];
      }
    }
  }
}
// hs:enable HS-1163
      `),
      new HsTestFile('source/main.ts', `
// hs:no-module
import {
  SubNotifiedClient,
  TestNotification,
  toggleSubscription,
} from './NotificationClient';

function _main() {
  const registry: Record<string, ((n: any) => void)[]> = {};
  const client = new SubNotifiedClient();

  let initAllUnbound = false;
  let initAllNoScope = false;
  hs_native_roku(\`
    initAllUnbound = true
    initAllNoScope = true
    for each entry in client.notificationHandlers
      if entry.handler.context <> invalid then initAllUnbound = false
      if entry.handler.scope <> invalid then initAllNoScope = false
    end for
  \`);

  // Subscribe and dispatch
  toggleSubscription(client, true, registry);

  let afterSubTemplatesStillUnbound = false;
  let boundIsDistinctFromTemplate = false;
  hs_native_roku(\`
    afterSubTemplatesStillUnbound = true
    boundIsDistinctFromTemplate = true
    for each entry in client.notificationHandlers
      if entry.handler.context <> invalid then afterSubTemplatesStillUnbound = false
      boundHandler = client["__handler" + entry.name]
      if boundHandler = invalid or boundHandler._hid = entry.handler._hid then boundIsDistinctFromTemplate = false
    end for
  \`);

  for (const h of registry[TestNotification.ProfileChanged]) {
    h({ name: TestNotification.ProfileChanged, data: 'alice' });
  }
  for (const h of registry[TestNotification.ListUpdated]) {
    h({ name: TestNotification.ListUpdated, data: 'watchlist' });
  }

  // Unsubscribe and verify zero self-references remain on client
  toggleSubscription(client, false, registry);

  let afterUnsubAllUnbound = false;
  let afterUnsubNoBoundKeys = false;
  hs_native_roku(\`
    afterUnsubAllUnbound = true
    afterUnsubNoBoundKeys = true
    for each entry in client.notificationHandlers
      if entry.handler.context <> invalid or entry.handler.scope <> invalid then afterUnsubAllUnbound = false
      if client.DoesExist("__handler" + entry.name) then afterUnsubNoBoundKeys = false
    end for
  \`);

  // Re-subscribe (reuse lifecycle) and dispatch again, then unsubscribe
  toggleSubscription(client, true, registry);
  for (const h of registry[TestNotification.ProfileChanged]) {
    h({ name: TestNotification.ProfileChanged, data: 'bob' });
  }
  toggleSubscription(client, false, registry);

  let afterReuseUnsubAllUnbound = false;
  hs_native_roku(\`
    afterReuseUnsubAllUnbound = true
    for each entry in client.notificationHandlers
      if entry.handler.context <> invalid or entry.handler.scope <> invalid then afterReuseUnsubAllUnbound = false
      if client.DoesExist("__handler" + entry.name) then afterReuseUnsubAllUnbound = false
    end for
  \`);

  ht_return([
    // hs:disable-next-line HS-1163
    ht_testResult((client as any).notificationHandlers?.length, 2, 'subclass registers base and own handlers'),
    ht_testResult(initAllUnbound, true, 'handlers have no context before subscribing'),
    ht_testResult(initAllNoScope, true, 'handlers allocate no scope'),
    ht_testResult(afterSubTemplatesStillUnbound, true, 'subscribing via bind() does not mutate stored handler context'),
    ht_testResult(boundIsDistinctFromTemplate, true, 'bound handler is distinct from stored template'),
    ht_testResult(client.received.join(','), 'profile:alice,list:watchlist,profile:bob', 'notifications dispatch before and after reuse'),
    ht_testResult(afterUnsubAllUnbound, true, 'handlers remain unbound with no scope after unsubscribing'),
    ht_testResult(afterUnsubNoBoundKeys, true, 'bound handler keys removed on unsubscribe'),
    ht_testResult(afterReuseUnsubAllUnbound, true, 'zero self-cycles remain after reuse + unsubscribe'),
  ]);
}
      `),
    ]);
  });

  it('sanity: live mutable closure bindings across outer and nested closures', async () => {
    await transpileAndRunBrs([
      new HsTestFile('source/main.ts', `
// hs:no-module
function _main(){
  // Scenario 1: Direct modification of captured local updates shared live cell
  let captured = 2;
  const updateCaptured = () => {
    captured += 10;
    return captured;
  };
  const afterUpdate = updateCaptured();

  // Scenario 2: Nested closure mutating its enclosing closure's local stays isolated per invocation
  const createNested = () => {
    let nestedVar = 5;
    return () => {
      nestedVar *= 2;
      return nestedVar;
    };
  };
  const first = createNested();
  const second = createNested();

  ht_return([
    ht_testResult(afterUpdate, 12, 'closure update returns updated value'),
    ht_testResult(captured, 12, 'outer scope observes closure update'),
    ht_testResult(first(), 10, 'first nested closure call doubles local'),
    ht_testResult(first(), 20, 'second call on same nested closure keeps live cell'),
    ht_testResult(second(), 10, 'separate outer invocation has isolated live cell'),
  ]);
}
      `)
    ]);
  });
});
