import assert from 'node:assert/strict';
import { corpus } from './cases.mjs';
import { additionalFocused } from './focused.mjs';
import { editCases } from './edits.mjs';
import { generatedCases } from './generated.mjs';
import { regressions } from './regressions.mjs';
import { upstreamCases } from './upstream.mjs';

export function* localCases() {
  yield* corpus();
  yield* additionalFocused();
  yield* editCases();
  yield* generatedCases();
  yield* regressions();
}

function* fullCases(root) {
  yield* localCases();
  yield* upstreamCases(root);
}

const suites = {
  legacy: corpus, focused: additionalFocused, edits: editCases, generated: generatedCases,
  regressions, upstream: upstreamCases, local: localCases, full: fullCases,
};

export function selectCases({ suite = 'local', upstream, case: id, group }) {
  assert(Object.hasOwn(suites, suite), 'Unknown suite ' + suite);
  const ids = id === undefined ? undefined : new Set([id].flat());
  const selected = [...suites[suite](upstream)].filter(t => (!ids || ids.has(t.id)) && (!group || t.group === group));
  assert(selected.length, 'No matching cases');
  assert.equal(new Set(selected.map(t => t.id)).size, selected.length, 'Duplicate fixture ID');
  if (ids) assert.equal(selected.length, ids.size, 'Some requested cases are missing');
  return selected;
}
