import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { get as httpGet } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/server.mjs';
import { listSections, textSections } from '../src/provider.mjs';

const args = new Set(process.argv.slice(2));
const live = args.has('--live');
if (live && !process.env.OPENAI_API_KEY) throw new Error('Set OPENAI_API_KEY before running the live evaluation.');
const options = live ? { key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL } : {};
const directory = await mkdtemp(join(tmpdir(), 'credresolve-eval-'));
const database = join(directory, 'evaluation.sqlite');
const cases = [];
const sampled = { classification: [], completeness: [], clarification: [], bugCandidate: [], primaryStatuses: [] };
const observed = new Map();

function classify(detail, category) { sampled.classification.push(detail.classification?.category === category); assert.equal(detail.classification?.category, category); }
function observe(detail) { if (detail?.id) observed.set(detail.id, detail); return detail; }
function verifyPrd(prd) {
  assert(prd);
  if (live) assert.equal(prd.source, 'openai', 'The live evaluation used a fallback for a PRD draft.');
  const sections = [...textSections, ...listSections].map((field) => Boolean(prd[field]?.length));
  sampled.completeness.push(...sections);
  assert(sections.every(Boolean), 'PRD sections are complete');
}

async function check(name, callback) {
  try { await callback(); cases.push({ name, pass: true }); console.log(`PASS ${name}`); }
  catch (error) { cases.push({ name, pass: false, error: error.message }); console.error(`FAIL ${name}\n${error.stack}`); }
}

async function open(configuration) {
  const app = createApp(configuration);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  return { ...app, url };
}

