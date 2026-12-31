import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { verifyPrCheck } from '../../../scripts/verify-pr-check.mjs';

function workflow(name: string) {
  return readFileSync(resolve(__dirname, '../../../.github/workflows', name), 'utf8');
}

const textEdit = "github.event.action == 'edited' && !github.event.changes.base";
const sameSourceEdit = `${textEdit} && github.event.pull_request.head.repo.id == github.event.repository.id`;
const readyPr = "!github.event.pull_request.draft && (github.event.action != 'edited' || github.event.changes.base || github.event.pull_request.head.repo.id != github.event.repository.id)";
const verifyEdit = `!github.event.pull_request.draft && ${sameSourceEdit}`;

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
  expect(group).toContain(`${name === 'npm-release.yml' ? textEdit : sameSourceEdit} && '-metadata' || ''`);
});

it.each([['ci.yml', 'build'], ['regression.yml', 'Full regression']])('%s verifies the original check on text edits', (file, check) => {
  const source = workflow(file);
  expect(source).toContain(`run-name: "\${{ ${sameSourceEdit} && 'Verify' || 'Check' }} PR #\${{ github.event.number }}"`);
  expect(source).toContain(`if: \${{ !cancelled() && ${verifyEdit} }}`);
  expect(source).toContain(`name: \${{ ${verifyEdit} && '${check}' || 'Skipped verification' }}`);
  expect(source).toContain(`run: node scripts/verify-pr-check.mjs ${file}`);
  expect(source).toContain('actions: read');
  expect(source).not.toMatch(/: write|pull_request_target/);
});

it('reserves the compiler and all regression shards for real validation', () => {
  const build = workflow('ci.yml');
  const regression = workflow('regression.yml');
  expect(build).toContain(`if: \${{ !cancelled() && ${readyPr} }}`);
  expect(build).toContain(`name: \${{ ${readyPr} && 'build' || 'Skipped build' }}`);
  expect(regression).toContain(`if: \${{ !cancelled() && needs.route.result != 'failure' && ${readyPr} }}`);
  expect(regression).toContain(`if: always() && ${readyPr}`);
  expect(regression).toContain(`name: \${{ ${readyPr} && 'Full regression' || 'Skipped regression' }}`);
  expect(regression).toContain('test "${{ needs.shard.result }}" = success');
  expect(regression).toContain("--maxWorkers=${{ runner.environment == 'self-hosted' && 8 || 2 }}");
});

const repo = { id: 10, full_name: 'example/compiler' };
const pr = { number: 42, draft: false, base: { ref: 'main', repo }, head: { sha: 'a'.repeat(40), repo } };
const edit = { action: 'edited', changes: { body: { from: 'old' } }, pull_request: pr };
const run = {
  id: 3, run_number: 3, display_title: 'Check PR #42', event: 'pull_request', path: '.github/workflows/ci.yml',
  head_sha: pr.head.sha, head_repository: repo, pull_requests: [pr], status: 'completed', conclusion: 'success',
  html_url: 'https://github.com/example/compiler/actions/runs/3',
};

function result(name: string, ...steps: string[]) {
  return {
    name, run_id: run.id, head_sha: pr.head.sha, conclusion: 'success',
    steps: steps.map(name => ({ name, conclusion: 'success' })),
  };
}

const build = result('build', 'Run linter', 'Type check', 'Run runtime benchmarks');

function responses(...values: unknown[]) {
  return vi.fn(async () => Response.json(values.shift()));
}

it('waits for the latest real build without trusting other verifications', async () => {
  const verify = { ...run, display_title: 'Verify PR #42', id: 4, run_number: 4 };
  const older = { ...run, id: 1, run_number: 1 };
  const request = responses(
    { workflow_runs: [verify, older, { ...run, status: 'in_progress', conclusion: null }] },
    { workflow_runs: [verify, older, run] },
    { jobs: [build] },
  );
  const wait = vi.fn();
  await expect(verifyPrCheck('ci.yml', edit, 'token', request, wait)).resolves.toBe(run.html_url);
  expect(wait).toHaveBeenCalledOnce();
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('/actions/runs/3/jobs'), expect.anything());
});

it.each(['failure', 'cancelled', 'skipped'])('rejects a newer %s even with an older success', async conclusion => {
  const request = responses({ workflow_runs: [{ ...run, run_number: 1 }, { ...run, conclusion }] });
  await expect(verifyPrCheck('ci.yml', edit, 'token', request)).rejects.toThrow(conclusion);
});

it.each([
  [],
  [{ ...run, display_title: 'Verify PR #42' }],
  [{ ...run, event: 'push' }],
  [{ ...run, path: '.github/workflows/regression.yml' }],
  [{ ...run, head_sha: 'b'.repeat(40) }],
  [{ ...run, head_repository: { id: 11 } }],
  [{ ...run, pull_requests: [{ ...pr, number: 43 }] }],
  [{ ...run, pull_requests: [{ ...pr, base: { ...pr.base, ref: 'other' } }] }],
].map(workflow_runs => ({ workflow_runs })))('rejects missing or unrelated runs %#', async page => {
  await expect(verifyPrCheck('ci.yml', edit, 'token', responses(page))).rejects.toThrow('No matching');
});

it.each([
  { ...build, run_id: 2 },
  { ...build, head_sha: 'b'.repeat(40) },
  { ...build, conclusion: 'failure' },
  result('build', 'Run linter', 'Type check'),
  result('build', 'Run node scripts/verify-pr-check.mjs ci.yml'),
])('requires a successful original build with its benchmarks %#', async job => {
  const request = responses({ workflow_runs: [run] }, { jobs: [job] });
  await expect(verifyPrCheck('ci.yml', edit, 'token', request)).rejects.toThrow('successful build');
});

it('checks all regression shards as well as the final gate', async () => {
  const page = { workflow_runs: [{ ...run, path: '.github/workflows/regression.yml' }] };
  const jobs = [1, 2, 3].map(batch => result(`Regression shard ${batch}`, 'Run regression tests'));
  jobs.push(result('Full regression', 'Require every shard to pass'));
  await expect(verifyPrCheck('regression.yml', edit, 'token', responses(page, { jobs }))).resolves.toBe(run.html_url);
  jobs[1].conclusion = 'skipped';
  await expect(verifyPrCheck('regression.yml', edit, 'token', responses(page, { jobs }))).rejects.toThrow('Regression shard 2');
});

it('refuses mixed retargets and missing credentials without querying GitHub', async () => {
  const request = vi.fn();
  const mixed = { ...edit, changes: { ...edit.changes, base: { ref: { from: 'other' } } } };
  await expect(verifyPrCheck('ci.yml', mixed, 'token', request)).rejects.toThrow('Only text edits');
  await expect(verifyPrCheck('ci.yml', edit, '', request)).rejects.toThrow('token');
  expect(request).not.toHaveBeenCalled();
});

it('blocks the check when the Actions API is unavailable', async () => {
  const denied = async () => new Response(null, { status: 403 });
  await expect(verifyPrCheck('ci.yml', edit, 'token', denied)).rejects.toThrow('HTTP 403');
});

it('still prepares distributions for manual runs and ready PRs retargeted to main', () => {
  const distribution = workflow('npm-release.yml');
  const packagePr = "!github.event.pull_request.draft && (github.event.action != 'edited' || github.event.changes.base)";
  expect(distribution).toContain(`!cancelled() && needs.route.result != 'failure' && (github.event_name != 'pull_request' ||\n      (${packagePr}))`);
  expect(distribution).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
  for (const job of ['prepare', 'packages']) {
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
