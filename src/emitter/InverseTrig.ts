import type { Call } from '../ir/index.js';
import { childChunks, createSourceNode } from './EmitUtils.js';
import type { TranspileState } from './TranspileState.js';

function centeredAsinPolynomial() {
  const center = 1 / 8;
  const degree = 18;
  const terms = 26;
  const coefficients: number[] = [];
  let centralBinomialRatio = 1;
  for (let n = 1; n <= terms; n++) {
    centralBinomialRatio = centralBinomialRatio * (2 * n - 1) / (2 * n);
    coefficients.push(centralBinomialRatio / (2 * n + 1));
  }

  const centered: number[] = [];
  for (const coefficient of coefficients.reverse()) {
    for (let i = centered.length; i > 0; i--) {
      centered[i] = centered[i - 1] + center * (centered[i] ?? 0);
    }
    centered[0] = coefficient + center * (centered[0] ?? 0);
  }

  const lines = [`  t = z - ${center}#`];
  let polynomial = `${centered[degree]}#`;
  for (let i = degree - 1; i >= 0; i--) {
    polynomial = `${centered[i]}# + t * (${polynomial})`;
    if (i % 6 === 0) {
      lines.push(`  p = ${polynomial}`);
      polynomial = 'p';
    }
  }
  return lines.join('\n');
}

// BrightScript Atn and Sqr narrow their arguments and results to Float.
function angleFunction(name: string) {
  return `
function ${name}(value, cosine)
  if value = invalid then return 0
  if value = 0
    if cosine then return ${Math.PI / 2}
    return value
  end if
  if value = 1
    if cosine then return 0
    return ${Math.PI / 2}
  end if
  if value = -1
    if cosine then return ${Math.PI}
    return -${Math.PI / 2}
  end if
  if value > 1 or value < -1
    if cosine then return hs_Math_acos(value)
    return hs_Math_asin(value)
  end if
  x = value * 1#
  reduce = x > 0.5 or x < -0.5
  if reduce
    if x < 0 then z = (1# + x) * 0.5# else z = (1# - x) * 0.5#
    y = z ^ 0.5#
  else
    y = x
    z = x * x
  end if
${centeredAsinPolynomial()}
  correction = y * (z * p)
  halfPiLow = 0.00000000000000006123233995736766#
  if reduce
    if cosine and x < 0 then return ${Math.PI} - 2# * (y + (correction - halfPiLow))
    split = y * ${2 ** 27 + 1}#
    high = split - (split - y)
    low = (z - high * high) / (y + high)
    if cosine then return 2# * (high + (low + correction))
    if y < ${Math.sqrt(1 / 80)}
      angle = ${Math.PI / 2} - (2# * (y + correction) - halfPiLow)
    else
      angle = ${Math.PI / 4} - ((2# * correction - (halfPiLow - 2# * low)) - (${Math.PI / 4} - 2# * high))
    end if
    if x < 0 then return -angle
    return angle
  end if
  if cosine then return ${Math.PI / 2} - (x + (correction - halfPiLow))
  return x + correction
end function
`;
}

export function renderInverseTrig(node: Call, state: TranspileState, method: 'asin' | 'acos') {
  const program = state.nodePath.findParent(path => path.isProgram());
  let name = program.getData<string>('inverseTrigName');
  if (!name) {
    name = `__hs_angle_${state.moduleManager.getModuleName(state.file.srcPath)}`;
    const taken = new Set<string>();
    for (const scope of state.file.bindingScopes) {
      for (const key of Object.keys(scope.bindings)) taken.add(key.toLowerCase());
    }
    while (taken.has(name.toLowerCase())) name += '_';
    program.setData('inverseTrigName', name);
    program.setData('inverseTrig', createSourceNode(node.callee, angleFunction(name)));
  }
  return createSourceNode(node, [`${name}(`, ...childChunks(node.arguments, ', '), `, ${method === 'acos'})`]);
}
