const enumMap = new Map<string, string>();
let members: Record<string, Record<string, string>> = Object.create(null);
const pendingEnumValues = new Map<string, string[][]>(); // Maps unresolved enum path to [dependentEnumName, dependentMemberName][]

enumMap.set('Math.PI', Math.PI.toString());
enumMap.set('Math.E', '2.718281828459');

export function getEnumValue(fullEnumPath: string): string | undefined {
  return enumMap.get(fullEnumPath);
}

export function getEnumMember(enumName: string, name: string) {
  return enumName === 'Math' ? enumMap.get('Math.' + name) : members[enumName]?.[name];
}

export function setEnumValue(enumName: string, memberName: string, value: string) {
  const fullPath = `${enumName}.${memberName}`;
  enumMap.set(fullPath, value);
  if (enumName !== 'Math') (members[enumName] ??= Object.create(null))[memberName] = value;

  // Check if any pending enum values were waiting for this
  if (pendingEnumValues.has(fullPath)) {
    const dependents = pendingEnumValues.get(fullPath)!;
    pendingEnumValues.delete(fullPath); // Remove from pending since we're resolving it

    // Resolve all dependent enum values
    for (const [dependentEnumName, dependentMemberName] of dependents) {
      setEnumValue(dependentEnumName, dependentMemberName, value);
    }
  }
}

// Queue a pending enum value if its dependency isn't resolved yet
export function queuePendingEnumValue(
  dependentEnumName: string,
  dependentMemberName: string,
  referencedPath: string
) {
  if (!pendingEnumValues.has(referencedPath)) {
    pendingEnumValues.set(referencedPath, []);
  }
  pendingEnumValues.get(referencedPath)!.push([dependentEnumName, dependentMemberName]);
}

export function resolveMemberExpression(node: any): string {
  if (node.type === 'MemberExpression') {
    const object = resolveMemberExpression(node.object); // Recursively resolve the object (e.g., Status)
    const property = node.property.type === 'Identifier' ? node.property.name : node.property.value;
    return `${object}.${property}`;
  } else if (node.type === 'Identifier') {
    return node.name;
  }
  throw new Error(`Cannot resolve MemberExpression: ${node.type}`);
}

export function getAllEnums(): Record<string, Record<string, string>> {
  return members;
}

// Add cleanup functions to prevent memory leaks
export function clearEnumMap() {
  enumMap.clear();
  members = Object.create(null);
  pendingEnumValues.clear();

  // Restore default values
  enumMap.set('Math.PI', Math.PI.toString());
  enumMap.set('Math.E', '2.718281828459');
}