class Client {
  constructor(url, expectLive = false) { this.url = url; this.cookie = ''; this.expectLive = expectLive; }
  async send(path, body, expected = 200) {
    const headers = { ...(this.cookie ? { Cookie: this.cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
    const response = await fetch(`${this.url}${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.headers.has('set-cookie')) this.cookie = response.headers.get('set-cookie').split(';')[0];
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data).slice(0, 300));
    return data;
  }
  login(id) { return this.send('/api/login', { id }); }
  async settled(id) {
    const end = Date.now() + 36000;
    while (Date.now() < end) {
      const detail = await this.send(`/api/requests/${id}`);
      if (!detail.busy) {
        const latest = detail.audit.at(-1);
        assert.equal(detail.pendingTurn, null, `Interrupted agent turn: ${JSON.stringify(latest)}`);
        if (this.expectLive) assert.equal(detail.agentMode, 'openai', 'The live evaluation used a fallback for an actual model turn.');
        return observe(detail);
      }
      await delay(50);
    }
    throw new Error('Request did not settle within 36 seconds.');
  }
  async create(body) { const request = await this.send('/api/requests', body, 201); return this.settled(request.id); }
  async reply(id, message) { await this.send(`/api/requests/${id}/message`, { message }); return this.settled(id); }
  action(id, action, body, status) { return this.send(`/api/requests/${id}/${action}`, body, status); }
}

const toolsFor = (detail, name) => detail.audit.filter((event) => event.label === name && event.data.phase === 'finished');
const stagesFor = (detail) => detail.audit.filter((event) => event.kind === 'status').map((event) => event.data.to);

let app = await open({ file: database, ...options });
const requester = new Client(app.url, live);
const engineer = new Client(app.url, live);
const product = new Client(app.url, live);
const outsider = new Client(app.url, live);
await Promise.all([requester.login('anika'), engineer.login('rahul'), product.login('meera'), outsider.login('dev')]);

try {
  await check('Database health and request visibility', async () => {
    assert.equal((await requester.send('/healthz')).database, true);
    await new Client(app.url).send('/api/requests', undefined, 401);
    const externalHostStatus = await new Promise((resolve, reject) => {
      httpGet(`${app.url}/api/session`, { headers: { Host: 'example.test' } }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject);
    });
    assert.equal(externalHostStatus, 403);
    const request = await requester.create({ message: 'Something feels off.' });
    classify(request, null);
    assert.equal(request.status, 'Gathering information');
    await outsider.send(`/api/requests/${request.id}`, undefined, 404);
    assert(!(await outsider.send('/api/requests')).some((item) => item.id === request.id));
  });

  let dashboard;
  await check('Ambiguous bug asks for context and retains partial answers', async () => {
    dashboard = await requester.create({ scenario: 'dashboard' });
    classify(dashboard, 'Bug');
    assert.equal(dashboard.status, 'Gathering information');
    assert(dashboard.classification.missing.some((item) => item.field === 'metric'));
    assert.equal(toolsFor(dashboard, 'stage_candidate').length, 0);
    dashboard = await requester.reply(dashboard.id, 'Net collected for Mumbai on 2025-02-18.');
    assert.equal(dashboard.facts.branch.value, 'Mumbai');
    assert.equal(dashboard.facts.day.value, '2025-02-18');
    const questions = dashboard.classification.missing;
    sampled.clarification.push(...questions.map((item) => Object.hasOwn(dashboard.facts, item.field)));
    assert(questions.some((item) => item.field === 'actual'));
    assert(!questions.some((item) => ['branch', 'day', 'metric'].includes(item.field)));
  });

  await check('Dashboard evidence, tool selection, and real passing SQL tests', async () => {
    dashboard = await requester.reply(dashboard.id, 'The dashboard shows INR 18,000. Reconciliation says INR 12,000.');
    classify(dashboard, 'Bug');
    sampled.primaryStatuses.push(dashboard.status);
    assert.equal(dashboard.status, 'Awaiting approval');
    const records = toolsFor(dashboard, 'inspect_records').at(-1).data.result;
    assert.equal(records.dashboardTotal, 18000);
    assert.equal(records.reconciledTotal, 12000);
    assert(records.rows.some((row) => row.status === 'pending'));
    assert(toolsFor(dashboard, 'inspect_source').at(-1).data.result.source.includes('SUM(amount)'));
    assert(toolsFor(dashboard, 'inspect_logs').at(-1).data.result.some((entry) => entry.code === 'COLLECTION_DRIFT'));
    const result = toolsFor(dashboard, 'run_tests').at(-1).data.result;
    sampled.bugCandidate.push(result.pass);
    assert.equal(result.candidateTotal, 12000);
    assert(result.checks.every((item) => item.pass));
    assert(stagesFor(dashboard).includes('Testing'));
  });

  await check('Sandbox approval gate, requester validation, and closure', async () => {
    const approval = dashboard.approvals.at(-1);
    await requester.action(dashboard.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 403);
    await product.action(dashboard.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 403);
    await requester.action(dashboard.id, 'validate', { success: true, reason: 'Matched the ledger.' }, 409);
    dashboard = observe(await engineer.action(dashboard.id, 'review', { approvalId: approval.id, decision: 'Approved' }));
    assert.equal(dashboard.resolution.preview.after, 12000);
    assert.equal(dashboard.status, 'In progress');
    dashboard = observe(await requester.action(dashboard.id, 'validate', { success: true, reason: 'Scoped sandbox preview matches the reconciliation export.' }));
    assert.equal(dashboard.status, 'Resolved');
    assert.equal(dashboard.resolution.confirmation.by, 'Anika Shah');
  });

  let productivity;
  await check('Ambiguous product request challenges AI and drafts a complete PRD', async () => {
    productivity = await requester.create({ scenario: 'productivity' });
    classify(productivity, 'New feature');
    assert(productivity.messages.at(-1).body.includes('simpler process') || live);
    assert.equal(productivity.prds.length, 0);
    productivity = await requester.reply(productivity.id, 'Collections agents spend eight minutes manually retyping notes after every call. Outcome: reduce median after-call work from eight minutes to five minutes without increasing missing disposition fields.');
    sampled.primaryStatuses.push(productivity.status);
    assert.equal(productivity.status, 'Awaiting approval');
    verifyPrd(productivity.prds.at(-1));
    assert.match(productivity.prds.at(-1).metrics.join(' '), /after.call/i);
    assert.equal(productivity.tickets.length, 0);
  });

  await check('PRD permission boundary, ticket blockers, follow-up and unmet outcome', async () => {
    const approval = productivity.approvals.at(-1);
    await requester.action(productivity.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 403);
    await engineer.action(productivity.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 403);
    productivity = observe(await product.action(productivity.id, 'review', { approvalId: approval.id, decision: 'Approved', reason: 'Scope and metrics agreed.' }));
    assert.equal(productivity.tickets.length, 2);
    await product.action(productivity.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 409);
    const [first, second] = productivity.tickets;
    await engineer.action(productivity.id, 'ticket', { ticketId: first.id, status: 'Blocked' }, 400);
    productivity = observe(await engineer.action(productivity.id, 'ticket', { ticketId: first.id, status: 'Blocked', reason: 'Waiting for the analytics event schema.' }));
    assert.match(productivity.blockers[0], /analytics event schema/);
    productivity = observe(await requester.action(productivity.id, 'follow-up', {}));
    assert(productivity.audit.some((event) => event.kind === 'follow-up'));
    await engineer.action(productivity.id, 'ticket', { ticketId: first.id, status: 'Done' });
    productivity = observe(await engineer.action(productivity.id, 'ticket', { ticketId: second.id, status: 'Done' }));
    assert.equal(productivity.resolution.kind, 'delivery');
    productivity = observe(await requester.action(productivity.id, 'validate', { success: false, reason: 'The median is still eight minutes.' }));
    assert.equal(productivity.status, 'Reopened');
    assert(productivity.audit.some((event) => event.label === 'Requester rejected the resolution'));
  });

  await check('After-hours bug reclassifies using current policy, config and logs', async () => {
    let dialer = await requester.create({ scenario: 'calling_hours' });
    classify(dialer, 'Bug');
    dialer = await requester.reply(dialer.id, 'It is the collections queue. The call was blocked at 19:06 Asia/Kolkata.');
    sampled.primaryStatuses.push(dialer.status);
    classify(dialer, 'Configuration / operational issue');
    assert.equal(dialer.resolution.kind, 'policy');
    assert(dialer.audit.some((event) => event.label === 'Classification revised' && event.data.previous === 'Bug'));
    assert(toolsFor(dialer, 'search_knowledge').at(-1).data.result.some((entry) => entry.id === 'OPS-09' && entry.status === 'superseded'));
    assert.equal(toolsFor(dialer, 'stage_candidate').length, 0);
  });

  await check('Stakeholder conflict preserves both statements and prior PRD', async () => {
    let feature = await requester.create({ scenario: 'conflict' });
    feature = await requester.reply(feature.id, 'Supervisors manually copy the daily report into spreadsheets. Outcome: cut report preparation time from 20 minutes to 5 minutes. The download must include customer phone numbers.');
    verifyPrd(feature.prds.at(-1));
    const previous = structuredClone(feature.prds.at(-1));
    const approval = feature.approvals.at(-1);
    feature = await product.reply(feature.id, 'Customer phone numbers must never be included in supervisor downloads.');
    sampled.primaryStatuses.push(feature.status);
    const conflict = feature.conflicts.at(-1);
    assert.equal(conflict.field, 'access');
    assert.deepEqual(conflict.options.map((item) => item.actorName), ['Anika Shah', 'Meera Rao']);
    assert.equal(feature.approvals.at(-1).status, 'Superseded');
    assert.deepEqual(feature.prds[0], previous);
    assert.equal(feature.tickets.length, 0);
    await product.action(feature.id, 'review', { approvalId: approval.id, decision: 'Approved' }, 409);
    const decision = { conflictId: conflict.id, messageId: conflict.options[1].messageId, reason: 'Supervisors do not need contact fields to review aggregates.' };
    await requester.action(feature.id, 'resolve-conflict', decision, 403);
    feature = observe(await product.action(feature.id, 'resolve-conflict', decision));
    assert.equal(feature.status, 'Awaiting approval');
    assert.equal(feature.prds.at(-1).version, 2);
    assert.equal(feature.facts.access.value, 'Exclude customer phone numbers');
    assert.match(feature.prds.at(-1).decisions[0], /Exclude customer phone numbers/);
    assert.deepEqual(feature.prds[0], previous);
  });

  await check('Failed bug candidate revises hypothesis and escalates without approval', async () => {
    let failure = await requester.create({ scenario: 'failing_fix' });
    failure = await requester.reply(failure.id, 'Net collected for Pune on 2025-02-18. The dashboard shows INR 19,750. Reconciliation says INR 11,250.');
    sampled.primaryStatuses.push(failure.status);
    const test = toolsFor(failure, 'run_tests').at(-1).data.result;
    sampled.bugCandidate.push(test.pass);
    assert.equal(test.pass, false);
    assert.equal(test.candidateTotal, 14000);
    assert.equal(test.reconciledTotal, 11250);
    assert(test.checks.some((item) => !item.pass && item.name.includes('reversals')));
    assert.equal(failure.status, 'Escalated');
    assert.equal(failure.validatedCandidate, null);
    assert.equal(failure.approvals.length, 0);
    assert(failure.audit.some((event) => event.label === 'Hypothesis revised after regression failure'));
    assert.match(failure.resolution.summary, /TX-204/);
  });

  await check('Historical duplicate links to an evidence-backed source', async () => {
    const request = await requester.create({ message: 'WhatsApp payment reminders stuck after template rejection' });
    classify(request, 'Duplicate');
    assert.equal(request.duplicateId, 'HIST-118');
    assert.equal(request.resolution.kind, 'duplicate');
  });

  await check('Overdue stakeholder follow-up is sent once per pending action', async () => {
    const request = await requester.create({ message: 'We need a new feature for monthly inventory reviews.' });
    assert(request.followUp.dueAt > Date.now());
    const due = request.followUp.dueAt + 1;
    app.runDueFollowUps(due);
    app.runDueFollowUps(due);
    const detail = await requester.settled(request.id);
    assert.equal(detail.audit.filter((entry) => entry.label === 'Automatic in-app follow-up').length, 1);
    assert.match(detail.messages.at(-1).body, /Follow-up for Anika Shah/);
  });

  await check('Unseen enhancement and unknown sandbox scope take distinct routes', async () => {
    const enhancement = await requester.create({ message: 'Improve the existing bulk invoice approval experience.' });
    classify(enhancement, 'Enhancement');
    const unknown = await requester.create({ message: 'The collection dashboard is showing incorrect numbers.' });
    const request = await requester.reply(unknown.id, 'Branch: Delhi. Day 2025-02-18. Net collected. Dashboard shows 5000. Expected 4000.');
    assert.equal(request.status, 'Escalated');
    assert.equal(toolsFor(request, 'stage_candidate').length, 0);
    assert.equal(request.resolution.kind, 'handoff');
  });

  await check('SQLite persistence survives application restart', async () => {
    const previous = await requester.send(`/api/requests/${dashboard.id}`);
    await app.close();
    app = await open({ file: database, ...options });
    requester.url = app.url;
    const restored = await requester.send(`/api/requests/${dashboard.id}`);
    assert.equal(restored.status, 'Resolved');
    assert.equal(restored.messages.length, previous.messages.length);
    assert.deepEqual(restored.resolution, previous.resolution);
    assert.equal(restored.audit.length, previous.audit.length);
  });

  await check('Shared mode requires configured credentials and rejects demo sessions', async () => {
    const accounts = JSON.stringify([{ id: 'anika', name: 'Anika Test', role: 'requester', password: 'synthetic-shared-mode-password' }]);
    const shared = await open({ file: database, demo: false, configuredUsers: accounts });
    try {
      const guest = new Client(shared.url);
      guest.cookie = requester.cookie;
      assert.equal((await guest.send('/api/session')).actor, null);
      await guest.send('/api/login', { id: 'anika', password: 'incorrect-credentials' }, 401);
      await guest.send('/api/login', { id: 'anika', password: 'synthetic-shared-mode-password' });
      assert.equal((await guest.send('/api/session')).actor.role, 'requester');
      assert.deepEqual(await guest.send('/api/scenarios'), []);
    } finally { await shared.close(); }
  });

  await check('OpenAI structured planning contract filters unauthorized tool names', async () => {
    const stub = await open({ file: ':memory:', key: 'local-contract-test', transport: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.equal(body.response_format.type, 'json_object');
      const plan = { category: 'Enhancement', area: 'collections', confidence: 0.85, reason: 'The requester wants to improve a current workflow.', facts: {}, missing: [{ field: 'problem', question: 'Which part of review takes longest?' }], tools: ['search_knowledge', 'inspect_records', 'production_write', 'create_tickets'] };
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(plan) } }], usage: { prompt_tokens: 140, completion_tokens: 70 } });
    } });
    try {
      const authenticated = new Client(stub.url);
      await authenticated.login('anika');
      const request = await authenticated.create({ message: 'Could we make invoice approval easier for reviewers?' });
      assert.equal(request.agentMode, 'openai');
      assert.equal(request.classification.category, 'Enhancement');
      assert(request.audit.some((entry) => entry.kind === 'provider' && entry.data.inputTokens === 140));
      assert.match(toolsFor(request, 'inspect_records').at(-1).data.error, /branch and posting date/);
      assert(!request.audit.some((entry) => ['production_write', 'create_tickets'].includes(entry.label)));
    } finally { await stub.close(); }
  });

  await check('Provider failure discloses fallback and a saved interrupted turn can retry', async () => {
    const stub = await open({ file: ':memory:', key: 'local-contract-test', transport: async () => new Response(null, { status: 429 }) });
    try {
      const authenticated = new Client(stub.url);
      await authenticated.login('anika');
      const request = await authenticated.create({ scenario: 'dashboard' });
      assert.equal(request.agentMode, 'rules-fallback');
      assert(request.audit.some((entry) => entry.label === 'Switched to demo rules for this turn'));
      const state = stub.store.get(request.id);
      const actor = { id: 'anika', name: 'Anika Shah', role: 'requester' };
      const messageId = stub.store.message(state.id, actor, 'Net collected for Mumbai on 2025-02-18.');
      state.pendingTurn = { messageId, actor };
      stub.store.save(state);
      await authenticated.action(request.id, 'retry', {});
      const retried = await authenticated.settled(state.id);
      assert.equal(retried.facts.branch.value, 'Mumbai');
      assert.equal(retried.messages.filter((message) => message.id === messageId).length, 1);
    } finally { await stub.close(); }
  });

  await check('GitHub publishing and status sync enforce approvals and recover an interrupted issue response', async () => {
    const calls = [];
    const issues = [];
    let proposal = null;
    let pull = null;
    let branch = null;
    const github = { repository: 'example/credresolve', token: 'synthetic-contract-test', base: 'sandbox-base', transport: async (url, request) => {
      assert.equal(url.origin, 'https://api.github.com');
      assert.equal(request.headers.Authorization, 'Bearer synthetic-contract-test');
      const path = url.pathname.replace('/repos/example/credresolve', '');
      const body = request.body ? JSON.parse(request.body) : null;
      const method = request.method;
      calls.push({ path, method });
      if (path === '/issues' && method === 'GET') return Response.json(issues);
      if (path === '/issues' && method === 'POST') {
        issues.push({ number: 21, state: 'open', body: body.body });
        return new Response(null, { status: 503 });
      }
      if (path === '/issues/21' && method === 'GET') return Response.json(issues[0]);
      if (path === '/issues/21' && method === 'PATCH') {
        issues[0].state = body.state;
        return Response.json(issues[0]);
      }
      if (path === '/pulls' && method === 'GET') return Response.json(pull ? [pull] : []);
      if (path === '/git/ref/heads/sandbox-base' && method === 'GET') return Response.json({ object: { sha: 'a'.repeat(40) } });
      if (path.startsWith('/git/ref/heads/codex/') && method === 'GET') return branch ? Response.json(branch) : new Response(null, { status: 404 });
      if (path === '/git/refs' && method === 'POST') {
        assert.match(body.ref, /^refs\/heads\/codex\/credresolve-/);
        branch = { ref: body.ref, object: { sha: body.sha } };
        return Response.json(branch, { status: 201 });
      }
      if (path.startsWith('/contents/sandbox/proposals/') && method === 'GET') return proposal ? Response.json(proposal) : new Response(null, { status: 404 });
      if (path.startsWith('/contents/sandbox/proposals/') && method === 'PUT') {
        assert.equal(branch.ref, `refs/heads/${body.branch}`);
        assert.deepEqual(JSON.parse(Buffer.from(body.content, 'base64')), { candidateId: 'settled-only', scope: { branch: 'Mumbai', day: '2025-02-18' }, expected: 12000 });
        proposal = { encoding: 'base64', content: body.content };
        return Response.json({ content: proposal }, { status: 201 });
      }
      if (path === '/pulls' && method === 'POST') {
        assert.equal(body.draft, true);
        assert.equal(body.base, 'sandbox-base');
        assert.match(body.body, /npm run sandbox:proposal/);
        pull = { number: 22, state: 'open', draft: true, head: { ref: body.head, repo: { full_name: github.repository } } };
        return Response.json(pull, { status: 201 });
      }
      throw new Error(`Unexpected GitHub request ${method} ${path}`);
    } };
    const connected = await open({ file: ':memory:', github });
    try {
      const submitter = new Client(connected.url);
      const reviewer = new Client(connected.url);
      const developer = new Client(connected.url);
      await Promise.all([submitter.login('anika'), reviewer.login('meera'), developer.login('rahul')]);
      let bug = await submitter.create({ scenario: 'dashboard' });
      bug = await submitter.reply(bug.id, 'Net collected for Mumbai on 2025-02-18. The dashboard shows INR 18,000; reconciliation says INR 12,000.');
      await developer.action(bug.id, 'github-publish-pr', {}, 409);
      await developer.action(bug.id, 'review', { approvalId: bug.approvals.at(-1).id, decision: 'Approved' });
      await submitter.action(bug.id, 'github-publish-pr', {}, 403);
      assert.equal(calls.length, 0);
      bug = await developer.action(bug.id, 'github-publish-pr', {});
      assert.equal(bug.resolution.github.url, 'https://github.com/example/credresolve/pull/22');
      await developer.action(bug.id, 'github-publish-pr', {}, 409);
      assert.equal(calls.filter((call) => call.method === 'POST' && call.path === '/pulls').length, 1);

      let feature = await submitter.create({ scenario: 'productivity' });
      feature = await submitter.reply(feature.id, 'Collections agents spend eight minutes manually retyping notes after every call. Outcome: reduce median after-call work from eight minutes to five minutes.');
      feature = await reviewer.action(feature.id, 'review', { approvalId: feature.approvals.at(-1).id, decision: 'Approved' });
      const ticketId = feature.tickets[0].id;
      await reviewer.action(feature.id, 'github-publish-issue', { ticketId }, 403);
      await developer.action(feature.id, 'github-publish-issue', { ticketId }, 502);
      feature = await developer.action(feature.id, 'github-publish-issue', { ticketId });
      assert.equal(issues.length, 1);
      assert.equal(feature.tickets[0].github.number, 21);
      issues[0].state = 'closed';
      issues[0].state_reason = 'not_planned';
      feature = await developer.action(feature.id, 'github-pull-status', { ticketId });
      assert.equal(feature.tickets[0].status, 'Blocked');
      issues[0].state_reason = 'completed';
      feature = await developer.action(feature.id, 'github-pull-status', { ticketId });
      assert.equal(feature.tickets[0].status, 'Done');
      await developer.action(feature.id, 'ticket', { ticketId, status: 'In progress' });
      feature = await developer.action(feature.id, 'github-push-status', { ticketId });
      assert.equal(issues[0].state, 'open');
      assert(feature.audit.some((event) => event.kind === 'integration' && event.data.ok));
      assert(feature.audit.some((event) => event.kind === 'integration' && event.data.ok === false));
    } finally { await connected.close(); }
  });

  await check('Connected evidence is read-only, role-gated and recorded on the request', async () => {
    let reads = 0;
    const evidence = { endpoint: 'https://example.test/observations', token: 'synthetic-contract-token', transport: async (url, options) => {
      assert.equal(url.href, 'https://example.test/observations?component=invoicing&day=2025-02-18');
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, 'Bearer synthetic-contract-token');
      reads += 1;
      return Response.json({ observations: [{ kind: 'log', reference: 'INV-41', summary: 'Approval task timed out.' }] });
    } };
    const connected = await open({ file: ':memory:', evidence });
    try {
      const submitter = new Client(connected.url);
      const developer = new Client(connected.url);
      await Promise.all([submitter.login('anika'), developer.login('rahul')]);
      const request = await submitter.create({ message: 'Bulk invoice approval is very slow.' });
      const scope = { component: 'invoicing', day: '2025-02-18' };
      await submitter.action(request.id, 'inspect-external-evidence', scope, 403);
      await developer.action(request.id, 'inspect-external-evidence', { ...scope, component: 'https://example.org' }, 400);
      const attached = await developer.action(request.id, 'inspect-external-evidence', scope);
      assert.equal(reads, 1);
      assert.equal(attached.evidence.at(-1).tool, 'inspect_external_evidence');
      assert.equal(toolsFor(attached, 'inspect_external_evidence').at(-1).data.result.observations[0].reference, 'INV-41');
    } finally { await connected.close(); }
  });
} finally {
  await app.close();
  for (const suffix of ['', '-wal', '-shm']) await rm(`${database}${suffix}`, { force: true });
  await rmdir(directory);
}

const toolRuns = [...observed.values()].flatMap((detail) => detail.audit.filter((event) => event.kind === 'tool' && event.data.phase === 'finished'));
const metric = (label, numerator, denominator, description) => ({ label, percent: denominator ? Math.round(100 * numerator / denominator) : 0, numerator, denominator, detail: `${numerator}/${denominator} ${description}` });
const report = {
  generatedAt: new Date().toISOString(), mode: live ? `OpenAI (${process.env.OPENAI_MODEL || 'gpt-4.1-mini'})` : 'Deterministic demo rules · OpenAI contract mocked',
  total: cases.length, passed: cases.filter((test) => test.pass).length, cases,
  metrics: {
    classification: metric('Classification accuracy', sampled.classification.filter(Boolean).length, sampled.classification.length, 'labeled decisions'),
    requirements: metric('Requirements completeness', sampled.completeness.filter(Boolean).length, sampled.completeness.length, 'required PRD sections'),
    tools: metric('Tool execution success', toolRuns.filter((event) => event.data.ok).length, toolRuns.length, 'successful tool calls'),
    clarification: metric('Unnecessary clarification', sampled.clarification.filter(Boolean).length, sampled.clarification.length, 'questions repeated for known fields'),
    candidate: metric('Sandbox resolution success', sampled.bugCandidate.filter(Boolean).length, sampled.bugCandidate.length, 'candidates passed regression checks'),
    escalation: metric('Escalation rate', sampled.primaryStatuses.filter((stage) => stage === 'Escalated').length, sampled.primaryStatuses.length, 'primary demo scenarios escalated'),
  },
};

if (!args.has('--no-write')) {
  await mkdir(new URL('../docs/', import.meta.url), { recursive: true });
  await writeFile(new URL('../docs/evaluation-results.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
}
console.log(`\n${report.passed}/${report.total} checks passed (${report.mode}).`);
if (report.passed !== report.total) process.exitCode = 1;
