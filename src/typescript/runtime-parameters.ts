import ts from 'typescript';

export function runtimeParameters(parameters: readonly ts.ParameterDeclaration[]): readonly ts.ParameterDeclaration[] {
  const first = parameters[0]?.name;
  return first && ts.isIdentifier(first) && first.text === 'this' ? parameters.slice(1) : parameters;
}
