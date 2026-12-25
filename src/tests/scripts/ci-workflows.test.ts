import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

function workflow(name: string) {
  return readFileSync(resolve(__dirname, '../../../.github/workflows', name), 'utf8');
}

const textEdit = "github.event.action == 'edited' && !github.event.changes.base";
const readyPr = "!github.event.pull_request.draft && (github.event.action != 'edited' || github.event.changes.base)";

it.each(['ci.yml', 'regression.yml'])('%s isolates required checks from label and standalone events', name => {
  const triggers = workflow(name).split('\non:\n')[1].split(/\n\S/)[0];
  expect(triggers).toContain('pull_request:');
  expect(triggers).toContain('branches: [main]');
  expect(triggers).not.toMatch(/\b(labeled|unlabeled|push|schedule|workflow_dispatch)\b/);
  for (const event of ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review', 'converted_to_draft']) {
    expect(triggers).toMatch(new RegExp(`\\b${event}\\b`));
  }
});

it.each(['ci.yml', 'regression.yml', 'npm-release.yml'])('%s keeps text edits out of the active concurrency group', name => {
  const group = workflow(name).split('\n').find(line => line.startsWith('  group: '));
  expect(group).toContain(`${textEdit} && '-metadata' || ''`);
});

it('reserves required check names for ready PRs with work to run', () => {
  const build = workflow('ci.yml');
  const regression = workflow('regression.yml');
  expect(build).toContain(`if: \${{ ${readyPr} }}`);
  expect(build).toContain(`name: \${{ ${readyPr} && 'build' || 'Skipped build' }}`);
  expect(regression).toContain(`if: \${{ ${readyPr} }}`);
  expect(regression).toContain(`if: always() && ${readyPr}`);
  expect(regression).toContain(`name: \${{ ${readyPr} && 'Full regression' || 'Skipped regression' }}`);
  expect(regression).toContain('test "${{ needs.shard.result }}" = success');
});

it('still prepares distributions for manual runs and ready PRs retargeted to main', () => {
  const distribution = workflow('npm-release.yml');
  expect(distribution).toContain(`if: github.event_name != 'pull_request' || (${readyPr})`);
  expect(distribution).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  for (const job of ['prepare', 'validate', 'packages']) {
    expect(distribution).toContain(`name: \${{ ${textEdit} && 'Skipped ${job}' || '${job}' }}`);
  }
});

it('keeps label-driven benchmarks separate from the required build', () => {
  const optional = workflow('benchmarks.yml');
  expect(optional).toContain('labeled');
  expect(optional).toContain("github.event.label.name == 'bench:in-depth'");
  expect(optional).toContain('!github.event.pull_request.draft');
  expect(optional).not.toMatch(/^\s+(?:build:|name: build$)/m);
});
