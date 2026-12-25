import ts from 'typescript';
import type { Comment, File, Node, Position } from './nodes.js';
import { traverseFast, VISITOR_KEYS } from './tree.js';

export function skipSpace(text: string, offset: number): number {
  while (offset < text.length && /\s/.test(text[offset])) offset++;
  return offset;
}

function lineCommentEnd(text: string, start: number): number {
  let end = start + 2;
  while (end < text.length && !/[\r\n\u2028\u2029]/.test(text[end])) end++;
  return end;
}

export function skipTrivia(text: string, offset: number): number {
  let start = skipSpace(text, offset);
  while (text[start] === '/') {
    if (text[start + 1] === '/') {
      start = skipSpace(text, lineCommentEnd(text, start));
    } else if (text[start + 1] === '*') {
      const end = text.indexOf('*/', start + 2);
      start = end < 0 ? text.length : skipSpace(text, end + 2);
    } else break;
  }
  return start;
}

interface Trivia {
  before: number;
  attachFrom?: number;
  after: number;
  comments: Comment[];
  attached?: boolean;
}

function previousTokenEnd(text: string, start: number) {
  while (start && /\s/.test(text[start - 1])) start--;
  return start;
}

function enclosingNode(node: Node, before: number, after: number): Node {
  for (const key of VISITOR_KEYS[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && item.start <= before && item.end >= after) return enclosingNode(item, before, after);
      }
    } else if (child && child.start <= before && child.end >= after) {
      return enclosingNode(child, before, after);
    }
  }
  return node;
}

export function attachComments(
  file: File,
  source: ts.SourceFile,
  literals: ts.Node[],
  position: (index: number) => Position
) {
  const text = source.text;
  const pattern = /\/[/*]/g;
  let match = pattern.exec(text);
  if (!match) return;
  literals.sort((a, b) => a.pos - b.pos);
  let current = 0;
  let group: Trivia;
  const groups: Trivia[] = [];
  while (match) {
    const start = match.index;
    while (current < literals.length && literals[current].end <= start) current++;
    const literal = literals[current];
    if (literal && literal.pos <= start && literal.getStart(source) <= start) {
      pattern.lastIndex = literal.end;
      match = pattern.exec(text);
      continue;
    }
    const block = match[0] === '/*';
    let end = start + 2;
    if (block) {
      const close = text.indexOf('*/', end);
      end = close === -1 ? text.length : close + 2;
    } else {
      end = lineCommentEnd(text, start);
    }
    const comment: Comment = {
      type: block ? 'CommentBlock' : 'CommentLine',
      value: text.slice(start + 2, block ? end - 2 : end),
      start,
      end,
      loc: { start: position(start), end: position(end) },
    };
    file.comments.push(comment);
    if (start !== group?.after) {
      group = { before: previousTokenEnd(text, start), after: 0, comments: [] };
      groups.push(group);
    }
    group.comments.push(comment);
    group.after = skipSpace(text, end);
    pattern.lastIndex = end;
    match = pattern.exec(text);
  }
  if (!groups.length) return;
  const starts = new Map<number, Trivia>();
  const ends = new Map<number, Trivia>();
  for (const group of groups) {
    let end = group.before;
    if (text[end - 1] === ',' && ')]}'.includes(text[group.after])) end = previousTokenEnd(text, end - 1);
    starts.set(group.after, group);
    group.attachFrom = end;
    ends.set(end, group);
  }
  let groupIndex = 0;
  traverseFast(file.program, node => {
    if (node.type === 'Program') return;
    if (!node.extra?.parenthesized) {
      while (groupIndex > 0 && groups[groupIndex - 1].after >= node.start) groupIndex--;
      while (groupIndex < groups.length && groups[groupIndex].after < node.start) groupIndex++;
      if (groupIndex === groups.length || groups[groupIndex].attachFrom > node.end) return traverseFast.skip;
    }
    const leading = starts.get(node.start);
    if (leading) {
      node.leadingComments = leading.comments;
      leading.attached = true;
      starts.delete(node.start);
    }
    if (node.extra?.parenthesized) {
      let wrapper = node.tsNode?.parent;
      while (wrapper && ts.isParenthesizedExpression(wrapper)) {
        const start = wrapper.getStart(source);
        const outside = starts.get(start);
        if (outside) {
          node.leadingComments = outside.comments.concat(node.leadingComments ?? []);
          outside.attached = true;
          starts.delete(start);
        }
        const after = ends.get(wrapper.end);
        if (after) {
          (node.trailingComments ??= []).push(...after.comments);
          after.attached = true;
          ends.delete(wrapper.end);
        }
        wrapper = wrapper.parent;
      }
    }
    if (node.type === 'Identifier' && node.typeAnnotation) return;
    const trailing = ends.get(node.end);
    if (trailing) {
      node.trailingComments = node.trailingComments
        ? trailing.comments.concat(node.trailingComments)
        : trailing.comments;
      trailing.attached = true;
      ends.delete(node.end);
    }
  });
  for (const group of groups) {
    if (!group.attached) {
      const parent = enclosingNode(file.program, group.before, group.after);
      (parent.innerComments ??= []).push(...group.comments);
    }
  }
}
