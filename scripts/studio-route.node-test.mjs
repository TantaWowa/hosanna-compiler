import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { trustedRevision } from './studio-route.mjs';

const member = id => ({ id, type: 'User', login: 'writer-' + id, permissions: { push: true } });

function fixture() {
  const repo = { id: 100, full_name: 'TantaWowa/hosanna-compiler', private: true };
  const pr = {
    number: 5, user: member(1), draft: false, state: 'open', merge_commit_sha: 'a'.repeat(40),
    head: { repo, ref: 'fix/ci', sha: 'b'.repeat(40) }, base: { repo, ref: 'main', sha: 'c'.repeat(40) },
  };
  const context = {
    repo: { owner: 'TantaWowa', repo: 'hosanna-compiler' }, eventName: 'pull_request', sha: pr.merge_commit_sha,
    payload: { pull_request: structuredClone(pr), repository: repo, action: 'synchronize', sender: member(2) },
  };
  const parents = [{ sha: pr.base.sha }, { sha: pr.head.sha }];
  const push = { ref: 'refs/heads/fix/ci', after: pr.head.sha, activity_type: 'push', actor: member(3) };
  const all = [1, 2, 3, 4].map(member);
  const outside = [];
  const github = {
    rest: {
      pulls: { get: async args => {
        assert.equal(args.pull_number, 5);
        return { data: pr };
      } },
      git: { getCommit: async args => {
        assert.equal(args.commit_sha, 'a'.repeat(40));
        return { data: { parents } };
      } },
      repos: {
        listCollaborators: 'collaborators',
        getCollaboratorPermissionLevel: async ({ username }) => {
          const user = all.find(user => user.login === username);
          if (!user) throw Object.assign(new Error('Unknown writer'), { status: 404 });
          return { data: { user } };
        },
      },
    },
    request: async (route, args) => {
      assert.equal(route, 'GET /repos/{owner}/{repo}/activity');
      assert.deepEqual(args, { ...context.repo, ref: 'refs/heads/fix/ci', per_page: 1, direction: 'desc' });
      return { data: [push] };
    },
    paginate: async (method, args) => {
      assert.equal(method, 'collaborators');
      assert.equal(args.affiliation, 'outside');
      return outside;
    },
  };
  return { run: () => trustedRevision(github, context, 'writer-4'), context, github, pr, parents, push, all, outside };
}

test('allows the same verified merge on ready, metadata, label and synchronization events', async () => {
  for (const action of ['opened', 'ready_for_review', 'edited', 'labeled', 'reopened', 'synchronize']) {
    const probe = fixture();
    probe.context.payload.action = action;
    assert.equal(await probe.run(), true, action);
  }
});

test('author, sender, latest branch writer and rerun actor must all be trusted writers', async () => {
  for (const id of [1, 2, 3, 4]) {
    for (const mutate of [
      probe => probe.outside.push(member(id)),
      probe => probe.all.splice(id - 1, 1),
      probe => { probe.all[id - 1].permissions.push = false; },
      probe => { probe.all[id - 1].type = 'Bot'; },
      probe => { probe.all[id - 1].permissions = undefined; },
    ]) {
      const probe = fixture();
      mutate(probe);
      assert.equal(await probe.run(), false);
    }
  }
});

function automationFixture(roles, overrides = {}) {
  const probe = fixture();
  const writer = { ...member(359271984), login: 'ops316', ...overrides };
  probe.all.push(writer);
  probe.outside.push(writer);
  if (roles.includes('author')) {
    probe.pr.user = { ...writer };
    probe.context.payload.pull_request.user = { ...writer };
  }
  if (roles.includes('sender')) probe.context.payload.sender = { ...writer };
  if (roles.includes('pusher')) probe.push.actor = { ...writer };
  const rerun = roles.includes('rerun') ? writer.login : 'writer-4';
  return { ...probe, run: () => trustedRevision(probe.github, probe.context, rerun) };
}

test('only the verified ops316 writer can participate as an outside collaborator', async () => {
  const roles = ['author', 'sender', 'pusher', 'rerun'];
  for (const job of [...roles.map(role => [role]), roles]) {
    assert.equal(await automationFixture(job).run(), true);
    for (const override of [
      { id: 359271985 }, { login: 'another-writer' }, { permissions: { push: false } }, { type: 'Bot' },
    ]) {
      assert.equal(await automationFixture(job, override).run(), false);
    }
  }
  const fork = automationFixture(roles);
  fork.context.payload.pull_request.head.repo.id = 99;
  assert.equal(await fork.run(), false);
  const mixed = automationFixture(['author', 'sender']);
  mixed.outside.push(mixed.push.actor);
  assert.equal(await mixed.run(), false);
});

