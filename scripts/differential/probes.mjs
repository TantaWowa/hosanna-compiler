import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

const sdk = asyncEnabled => `
function fixtureNow()
  return 123456
end function

function fixtureDate(value)
  return { milliseconds: value }
end function

function fixtureResolvedValue(value)
  return { state: "fulfilled", value: value, reason: invalid }
end function

function fixtureResolve(value)
  p = hs_async_newPromise()
  p.resolve(value)
  return p
end function

function fixtureStatic(className, memberName)
  if className = "HsDate" and memberName = "now" then return fixtureNow
  if className = "HsPromise" and memberName = "resolve" then return ${asyncEnabled ? 'fixtureResolve' : 'fixtureResolvedValue'}
  throw "Unexpected static member"
end function

function fixtureRead()
  return 42
end function
`;

const setup = `
  m.__hsAsyncPromiseTemplate = {}
  m.__hs_class_constructors.HsDate = "fixtures.HsDate"
  m.__hs_class_constructors.HsPromise = "fixtures.HsPromise"
  if m.__hs_m = invalid then m.__hs_m = {}
  m.__hs_m.fixtures = { HsDate: fixtureDate, __hs_getStaticMember: fixtureStatic }
`;

const guardArgs = {
  text: '"café"', number: '7', array: '[1, 2]', typed: '{ id: 7 }', callback: 'fixtureRead',
  compound: '" hello "', union: '"hello"', defined: '[7]',
};

function calls({ group, id, member, probe }, module) {
  const [kind, owner, mode] = id.slice(group.length + 1).split('-');
  if (probe) return [probe.replaceAll('$module', module('main'))];
  if (group === 'hs-order') {
    if (mode === 'across') return [module('z') + '.first(7)', module('a') + '.second(7)'];
    const names = mode === 'adjacent' ? ['first', 'second'] : ['first', 'second', 'third', 'fourth'];
    return names.map(name => `${module('main')}.${name}(7)`);
  }
  if (group === 'closures' && owner === 'plain') return ['probe(7)'];
  const main = module('main');
  if (member) return [main + '.' + member];
  if (group === 'syntax') {
    const args = { loop: '[2, 3]', computed: '"key"', object: '7', void: '7', regex: '"abc"', json: '7' };
    return [`${main}.read(${args[kind] ?? ''})`];
  }
  if (group === 'narrowing') {
    assert(guardArgs[kind], `Missing narrowing input for ${kind}`);
    return [`${main}.probe(${guardArgs[kind]}, ${guardArgs[kind]})`];
  }
  if (group === 'suppression') {
    const input = owner === 'optional' ? 'fixtureRead'
      : '{ value: 7, id: 7, count: 1, label: "ok", row: { id: 7 }, rows: [{ read: fixtureRead }], update: fixtureRead }';
    return [`${main}.probe(${input})`];
  }
  if (group === 'unicode') return [main + '.probe(7, {})'];
  if (group === 'async') {
    const target = main + (owner === 'method' ? '.Task()' : '');
    return [`hs_callable_invoke(${target}, "loadValue", [7])`];
  }
  if (group === 'closures' || group === 'modules') {
    const target = owner !== 'method' ? main : main + (group === 'modules' ? '.Receiver()' : '.Holder()');
    const arg = owner === 'parameter' ? '{ n: 7 }' : '7';
    return [`hs_callable_invoke(${target}, "probe", [${arg}])`];
  }
  return [main + '.probe(7)'];
}

export function entryPoint(fixture, source) {
  const { group, id } = fixture;
  const excluded = group === 'suppression' && id.startsWith('suppression-platform-');
  const module = name => {
    const getter = source.match(new RegExp(`^function (__hs_m_${name}_\\d+\\(\\))`, 'im'))?.[1];
    assert(getter, `Missing ${name} module in ${id}`);
    return getter;
  };
  if (excluded) assert(!/^function __hs_m_/im.test(source), 'Excluded module was emitted');
  let expressions;
  if (fixture.declarations) {
    expressions = /^function __hs_m_main_\d+/im.test(source) ? [`type(${module('main')})`] : ['"no module"'];
  } else {
    expressions = excluded ? ['"platform excluded"'] : calls(fixture, module);
  }
  const asyncResult = group === 'async' || id.startsWith('severity-promise-');
  const values = expressions.map((expression, index) => {
    const name = 'observed' + index;
    const actions = [`  ${name} = ${expression}`];
    if (group === 'unicode') actions.push(
      '  encoded = CreateObject("roByteArray")', `  encoded.FromAsciiString(${name})`, `  ${name} = encoded.ToBase64String()`,
    );
    if (group === 'async') actions.push('  hs_async_drain()');
    if (asyncResult) actions.push(`  ${name} = [${name}.state, ${name}.value, ${name}.reason]`);
    if (id.startsWith('severity-weak-')) actions.push(`  ${name} = [${name}.constructorName, ${name}.size]`);
    return actions.join('\n');
  });
  return [
    'function main()', '  hs_createTypeMap()', '  hs_core_init()',
    asyncResult || /^severity-(now|date)-/.test(id) ? setup : '',
    ...values,
    `  print "RESULT:"; FormatJson([${values.map((_, index) => 'observed' + index).join(', ')}])`,
    'end function', sdk(group === 'async'),
  ].join('\n');
}

export function checkRuntime(runtime, expected) {
  const prints = runtime?.filter(s => s.startsWith('print,RESULT:'));
  if (prints?.length !== 1 || runtime.some(s => s.startsWith('error,')) ||
      runtime.filter(s => s.startsWith('end,')).join('').trim() !== 'end,EXIT_USER_NAV') {
    return 'Expected one result and a normal engine exit';
  }
  const output = prints[0].slice('print,RESULT:'.length).trim();
  let values;
  try {
    values = JSON.parse(output);
  } catch {
    return 'Invalid result JSON';
  }
  if (!Array.isArray(values) || !values.length) return 'Empty result';
  if (expected !== undefined && !isDeepStrictEqual(values, expected)) return `Expected ${JSON.stringify(expected)}, got ${output}`;
}
