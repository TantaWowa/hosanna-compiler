import type { ClassMethod, Node } from '../ir/index.js';
import type { TranspileState } from './TranspileState.js';
import { chunks, createSourceNode, type Chunks } from './EmitUtils.js';
import { HsSourceNode } from './HsSourceNode.js';
import { Op } from '../ir/instructions.js';
import { getChunksText } from './brs-utils.js';

export const optionalReceiverEntry = 'if m.__hsBorrow <> invalid then m = hs_receiver_target(m)';

export function receiverReferences(body: Chunks): HsSourceNode[] | undefined {
  const references: HsSourceNode[] = [];
  const implicit = /\b(?:m|function|sub)\b/i;
  const needsImplicitReceiver = (chunk: unknown): boolean => {
    if (typeof chunk === 'string') return implicit.test(chunk);
    if (Array.isArray(chunk)) return chunk.some(needsImplicitReceiver);
    if (!(chunk instanceof HsSourceNode)) return false;
    if (chunk.operation === Op.Receiver) {
      references.push(chunk);
      return false;
    }
    if (chunk.operation !== Op.Sequence) return chunk.operation === Op.Text && implicit.test(chunk.operand);
    if (chunk.instruction) return Object.values(chunk.instruction).some(needsImplicitReceiver);
    return chunk.chunks.some(needsImplicitReceiver);
  };
  return needsImplicitReceiver(body) ? undefined : references;
}

function receiverBindings(state: TranspileState) {
  const program = state.nodePath.findParent(path => path.isProgram());
  let reserved = program.getData<Set<string>>('receiverBindings');
  if (!reserved) {
    reserved = new Set((state.file.fileContents.match(/\b(?:__hs\w+|_[mr]_*)\b/gi) ?? []).map(name => name.toLowerCase()));
    program.setData('receiverBindings', reserved);
  }
  return reserved;
}

export function receiverAlias(state: TranspileState, base = '_m') {
  const reserved = receiverBindings(state);
  let receiver = base;
  while (reserved.has(receiver)) receiver += '_';
  return receiver;
}

function receiverPrefix(state: TranspileState) {
  const module = state.moduleManager.getModuleName(state.file.srcPath);
  const index = module.slice(module.lastIndexOf('_') + 1);
  const library = state.config.libraryMode === 'code' && state.config.libraryName
    ? state.config.libraryName.replace(/[^a-z0-9_]/gi, '_').toLowerCase() + '_'
    : '';
  return `${library}${index}_`;
}

export function receiverClassId(state: TranspileState) {
  const program = state.nodePath.findParent(path => path.isProgram());
  const ordinal = program.getData<number>('receiverClassCount') ?? 0;
  program.setData('receiverClassCount', ordinal + 1);
  return `r${receiverPrefix(state)}${ordinal}`;
}

export function receiverField(member: ClassMethod) {
  if (member.async || member.body.body.length !== 1) return;
  const statement = member.body.body[0];
  if (statement.type !== 'ReturnStatement') return;
  const expr = statement.argument;
  if (expr?.type !== 'MemberExpression' || expr.computed || expr.object.type !== 'ThisExpression' || expr.property.type !== 'Identifier') return;
  const field = expr.property.name;
  if (getChunksText(chunks(expr)) === `m.${field}`) return field;
}

type NativeReceiverMode = 'optional' | 'explicit' | 'unused';

export function receiverMethod(node: Node, state: TranspileState, build: (id: string, receiver: string) => Chunks,
  mode: NativeReceiverMode) {
  const program = state.nodePath.findParent(path => path.isProgram());
  const definitions = program.getData<HsSourceNode[]>('receiverMethods') ?? [];
  const ids = state.file.receiverMethods ??= [];
  const kind = mode === 'optional' ? 'o' : mode === 'unused' ? 'n' : 'r';
  let id = `__hs${kind}${receiverPrefix(state)}${ids.length}`;
  const reserved = receiverBindings(state);
  while (reserved.has(id) || reserved.has(`${id}_impl`) || reserved.has(`${id}_step`)) id += '_';
  const receiver = receiverAlias(state);
  if (mode !== 'unused') state.file.requiresReceiverAbi = true;
  ids.push(id);
  definitions.push(createSourceNode(node, build(id, receiver)));
  program.setData('receiverMethods', definitions);
  return id;
}