test('rejects forks, public copies, stale merges, unexpected activity and retargets', async () => {
  for (const mutate of [
    p => { p.context.payload.repository.private = false; },
    p => { p.context.payload.pull_request.head.repo.id = 99; },
    p => { p.context.eventName = 'workflow_dispatch'; },
    p => { p.pr.state = 'closed'; },
    p => { p.pr.draft = true; },
    p => { p.pr.head.repo = { id: 99 }; },
    p => { p.pr.head.sha = 'other'; },
    p => { p.pr.base.sha = 'other'; },
    p => { p.pr.base.ref = 'other'; },
    p => { p.pr.merge_commit_sha = 'other'; },
    p => { p.parents.reverse(); },
    p => { p.parents.pop(); },
    p => { p.push.ref = 'refs/heads/other'; },
    p => { p.push.after = 'other'; },
    p => { p.push.activity_type = 'branch_deletion'; },
    p => { p.push.actor = undefined; },
    p => { p.push.actor.id = 44; },
    p => { p.context.payload.sender.id = 77; },
  ]) {
    const probe = fixture();
    mutate(probe);
    assert.equal(await probe.run(), false, String(mutate));
  }
  const probe = fixture();
  probe.github.paginate = async () => { throw new Error('denied'); };
  await assert.rejects(probe.run(), /denied/);
  const missingAccess = fixture();
  missingAccess.github.rest.repos.getCollaboratorPermissionLevel = async () => {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  };
  await assert.rejects(missingAccess.run(), /Forbidden/);
});

const workflow = name => readFileSync(new URL('../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
test('the private metadata job runs only the base revision without any write permission', () => {
  const route = workflow('studio-route');
  const gate = route.split('    if: >-\n')[1].split('    runs-on:')[0];
  for (const association of ['OWNER', 'MEMBER', 'COLLABORATOR', 'CONTRIBUTOR', 'NONE']) {
    for (const privateRepo of [true, false]) {
      for (const fork of [true, false]) {
        const github = {
          event_name: 'pull_request', repository: 'TantaWowa/hosanna-compiler',
          event: {
            repository: { private: privateRepo, id: 1 }, sender: member(1),
            pull_request: { user: member(1), author_association: association, base: { ref: 'main' }, head: { repo: { id: fork ? 2 : 1 } } },
          },
        };
        const eligible = ids => runInNewContext(gate, {
          github, vars: { STUDIO_CANDIDATE_IDS: ids }, fromJSON: JSON.parse,
          contains: (list, id) => list.includes(id),
        });
        assert.equal(eligible(), privateRepo && !fork && ['MEMBER', 'OWNER'].includes(association));
        assert.equal(eligible('[1]'), privateRepo && !fork);
        github.event.sender = member(2);
        assert.equal(eligible('[1]'), false);
        assert.equal(eligible('[1,2]'), privateRepo && !fork);
      }
    }
  }
  assert.match(route, /persist-credentials: false/);
  assert.match(route, /const source = '\.\/scripts\/studio-route\.mjs'/);
  assert.doesNotMatch(route, /: write|secrets\.|npm |head\.sha/);
});

test('every reused checkout clears the repository sparse setting before the checkout action runs', () => {
  for (const name of ['ci', 'regression', 'studio-route', 'benchmarks', 'npm-release']) {
    const source = workflow(name).split('\n  publish:')[0];
    assert.doesNotMatch(source, /sparse-checkout:/);
    const beforeCheckouts = source.split('      - uses: actions/checkout@').slice(0, -1);
    assert.ok(beforeCheckouts.length > 0);
    for (const before of beforeCheckouts) {
      assert.match(before, /if: runner.environment == 'self-hosted'\n        run: if \[ -d \.git \]; then git config --local core\.sparseCheckout false; fi\n$/, name);
    }
  }
});

test('only the rollout PR against the pre-policy base can load the reviewed bootstrap commit', () => {
  const expression = workflow('studio-route').match(/ref: >-\n +\$\{\{ ([^}]+) \}\}/)[1];
  const base = 'b682ba881484df679d380e22468d63ce28559d6c';
  const resolve = (sha, ref, id) => runInNewContext(expression, {
    github: { event: { pull_request: { base: { sha }, head: { ref }, user: { id } } } },
  });
  assert.equal(resolve(base, 'ci/guard-studio-checks', 359271984), '90caafcccfd6f0b96114b4649d020e64bdfc08a7');
  assert.equal(resolve(base, 'feature/other', 359271984), base);
  assert.equal(resolve(base, 'ci/guard-studio-checks', 1), base);
  const later = '1'.repeat(40);
  assert.equal(resolve(later, 'ci/guard-studio-checks', 359271984), later);
});

function event(privateRepo, fork = false) {
  return {
    event_name: 'pull_request', repository: 'TantaWowa/hosanna-compiler', ref: 'refs/pull/1/merge',
    event: {
      action: 'synchronize', changes: {}, repository: { id: 1, private: privateRepo },
      label: { name: 'bench:in-depth' }, pull_request: { draft: false, head: { repo: { id: fork ? 2 : 1 } } },
    },
  };
}

function evaluate(source, github, trusted = '', result = 'skipped') {
  const expression = source.trim().replace(/^\$\{\{ | \}\}$/g, '');
  return runInNewContext(expression, {
    github, needs: { route: { result, outputs: { trusted } } },
    fromJSON: JSON.parse, cancelled: () => false, always: () => true,
  });
}

function jobField(source, job, key) {
  const block = source.split('\n  ' + job + ':')[1].split(/\n  [\w-]+:/)[0];
  return block.split('\n    ' + key + ': ')[1].split(/\n    \S/)[0].replace(/^>-\n/, '');
}

for (const [name, count] of [['ci', 2], ['regression', 3], ['npm-release', 2], ['benchmarks', 1]]) {
  test(name + ' skips the Studio router on public and forked PRs and uses hosted runners for those checks', () => {
    const source = workflow(name).split('\n  publish:')[0];
    assert.match(source, /uses: \.\/\.github\/workflows\/studio-route\.yml/);
    const route = jobField(source, 'route', 'if');
    assert.equal(evaluate(route, event(true)), true, name);
    assert.equal(evaluate(route, event(true, true)), false, name);
    assert.equal(evaluate(route, event(false)), false, name);
    assert.equal(evaluate(route, event(false, true)), false, name);
    const labels = [...source.matchAll(/^    runs-on: (?:>-\n +)?(\$\{\{ [^}]+ \}\})$/gm)];
    assert.equal(labels.length, count, name);
    for (const [, value] of labels) {
      assert.deepEqual(evaluate(value, event(true), 'true', 'success'), ['self-hosted', 'mac-studio', 'hosanna-member-ci']);
      assert.match(evaluate(value, event(true), 'false', 'success'), /^ubuntu-/);
      assert.match(evaluate(value, event(true, true)), /^ubuntu-/);
      for (const fork of [false, true]) {
        const github = event(false, fork);
        assert.match(evaluate(value, github), /^ubuntu-/);
        assert.match(evaluate(value, github, 'true', 'success'), /^ubuntu-/);
        assert.match(evaluate(value, github, '', 'failure'), /^ubuntu-/);
      }
    }
  });
}

