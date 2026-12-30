const repository = 'TantaWowa/hosanna-compiler';
const automation = { id: 359271984, login: 'ops316' };

function trustedWriter(user, outside) {
  if (user?.type !== 'User' || !user.id || user.permissions?.push !== true) return false;
  if (user.login === automation.login || user.id === automation.id) {
    return user.login === automation.login && user.id === automation.id;
  }
  return !outside.has(user.id);
}

function sameOrigin(pr, repo) {
  return pr.state === 'open' && !pr.draft && pr.base.ref === 'main' &&
    pr.base.repo.id === repo.id && pr.head.repo?.id === repo.id &&
    pr.base.repo.full_name === repository && pr.head.repo.full_name === repository;
}

export async function trustedRevision(github, context, triggeringActor) {
  const { repository: repo, pull_request: original, sender } = context.payload;
  if (context.eventName !== 'pull_request' || repo.full_name !== repository || repo.private !== true ||
      !sameOrigin(original, repo) || !/^[0-9a-f]{40}$/.test(context.sha)) return false;

  const { data: pr } = await github.rest.pulls.get({ ...context.repo, pull_number: original.number });
  if (!sameOrigin(pr, repo) || pr.number !== original.number || pr.user.id !== original.user.id || pr.user.login !== original.user.login ||
      pr.head.ref !== original.head.ref || pr.head.sha !== original.head.sha ||
      pr.base.sha !== original.base.sha || pr.merge_commit_sha !== context.sha) return false;

  const { data: merge } = await github.rest.git.getCommit({ ...context.repo, commit_sha: context.sha });
  if (merge.parents.length !== 2 || merge.parents[0].sha !== pr.base.sha || merge.parents[1].sha !== pr.head.sha) return false;

  const ref = 'refs/heads/' + pr.head.ref;
  const { data: [push] } = await github.request('GET /repos/{owner}/{repo}/activity', {
    ...context.repo, ref, direction: 'desc', per_page: 1,
  });
  if (!push || push.ref !== ref || push.after !== pr.head.sha ||
      !['branch_creation', 'push', 'force_push'].includes(push.activity_type)) return false;

  const participants = [pr.user, sender, push.actor];
  if (!triggeringActor || participants.some(user => user?.type !== 'User' || !user.login || !user.id)) return false;
  const outsiders = await github.paginate(github.rest.repos.listCollaborators, {
    ...context.repo, affiliation: 'outside', per_page: 100,
  });
  const outside = new Set(outsiders.map(user => user.id));
  for (const username of new Set([...participants.map(user => user.login), triggeringActor])) {
    try {
      const { data: { user } } = await github.rest.repos.getCollaboratorPermissionLevel({ ...context.repo, username });
      if (user?.login !== username || !trustedWriter(user, outside)) return false;
      if (participants.some(actor => actor.login === username && actor.id !== user.id)) return false;
    } catch (error) {
      if (error.status === 404) return false;
      throw error;
    }
  }
  return true;
}
