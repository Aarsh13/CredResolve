import { createHash, randomUUID } from 'node:crypto';
import { now } from './store.mjs';
import { createTools } from './tools.mjs';
import { makePrd } from './product.mjs';
import { sandboxScope } from './sandbox.mjs';

export const agentUser = { id: 'agent', name: 'CredResolve Agent', role: 'agent' };
const isProduct = (category) => ['New feature', 'Enhancement'].includes(category);
const normalized = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const money = (value) => `₹${new Intl.NumberFormat('en-IN').format(value)}`;
const error = (message, status = 409) => Object.assign(new Error(message), { status });
const hasConflict = (state) => state.conflicts.some((item) => !item.resolved);

function clarificationQuestions(area, missing) {
  if (area !== 'collections') return missing.map((item) => item.question);
  const remaining = new Map(missing.map((item) => [item.field, item.question]));
  const questions = [];
  if (['metric', 'branch', 'day'].every((field) => remaining.has(field))) {
    questions.push('Which collection metric is wrong, and which branch and posting date did you select?');
    for (const field of ['metric', 'branch', 'day']) remaining.delete(field);
  }
  if (remaining.has('actual') && remaining.has('expected')) {
    questions.push('What total did the dashboard show, and what total did your reconciliation report?');
    remaining.delete('actual');
    remaining.delete('expected');
  }
  return questions.concat([...remaining.values()]);
}

