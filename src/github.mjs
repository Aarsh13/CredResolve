import { createHash } from 'node:crypto';

const apiOrigin = 'https://api.github.com';
const slugPattern = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/;
const branchPattern = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/;
const encode = encodeURIComponent;
const safeText = (value) => String(value).replaceAll('@', '&#64;').replaceAll('<', '&lt;');
const bullets = (items) => items.map((item) => `- ${safeText(item)}`).join('\n');
const issueMarker = (ticket) => `<!-- credresolve-ticket:${ticket.requestId}:${ticket.id} -->`;
const repoRef = (branch) => `/git/ref/heads/${branch.split('/').map(encode).join('/')}`;

function unavailable(message) { return Object.assign(new Error(message), { status: 502 }); }

export function createGitHub({ repository, token, base, transport = fetch } = {}) {
  if (!token?.trim()) return null;
  if (!slugPattern.test(repository || '') || /\/\.{1,2}$/.test(repository) || (base && (!branchPattern.test(base) || base.includes('..') || base.endsWith('/')))) {
    throw new Error('GitHub integration needs a valid GITHUB_REPOSITORY, GITHUB_TOKEN, and optional GITHUB_PR_BASE.');
  }
  const [owner] = repository.split('/');
  const root = `/repos/${repository}`;

  async function call(method, path, { body, missing = false, conflict = false } = {}) {
    let response;
    try {
      response = await transport(new URL(root + path, apiOrigin), {
        method, redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token.trim()}`, 'X-GitHub-Api-Version': '2026-03-10', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw unavailable('GitHub could not be reached. Check the connection and retry the action.');
    }
    if ((missing && response.status === 404) || (conflict && [409, 422].includes(response.status))) return null;
    if (!response.ok) throw unavailable(`GitHub returned HTTP ${response.status}. Check token permissions and repository settings.`);
    try { return await response.json(); }
    catch { throw unavailable('GitHub returned an unreadable response.'); }
  }

  function reference(kind, result) {
    if (!Number.isSafeInteger(result?.number) || result.number < 1 || !['open', 'closed'].includes(result.state)) {
      throw unavailable('GitHub did not return a verified artifact number and status.');
    }
    return { repository, number: result.number, url: `https://github.com/${repository}/${kind === 'issue' ? 'issues' : 'pull'}/${result.number}`, state: result.state,
      stateReason: typeof result.state_reason === 'string' ? result.state_reason : null, syncedAt: new Date().toISOString() };
  }

  function linkedIssue(ticket) {
    const number = ticket.github?.number;
    if (ticket.github?.repository?.toLowerCase() !== repository.toLowerCase() || !Number.isSafeInteger(number) || number < 1) {
      throw Object.assign(new Error('This issue is linked to a different configured repository.'), { status: 409 });
    }
    return `/issues/${number}`;
  }

  async function findIssue(ticket) {
    for (let page = 1; page <= 5; page += 1) {
      const issues = await call('GET', `/issues?state=all&sort=created&direction=desc&per_page=100&page=${page}`);
      const match = issues.find((issue) => !issue.pull_request && issue.body?.includes(issueMarker(ticket)));
      if (match || issues.length < 100) return match;
    }
    return null;
  }

  async function findPr(branch, target) {
    const pulls = await call('GET', `/pulls?${new URLSearchParams({ state: 'all', head: `${owner}:${branch}`, base: target })}`);
    return pulls.find((pull) => pull.head?.ref === branch && pull.head?.repo?.full_name?.toLowerCase() === repository.toLowerCase());
  }

  return {
    repository,
    async publishIssue(ticket) {
      const existing = await findIssue(ticket);
      if (existing) return reference('issue', existing);
      const body = [issueMarker(ticket), safeText(ticket.description), '## Acceptance criteria', bullets(ticket.acceptance), '## Dependencies', bullets(ticket.dependencies)].join('\n\n');
      const created = await call('POST', '/issues', { body: { title: ticket.title.replaceAll('@', '(at)'), body } });
      return reference('issue', created);
    },
    async readIssue(ticket) {
      const issue = await call('GET', linkedIssue(ticket));
      if (issue.pull_request || !issue.body?.includes(issueMarker(ticket))) throw unavailable('The linked issue no longer carries this ticket’s CredResolve marker.');
      return reference('issue', issue);
    },
    async updateIssue(ticket) {
      const current = await this.readIssue(ticket);
      const state = ticket.status === 'Done' ? 'closed' : 'open';
      if (current.state === state) return current;
      return reference('issue', await call('PATCH', linkedIssue(ticket), { body: { state } }));
    },
    async publishProposal(request) {
      const target = base || (await call('GET', '')).default_branch;
      if (!branchPattern.test(target || '')) throw unavailable('GitHub did not return a usable base branch.');
      const scope = request.candidate.scope;
      const proposal = { candidateId: request.candidate.id, scope, expected: request.resolution.preview.reference };
      const payload = `${JSON.stringify(proposal, null, 2)}\n`;
      const digest = createHash('sha256').update(payload).digest('hex').slice(0, 10);
      const branch = `codex/credresolve-${request.id}-${digest}`;
      const existing = await findPr(branch, target);
      if (existing) return { ...reference('pull', existing), draft: existing.draft, head: branch, base: target };
      const targetRef = await call('GET', repoRef(target), { missing: true });
      if (!targetRef?.object?.sha) throw unavailable('The GitHub base branch is missing. Initialize it with the CredResolve source before publishing.');
      const proposalPath = `sandbox/proposals/${request.id}-${digest}.json`;
      const branchRef = await call('GET', repoRef(branch), { missing: true });
      if (!branchRef) {
        const created = await call('POST', '/git/refs', { body: { ref: `refs/heads/${branch}`, sha: targetRef.object.sha }, conflict: true });
        if (!created && !await call('GET', repoRef(branch), { missing: true })) throw unavailable('GitHub could not create the dedicated proposal branch.');
      }
      const filePath = `/contents/${proposalPath}`;
      const readProposal = () => call('GET', `${filePath}?ref=${encode(branch)}`, { missing: true });
      const committed = await readProposal();
      const matches = (file) => file?.encoding === 'base64' && Buffer.from(file.content, 'base64').toString('utf8') === payload;
      if (committed && !matches(committed)) throw unavailable('The proposal branch already contains different content at the generated path.');
      if (!committed) {
        const result = await call('PUT', filePath, { body: { branch, message: 'Add approved CredResolve sandbox candidate', content: Buffer.from(payload).toString('base64') }, conflict: true });
        if (!result && !matches(await readProposal())) throw unavailable('GitHub could not commit the sandbox candidate to the dedicated branch.');
      }
      const body = [`Engineering approved the scoped candidate for ${scope.branch} on ${scope.day}.`,
        `Expected reconciled total is INR ${proposal.expected}.`,
        `Run \`npm run sandbox:proposal -- ${proposalPath}\` from the checkout to execute the sandbox regression suite.`,
        'This draft contains one fixture proposal and its expected result.'].join('\n\n');
      const created = await call('POST', '/pulls', {
        body: { title: `Review collections sandbox candidate for ${scope.branch}`, body, base: target, head: branch, draft: true }, conflict: true,
      }) || await findPr(branch, target);
      if (!created?.draft) throw unavailable('GitHub did not confirm a draft pull request. Check the repository’s draft PR settings.');
      return { ...reference('pull', created), draft: true, head: branch, base: target };
    },
  };
}
