import { isAssignmentPattern, isIdentifier, isTSParameterProperty, type Identifier } from '../ir/index.js';
import { DiagnosticMessages } from '../DiagnosticMessages';
import { addTranspileDiagnostic } from '../diagnosticUtils';
import { EmissionNode } from '../interfaces';
import { HsSourceNode } from './HsSourceNode';
import { TranspileState } from './TranspileState';

// The official BrightScript reserved words
// (https://developer.roku.com/docs/references/brightscript/language/reserved-words.md)
// plus a few extras (m, mod, new, public, private, return) that the generated code
// cannot tolerate as identifiers. BrightScript is case-insensitive, so always
// check via isBrightScriptReservedWord - never index this map directly.
export const brightScriptReservedWords = {
  and: true,
  box: true,
  createobject: true,
  dim: true,
  each: true,
  else: true,
  elseif: true,
  end: true,
  endfor: true,
  endfunction: true,
  endif: true,
  endsub: true,
  endwhile: true,
  eval: true,
  exit: true,
  exitwhile: true,
  false: true,
  for: true,
  function: true,
  getglobalaa: true,
  getlastruncompileerror: true,
  getlastrunruntimeerror: true,
  goto: true,
  if: true,
  interface: true,
  invalid: true,
  let: true,
  line_num: true,
  m: true,
  mod: true,
  new: true,
  next: true,
  not: true,
  objfun: true,
  or: true,
  pos: true,
  print: true,
  private: true,
  public: true,
  rem: true,
  return: true,
  rnd: true,
  run: true,
  step: true,
  stop: true,
  sub: true,
  tab: true,
  then: true,
  to: true,
  true: true,
  type: true,
  while: true
}

export function isBrightScriptReservedWord(name: string | undefined): boolean {
  return typeof name === 'string' && brightScriptReservedWords[name.toLowerCase()] === true;
}

export function checkNameDoesNotMatchReservedWords(name: string | undefined, state: TranspileState) {
  if (isBrightScriptReservedWord(name)) {
    addTranspileDiagnostic(DiagnosticMessages.brightscriptReservedWord(name!), state, false);
  }
}

export function checkParamNamesDoNotMatchReservedWords(params: EmissionNode[], state: TranspileState) {
  for (const param of params) {
    // unwrap constructor parameter properties (private x?: T) and defaults (x = 1)
    let target: any = isTSParameterProperty(param as any) ? (param as any).parameter : param;
    if (isAssignmentPattern(target)) {
      target = target.left;
    }
    if (isIdentifier(target)) {
      checkNameDoesNotMatchReservedWords((target as Identifier).name, state);
    }
  }
}


// BrightScript's LongInteger suffix is valid only for whole decimal literals.
// Wider numbers need Double precision before JavaScript bitwise conversion.
export function formatWideNumberLiteral(value: number): string {
  if (Number.isSafeInteger(value)) return `${value}&`;
  return formatNumberLiteral(value, true);
}

export function formatNumberLiteral(value: number, forceDouble = false): string {
  const text = value.toString();
  if (!forceDouble && Number.isInteger(value)) return text;
  const [mantissa, exponent] = text.split('e');
  const digits = mantissa.replace('.', '');
  // brs-engine reads ten or more digits as a Double before checking for an exponent.
  if (digits.length >= 10) {
    if (!exponent) return forceDouble ? `${text}#` : text;
    const shift = Number(exponent);
    return shift < 0 ? `0.${'0'.repeat(-shift - 1)}${digits}#` : `${digits.padEnd(shift + 1, '0')}#`;
  }
  // Its Float stores seven significant digits after binary32 rounding and prints six.
  if (!forceDouble && Number(Math.fround(value).toPrecision(7)) === value && Number(value.toPrecision(6)) === value) {
    return text;
  }
  return exponent ? text.replace('e', 'D') : `${text}#`;
}

