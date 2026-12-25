import { Op, renderToken, type BinaryCallOperator } from '../ir/instructions.js';
import type { Chunks } from './EmitUtils.js';

type ResolvedBinary = {
  left: Chunks[];
  right: Chunks[];
  grouped: boolean;
} & (
  | { op: Op.Infix; operator: string }
  | { op: Op.BinaryCall; operator: BinaryCallOperator }
  | { op: Op.StrictComparison; operator: '===' | '!==' }
);

type ResolvedFieldAccess = {
  op: Op.ReadField | Op.WriteField | Op.WriteObservable | Op.WriteLayout;
  optional: boolean;
  receiver: HsSourceNode[];
  property: HsSourceNode[];
};

export type ResolvedExpression =
  | ResolvedFieldAccess
  | ResolvedBinary
  | { op: Op.Member | Op.OptionalMember; receiver: HsSourceNode[]; property: HsSourceNode[] }
  | { op: Op.Key | Op.OptionalKey; receiver: HsSourceNode[]; key: string }
  | { op: Op.Call | Op.OptionalCall; callee: HsSourceNode[]; args: Chunks[][] };

export type ResolvedStatement =
  { op: Op.Property; key: string; value: Chunks[] } | { op: Op.ReturnLine; value: Chunks[] | undefined };

export type ResolvedInstruction = ResolvedExpression | ResolvedStatement;

export function statementChunks(statement: ResolvedStatement): Chunks[] {
  switch (statement.op) {
    case Op.Property:
      return ['"', statement.key, '"', ': ', ...statement.value];
    case Op.ReturnLine:
      return ['return ', statement.value ?? 'invalid', '\n'];
  }
}

function expand(expression: ResolvedInstruction): Chunks[] {
  switch (expression.op) {
    case Op.Property:
    case Op.ReturnLine:
      return ['\\INDENT\\', statementChunks(expression)];
    case Op.ReadField:
    case Op.WriteField:
    case Op.WriteObservable:
    case Op.WriteLayout: {
      const { receiver, op, optional, property } = expression;
      return [receiver, renderToken(op, optional ? '?' : ''), property, op === Op.ReadField ? '")' : '", '];
    }
    case Op.Infix:
    case Op.BinaryCall:
    case Op.StrictComparison: {
      const { op, operator, left, right, grouped } = expression;
      const token = renderToken(op, operator);
      const open = grouped ? '(' : '';
      const close = grouped ? ')' : '';
      if (op === Op.Infix) return [open, left, token, right, close];
      if (operator === '%') return [open, token, left, ', ', right, ')', close];
      if (operator === '===' || operator === '!==') {
        const negate = operator === '!==';
        return [open, negate ? 'not ' : '', negate ? token.slice(4) : token, left, ', ', right, ')', close];
      }
      return [open, token.slice(0, -1), '(', left, ', ', right, ')', close];
    }
    case Op.Member:
    case Op.OptionalMember:
      return [expression.receiver, renderToken(expression.op, ''), expression.property];
    case Op.Key:
    case Op.OptionalKey:
      return [expression.receiver, expression.op === Op.OptionalKey ? '?' : '', '["', expression.key, '"]'];
    case Op.Call:
    case Op.OptionalCall: {
      const args: Chunks[] = [];
      for (let i = 0; i < expression.args.length; i++) {
        if (expression.args[i]) {
          args.push(expression.args[i]);
          if (i + 1 < expression.args.length) args.push(', ');
        }
      }
      return [...expression.callee, expression.op === Op.OptionalCall ? '?' : '', '(', args, ')'];
    }
  }
}

export class HsSourceNode {
  declare isIndentedNode?: boolean;
  declare instruction?: ResolvedInstruction;

  constructor(
    readonly line: number | null,
    readonly column: number | null,
    readonly source: string | null,
    private parts: Chunks[],
    public operation = Op.Sequence,
    readonly operand = ''
  ) {}

  get chunks() {
    if (!this.parts) {
      if (this.instruction) {
        this.parts = [expand(this.instruction)];
        this.instruction = undefined;
      } else {
        this.parts = [renderToken(this.operation, this.operand)];
        this.operation = Op.Sequence;
      }
    }
    return this.parts;
  }

  set chunks(value: Chunks[]) {
    this.instruction = undefined;
    this.operation = Op.Sequence;
    this.parts = value;
  }

  getText(): string {
    if (this.operation !== Op.Sequence) return renderToken(this.operation, this.operand);
    return toText(this.chunks);
  }
}

function toText(chunks: Chunks[]): string {
  let result = '';
  for (const chunk of chunks) {
    if (typeof chunk === 'string') result += chunk;
    else if (chunk instanceof HsSourceNode) result += chunk.getText();
    else if (Array.isArray(chunk)) result += toText(chunk);
  }
  return result;
}
