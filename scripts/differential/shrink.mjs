import assert from 'node:assert/strict';
import ts from 'typescript';

function tokens(text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text);
  const result = [];
  let start = 0;
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    const end = scanner.getTextPos();
    result.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) result.push(text.slice(start));
  return result;
}

async function minimize(items, keep) {
  let size = Math.ceil(items.length / 2);
  while (size > 0) {
    let index = 0;
    while (index < items.length) {
      const attempt = items.slice(0, index).concat(items.slice(index + size));
      if (await keep(attempt)) {
        items = attempt;
        if (size === 1) index = 0;
      } else {
        index += size;
      }
    }
    size = Math.floor(size / 2);
  }
  return items;
}

export async function shrink(files, reproduces) {
  let current = { ...files };
  const seen = new Map();
  const keep = async attempt => {
    const key = JSON.stringify(attempt);
    if (!seen.has(key)) seen.set(key, await reproduces(attempt));
    return seen.get(key);
  };
  assert(await keep(current), 'Original case did not reproduce');
  let start;
  do {
    start = JSON.stringify(current);
    const names = await minimize(Object.keys(current), keys =>
      keys.length && keep(Object.fromEntries(keys.map(k => [k, current[k]]))));
    current = Object.fromEntries(names.map(k => [k, current[k]]));
    for (const split of [text => text.split(/(?<=\n)/), tokens, text => [...text]]) {
      let prior;
      do {
        prior = JSON.stringify(current);
        for (const name of names) {
          const parts = await minimize(split(current[name]), xs => keep({ ...current, [name]: xs.join('') }));
          current[name] = parts.join('');
        }
      } while (JSON.stringify(current) !== prior);
    }
  } while (JSON.stringify(current) !== start);
  return { files: current, trials: seen.size };
}