function nativeReceiverHeader(source: string): { signature: string; mode: NativeReceiverMode } | undefined {
  const start = /^(?:function|sub)\s*\(\s*/i.exec(source);
  if (!start) return;
  const from = start[0].length;
  let depth = 0;
  let receiverParameter = false;
  const parameters = source.slice(from);
  for (const match of parameters.matchAll(/"(?:[^"\r\n]|"")*"|[([{]|[)\]}]|(?:^|,)\s*m\s*=|['"\r\n]/gi)) {
    const token = match[0];
    if (token.startsWith('"') && token.length > 1) continue;
    if ('([{'.includes(token)) {
      depth++;
    } else if (')]}'.includes(token)) {
      if (depth > 0) {
        depth--;
        continue;
      }
      const suffix = /^\)(?:[ \t]+as[ \t]+\w+)?(?=[ \t]*(?:\r?\n|:|'))/i.exec(parameters.slice(match.index));
      if (!suffix) return;
      const optional = match.index > 0;
      if (optional && !/^\w+[$%&!#]?\s*=/.test(parameters)) return;
      return {
        signature: source.slice(0, from + match.index + suffix[0].length),
        mode: !optional ? 'explicit' : receiverParameter ? 'unused' : 'optional',
      };
    } else if (token.endsWith('=')) {
      if (depth === 0) receiverParameter = true;
    } else {
      return;
    }
  }
}

export function lowerNativeReceivers(text: string, node: Node, state: TranspileState) {
  if (!/\b(?:function|sub)\s*\(/i.test(text)) return text;
  const tokens = /"(?:[^"\r\n]|"")*"|'[^\r\n]*|(?:^|:)[ \t]*rem\b[^\r\n]*|\.[ \t]*(?:function|sub)\b|\bend\s*(?:function|sub)\b|\b(?:function|sub)\s*\(/gim;
  const start: number[] = [];
  let code = text;
  let offset = 0;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    if (/^(?:function|sub)/i.test(token)) {
      start.push(match.index + offset);
    } else if (/^end/i.test(token) && start.length) {
      const from = start.pop();
      const end = match.index + offset + token.length;
      const source = code.slice(from, end);
      const header = nativeReceiverHeader(source);
      if (!header) continue;
      const { mode } = header;
      const id = receiverMethod(node, state, (name, receiver) => {
        let signature = header.signature.replace(/\s*\(/, ` ${name}(`);
        if (mode === 'optional') {
          signature = signature.replace(/"(?:[^"\r\n]|"")*"|\.[ \t]*m\b|\bm\b(?![ \t]*:)/gi,
            token => token.toLowerCase() === 'm' ? 'hs_receiver_target(m)' : token);
          signature += ' : m = hs_receiver_target(m)';
        } else if (mode === 'explicit') {
          signature = signature.replace(/\(\s*\)/, `(${receiver} = invalid)`) + ' : m = hs_receiver_target(m)';
        }
        return `\n${signature}${source.slice(header.signature.length)}\n`;
      }, mode);
      code = code.slice(0, from) + id + code.slice(end);
      offset += id.length - source.length;
    }
  }
  return code;
}

export function receiverTable(methods: string[]) {
  if (!methods.length) return '';
  const moduleStart = methods[0].search(/\d+_\d+_*$/);
  const count = Math.ceil(methods.length / 32);
  const buckets = Array.from({ length: count }, (): string[] => []);
  for (const name of methods) {
    const index = parseInt(name.slice(moduleStart), 10);
    buckets[index % count].push(name);
  }
  const rows = buckets.flatMap((bucket, index) => {
    if (!bucket.length) return [];
    const lines: string[] = [];
    for (let i = 0; i < bucket.length; i += 24) lines.push(bucket.slice(i, i + 24).join(', '));
    return `if bucket = ${index} then return [\n            ${lines.join(',\n            ')}\n          ]`;
  });
  const offset = 'Function: '.length + moduleStart + 1;
  return `,
        "receiverMethods": function(token)
          bucket = val(mid(token, ${offset})) mod ${count}
          ${rows.join('\n          ')}
          return []
        end function`;
}
