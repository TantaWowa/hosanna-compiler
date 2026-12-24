import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

function workflow(name: string) {
  return readFileSync(resolve(__dirname, '../../../.github/workflows', name), 'utf8');
}

it.each(['ci.yml', 'regression.yml'])('%s isolates required checks from label and standalone events', name => {
  const triggers = workflow(name).split('\non:\n')[1].split(/\n\S/)[0];
  expect(triggers).toContain('pull_request:');
  expect(triggers).toContain('branches: [main]');
  expect(triggers).not.toMatch(/\b(labeled|unlabeled|push|schedule|workflow_dispatch)\b/);
  for (const event of ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review', 'converted_to_draft']) {
    expect(triggers).toMatch(new RegExp(`\\b${event}\\b`));
  }
});

it('keeps label-driven benchmarks separate from the required build', () => {
  const optional = workflow('benchmarks.yml');
  expect(optional).toContain('labeled');
  expect(optional).toContain("github.event.label.name == 'bench:in-depth'");
  expect(optional).toContain('!github.event.pull_request.draft');
  expect(optional).not.toMatch(/^\s+(?:build:|name: build$)/m);
});