test('public schedules and manual benchmarks use GitHub runners even on main', () => {
  const runner = workflow('benchmarks').match(/^    runs-on: (.+)$/m)[1];
  for (const event_name of ['schedule', 'workflow_dispatch']) {
    const github = { ...event(false), event_name, ref: 'refs/heads/main' };
    assert.match(evaluate(runner, github), /^ubuntu-/);
    github.event.repository.private = true;
    assert.deepEqual(evaluate(runner, github), ['self-hosted', 'mac-studio', 'hosanna-member-ci']);
    github.ref = 'refs/heads/other';
    assert.match(evaluate(runner, github), /^ubuntu-/);
  }
});

test('a skipped route still runs both hosted required checks, including full validation on edited forks', () => {
  for (const [name, job, context] of [['ci', 'build', 'build'], ['regression', 'regression', 'Full regression']]) {
    const source = workflow(name);
    for (const fork of [false, true]) {
      const github = event(false, fork);
      for (const action of ['opened', 'synchronize', 'edited', 'ready_for_review']) {
        github.event.action = action;
        const verification = action === 'edited' && !fork;
        assert.equal(evaluate(jobField(source, 'verify', 'if'), github), verification);
        assert.equal(evaluate(jobField(source, job, 'if'), github), !verification);
        assert.equal(evaluate(jobField(source, verification ? 'verify' : job, 'name'), github), context);
        if (name === 'regression') assert.equal(evaluate(jobField(source, 'shard', 'if'), github), !verification);
      }
    }
  }
});

test('a failed policy check blocks required checks before checkout and keeps expensive jobs off hosted runners', () => {
  for (const [name, job] of [['ci', 'verify'], ['ci', 'build'], ['regression', 'verify']]) {
    const block = workflow(name).split('\n  ' + job + ':\n')[1].split(/\n  \w+:/)[0];
    assert.match(block, /runs-on: .*needs\.route\.result == 'failure'.*self-hosted/);
    assert.match(block, /steps:\n      - name: [^\n]+\n        if: needs\.route\.result == 'failure'\n        run: exit 1\n/);
  }
  for (const [name, job] of [['regression', 'shard'], ['npm-release', 'prepare'], ['benchmarks', 'benchmarks']]) {
    const block = workflow(name).split('\n  ' + job + ':\n')[1].split(/\n  \w+:/)[0];
    assert.match(block, /needs\.route\.result != 'failure'/);
  }
  const summary = workflow('regression').split('\n  regression:\n')[1];
  assert.match(summary, /runs-on: .*needs\.route\.result == 'failure'.*self-hosted/);
  assert.match(summary, /test .*needs\.shard\.result.* = success/);
});
