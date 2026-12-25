import type { Expression, PrivateName, SpreadElement } from '../ir/index.js';

const ROKU_GLOBAL_FUNCTIONS = new Set([
  'CreateObject',
  'GetGlobalAA',
  'SetGlobalAA',
  'GetInterface',
  'GetPlatform',
  'WriteAsciiFile',
  'ReadAsciiFile',
  'CopyFile',
  'DeleteFile',
  'MatchFiles',
  'ListDir',
  'Sleep',
  'RebootSystem',
  'RunGarbageCollector',
  'GetLastRunCompileError',
  'GetLastRunRuntimeError',
]);

type TypeofTarget = Expression | PrivateName | SpreadElement;

function unwrapExpression(node: TypeofTarget): TypeofTarget {
  let current = node;
  while (
    current.type === 'TSAsExpression' ||
    current.type === 'TSTypeAssertion' ||
    current.type === 'TSNonNullExpression' ||
    current.type === 'ParenthesizedExpression'
  ) {
    current = current.expression as TypeofTarget;
  }
  return current;
}

function getMemberPropertyName(node: TypeofTarget): string | undefined {
  const current = unwrapExpression(node);
  if (current.type === 'Identifier') return current.name;
  if (current.type === 'StringLiteral') return current.value;
  return undefined;
}

function isGlobalObject(node: TypeofTarget): boolean {
  const current = unwrapExpression(node);
  return current.type === 'Identifier' && (current.name === 'globalThis' || current.name === 'global');
}

export function getTypeofRokuGlobalFunctionName(node: TypeofTarget): string | undefined {
  const current = unwrapExpression(node);

  if (current.type === 'Identifier' && ROKU_GLOBAL_FUNCTIONS.has(current.name)) {
    return current.name;
  }

  if ((current.type === 'MemberExpression' || current.type === 'OptionalMemberExpression') &&
      isGlobalObject(current.object as TypeofTarget)) {
    const propertyName = getMemberPropertyName(current.property as TypeofTarget);
    if (propertyName && ROKU_GLOBAL_FUNCTIONS.has(propertyName)) {
      return propertyName;
    }
  }

  return undefined;
}
