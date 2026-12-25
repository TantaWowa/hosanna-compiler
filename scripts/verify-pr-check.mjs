import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const required = {
  'ci.yml': {
    build: ['Run linter', 'Type check', 'Run runtime benchmarks'],
  },
  'regression.yml': {
    'Regression shard 1': ['Run regression tests'],
    'Regression shard 2': ['Run regression tests'],
    'Regression shard 3': ['Run regression tests'],
    'Full regression': ['Require every shard to pass'],
  },
};

export async function verifyPrCheck(workflow, event, token, request = fetch, wait = delay) {
  if (!token) throw new Error('A read-only Actions token is required.');
  const pr = event.pull_request;
  if (!Object.hasOwn(required, workflow) || event.action !== 'edited' || event.changes?.base || pr.draft || pr.base.ref !== 'main') {
    throw new Error('Only text edits on ready PRs targeting main can reuse validation.');
  }

  async function get(path) {
    const response = await request(`https://api.github.com/repos/${pr.base.repo.full_name}/actions/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Could not read validation results (HTTP ${response.status}).`);
    return response.json();
  }

  for (;;) {
    const { workflow_runs } = await get(`workflows/${workflow}/runs?event=pull_request&head_sha=${pr.head.sha}&per_page=100`);
    const run = workflow_runs
      .filter(candidate => candidate.display_title === `Check PR #${pr.number}`)
      .sort((a, b) => b.run_number - a.run_number)[0];
    if (!run || run.path !== `.github/workflows/${workflow}` || run.event !== 'pull_request' ||
        run.head_sha !== pr.head.sha || run.head_repository?.id !== pr.head.repo.id ||
        !run.pull_requests.some(link => link.number === pr.number && link.base.ref === pr.base.ref &&
          link.base.repo.id === pr.base.repo.id && link.head.sha === pr.head.sha && link.head.repo.id === pr.head.repo.id)) {
      throw new Error('No matching validation run for this PR and commit.');
    }
    if (run.status === 'completed') {
      if (run.conclusion !== 'success') throw new Error(`Validation run ${run.id} concluded ${run.conclusion}.`);
      const { jobs } = await get(`runs/${run.id}/jobs?filter=latest`);
      for (const [name, steps] of Object.entries(required[workflow])) {
        const job = jobs.find(job => job.name === name && job.run_id === run.id && job.head_sha === pr.head.sha);
        if (job?.conclusion !== 'success' ||
            !steps.every(name => job.steps.some(step => step.name === name && step.conclusion === 'success'))) {
          throw new Error(`Validation run ${run.id} is missing a successful ${name} result.`);
        }
      }
      return run.html_url;
    }
    await wait(15000);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const url = await verifyPrCheck(process.argv[2], event, process.env.GITHUB_TOKEN);
  console.log(`Verified the original checks at ${url}`);
}
