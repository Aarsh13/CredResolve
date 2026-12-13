const paths = {
  overview: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  requests: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8m-8 6h8"/>',
  knowledge: '<path d="M12 6a7 7 0 0 0-5-2H4v14h3a7 7 0 0 1 5 2 7 7 0 0 1 5-2h3V4h-3a7 7 0 0 0-5 2Zm0 0v14"/>',
  evaluation: '<path d="M4 4v16h16M8 15v-3m5 3V8m5 7V5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  shield: '<path d="M12 3 20 6v5c0 5-4 8-8 10-4-2-8-5-8-10V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
  alert: '<path d="M10.3 4.8 3 18a1 1 0 0 0 .9 1.5h16.2A1 1 0 0 0 21 18L13.7 4.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/>',
  bolt: '<path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/>',
  bug: '<path d="M8 8V7a4 4 0 1 1 8 0v1M7 8h10v8a5 5 0 0 1-10 0V8Zm5 0v11M7 11H4m3 4H3m4 3-2 2m12-9h3m-3 4h4m-4 3 2 2"/>',
  product: '<path d="M8 16a6 6 0 1 1 8 0l-1 2H9l-1-2Zm2 5h4"/>',
  conflict: '<path d="M4 7h15m-4-4 4 4-4 4M20 17H5m4-4-4 4 4 4"/>',
  test: '<path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3M8 15h8"/>',
  message: '<path d="M19 5H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2l4 4v-4h8a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  send: '<path d="m3 4 18 8-18 8 4-8-4-8Zm4 8h14"/>',
  sparkle: '<path d="M12 3c.6 6 2.6 8 8 9-5.4 1-7.4 3-8 9-.6-6-2.6-8-8-9 5.4-1 7.4-3 8-9Z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>', check: '<path d="m5 12 4 4L19 6"/>',
  logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m-1-8h12m-4-4 4 4-4 4"/>',
  person: '<circle cx="12" cy="8" r="3"/><path d="M6 20v-2a6 6 0 0 1 12 0v2"/>',
};

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const state = { session: null, requests: [], scenarios: [], detail: null, evaluation: null, knowledge: [], draft: '', filter: 'All statuses', query: '' };
const roleNames = { requester: 'Requester', engineer: 'Engineer', product: 'Product Manager', admin: 'Administrator', agent: 'Agent' };
const stageNames = ['New', 'Gathering information', 'Classified', 'Investigating', 'Awaiting approval', 'In progress', 'Testing', 'Resolved', 'Escalated', 'Reopened'];
const labels = { search_history: 'Search issue history', search_knowledge: 'Search organisation knowledge', inspect_logs: 'Inspect application logs', inspect_records: 'Inspect collection records', inspect_source: 'Inspect source and configuration', stage_candidate: 'Stage a sandbox candidate', run_tests: 'Run sandbox regression tests', preview_sandbox: 'Preview the approved sandbox result', generate_prd: 'Generate PRD', request_approval: 'Request approval', create_tickets: 'Create engineering tickets' };
Object.assign(labels, { 'github-publish-pr': 'Publish GitHub draft pull request', 'github-publish-issue': 'Publish GitHub issue', 'github-push-status': 'Push issue status to GitHub', 'github-pull-status': 'Pull issue status from GitHub' });
labels.inspect_external_evidence = 'Read connected application evidence';
const sections = { problem: 'Problem statement', background: 'Background and context', users: 'Target users', painPoints: 'User pain points', solution: 'Proposed solution', alternatives: 'Alternatives considered', functional: 'Functional requirements', nonFunctional: 'Non-functional requirements', stories: 'User stories', acceptance: 'Acceptance criteria', edgeCases: 'Edge cases', dependencies: 'Dependencies', metrics: 'Success metrics', openQuestions: 'Open questions', decisions: 'Stakeholder decisions', sources: 'Source statements' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
const initials = (name) => name.split(' ').slice(0, 2).map((word) => word[0]).join('').toUpperCase();
const date = (iso, options = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat(undefined, options).format(new Date(iso));
const time = (iso) => date(iso, { hour: 'numeric', minute: '2-digit' });
const number = (value) => new Intl.NumberFormat('en-IN').format(value);
const pill = (label) => `<span class="pill ${String(label).toLowerCase().replace(/[^a-z]+/g, '-')}"><i></i>${esc(label)}</span>`;
const button = (label, action, type = 'secondary') => `<button type="button" class="button ${type}" data-action="${action}">${label}</button>`;
const list = (items) => items?.length ? `<ul class="value-list">${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : '<p class="muted">None recorded.</p>';

function route() {
  const [view = 'overview', id, tab = 'conversation'] = location.hash.slice(1).split('/');
  return { view: view || 'overview', id, tab };
}

function notify(message, isError = false) {
  toast.hidden = false;
  toast.className = isError ? 'toast error' : 'toast';
  toast.textContent = message;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.hidden = true; }, 6000);
}

async function api(path, body) {
  const response = await fetch(`/api${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || 'The request failed.');
  return value;
}

function navItem(name, view, selected) {
  return `<a href="#${view}" aria-label="${name}" title="${name}" class="nav-link${selected ? ' active' : ''}" ${selected ? 'aria-current="page"' : ''}>${icon(view)}<span>${name}</span></a>`;
}

function shell(view, contents) {
  const { actor, demo, provider } = state.session;
  return `<div class="shell">
    <aside class="sidebar" aria-label="Main navigation">
      <a class="brand" href="#overview"><img src="/icon.svg" alt="" width="36" height="36"><span>CredResolve<small>Operations workspace</small></span></a>
      ${button(`${icon('plus', 17)} New request`, 'new', 'primary sidebar-new')}
      <nav class="nav">${navItem('Overview', 'overview', view === 'overview')}${navItem('Requests', 'requests', ['request', 'requests'].includes(view))}${navItem('Knowledge base', 'knowledge', view === 'knowledge')}${navItem('Evaluation', 'evaluation', view === 'evaluation')}</nav>
      <div class="sidebar-foot"><div class="provider-label"><span class="provider-dot"></span><span>${provider.mode === 'openai' ? `OpenAI · ${esc(provider.model)}` : 'Deterministic demo agent'}</span></div>
      ${demo ? `<button type="button" class="identity" data-action="identity" aria-label="Switch demo identity"><span class="avatar human">${esc(initials(actor.name))}</span><span><strong>${esc(actor.name)}</strong><small>${roleNames[actor.role]}</small></span>${icon('down', 16)}</button>` : `<div class="identity"><span class="avatar human">${esc(initials(actor.name))}</span><span><strong>${esc(actor.name)}</strong><small>${roleNames[actor.role]}</small></span><button type="button" class="icon-button" aria-label="Sign out" data-action="logout">${icon('logout')}</button></div>`}</div>
    </aside>
    <main class="main" id="main">${contents}</main>
  </div>`;
}

function topbar(label, request) {
  return `<header class="topbar"><div class="breadcrumb"><span>Workspace</span>${icon('chevron', 14)}${request ? '<a href="#requests">Requests</a>' + icon('chevron', 14) : ''}<strong>${esc(label)}</strong></div><div class="top-actions">${state.session.demo ? '<span class="environment"><i></i>Sandbox</span>' : ''}${request ? '' : button(`${icon('plus', 16)} New request`, 'new', 'primary top-new')}</div></header>`;
}

function requestTable(requests, full = false) {
  if (!requests.length) return `<div class="empty"><span class="tile purple">${icon('requests', 21)}</span><h3>${full && (state.query || state.filter !== 'All statuses') ? 'No matching requests' : 'No requests yet'}</h3><p>${full && (state.query || state.filter !== 'All statuses') ? 'Try a different search or status.' : 'Submit a problem or launch a sandbox scenario to see it here.'}</p>${full && (state.query || state.filter !== 'All statuses') ? '' : button(`${icon('plus', 15)} New request`, 'new')}</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>Request</th><th>Status</th><th>Classification</th><th>Owner</th><th>Updated</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${requests.map((entry) => `<tr><td><a class="table-title" href="#request/${esc(entry.id)}">${esc(entry.title)}</a></td><td>${pill(entry.status)}</td><td class="muted">${esc(entry.category || 'Undetermined')}</td><td class="muted">${esc(entry.owner)}</td><td class="muted">${date(entry.updated)}</td><td><a class="table-arrow" aria-label="Open ${esc(entry.title)}" href="#request/${esc(entry.id)}">${icon('chevron', 17)}</a></td></tr>`).join('')}</tbody></table></div>`;
}

function stat(label, value, symbol, color) {
  return `<article class="stat"><span class="tile ${color}">${icon(symbol, 19)}</span><div><span>${label}</span><strong>${value}</strong></div></article>`;
}

function overview() {
  const count = (stage) => state.requests.filter((item) => item.status === stage).length;
  const open = state.requests.filter((item) => !['Resolved', 'Escalated'].includes(item.status)).length;
  const scenarioIcons = ['bug', 'product', 'shield', 'conflict', 'test'];
  const colors = ['purple', 'violet', 'blue', 'orange', 'red'];
  return `${topbar('Overview')}<div class="page dashboard">
    <section class="hero"><div><h1>Operations overview</h1><p>Investigate issues, shape product requirements, and track decisions through resolution.</p>${button(`Submit a request ${icon('arrow', 16)}`, 'new', 'primary')}</div><div class="hero-pattern" aria-hidden="true"><i></i><i></i><i></i><b>${icon('sparkle', 44)}</b></div></section>
    <div class="stats">${stat('Total requests', state.requests.length, 'requests', 'purple')}${stat('Active requests', open, 'bolt', 'blue')}${stat('Awaiting approval', count('Awaiting approval'), 'clock', 'orange')}${stat('Escalated', count('Escalated'), 'alert', 'red')}</div>
    ${state.scenarios.length ? `<section class="dashboard-section"><div class="section-head"><div><h2>Sandbox scenarios</h2><p>Start a request with sample data and follow the agent’s decisions.</p></div></div><div class="scenario-grid">${state.scenarios.map((scenario, index) => `<button type="button" class="scenario" data-action="launch" data-id="${scenario.id}"><span class="tile ${colors[index]}">${icon(scenarioIcons[index], 18)}</span><span><small>${esc(scenario.category)}</small><strong>${esc(scenario.title)}</strong></span>${icon('chevron', 17)}</button>`).join('')}</div></section>` : ''}
    <section class="dashboard-section"><div class="section-head"><div><h2>Recent requests</h2><p>Follow the latest requests and their owners.</p></div><a class="text-link" href="#requests">View all ${icon('arrow', 15)}</a></div><div class="card">${requestTable(state.requests.slice(0, 6))}</div></section>
  </div>`;
}

function matchingRequests() {
  const query = state.query.trim().toLowerCase();
  return state.requests.filter((entry) => (state.filter === 'All statuses' || entry.status === state.filter) && (!query || `${entry.title} ${entry.owner} ${entry.category || ''}`.toLowerCase().includes(query)));
}

function requestList() {
  return `${topbar('Requests')}<div class="page"><div class="page-heading"><h1>Requests</h1><p>Review open work, active investigations, and resolved outcomes.</p></div><div class="card"><div class="list-filters"><label class="search-box">${icon('search', 17)}<input id="search-requests" type="search" placeholder="Search requests" value="${esc(state.query)}" aria-label="Search requests"></label><label class="select-wrap"><span class="sr-only">Status</span><select id="filter-status">${['All statuses', ...stageNames].map((stage) => `<option ${state.filter === stage ? 'selected' : ''}>${stage}</option>`).join('')}</select></label></div><div id="request-table">${requestTable(matchingRequests(), true)}</div></div></div>`;
}

function agentMode(mode) {
  return ({ openai: 'OpenAI', rules: 'Demo rules', 'rules-fallback': 'Demo rules after provider error' })[mode] || 'Pending';
}

function contextPanel(detail) {
  const classification = detail.classification;
  const scenario = state.scenarios.find((item) => item.id === detail.scenario);
  const progress = Math.round((classification?.confidence || 0) * 100);
  return `<aside class="context" aria-label="Request context"><div class="context-title">${icon('requests', 17)}<h2>Request context</h2></div>
    <section class="context-section"><h3>Classification</h3>${classification ? `<div class="classification">${esc(classification.category || 'Undetermined')}</div><div class="confidence"><span>Confidence</span><strong>${progress}%</strong></div><progress max="100" value="${progress}" aria-label="Classification confidence"></progress><p>${esc(classification.reason)}</p>` : '<p>The agent is assessing the first message.</p>'}</section>
    <section class="context-section"><h3>Ownership</h3><dl><div><dt>Status</dt><dd>${pill(detail.status)}</dd></div><div><dt>Owner</dt><dd>${esc(detail.owner)}</dd></div><div><dt>Requested by</dt><dd>${esc(detail.creatorName)}</dd></div><div><dt>Last agent turn</dt><dd>${esc(agentMode(detail.agentMode))}</dd></div></dl></section>
    <section class="context-section"><h3>Pending actions</h3>${detail.pending.length ? `<ul class="context-list">${detail.pending.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>` : '<p>No pending actions.</p>'}${detail.blockers.length ? `<h3 class="blocker-heading">Blockers</h3>${list(detail.blockers)}` : ''}</section>
    ${scenario ? `<section class="context-section scenario-tip"><h3>${icon('test', 16)} Scenario guide</h3><p>${esc(scenario.prompt)}</p></section>` : ''}
    ${classification?.supportingEvidence?.length ? `<section class="context-section"><h3>Classification evidence</h3><div class="chip-row">${classification.supportingEvidence.map((ref) => `<button type="button" class="chip" data-action="evidence" data-type="${ref.type}" data-id="${ref.id}">${ref.type === 'message' ? 'Message' : 'Event'} ${ref.id}</button>`).join('')}</div></section>` : ''}
  </aside>`;
}

function message(entry) {
  const byAgent = entry.role === 'agent';
  return `<article class="message" id="message-${entry.id}"><span class="avatar ${byAgent ? 'agent' : 'human'}">${byAgent ? icon('sparkle', 19) : esc(initials(entry.name))}</span><div class="message-content"><div class="message-meta"><strong>${esc(entry.name)}</strong>${byAgent ? '<span class="agent-label">Agent</span>' : ''}<time datetime="${entry.at}">${time(entry.at)}</time></div><div class="message-body">${esc(entry.body)}</div></div></article>`;
}

function approvalCard(detail) {
  const approval = detail.approvals.find((item) => item.status === 'Pending');
  if (!approval) return '';
  const { role } = state.session.actor;
  const canReview = ['admin', approval.requestedRole].includes(role);
  return `<section class="workflow-banner"><span class="tile orange">${icon('clock', 19)}</span><div><strong>${approval.kind === 'prd' ? `PRD v${approval.version} needs product approval` : 'Sandbox proposal needs engineering approval'}</strong><p>${canReview ? 'Review the artifact and record a decision.' : `Waiting for a ${esc(roleNames[approval.requestedRole])} or Administrator.`}</p><div class="inline-actions">${approval.kind === 'prd' ? `<a class="text-link" href="#request/${detail.id}/prd">Read PRD</a>` : `<a class="text-link" href="#request/${detail.id}/investigation">Read proposal</a>`}${canReview ? `${button('Approve', 'approve', 'primary small')}${button('Request changes', 'reject', 'secondary small')}` : ''}</div></div></section>`;
}

function controls(detail) {
  const original = state.session.actor.id === detail.creator || state.session.actor.role === 'admin';
  const validatedApproval = detail.approvals.some((item) => item.kind === 'sandbox' && item.status === 'Approved' && item.version === detail.validatedCandidate);
  const validation = original && detail.status === 'In progress' && (['policy', 'delivery', 'duplicate'].includes(detail.resolution?.kind) || (detail.resolution?.kind === 'proposal' && validatedApproval));
  return `${approvalCard(detail)}${validation ? `<section class="workflow-banner"><span class="tile blue">${icon('check', 18)}</span><div><strong>Confirm the outcome</strong><p>${esc(detail.resolution.summary)}</p><div class="inline-actions">${button('Confirm resolution', 'validate', 'primary small')}${button('Outcome failed', 'validation-failed', 'secondary small')}</div></div></section>` : ''}`;
}

function conflicts(detail) {
  const canResolve = ['product', 'admin'].includes(state.session.actor.role);
  return detail.conflicts.filter((item) => !item.resolved).map((item) => `<section class="conflict-box"><h3>${icon('conflict', 17)} Conflicting statements about ${esc(item.field)}</h3>${item.options.map((option) => `<blockquote><strong>${esc(option.actorName)}</strong><p>${esc(option.quote)}</p></blockquote>`).join('')}${canResolve ? `<button class="button secondary small" type="button" data-action="conflict" data-id="${item.id}">Record decision</button>` : '<p class="muted">Waiting for Product Manager review.</p>'}</section>`).join('');
}

function conversation(detail) {
  return `<div class="conversation-panel"><div class="conversation-scroll"><div class="conversation-day">${date(detail.created, { weekday: 'short', month: 'short', day: 'numeric' })}</div>${detail.messages.map(message).join('')}${detail.busy ? '<div class="agent-working" role="status"><i></i> Agent is working…</div>' : ''}${conflicts(detail)}${controls(detail)}</div>
    <div class="composer-wrap">${detail.status === 'Resolved' ? `<div class="closed-note">${icon('check', 17)} Request resolved ${button('Reopen', 'reopen', 'secondary small')}</div>` : detail.pendingTurn && !detail.busy ? `<div class="closed-note">${icon('alert', 17)} The last message is saved. ${button('Retry agent turn', 'retry', 'secondary small')}</div>` : `<form class="composer" id="composer"><label class="sr-only" for="reply">Reply to the agent</label><textarea id="reply" name="message" rows="2" maxlength="2500" placeholder="Add context or reply to the agent…" required ${detail.busy ? 'disabled' : ''}>${esc(state.draft)}</textarea><div class="composer-bottom"><span>${esc(state.session.actor.name)} · ${roleNames[state.session.actor.role]}</span><button class="button primary small" ${detail.busy ? 'disabled' : ''} type="submit">Send ${icon('send', 15)}</button></div></form>`}</div>
  </div>`;
}

function pretty(value) { return `<pre>${esc(typeof value === 'string' ? value : JSON.stringify(value, null, 2))}</pre>`; }

function toolResult(name, result) {
  if (name === 'inspect_records') return `<dl class="evidence-stats"><div><dt>Dashboard total</dt><dd>₹${number(result.dashboardTotal)}</dd></div><div><dt>Reconciled total</dt><dd>${result.reconciledTotal === null ? 'Unavailable' : `₹${number(result.reconciledTotal)}`}</dd></div><div><dt>Transactions</dt><dd>${result.rows.length}</dd></div></dl><div class="table-wrap"><table><thead><tr><th>Transaction</th><th>Status</th><th>Amount</th></tr></thead><tbody>${result.rows.map((row) => `<tr><td>${esc(row.id)}</td><td>${esc(row.status)}</td><td>₹${number(row.amount)}</td></tr>`).join('')}</tbody></table></div>`;
  if (name === 'inspect_source') return `<p class="file-name">${esc(result.path)}</p>${pretty(result.source)}${result.finding ? `<p>${esc(result.finding)}</p>` : ''}`;
  if (name === 'inspect_logs') return result.length ? `<div class="evidence-items">${result.map((row) => `<article><strong>${esc(row.code)} <span class="muted">${esc(row.level)}</span></strong><p>${esc(row.message)}</p></article>`).join('')}</div>` : '<p>No logs match this scope.</p>';
  if (name === 'search_knowledge' || name === 'search_history') return result.length ? `<div class="evidence-items">${result.map((row) => `<article><strong>${esc(row.title)} ${pill(row.status)}</strong><p>${esc(row.id)}${row.revision ? ` · revision ${esc(row.revision)}` : ''}</p>${row.body || row.resolution ? `<p>${esc(row.body || row.resolution)}</p>` : ''}</article>`).join('')}</div>` : '<p>No close matches were found.</p>';
  if (name === 'run_tests') return `<dl class="evidence-stats"><div><dt>Original</dt><dd>₹${number(result.baselineTotal)}</dd></div><div><dt>Candidate</dt><dd>₹${number(result.candidateTotal)}</dd></div><div><dt>Reconciled</dt><dd>₹${number(result.reconciledTotal)}</dd></div></dl><div class="test-results">${result.checks.map((check) => `<div><span class="result-mark ${check.pass ? 'pass' : 'fail'}">${icon(check.pass ? 'check' : 'close', 14)}</span><span><strong>${esc(check.name)}</strong><small>Expected ₹${number(check.expected)} · Actual ₹${number(check.actual)}${check.applicable === false ? ' · No posted reversals in this scope' : ''}</small></span></div>`).join('')}</div>`;
  if (name === 'stage_candidate') return `<p>${esc(result.rationale)}</p>${pretty(result.diff)}`;
  if (name === 'preview_sandbox') return `<dl class="evidence-stats"><div><dt>Before</dt><dd>₹${number(result.before)}</dd></div><div><dt>After</dt><dd>₹${number(result.after)}</dd></div><div><dt>Reference</dt><dd>₹${number(result.reference)}</dd></div></dl>`;
  if (name === 'inspect_external_evidence') return `<p>${esc(result.component)}${result.day ? ` · ${esc(result.day)}` : ''}</p>${result.observations.length ? `<div class="evidence-items">${result.observations.map((entry) => `<article><strong>${esc(entry.kind.toUpperCase())} · ${esc(entry.reference)}</strong><p>${esc(entry.summary)}</p></article>`).join('')}</div>` : '<p>The service returned no observations for this scope.</p>'}`;
  return pretty(result);
}

function investigation(detail) {
  const hiddenFromEvidence = new Set(['generate_prd', 'request_approval', 'create_tickets']);
  const events = detail.audit.filter((entry) => entry.kind === 'tool' && entry.data.phase === 'finished' && !hiddenFromEvidence.has(entry.label));
  const outcome = detail.resolution;
  const canPublish = state.session.github && ['engineer', 'admin'].includes(state.session.actor.role) && outcome?.preview && detail.validatedCandidate && detail.approvals.some((item) => item.status === 'Approved' && item.version === detail.validatedCandidate);
  const github = outcome?.github ? `<a class="text-link" href="${esc(outcome.github.url)}" target="_blank" rel="noopener noreferrer">GitHub pull request #${outcome.github.number} ${icon('arrow', 15)}</a>` : canPublish ? button('Publish draft PR to GitHub', 'github-publish-pr', 'secondary small') : '';
  const canRead = state.session.evidenceConnected && ['engineer', 'admin'].includes(state.session.actor.role) && detail.status !== 'Resolved';
  return `<div class="tab-scroll"><div class="panel-heading"><h2>Investigation</h2><p>Tool results, test evidence, and proposed outcomes.</p>${canRead ? `<div class="inline-actions">${button('Fetch connected evidence', 'external-evidence', 'secondary small')}</div>` : ''}</div>
    ${outcome ? `<article class="artifact ${outcome.kind === 'handoff' ? 'handoff' : ''}"><div class="artifact-head"><span class="tile ${outcome.kind === 'handoff' ? 'red' : 'purple'}">${icon(outcome.kind === 'handoff' ? 'alert' : 'check', 19)}</span><div><h3>${esc(outcome.title)}</h3><p>${esc(outcome.summary)}</p></div></div>${outcome.reasons ? list(outcome.reasons) : ''}${outcome.diff ? pretty(outcome.diff) : ''}<p>${esc(outcome.recommendation || '')}</p>${outcome.confirmation ? `<p><strong>Validated by ${esc(outcome.confirmation.by)}</strong> · ${esc(outcome.confirmation.reason)}</p>` : ''}${detail.duplicateId ? `<a class="text-link" href="${detail.duplicateId.startsWith('HIST-') ? '#knowledge' : '#request/' + detail.duplicateId}">Open linked record ${icon('arrow', 15)}</a>` : ''}${github}</article>` : ''}
    ${controls(detail)}${events.length ? `<h3 class="subheading">Execution evidence</h3><div class="event-list">${events.slice().reverse().map((entry) => `<details class="event" id="event-${entry.id}" ${entry.label === 'run_tests' ? 'open' : ''}><summary><span class="tile ${entry.data.ok ? 'violet' : 'red'} small-tile">${icon(entry.label === 'run_tests' ? 'test' : 'search', 16)}</span><span><strong>${esc(labels[entry.label] || entry.label)}</strong><small>Event ${entry.id} · ${time(entry.at)} · ${entry.data.durationMs} ms</small></span>${pill(entry.data.ok ? (entry.label === 'run_tests' && !entry.data.result.pass ? 'Tests failed' : 'Completed') : 'Failed')}</summary><div class="event-body">${entry.data.ok ? toolResult(entry.label, entry.data.result) : `<p>${esc(entry.data.error)}</p>`}</div></details>`).join('')}</div>` : '<div class="event empty"><p>Tool evidence appears as the agent investigates.</p></div>'}
  </div>`;
}

function product(detail) {
  const version = Number(state.prdVersion) || detail.prds.at(-1).version;
  const prd = detail.prds.find((item) => item.version === version) || detail.prds.at(-1);
  const review = detail.approvals.find((item) => item.kind === 'prd' && item.version === prd.version);
  return `<div class="tab-scroll"><div class="panel-heading"><div><h2>Product requirements</h2><p>Versioned requirements and stakeholder decisions.</p></div><label class="select-wrap"><span class="sr-only">PRD version</span><select id="prd-version">${detail.prds.slice().reverse().map((entry) => `<option value="${entry.version}" ${entry.version === prd.version ? 'selected' : ''}>Version ${entry.version}</option>`).join('')}</select></label></div>${approvalCard(detail)}<article class="document"><header><div>${pill(review?.status || 'Draft')}<span> · ${esc(agentMode(prd.source))}</span></div><h3>${esc(prd.title)}</h3><p>Version ${prd.version} · ${date(prd.created)}${review?.reviewer ? ` · Reviewed by ${esc(review.reviewer)}` : ''}</p></header>${Object.entries(sections).map(([key, label]) => `<section><h4>${label}</h4>${Array.isArray(prd[key]) ? list(prd[key]) : `<p>${esc(prd[key])}</p>`}</section>`).join('')}</article></div>`;
}

function tickets(detail) {
  const canEdit = ['engineer', 'admin'].includes(state.session.actor.role) && detail.status !== 'Resolved';
  return `<div class="tab-scroll"><div class="panel-heading"><h2>Engineering tickets</h2><p>Track delivery, acceptance criteria, and blockers.</p></div>${controls(detail)}<div class="tickets-grid">${detail.tickets.slice().reverse().map((ticket) => `<article class="artifact"><div class="ticket-top"><span>${esc(ticket.id)} · PRD v${ticket.version}</span>${pill(ticket.status)}</div><h3>${esc(ticket.title)}</h3><p>${esc(ticket.description)}</p><h4>Acceptance criteria</h4>${list(ticket.acceptance)}<h4>Dependencies</h4>${list(ticket.dependencies)}${ticket.blocker ? `<p class="ticket-blocker"><strong>Blocker</strong> ${esc(ticket.blocker)}</p>` : ''}<div class="inline-actions">${canEdit && ticket.status !== 'Superseded' ? `<button class="button secondary small" type="button" data-action="ticket" data-id="${esc(ticket.id)}">Update status</button>` : ''}${ticket.github ? `<a class="text-link" href="${esc(ticket.github.url)}" target="_blank" rel="noopener noreferrer">GitHub issue #${ticket.github.number} ${icon('arrow', 15)}</a>` : ''}${canEdit && ticket.status !== 'Superseded' && state.session.github ? githubTicketControls(ticket) : ''}</div></article>`).join('')}</div></div>`;
}

function githubTicketControls(ticket) {
  const control = (action, label) => `<button type="button" class="button secondary small" data-action="${action}" data-id="${esc(ticket.id)}">${label}</button>`;
  if (!ticket.github) return control('github-publish-issue', 'Publish to GitHub');
  return control('github-pull-status', 'Pull GitHub status') + control('github-push-status', 'Push status to GitHub');
}

function audit(detail) {
  return `<div class="tab-scroll"><div class="panel-heading"><h2>Audit history</h2><p>Decisions, tool calls, workflow transitions, and human actions.</p></div><div class="event-list">${detail.audit.slice().reverse().map((entry) => `<details class="event" id="event-${entry.id}"><summary><span class="tile small-tile ${entry.kind === 'status' ? 'blue' : entry.kind === 'conflict' ? 'orange' : 'violet'}">${icon(entry.kind === 'approval' ? 'shield' : entry.kind === 'conflict' ? 'conflict' : 'clock', 16)}</span><span><strong>${esc(labels[entry.label] || entry.label)}</strong><small>Event ${entry.id} · ${esc(entry.actor)} · ${time(entry.at)}</small></span>${pill(entry.data.phase || entry.kind)}</summary><div class="event-body">${pretty(entry.data)}</div></details>`).join('')}</div></div>`;
}

function workspace(detail, chosenTab) {
  const tabs = [['conversation', 'Conversation', conversation], ['investigation', 'Investigation', investigation], ['prd', 'PRD', product], ['tickets', 'Tickets', tickets], ['audit', 'Audit history', audit]];
  const visible = tabs.filter(([key]) => (key !== 'prd' || detail.prds.length) && (key !== 'tickets' || detail.tickets.length));
  const active = visible.find(([key]) => key === chosenTab) || visible[0];
  return `${topbar('Request details', true)}<div class="workspace"><section class="workspace-main"><header class="request-head"><div class="request-label"><span class="request-ref">REQ-${detail.id.slice(0, 6).toUpperCase()}</span>${pill(detail.status)}</div><h1>${esc(detail.title)}</h1><div class="request-actions">${detail.pending.length && !detail.pendingTurn ? button(`${icon('clock', 15)} Follow up`, 'follow-up', 'secondary small') : ''}${['In progress', 'Awaiting approval', 'Escalated'].includes(detail.status) && !detail.pendingTurn ? button('Reopen', 'reopen', 'plain small') : ''}</div></header><nav class="tabs" aria-label="Request sections">${visible.map(([key, label]) => `<a class="${key === active[0] ? 'selected' : ''}" ${key === active[0] ? 'aria-current="page"' : ''} href="#request/${detail.id}/${key}">${label}</a>`).join('')}</nav>${active[2](detail)}</section>${contextPanel(detail)}</div>`;
}

function knowledgePage() {
  return `${topbar('Knowledge base')}<div class="page"><div class="page-heading"><h1>Knowledge base</h1><p>Operational policies, product capabilities, and resolved incidents available to the agent.</p></div><div class="knowledge-grid">${state.knowledge.map((record) => `<article class="card knowledge-card"><div><span class="tile purple">${icon('knowledge', 19)}</span>${pill(record.status)}</div><h2>${esc(record.title)}</h2><p class="record-id">${esc(record.id)} · Revision ${esc(record.revision)}</p><p>${esc(record.body)}</p></article>`).join('')}</div></div>`;
}

function evaluationPage() {
  const report = state.evaluation;
  return `${topbar('Evaluation')}<div class="page"><div class="page-heading"><h1>Agent evaluation</h1><p>Reproducible checks for decisions, evidence, workflow recovery, and approvals.</p></div>${report ? `<div class="report-summary card"><strong>${report.passed} of ${report.total} checks passed</strong><span>${esc(report.mode)} · ${date(report.generatedAt)}</span></div><div class="metric-grid">${Object.values(report.metrics).map((metric) => `<article class="stat"><div><span>${esc(metric.label)}</span><strong>${metric.percent}%</strong><small>${esc(metric.detail)}</small></div></article>`).join('')}</div><div class="card eval-cases"><h2>Test cases</h2>${report.cases.map((test) => `<div><span><strong>${esc(test.name)}</strong>${test.error ? `<small>${esc(test.error)}</small>` : ''}</span>${pill(test.pass ? 'Passed' : 'Failed')}</div>`).join('')}</div>` : '<div class="card empty"><p>Run <code>npm run eval</code> to generate the evaluation report.</p></div>'}</div>`;
}

function render() {
  const { view, id, tab } = route();
  if (!state.session?.actor) {
    root.innerHTML = `<main class="login"><form id="login-form" class="card"><img src="/icon.svg" alt="" width="45" height="45"><h1>Sign in to CredResolve</h1><label>Account ID<input required name="id" autocomplete="username"></label>${state.session?.demo ? '' : '<label>Password<input type="password" required name="password" autocomplete="current-password"></label>'}<button type="submit" class="button primary">Sign in ${icon('arrow', 16)}</button></form></main>`;
    root.setAttribute('aria-busy', 'false');
    return;
  }
  const active = document.activeElement;
  const focusReply = active?.id === 'reply';
  const priorScroll = document.querySelector('.conversation-scroll');
  const fromBottom = priorScroll ? priorScroll.scrollHeight - priorScroll.scrollTop - priorScroll.clientHeight : 0;
  const scrollTop = priorScroll?.scrollTop || 0;
  const before = focusReply ? [active.selectionStart, active.selectionEnd] : null;
  let contents;
  if (view === 'requests') contents = requestList();
  else if (view === 'request') contents = state.detail?.id === id ? workspace(state.detail, tab) : `${topbar('Request details', true)}<div class="page"><div class="card empty"><h2>${esc(state.routeError || 'Loading request…')}</h2><a class="text-link" href="#requests">Back to requests</a></div></div>`;
  else if (view === 'knowledge') contents = knowledgePage();
  else if (view === 'evaluation') contents = evaluationPage();
  else contents = overview();
  root.innerHTML = shell(view, contents);
  root.setAttribute('aria-busy', 'false');
  const scroll = document.querySelector('.conversation-scroll');
  if (scroll) scroll.scrollTop = fromBottom < 120 ? scroll.scrollHeight : scrollTop;
  const reply = document.querySelector('#reply');
  if (before && reply && !reply.disabled) { reply.focus({ preventScroll: true }); reply.setSelectionRange(...before); }
}

function openDialog(title, markup, formId) {
  dialog.innerHTML = `<form id="${formId}" class="dialog-form"><header><h2>${title}</h2>${button(icon('close', 19), 'close', 'icon-button close-dialog')}</header>${markup}</form>`;
  const close = dialog.querySelector('[data-action="close"]');
  close.setAttribute('aria-label', 'Close dialog');
  if (!dialog.open) dialog.showModal();
}

function confirmation(title, text, action, label, placeholder = 'Explain your decision…') {
  openDialog(title, `<p>${esc(text)}</p><label>Reason<textarea name="reason" maxlength="700" rows="3" placeholder="${esc(placeholder)}" required></textarea></label><footer>${button('Cancel', 'close')}<button class="button primary" type="submit" name="operation" value="${action}">${label}</button></footer>`, 'confirmation-form');
}

function confirmPublish(action, ticketId = '') {
  const pr = action === 'github-publish-pr';
  const message = pr ? 'Publishes the reviewed sandbox fixture and opens a draft pull request.' : 'Shares the ticket title, description, acceptance criteria, and dependencies with the repository.';
  openDialog(pr ? 'Publish draft pull request' : 'Publish engineering ticket',
    `<p>${esc(message)} Destination <strong>${esc(state.session.github.repository)}</strong>.</p><input type="hidden" name="action" value="${esc(action)}"><input type="hidden" name="ticketId" value="${esc(ticketId)}"><footer>${button('Cancel', 'close')}<button class="button primary" type="submit">Publish to GitHub</button></footer>`, 'github-form');
}

async function login(id, password) {
  await api('/login', { id, password });
  await refreshSession();
}

async function refreshSession() {
  state.session = await api('/session');
  state.routeError = null;
  state.detail = null;
  if (state.session.actor) [state.requests, state.scenarios] = await Promise.all([api('/requests'), api('/scenarios')]);
  await loadRoute();
}

async function loadRoute() {
  const { view, id } = route();
  const timestamp = ++loadRoute.sequence;
  if (!state.session?.actor) { render(); return; }
  try {
    if (view === 'request' && id) {
      const detail = state.detail?.id === id ? state.detail : await api(`/requests/${id}`);
      if (timestamp !== loadRoute.sequence) return;
      if (state.detail?.id !== id) { state.draft = ''; state.prdVersion = null; }
      state.detail = detail;
      state.routeError = null;
    } else if (view === 'knowledge') {
      const rows = await api('/knowledge');
      if (timestamp !== loadRoute.sequence) return;
      state.knowledge = rows;
    } else if (view === 'evaluation') {
      const report = await api('/evaluation');
      if (timestamp !== loadRoute.sequence) return;
      state.evaluation = report;
    } else {
      const requests = await api('/requests');
      if (timestamp !== loadRoute.sequence) return;
      state.requests = requests;
    }
  } catch (error) {
    if (timestamp !== loadRoute.sequence) return;
    state.routeError = error.message;
    notify(error.message, true);
  }
  render();
}
loadRoute.sequence = 0;

async function newRequest(body) {
  const detail = await api('/requests', body);
  state.draft = '';
  state.prdVersion = null;
  state.detail = detail;
  if (dialog.open) dialog.close();
  location.hash = `request/${detail.id}`;
  render();
}

async function requestAction(action, body = {}) {
  const id = state.detail.id;
  const detail = await api(`/requests/${id}/${action}`, body);
  if (route().id === id) state.detail = detail;
  if (dialog.open) dialog.close();
  render();
}

function highlight(type, id) {
  const selected = document.querySelector(`#${type === 'message' ? 'message' : 'event'}-${id}`);
  if (!selected) return;
  if (selected.tagName === 'DETAILS') selected.open = true;
  selected.classList.add('highlight');
  selected.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => selected.classList.remove('highlight'), 3000);
}

const interactions = {
  new: () => openDialog('New request', '<p>Describe the issue or the outcome you’re trying to achieve.</p><label>Title <span class="muted">(optional)</span><input name="title" maxlength="115" placeholder="Short description"></label><label>What’s happening?<textarea name="message" maxlength="2500" rows="5" required placeholder="Include the affected workflow and what you expected to happen."></textarea></label><footer><button class="button secondary" type="button" data-action="close">Cancel</button><button class="button primary" type="submit">Send request</button></footer>', 'new-form'),
  close: () => dialog.close(),
  identity: () => openDialog('Switch demo identity', `<p>Use different sandbox roles to review requests and make decisions.</p><div class="identity-options">${state.session.users.map((user) => `<button type="button" data-action="switch" data-id="${user.id}" class="identity-option"><span class="avatar human">${esc(initials(user.name))}</span><span><strong>${esc(user.name)}</strong><small>${roleNames[user.role]}</small></span>${user.id === state.session.actor.id ? icon('check', 17) : icon('chevron', 17)}</button>`).join('')}</div>`, 'identity-form'),
  switch: async ({ id }) => { dialog.close(); await login(id); notify(`Switched to ${state.session.actor.name}.`); },
  logout: async () => { await api('/logout', {}); await refreshSession(); },
  launch: ({ id }) => newRequest({ scenario: id }),
  evidence: async ({ type, id }) => { const tab = type === 'message' ? 'conversation' : 'audit'; history.replaceState(null, '', `#request/${state.detail.id}/${tab}`); render(); highlight(type, id); },
  'follow-up': async () => { await requestAction('follow-up'); notify('Follow-up recorded in the conversation.'); },
  retry: () => requestAction('retry'),
  'github-publish-pr': () => confirmPublish('github-publish-pr'),
  'github-publish-issue': ({ id }) => confirmPublish('github-publish-issue', id),
  'github-pull-status': async ({ id }) => { await requestAction('github-pull-status', { ticketId: id }); notify('GitHub status synced.'); },
  'github-push-status': async ({ id }) => { await requestAction('github-push-status', { ticketId: id }); notify('Status sent to GitHub.'); },
  'external-evidence': () => openDialog('Fetch connected evidence', `<p>Fetch read-only observations from the configured evidence service. Results are visible to people with access to this request.</p><label>Service identifier<input name="component" maxlength="60" required placeholder="collections-dashboard"></label><label>Date <span class="muted">(optional)</span><input type="date" name="day" value="${esc(state.detail.facts.day?.value || '')}"></label><footer>${button('Cancel', 'close')}<button type="submit" class="button primary">Fetch evidence</button></footer>`, 'evidence-form'),
  approve: () => {
    const approval = state.detail.approvals.find((item) => item.status === 'Pending');
    openDialog('Approve request', `<p>${approval.kind === 'prd' ? 'Approval creates engineering tickets for this PRD version.' : 'Approval sends the scoped sandbox outcome to the requester for validation.'}</p><label>Review note <span class="muted">(optional)</span><textarea name="reason" maxlength="700" rows="3"></textarea></label><footer>${button('Cancel', 'close')}<button class="button primary" type="submit" value="approve">Approve</button></footer>`, 'confirmation-form');
  },
  reject: () => confirmation('Request changes', 'The current approval is rejected and the request reopens for revision.', 'reject', 'Request changes'),
  validate: () => confirmation('Confirm resolution', 'Record what you verified against the original request.', 'validate', 'Confirm resolution', 'What did you verify?'),
  'validation-failed': () => confirmation('Report failed validation', 'The request will reopen with your feedback attached.', 'validation-failed', 'Reopen request', 'What still fails?'),
  reopen: () => confirmation('Reopen request', 'Add the new evidence or explain why the request needs another review.', 'reopen', 'Reopen request'),
  conflict: ({ id }) => {
    const conflict = state.detail.conflicts.find((item) => item.id === id);
    openDialog('Record a stakeholder decision', `<input type="hidden" name="conflictId" value="${conflict.id}"><label>Agreed statement<select name="messageId">${conflict.options.map((option) => `<option value="${option.messageId}">${esc(option.actorName)} · ${esc(option.value)}</option>`).join('')}</select></label><label>Decision rationale<textarea required name="reason" rows="3" maxlength="700"></textarea></label><footer>${button('Cancel', 'close')}<button class="button primary" type="submit">Save decision</button></footer>`, 'conflict-form');
  },
  ticket: ({ id }) => {
    const ticket = state.detail.tickets.find((item) => item.id === id);
    openDialog('Update engineering ticket', `<input type="hidden" name="ticketId" value="${esc(id)}"><p>${esc(ticket.title)}</p><label>Status<select name="status">${['To do', 'In progress', 'Blocked', 'Done'].map((value) => `<option ${value === ticket.status ? 'selected' : ''}>${value}</option>`).join('')}</select></label><label>Update note <span class="muted">(required when blocked)</span><textarea name="reason" rows="3" maxlength="700">${esc(ticket.blocker)}</textarea></label><footer>${button('Cancel', 'close')}<button type="submit" class="button primary">Save update</button></footer>`, 'ticket-form');
  },
};

document.addEventListener('click', async (event) => {
  const element = event.target.closest('[data-action]');
  if (!element) return;
  try {
    element.disabled = true;
    await interactions[element.dataset.action]?.(element.dataset);
  } catch (error) { notify(error.message, true); }
  finally { element.disabled = false; }
});

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const submitter = event.submitter;
  const data = Object.fromEntries(new FormData(form));
  try {
    if (submitter) submitter.disabled = true;
    if (form.id === 'new-form') await newRequest(data);
    if (form.id === 'login-form') await login(data.id, data.password);
    if (form.id === 'composer') {
      const previous = state.draft;
      state.draft = '';
      try { await requestAction('message', data); } catch (error) { state.draft = previous; throw error; }
    }
    if (form.id === 'conflict-form') await requestAction('resolve-conflict', data);
    if (form.id === 'ticket-form') await requestAction('ticket', data);
    if (form.id === 'github-form') {
      await requestAction(data.action, { ticketId: data.ticketId });
      notify('GitHub artifact linked.');
    }
    if (form.id === 'evidence-form') {
      await requestAction('inspect-external-evidence', data);
      notify('Evidence attached.');
    }
    if (form.id === 'confirmation-form') {
      const action = submitter?.value;
      const approval = state.detail.approvals.find((item) => item.status === 'Pending');
      if (['approve', 'reject'].includes(action)) await requestAction('review', { approvalId: approval.id, decision: action === 'approve' ? 'Approved' : 'Rejected', reason: data.reason });
      else if (['validate', 'validation-failed'].includes(action)) await requestAction('validate', { success: action === 'validate', reason: data.reason });
      else if (action === 'reopen') await requestAction('reopen', data);
    }
  } catch (error) { notify(error.message, true); }
  finally { if (submitter) submitter.disabled = false; }
});

