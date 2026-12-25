export const enum Op {
  Sequence = -1,
  Text,
  QuotedString,
  Receiver,
  Invalid,
  True,
  False,
  Assign,
  Member,
  Return,
  Newline,
  Long,
  ModuleReference,
  OptionalMember,
  Key,
  OptionalKey,
  Call,
  OptionalCall,
  Argument,
  EndCall,
  Property,
  ReturnLine,
  Infix,
  BinaryCall,
  StrictComparison,
  ReadField,
  WriteField,
  WriteObservable,
  WriteLayout,
}

const binaryFunctions = {
  '%': 'hs_remainder(',
  '<<': 'hs_left_shift(',
  '>>': 'hs_right_shift(',
  '>>>': 'hs_unsigned_right_shift(',
  '&': 'hs_bitwise_and(',
  '|': 'hs_bitwise_or(',
  '^': 'hs_bitwise_xor(',
  '===': 'hs_equal(',
  '!==': 'not hs_equal(',
};

export type BinaryCallOperator = keyof typeof binaryFunctions;

export function escapeString(str: string) {
  return str
    .replace(/"/g, '""')
    .replace(/\r\n/g, '" + chr(13) + chr(10) + "')
    .replace(/\r/g, '" + chr(13) + "')
    .replace(/\n|\\n/g, '" + chr(10) + "');
}

export function renderToken(op: Op, value: string) {
  switch (op) {
    case Op.Text: return value;
    case Op.Infix: return ' ' + value + ' ';
    case Op.BinaryCall: return binaryFunctions[value as BinaryCallOperator];
    case Op.StrictComparison: return value === '!==' ? 'not hs_strict_equal(' : 'hs_strict_equal(';
    case Op.QuotedString: return '"' + escapeString(value) + '"';
    case Op.ReadField: return value + '.getField' + value + '("';
    case Op.WriteField: return value + '.setField("';
    case Op.WriteObservable: return value + '.setObservableStateField("';
    case Op.WriteLayout: return value + '.setLayoutField' + value + '("';
    case Op.Receiver: return 'm';
    case Op.Invalid: return 'invalid';
    case Op.True: return 'true';
    case Op.False: return 'false';
    case Op.Assign: return ' = ';
    case Op.Member: return '.';
    case Op.OptionalMember: return '?.';
    case Op.Key: return '["' + value + '"]';
    case Op.OptionalKey: return '?["' + value + '"]';
    case Op.Call: return '(';
    case Op.OptionalCall: return '?(';
    case Op.Argument: return ', ';
    case Op.EndCall: return ')';
    case Op.Property: return '"' + value + '": ';
    case Op.ReturnLine:
    case Op.Return: return 'return ';
    case Op.Newline: return '\n';
    case Op.Long: return value + '&';
    case Op.ModuleReference: return '__hs_m_' + value.replace('.', '().');
    default: throw new Error('Expected a BrightScript token');
  }
}