export const formatOperator = (op: any) => {
  if (op === '!') {
    op = 'not';
  } else if (op.startsWith('!=')) {
    op = '<>';
  } else if (op.startsWith('==')) {
    op = '=';
  } else if (op === '&&') {
    op = 'and';
  } else if (op === '??') {
    op = '??';
  } else if (op === '||') {
    op = 'or';
  } else if (op === '**') {
    op = '^';
  } else if (op === '&') {
    op = 'and';
  } else if (op === '|') {
    op = 'or';
  } else if (op === '~') {
    op = 'not ';
  } else if (['<<', '>>', '+', '-', '/', '*', '<', '>', '>=', '<='].includes(op)) {
    //same in brighterscript
  } else if (op === '>>>') {
    // Not emitted as `>>>`; BinaryExpression-utils lowers to hs_unsigned_right_shift(...).
    return '>>>'
  } else if (op === 'void') {
    return 'void';
  } else if (op === '%') {
    return 'mod';
  } else if (op === 'instanceof') {
    return 'instanceof';
  } else if (op === 'typeof') {
    return 'typeof';
  } else if (op === 'delete') {
    return 'delete';
  } else {
    console.debug('unable to recognize operator ' + op)
  }
  return op
}

export function getChunksText(chunk: unknown): string {
  if (typeof chunk === 'string') {
    return chunk;
  }
  if (chunk instanceof HsSourceNode) {
    return chunk.getText();
  }
  if (Array.isArray(chunk)) {
    return chunk.map(getChunksText).join('');
  }
  return '';
}

export interface ClosureParamUsage {
  usesScope: boolean;
  usesArguments: boolean;
  paramMode: 0 | 1 | 2 | 3;
  paramsText: string;
}

/**
 * Inspects rendered BrightScript body chunks at lexical depth 0 (skipping nested
 * `function`/`sub` scopes, string literals, and comments) to determine whether
 * the generated closure body actually reads `__hsScope` and/or `arguments`.
 */
export function detectClosureParamUsage(bodyChunks: unknown): ClosureParamUsage {
  const code = getChunksText(bodyChunks);
  let usesScope = false;
  let usesArguments = false;
  let nestedDepth = 0;
  let i = 0;
  let prevChar = '';
  let prevWordLower = '';
  let atLineStart = true;

  const isIdentStart = (ch: string) => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_';
  const isIdentChar = (ch: string) => isIdentStart(ch) || (ch >= '0' && ch <= '9');

  while (i < code.length) {
    const ch = code[i];

    if (ch === '\n' || ch === '\r') {
      i++;
      atLineStart = true;
      prevChar = '';
      prevWordLower = '';
      continue;
    }

    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }

    // BrightScript single-quote comment runs to end of line.
    if (ch === "'") {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }

    // BrightScript double-quoted string literal (escaped quotes are `""`).
    if (ch === '"') {
      i++;
      while (i < code.length) {
        if (code[i] === '"') {
          i++;
          if (code[i] === '"') {
            i++;
            continue;
          }
          break;
        }
        i++;
      }
      atLineStart = false;
      prevChar = '"';
      prevWordLower = '';
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < code.length && isIdentChar(code[j])) j++;
      const wordLower = code.slice(i, j).toLowerCase();
      // Skip optional BrightScript type suffix (&, %, !, #, $)
      let k = j;
      if (k < code.length && '&%!#$'.includes(code[k])) k++;

      // `REM` at statement start comments out the rest of the line.
      if (wordLower === 'rem' && (atLineStart || prevChar === ':')) {
        while (k < code.length && code[k] !== '\n') k++;
        i = k;
        continue;
      }

      const afterDot = prevChar === '.';
      if (!afterDot) {
        if (wordLower === 'function' || wordLower === 'sub') {
          if (prevWordLower === 'end') {
            if (nestedDepth > 0) nestedDepth--;
          } else if (prevWordLower !== 'as') {
            let look = k;
            while (look < code.length && (code[look] === ' ' || code[look] === '\t')) look++;
            if (code[look] !== ':') {
              nestedDepth++;
            }
          }
        } else if (nestedDepth === 0) {
          if (wordLower === '__hsscope') {
            usesScope = true;
          } else if (wordLower === 'arguments') {
            usesArguments = true;
          }
        }
      }

      atLineStart = false;
      prevChar = '';
      prevWordLower = wordLower;
      i = k;
      continue;
    }

    atLineStart = false;
    prevChar = ch;
    prevWordLower = '';
    i++;
  }

  const paramMode = ((usesScope ? 1 : 0) | (usesArguments ? 2 : 0)) as 0 | 1 | 2 | 3;
  const paramsText =
    paramMode === 3 ? '__hsScope, arguments'
    : paramMode === 1 ? '__hsScope'
    : paramMode === 2 ? 'arguments'
    : '';

  return { usesScope, usesArguments, paramMode, paramsText };
}