export function createAgent(store, providerFactory) {
  const tools = createTools(store);
  const busy = new Set();

  function transition(state, status, actor = agentUser) {
    if (state.classification && state.pending.length) state.classification.next = state.pending[0];
    if (state.status === status) return;
    store.event(state.id, 'status', `${state.status} → ${status}`, actor.id, { from: state.status, to: status });
    state.status = status;
  }

  function note(state, body) {
    if (body) store.message(state.id, agentUser, body);
  }

  function event(state, kind, label, data = {}) {
    return store.event(state.id, kind, label, agentUser.id, data);
  }

  function supersede(state, reason) {
    for (const approval of state.approvals.filter((item) => item.status === 'Pending')) {
      approval.status = 'Superseded';
      event(state, 'approval', 'Approval superseded', { approvalId: approval.id, reason });
    }
    for (const ticket of state.tickets.filter((item) => item.status !== 'Superseded')) ticket.status = 'Superseded';
  }

  function remember(state, facts, latest) {
    for (const [field, fact] of Object.entries(facts)) {
      const next = { ...fact, actor: latest.actor, actorName: latest.name, messageId: latest.id };
      const prior = Object.hasOwn(state.facts, field) ? state.facts[field] : null;
      if (!prior) {
        Object.defineProperty(state.facts, field, { value: next, enumerable: true, writable: true, configurable: true });
        continue;
      }
      if (normalized(prior.value) === normalized(next.value)) continue;
      const existing = state.conflicts.find((item) => item.field === field && !item.resolved);
      if (existing) {
        if (!existing.options.some((item) => normalized(item.value) === normalized(next.value) && item.actor === next.actor)) existing.options.push(next);
        continue;
      }
      if (prior.actor === next.actor && /\b(?:correction|actually|to clarify|updated)\b/i.test(latest.body)) {
        state.facts[field] = next;
        event(state, 'decision', `Requester corrected ${field}`, { previous: prior, next });
        if (['branch', 'day', 'metric', 'actual', 'expected'].includes(field) && state.candidate) {
          supersede(state, 'Investigation scope changed');
          state.candidate = null;
          state.validatedCandidate = null;
        }
        continue;
      }
      const conflict = { id: randomUUID(), field, options: [prior, next], resolved: null };
      state.conflicts.push(conflict);
      event(state, 'conflict', `Conflicting statements about ${field}`, conflict);
    }
  }

  function classify(state, decision) {
    const previous = state.classification;
    state.classification = decision;
    event(state, 'decision', previous?.category && previous.category !== decision.category ? 'Classification revised' : 'Classification assessed', {
      previous: previous?.category ?? null, ...decision,
    });
  }

  function requestApproval(state, actor, kind) {
    const call = tools.run('request_approval', state, actor, { kind });
    if (!call.ok) throw error(call.error);
    const approval = { ...call.result, id: randomUUID(), requestedAt: now(), requestedRole: kind === 'prd' ? 'product' : 'engineer' };
    state.approvals.push(approval);
    state.pending = [kind === 'prd' ? `Product review for PRD v${approval.version}` : 'Engineer review of the local sandbox proposal'];
    state.owner = kind === 'prd' ? 'Product Manager' : 'Engineering';
    transition(state, 'Awaiting approval');
    return approval;
  }

  function escalate(state, summary, reasons, evidence, recommendation, owner = 'Engineering') {
    state.owner = owner;
    state.blockers = reasons;
    state.pending = [`${owner} review of the investigation handoff`];
    state.resolution = { kind: 'handoff', title: 'Investigation handoff', summary, reasons, evidence, recommendation };
    transition(state, 'Escalated');
    event(state, 'decision', 'Escalated with evidence', state.resolution);
    return `${summary}\n\n${recommendation}`;
  }

  function useTools(state, actor, plan) {
    const query = state.title;
    const args = { query, area: plan.area };
    const names = new Set(['search_history', 'search_knowledge', ...plan.tools]);
    if (plan.area === 'collections' && sandboxScope(state.facts) && !plan.missing.length && plan.category === 'Bug') {
      for (const name of ['inspect_records', 'inspect_logs', 'inspect_source']) names.add(name);
    }
    if (plan.area === 'dialer' && !plan.missing.length) {
      for (const name of ['inspect_logs', 'inspect_source']) names.add(name);
    }
    const results = {};
    for (const name of names) {
      if (name.startsWith('inspect_') && !['collections', 'dialer'].includes(plan.area)) continue;
      if (name === 'inspect_records' && plan.area !== 'collections') continue;
      if (name.startsWith('inspect_') && state.status !== 'Investigating') transition(state, 'Investigating');
      const audience = name === 'search_history' ? { id: state.creator, role: 'requester' } : actor;
      const call = tools.run(name, state, audience, args);
      results[name] = call;
      if (call.ok && (name.startsWith('inspect_') || call.result.length)) state.evidence.push({ id: call.event, tool: name });
    }
    return results;
  }

  function investigateCollections(state, actor, calls) {
    const failure = ['inspect_records', 'inspect_logs', 'inspect_source'].find((name) => !calls[name]?.ok);
    const evidence = Object.values(calls).filter((call) => call.ok).map((call) => call.event);
    if (failure) return escalate(state, 'I could not complete the sandbox investigation.', [`${failure}: ${calls[failure]?.error || 'No result'}`], evidence, 'An engineer should reproduce the issue with the requester’s filters and compare the dashboard with the reconciliation ledger.');
    const records = calls.inspect_records.result;
    if (records.reconciledTotal === null) return escalate(state, `The sandbox has no independent reconciliation snapshot for ${records.scope.branch} on ${records.scope.day}.`, ['Missing signed reference total'], evidence, 'An engineer should obtain the reconciliation snapshot before changing the calculation.');
    if (!records.reproduced) return escalate(state, `The sandbox dashboard and ledger both show ${money(records.dashboardTotal)} for this scope.`, ['Reported drift could not be reproduced'], evidence, 'Verify the requester’s filters, data freshness, and the reference report before revisiting the calculation.');

    const numeric = (field) => Number(state.facts[field].value.replace(/[,₹\s]|INR/gi, ''));
    if (numeric('actual') !== records.dashboardTotal || numeric('expected') !== records.reconciledTotal) {
      return escalate(state, `The sandbox reproduced a mismatch of ${money(records.dashboardTotal)} versus ${money(records.reconciledTotal)}, but those totals differ from the requester’s report.`, ['Reported figures do not match the sandbox reproduction'], evidence, 'Confirm filters, posting date, and source before applying the candidate to this report.');
    }
    if (!/\b(net collect(?:ed|ions?)|collection total)\b/i.test(state.facts.metric.value)) return escalate(state, 'The sandbox reproduces net collection totals. The reported metric uses a different definition.', ['Metric mismatch'], evidence, 'Identify the calculation and reconciliation source for the exact reported metric.');

    const { scope, rows, dashboardTotal, reconciledTotal } = records;
    classify(state, { category: 'Bug', confidence: 0.97, reason: 'The dashboard query and independent reconciliation disagree for the reported scope.', supportingEvidence: evidence.map((id) => ({ type: 'audit', id })), missing: [], next: 'Test a scoped status filter in the sandbox.' });
    event(state, 'decision', 'Root-cause hypothesis', { hypothesis: 'The baseline query includes pending and failed amounts', scope, evidence });
    if (!state.candidate) {
      const staged = tools.run('stage_candidate', state, actor, { records });
      if (!staged.ok) return escalate(state, 'The mismatch reproduced, but a supported candidate could not be staged.', [staged.error], evidence.concat(staged.event), 'Review the captured records and query before proposing a patch.');
      state.candidate = staged.result;
      evidence.push(staged.event);
    }
    transition(state, 'Testing');
    const test = tools.run('run_tests', state, actor, {});
    evidence.push(test.event);
    state.evidence.push({ id: test.event, tool: 'run_tests' });
    if (!test.ok || !test.result.pass) {
      const failed = test.ok ? test.result.checks.filter((check) => !check.pass).map((check) => `${check.name} (expected ${money(check.expected)}, actual ${money(check.actual)})`) : [test.error];
      const revised = test.ok && test.result.reversals.length ? `The hypothesis was incomplete. The candidate also excluded posted reversal ${test.result.reversals.map((row) => row.id).join(', ')}, so it produced ${money(test.result.candidateTotal)} instead of ${money(reconciledTotal)}.` : 'The evidence does not support promoting the candidate.';
      event(state, 'decision', 'Hypothesis revised after regression failure', { revised, testEvent: test.event });
      state.validatedCandidate = null;
      return escalate(state, `I reproduced the ${scope.branch} mismatch and ran the staged fix. ${revised}`, failed, evidence, 'Engineering should confirm reversal semantics and test a signed status mapping against additional posting dates before review. The failed candidate remains isolated.');
    }
    state.validatedCandidate = `${state.candidate.id}@${test.event}`;
    state.resolution = { kind: 'proposal', title: 'Local pull request proposal',
      summary: `For ${scope.branch} on ${scope.day}, the dashboard included pending and failed rows and returned ${money(dashboardTotal)} instead of ${money(reconciledTotal)}. The scoped candidate produced ${money(test.result.candidateTotal)}.`,
      scope, evidence, tests: test.result.checks, diff: state.candidate.diff,
      recommendation: 'Review the scoped sandbox candidate. A broad rollout would require reversal and cross-branch coverage.',
    };
    requestApproval(state, actor, 'sandbox');
    return `I reproduced the mismatch in ${rows.length} sandbox transactions and traced it to the query’s missing status filter. The scoped candidate matched the independent total of ${money(reconciledTotal)} and passed its checks. I prepared a local pull request proposal and requested an engineer’s review.`;
  }

  function investigateDialer(state, calls) {
    const policy = calls.search_knowledge?.result?.find((entry) => entry.id === 'OPS-17' && entry.status === 'current');
    const trace = calls.inspect_logs?.result?.find((entry) => entry.code === 'DIAL_WINDOW_BLOCK');
    const config = calls.inspect_source?.result?.source;
    const evidence = [calls.search_knowledge, calls.inspect_logs, calls.inspect_source].filter((item) => item?.ok).map((item) => item.event);
    const reportedTime = state.facts.localTime?.value.match(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?/i);
    const hour = reportedTime ? Number(reportedTime[1]) % (reportedTime[3] ? 12 : 24) + (reportedTime[3]?.toLowerCase() === 'pm' ? 12 : 0) : null;
    const queue = state.facts.queue?.value || '';
    if (!policy || !trace || config?.policy !== policy.id || config.revision !== policy.revision || !/^(?:outbound )?collections?$/i.test(queue) || hour === null || (hour >= 9 && hour < 19)) {
      return escalate(state, 'I could not match the report to the sandbox’s current calling policy and observed block.', ['Queue, time, or evidence differs from the supported sandbox case'], evidence, 'Ask the operations owner to confirm the exact queue, customer time zone and applicable policy. The configuration remains unchanged.', 'Operations');
    }
    classify(state, { category: 'Configuration / operational issue', confidence: 0.98, reason: 'The current signed sandbox policy, deployed configuration, and block log agree. The older 20:00 notes are superseded.', supportingEvidence: evidence.map((id) => ({ type: 'audit', id })), missing: [], next: 'Confirm the policy explanation or refer an exception request to Operations.' });
    state.resolution = { kind: 'policy', title: 'Calling policy verified', summary: 'The collections dialer correctly blocks after-hours calls under OPS-17 revision 4.', evidence, recommendation: 'Take any requested exception to the named Operations policy owner.' };
    state.owner = state.creatorName;
    state.pending = ['Requester confirmation'];
    state.blockers = [];
    transition(state, 'In progress');
    return 'I revised the initial bug classification. The sandbox blocked a collections call at 19:06 local time and allowed one at 18:58. The active OPS-17 policy closes the queue at 19:00 and supersedes the old 20:00 training notes. An exception requires review by the Operations policy owner.';
  }

  function processPlan(state, actor, latest, plan) {
    if (state.pendingTurn?.resolvedField) delete plan.facts[state.pendingTurn.resolvedField];
    remember(state, plan.facts, latest);
    const previousStatus = state.status;
    const priorClassification = state.classification;
    if (!priorClassification?.category && plan.category) transition(state, 'Classified');
    classify(state, { category: plan.category, confidence: plan.confidence, reason: plan.reason,
      supportingEvidence: [...new Set([latest.id, ...Object.values(state.facts).map((item) => item.messageId)])].slice(0, 12).map((id) => ({ type: 'message', id })),
      missing: plan.missing, next: plan.missing.length ? 'Gather remaining context' : 'Check corroborating evidence and choose a resolution path',
    });

    if (hasConflict(state)) {
      supersede(state, 'Conflicting stakeholder requirements');
      const open = state.conflicts.filter((item) => !item.resolved);
      state.owner = 'Product Manager';
      state.blockers = open.map((item) => `Conflicting statements about ${item.field}`);
      state.pending = ['Product Manager or Administrator records the agreed decision'];
      transition(state, 'Gathering information');
      return { reply: `I have different statements about ${open.map((item) => item.field).join(', ')}. ${open[0].options.map((item) => `${item.actorName}: “${item.value}”`).join(' · ')}\n\nI’ve kept both statements. A Product Manager or Administrator can select the agreed rule and record the rationale.` };
    }

    if (state.area === 'dialer' && state.resolution?.kind === 'policy' && priorClassification?.category === 'Configuration / operational issue') {
      state.classification = priorClassification;
      return { reply: 'The current policy decision is ready for requester confirmation. Reopen the request if you have evidence from a different queue or time window.' };
    }
    const calls = useTools(state, actor, plan);
    const duplicate = calls.search_history?.result?.find((item) => item.duplicate);
    if (duplicate) {
      state.duplicateId = duplicate.id;
      const evidence = [calls.search_history.event];
      classify(state, { category: 'Duplicate', confidence: 0.97, reason: 'An existing request shares the same normalized issue and recorded scope.', supportingEvidence: [{ type: 'audit', id: evidence[0] }], missing: [], next: 'Review the linked item before confirming closure.' });
      state.resolution = { kind: 'duplicate', title: 'Related request found', summary: `Linked to ${duplicate.title}.`, evidence, recommendation: duplicate.resolution || 'Continue tracking the original request.' };
      state.owner = state.creatorName;
      state.pending = ['Requester confirmation'];
      transition(state, 'In progress');
      return { reply: `I found an existing match, “${duplicate.title}” (${duplicate.status}). Please review the link and confirm whether it covers your issue.` };
    }
    if (plan.missing.length || !plan.category) {
      const missing = plan.missing.length ? plan.missing : [{ field: 'problem', question: 'What was happening, and what result were you hoping for?' }];
      state.classification.missing = missing;
      state.owner = state.creatorName;
      state.pending = clarificationQuestions(plan.area, missing);
      state.blockers = [];
      transition(state, 'Gathering information');
      const lead = plan.area === 'productivity' && !state.prds.length ? 'Let’s pin down the workflow before choosing a solution. A simpler process or template may solve the same problem.' : '';
      return { reply: [lead, ...state.pending].filter(Boolean).join('\n\n') };
    }
    state.pending = [];
    state.blockers = [];
    if (plan.area === 'dialer') return { reply: investigateDialer(state, calls) };
    if (plan.category === 'Bug' && plan.area === 'collections') {
      if (state.validatedCandidate && state.resolution?.kind === 'proposal' && ['Awaiting approval', 'In progress'].includes(previousStatus)) {
        state.pending = previousStatus === 'Awaiting approval' ? ['Engineer review of the local sandbox proposal'] : ['Requester validation of the sandbox result'];
        transition(state, previousStatus);
        return { reply: 'The scoped proposal and its passing tests are available in the investigation. The next step is the pending human review.' };
      }
      return { reply: investigateCollections(state, actor, calls) };
    }
    if (isProduct(plan.category)) {
      const knowledge = calls.search_knowledge?.result || [];
      const signature = createHash('sha256').update(JSON.stringify({ facts: state.facts, conflicts: state.conflicts, category: plan.category, revisions: knowledge.map(({ id, revision }) => [id, revision]) })).digest('hex');
      if (state.prds.at(-1)?.signature === signature && !['Reopened', 'Escalated'].includes(previousStatus)) {
        state.pending = previousStatus === 'Awaiting approval' ? [`Product review for PRD v${state.prds.at(-1).version}`] : state.tickets.filter((item) => !['Done', 'Superseded'].includes(item.status)).map((item) => item.title);
        state.blockers = state.tickets.filter((item) => item.status === 'Blocked').map((item) => item.blocker);
        transition(state, previousStatus);
        return { reply: 'I recorded your message. The approved scope or current draft is unchanged, and the existing workflow is still active.' };
      }
      if (!state.facts.problem || !state.facts.users || !state.facts.outcome) throw error('A PRD requires a problem, target users and an outcome.');
      return { draft: { knowledge, signature, fallback: makePrd(state, plan.area, knowledge) } };
    }
    return { reply: escalate(state, 'I captured the reported behavior and checked related issues and documentation. There is no authorized application integration for this request.', ['Application evidence is unavailable'], Object.values(calls).filter((item) => item.ok).map((item) => item.event), 'The owner should inspect application telemetry using the steps and expected result captured in this request.', plan.category === 'Configuration / operational issue' ? 'Operations' : 'Engineering') };
  }

  async function runTurn(state, actor) {
    if (busy.has(state.id)) throw error('The agent is processing this request.');
    busy.add(state.id);
    try {
      const messages = store.messages(state.id);
      const latest = messages.find((message) => message.id === state.pendingTurn?.messageId);
      if (!latest) throw error('The pending message could not be found.');
      const provider = providerFactory((metadata) => event(state, 'provider', `${metadata.kind} request`, metadata));
      const plan = await provider.plan({ state, latest, messages });
      let step;
      store.transaction(() => {
        state.agentMode = plan.source;
        state.area = plan.area;
        if (plan.providerError) event(state, 'provider', 'Switched to demo rules for this turn', { error: plan.providerError });
        step = processPlan(state, actor, latest, plan);
        if (!step.draft) {
          note(state, step.reply);
          state.pendingTurn = null;
        }
        store.save(state);
      });
      if (step.draft) {
        const { fallback, knowledge, signature } = step.draft;
        const drafted = await provider.draft(fallback, { facts: state.facts, decisions: fallback.decisions, existing: state.prds.at(-1), knowledge: knowledge.filter((entry) => entry.status === 'current'), initialTitle: state.title, template: fallback });
        store.transaction(() => {
          if (drafted.providerError) event(state, 'provider', 'PRD drafted with demo rules', { error: drafted.providerError });
          supersede(state, 'A new PRD version is ready for review');
          const result = tools.run('generate_prd', state, actor, { document: { ...drafted.document, signature, source: drafted.source, created: now() } });
          if (!result.ok) throw error(result.error);
          state.prds.push(result.result);
          requestApproval(state, actor, 'prd');
          note(state, `PRD v${result.result.version} is ready for product review. It includes the requester’s outcome, alternatives, acceptance criteria, and open questions. Approval creates scoped engineering tickets.`);
          state.pendingTurn = null;
          store.save(state);
        });
      }
    } catch (failure) {
      const persisted = store.get(state.id);
      if (persisted?.pendingTurn) {
        store.transaction(() => {
          event(persisted, 'decision', 'Agent turn interrupted', { error: failure.message, retryable: true });
          persisted.blockers = ['The saved agent turn can be retried.'];
          store.save(persisted);
        });
      }
      throw Object.assign(new Error('The agent turn was interrupted. The message is saved and can be retried.'), { status: 503 });
    } finally {
      busy.delete(state.id);
    }
  }

  function ensureIdle(state) {
    if (busy.has(state.id) || state.pendingTurn) throw error('This request has a pending agent turn.');
  }

  function startTurn(state, actor, message) {
    const id = store.message(state.id, actor, message);
    state.pendingTurn = { messageId: id, actor: { id: actor.id, name: actor.name, role: actor.role } };
    store.save(state);
  }

  async function submit(state, actor, message) {
    ensureIdle(state);
    if (state.status === 'Resolved') throw error('Reopen this resolved request before sending another message.');
    store.transaction(() => startTurn(state, actor, message));
    await runTurn(state, actor);
  }

  async function resolveConflict(state, actor, body) {
    ensureIdle(state);
    tools.requireRole(actor, ['product', 'admin']);
    const conflict = state.conflicts.find((item) => item.id === body.conflictId && !item.resolved);
    const selected = conflict?.options.find((item) => item.messageId === Number(body.messageId));
    if (!selected || !body.reason) throw error('Choose an attributed statement and give the decision rationale.', 400);
    store.transaction(() => {
      conflict.resolved = { ...selected, reason: body.reason, decidedBy: actor.name, at: now() };
      state.facts[conflict.field] = selected;
      store.event(state.id, 'conflict', `Decision recorded for ${conflict.field}`, actor.id, conflict);
      const decisionNote = `Decision on ${conflict.field}: ${selected.value}. Rationale: ${body.reason}`;
      if (!hasConflict(state)) {
        state.candidate = null;
        state.validatedCandidate = null;
        startTurn(state, actor, decisionNote);
        state.pendingTurn.resolvedField = conflict.field;
        store.save(state);
      } else {
        store.message(state.id, actor, decisionNote);
        store.save(state);
      }
    });
    if (state.pendingTurn) await runTurn(state, actor);
  }

  function review(state, actor, { approvalId, decision, reason }) {
    const approval = state.approvals.find((item) => item.id === approvalId && item.status === 'Pending');
    if (!approval || hasConflict(state)) throw error('There is no eligible approval for this request.');
    tools.requireRole(actor, [approval.requestedRole, 'admin']);
    if (!['Approved', 'Rejected'].includes(decision)) throw error('Choose Approve or Request changes.', 400);
    if (decision === 'Rejected' && !reason) throw error('Explain what needs to change.', 400);
    if (approval.kind === 'sandbox' && state.validatedCandidate !== approval.version) throw error('The sandbox proposal requires a passing current test run.');
    Object.assign(approval, { status: decision, reviewer: actor.name, reason, reviewedAt: now() });
    store.event(state.id, 'approval', `${approval.kind === 'prd' ? 'PRD' : 'Sandbox proposal'} ${decision.toLowerCase()}`, actor.id, approval);
    if (decision === 'Rejected') {
      state.pending = ['Requester input on the review feedback'];
      state.blockers = [reason];
      state.owner = state.creatorName;
      transition(state, 'Reopened', actor);
      if (approval.kind === 'sandbox') { state.candidate = null; state.validatedCandidate = null; }
      note(state, `${actor.name} requested changes. ${reason}`);
      return;
    }
    if (approval.kind === 'prd') {
      const result = tools.run('create_tickets', state, actor, { version: approval.version });
      if (!result.ok) throw error(result.error);
      state.tickets.push(...result.result);
      state.pending = result.result.map((item) => item.title);
      state.owner = 'Engineering';
      state.resolution = null;
      note(state, `${actor.name} approved PRD v${approval.version}. ${result.result.length} local engineering tickets are ready. I’ll track blockers and request validation when both are complete.`);
    } else {
      const preview = tools.run('preview_sandbox', state, actor, {});
      if (!preview.ok) throw error(preview.error);
      state.resolution.preview = preview.result;
      state.resolution.evidence.push(preview.event);
      state.pending = ['Requester validation of the sandbox result'];
      state.owner = state.creatorName;
      note(state, `${actor.name} approved the sandbox proposal. Please validate the scoped result against your original report.`);
    }
    transition(state, 'In progress', actor);
  }

  function updateTicket(state, actor, { ticketId, status, reason }) {
    tools.requireRole(actor, ['engineer', 'admin']);
    const active = state.tickets.filter((item) => item.status !== 'Superseded');
    const ticket = active.find((item) => item.id === ticketId);
    if (!ticket || !['To do', 'In progress', 'Blocked', 'Done'].includes(status)) throw error('Select an active ticket and a valid status.', 400);
    if (status === 'Blocked' && !reason) throw error('Describe what is blocking this ticket.', 400);
    if (state.status === 'Resolved') throw error('Reopen the request before updating tickets.');
    const previous = ticket.status;
    ticket.status = status;
    ticket.blocker = status === 'Blocked' ? reason : '';
    state.pending = active.filter((item) => item.status !== 'Done').map((item) => item.title);
    state.blockers = active.filter((item) => item.blocker).map((item) => `${item.id}: ${item.blocker}`);
    store.event(state.id, 'ticket', `${ticket.id} → ${status}`, actor.id, { previous, status, reason });
    if (!state.pending.length) {
      state.owner = state.creatorName;
      state.pending = ['Requester validation of the delivered outcome'];
      state.resolution = { kind: 'delivery', title: 'Ready for requester validation', summary: 'Engineering marked all active implementation tickets complete.', evidence: [], recommendation: 'Verify the original success metric and acceptance criteria against the delivered workflow.' };
      note(state, 'Engineering completed the current tickets. Please validate the delivered workflow against the original problem and success metric.');
    } else {
      state.owner = 'Engineering';
      state.resolution = null;
      note(state, `${ticket.id} moved to ${status}. ${ticket.blocker ? `Blocker: ${ticket.blocker}` : ''}`.trim());
    }
  }

  function validate(state, actor, { success, reason }) {
    if (actor.id !== state.creator && actor.role !== 'admin') throw error('The original requester or an Administrator can validate the outcome.', 403);
    const approvedSandbox = state.resolution?.kind === 'proposal' && state.approvals.some((item) => item.version === state.validatedCandidate && item.status === 'Approved');
    if (state.status !== 'In progress' || !(['policy', 'duplicate', 'delivery'].includes(state.resolution?.kind) || approvedSandbox)) throw error('There is no outcome awaiting requester validation.');
    if (typeof success !== 'boolean' || !reason) throw error('Provide the validation outcome and an explanation.', 400);
    store.event(state.id, 'feedback', success ? 'Requester validated the resolution' : 'Requester rejected the resolution', actor.id, { success, reason, resolution: state.resolution });
    if (!success) {
      reopen(state, actor, reason);
      return;
    }
    state.resolution = { ...state.resolution, confirmation: { by: actor.name, reason, at: now() } };
    state.pending = [];
    state.blockers = [];
    transition(state, 'Resolved', actor);
    note(state, `${actor.name} confirmed the outcome and closed the request. ${reason}`);
  }

  function reopen(state, actor, reason) {
    if (actor.id !== state.creator && !['admin', 'engineer', 'product'].includes(actor.role)) throw error('Your role cannot reopen the request.', 403);
    if (!reason) throw error('Give a reason for reopening.', 400);
    store.event(state.id, 'feedback', 'Request reopened', actor.id, { reason, previousResolution: state.resolution });
    supersede(state, 'Request reopened');
    state.owner = state.creatorName;
    state.pending = ['Provide updated behavior or revised requirements in the conversation'];
    state.blockers = [reason];
    state.resolution = null;
    state.candidate = null;
    state.validatedCandidate = null;
    state.duplicateId = null;
    transition(state, 'Reopened', actor);
    note(state, `${actor.name} reopened this request. ${reason}`);
  }

  function followUp(state, actor, automatic = false) {
    if (!state.pending.length) throw error('There are no pending actions to follow up on.');
    store.event(state.id, 'follow-up', automatic ? 'Automatic in-app follow-up' : 'In-app follow-up recorded', actor.id, { owner: state.owner, pending: state.pending, blockers: state.blockers });
    if (state.followUp) state.followUp.sentAt = now();
    note(state, `Follow-up for ${state.owner}: ${state.pending.join(' · ')}${state.blockers.length ? `. Blockers: ${state.blockers.join(' · ')}` : ''}`);
  }

  async function githubAction(state, actor, action, data, github) {
    ensureIdle(state);
    tools.requireRole(actor, ['engineer', 'admin']);
    if (!github) throw error('GitHub integration needs repository credentials.', 503);
    const publishPr = action === 'github-publish-pr';
    const ticket = state.tickets.find((item) => item.id === data.ticketId && item.status !== 'Superseded');
    if (publishPr) {
      const approved = state.approvals.some((item) => item.kind === 'sandbox' && item.status === 'Approved' && item.version === state.validatedCandidate);
      if (!approved || state.candidate?.id !== 'settled-only' || !state.resolution?.preview || hasConflict(state)) throw error('A passing sandbox candidate and engineering approval are required.');
      if (state.resolution.github) throw error('The current candidate already has a linked pull request.');
    } else {
      if (!ticket || hasConflict(state) || state.status === 'Resolved') throw error('Select an active ticket on an open request.');
      if (action === 'github-publish-issue' && ticket.github) throw error('This ticket already has a linked GitHub issue.');
      if (action !== 'github-publish-issue' && !ticket.github) throw error('Publish this ticket to GitHub before syncing it.');
    }
    busy.add(state.id);
    const context = { repository: github.repository, ticketId: ticket?.id };
    const githubTicket = ticket ? { ...ticket, requestId: state.id } : null;
    try {
      store.event(state.id, 'integration', action, actor.id, { phase: 'started', ...context });
      let remote;
      if (publishPr) remote = await github.publishProposal(state);
      else if (action === 'github-publish-issue') remote = await github.publishIssue(githubTicket);
      else if (action === 'github-push-status') remote = await github.updateIssue(githubTicket);
      else if (action === 'github-pull-status') remote = await github.readIssue(githubTicket);
      else throw error('Unknown GitHub action.', 404);

      store.transaction(() => {
        if (publishPr) {
          state.resolution.github = remote;
        } else {
          ticket.github = remote;
          if (action === 'github-pull-status') {
            const completed = remote.state === 'closed' && !['not_planned', 'duplicate'].includes(remote.stateReason);
            const synced = completed ? 'Done' : remote.state === 'closed' ? 'Blocked' : ticket.status === 'Done' ? 'To do' : ticket.status;
            const reason = synced === 'Blocked' ? 'GitHub closed the issue without marking the work complete.' : 'GitHub issue status synced';
            if (synced !== ticket.status || (synced === 'Blocked' && ticket.blocker !== reason && remote.state === 'closed')) updateTicket(state, actor, { ticketId: ticket.id, status: synced, reason });
          }
        }
        store.event(state.id, 'integration', action, actor.id, { phase: 'finished', ok: true, ...context, remote });
        store.save(state);
      });
    } catch (failure) {
      store.event(state.id, 'integration', action, actor.id, { phase: 'finished', ok: false, ...context, error: failure.message });
      throw failure;
    } finally {
      busy.delete(state.id);
    }
  }

  async function externalEvidence(state, actor, { component, day }, gateway) {
    ensureIdle(state);
    tools.requireRole(actor, ['engineer', 'admin']);
    if (!gateway) throw error('Configure the evidence endpoint before fetching external evidence.', 503);
    if (state.status === 'Resolved') throw error('Reopen this request to attach more evidence.');
    busy.add(state.id);
    const tool = 'inspect_external_evidence';
    const start = performance.now();
    try {
      store.event(state.id, 'tool', tool, actor.id, { phase: 'started', args: { component, day } });
      const result = await gateway.inspect(component, day);
      store.transaction(() => {
        const id = store.event(state.id, 'tool', tool, actor.id, { phase: 'finished', ok: true, result, durationMs: Math.round(performance.now() - start) });
        state.evidence.push({ id, tool });
        if (state.resolution?.kind === 'handoff') state.resolution.evidence.push(id);
        note(state, `I attached ${result.observations.length} observations for ${result.component} from the connected evidence service. Review the references in the investigation.`);
        store.save(state);
      });
    } catch (failure) {
      store.event(state.id, 'tool', tool, actor.id, { phase: 'finished', ok: false, error: failure.message, durationMs: Math.round(performance.now() - start) });
      throw failure;
    } finally {
      busy.delete(state.id);
    }
  }

  return {
    submit, resolveConflict, githubAction, externalEvidence,
    start(actor, title, scenario, message) {
      const state = store.transaction(() => {
        const created = store.create(actor, title, scenario);
        store.event(created.id, 'status', 'Request opened', actor.id, { scenario });
        startTurn(created, actor, message);
        return created;
      });
      return { state, run: () => runTurn(state, actor) };
    },
    async retry(state) {
      if (!state.pendingTurn) throw error('No interrupted turn was found.');
      await runTurn(state, state.pendingTurn.actor);
    },
    busy: (id) => busy.has(id),
    followUpDue(time = Date.now()) {
      store.transaction(() => {
        for (const state of store.due(time)) {
          if (busy.has(state.id)) continue;
          followUp(state, agentUser, true);
          store.save(state);
        }
      });
    },
    action(state, actor, action, body) {
      ensureIdle(state);
      store.transaction(() => {
        switch (action) {
          case 'review': review(state, actor, body); break;
          case 'ticket': updateTicket(state, actor, body); break;
          case 'validate': validate(state, actor, body); break;
          case 'reopen':
            if (!['Resolved', 'Escalated', 'In progress', 'Awaiting approval'].includes(state.status)) throw error('This request is already open for input.');
            reopen(state, actor, body.reason);
            break;
          case 'follow-up': followUp(state, actor); break;
          default: throw error('Unknown action.', 404);
        }
        store.save(state);
      });
    },
  };
}