document.addEventListener('input', (event) => {
  if (event.target.id === 'reply') state.draft = event.target.value;
  if (event.target.id === 'search-requests') {
    state.query = event.target.value;
    document.querySelector('#request-table').innerHTML = requestTable(matchingRequests(), true);
  }
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'prd-version') { state.prdVersion = event.target.value; render(); }
  if (event.target.id === 'filter-status') {
    state.filter = event.target.value;
    document.querySelector('#request-table').innerHTML = requestTable(matchingRequests(), true);
  }
});
window.addEventListener('hashchange', loadRoute);

let polling = false;
let lastPoll = 0;
setInterval(async () => {
  const { view, id } = route();
  if (polling || document.hidden || dialog.open || view !== 'request' || state.detail?.id !== id || (!state.detail.pendingTurn && Date.now() - lastPoll < 2800)) return;
  polling = true;
  lastPoll = Date.now();
  try {
    const detail = await api(`/requests/${id}`);
    if (route().id === id && state.detail?.id === id && (detail.updated !== state.detail.updated || detail.busy !== state.detail.busy || detail.audit.at(-1)?.id !== state.detail.audit.at(-1)?.id)) { state.detail = detail; render(); }
  } catch (error) { if (state.detail?.pendingTurn) notify(error.message, true); }
  finally { polling = false; }
}, 700);

try {
  state.session = await api('/session');
  if (state.session.demo && !state.session.actor) await login('anika');
  else await refreshSession();
} catch (error) {
  root.innerHTML = `<main class="login"><div class="card"><h1>Workspace unavailable</h1><p>${esc(error.message)}</p><a class="button secondary" href="/">Reload</a></div></main>`;
  root.setAttribute('aria-busy', 'false');
}