const STANDALONE_CALL_FORBIDDEN_KEYWORDS = new Set([
  'function', 'sub', 'if', 'not', 'true', 'false', 'invalid', 'new', 'return',
  'for', 'while', 'try', 'throw', 'print', 'dim', 'end', 'else', 'elseif',
  'then', 'and', 'or', 'mod', 'stop', 'goto', 'exit', 'each', 'in', 'to',
  'step', 'as', 'let', 'rem'
]);

/**
 * Returns true if `exprText` is already a valid standalone BrightScript call
 * statement of the form `ident(.prop | [idx])*(args)` with no leading call-chain
 * receiver (`f().prop()`), optional chaining (`?.`), IIFE (`(function...)()`),
 * or trailing operators.
 */
export function isValidStandaloneBrsCallStatement(exprText: string): boolean {
  const text = exprText.trim();
  if (!text) return false;

  const isIdentStart = (ch: string) => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_';
  const isIdentChar = (ch: string) => isIdentStart(ch) || (ch >= '0' && ch <= '9');

  const scanBalanced = (start: number, openChar: string, closeChar: string): number => {
    let depth = 0;
    let idx = start;
    while (idx < text.length) {
      const ch = text[idx];
      if (ch === '"') {
        idx++;
        while (idx < text.length) {
          if (text[idx] === '"') {
            idx++;
            if (text[idx] === '"') {
              idx++;
              continue;
            }
            break;
          }
          idx++;
        }
        continue;
      }
      if (ch === "'") {
        while (idx < text.length && text[idx] !== '\n') idx++;
        continue;
      }
      if (ch === openChar) {
        depth++;
      } else if (ch === closeChar) {
        depth--;
        if (depth === 0) return idx + 1;
      }
      idx++;
    }
    return -1;
  };

  if (!isIdentStart(text[0])) return false;
  let i = 1;
  while (i < text.length && isIdentChar(text[i])) i++;
  const firstIdent = text.slice(0, i).toLowerCase();
  if (STANDALONE_CALL_FORBIDDEN_KEYWORDS.has(firstIdent)) return false;

  while (i < text.length) {
    while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
    if (text[i] === '.') {
      i++;
      if (i >= text.length || !isIdentStart(text[i])) return false;
      while (i < text.length && isIdentChar(text[i])) i++;
    } else if (text[i] === '[') {
      const nextIdx = scanBalanced(i, '[', ']');
      if (nextIdx === -1) return false;
      i = nextIdx;
    } else {
      break;
    }
  }

  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
  if (text[i] !== '(') return false;
  const afterCall = scanBalanced(i, '(', ')');
  if (afterCall === -1) return false;

  // Allow trailing whitespace and BrightScript line comments after the closing ')'.
  let tail = afterCall;
  while (tail < text.length) {
    const ch = text[tail];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      tail++;
    } else if (ch === "'") {
      while (tail < text.length && text[tail] !== '\n') tail++;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Splits leading and trailing comment-only chunks away from an expression's
 * rendered chunk list so wrapping the core expression (e.g. `hs_discard(...)`)
 * never places a BrightScript `'` line comment inside the call parentheses.
 */
export function splitSurroundingCommentChunks(rawChunks: unknown): {
  leading: any[];
  core: any[];
  trailing: any[];
} {
  const list = Array.isArray(rawChunks) ? rawChunks : [rawChunks];
  const isCommentOnlyChunk = (chunk: unknown): boolean => {
    const t = getChunksText(chunk).trim();
    if (!t) return false;
    return t.split('\n').every((line) => {
      const trimmed = line.trim();
      return trimmed.length === 0 || trimmed.startsWith("'");
    });
  };
  let start = 0;
  while (start < list.length && isCommentOnlyChunk(list[start])) {
    start++;
  }
  let end = list.length;
  while (end > start && isCommentOnlyChunk(list[end - 1])) {
    end--;
  }
  return {
    leading: list.slice(0, start),
    core: list.slice(start, end),
    trailing: list.slice(end),
  };
}
