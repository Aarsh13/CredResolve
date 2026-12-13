export function makePrd(state, area, knowledge) {
  const value = (field) => state.facts[field]?.value;
  const sources = Object.values(state.facts).map(({ value, actorName, messageId }) => `${value} — ${actorName}, message ${messageId}`);
  const decisions = state.conflicts.filter((conflict) => conflict.resolved).map((conflict) => `${conflict.field}: ${conflict.resolved.value}. ${conflict.resolved.reason}`);
  const current = knowledge.filter((entry) => entry.status === 'current' && entry.area === area);
  const user = value('users');
  const problem = value('problem');
  const outcome = value('outcome');
  const productivity = area === 'productivity';
  const exports = area === 'exports';
  const access = value('access') || 'Restrict sensitive fields until the policy owner has decided.';
  const solution = productivity
    ? 'Pilot a structured disposition and note template and instrument after-call work. Use the baseline to decide whether an editable AI draft warrants a separate experiment.'
    : exports ? `Pilot a role-scoped daily export with a defined date range and an audit entry. Field policy: ${access}`
      : `Pilot the smallest workflow change that addresses the reported task for ${user}. Compare the proposed change with the existing process before broad rollout.`;
  const functional = productivity
    ? ['Offer a reusable disposition and notes template in the call wrap-up workflow.', 'Capture wrap-up start and submission events so the team can calculate after-call duration.', 'If an AI draft is evaluated later, require an agent to review and edit it before saving.']
    : exports ? ['Allow authorized supervisors to select a reporting day and download their permitted rows.', 'Apply column permissions in the server and record the user, time, and export scope.', `Enforce the approved field rule: ${access}`]
      : ['Support the reported task within the existing workflow for the affected role.', 'Record completed and failed attempts for the pilot.', 'Provide clear validation and a recoverable error state.'];
  const acceptance = productivity
    ? ['Given a completed call, the agent can save a disposition and editable notes using the template.', 'Given a saved wrap-up, the event data supports median duration by pilot group.', 'Given a declined AI draft during a future experiment, the current editable workflow stays available.']
    : exports ? ['An authorized supervisor can download one reporting day for their scope.', 'An unauthorized account receives an access error and never receives report rows.', `A field-level test verifies the approved rule: ${access}`]
      : [`A user in the stated role can complete the reported task under normal inputs.`, 'Invalid or incomplete inputs produce a clear, recoverable error.', 'Pilot telemetry captures the agreed outcome so the team can compare it with the baseline.'];

  return {
    title: `${state.title.replace(/[.!?]+$/, '')} — product requirements`,
    problem, background: current.length ? current.map((entry) => `${entry.id} rev ${entry.revision}: ${entry.body}`).join(' ') : 'The requester described the current workflow. Existing capabilities still need validation with the owner.',
    users: [user], painPoints: [problem], solution,
    alternatives: productivity ? ['Simplify or standardize the disposition form with templates.', 'Pilot editable AI-generated notes after establishing a baseline and checking note quality.', 'Keep the current workflow and invest in coaching or process changes.']
      : exports ? ['Provide a scoped in-app report view.', 'Offer an authorized scheduled delivery instead of an interactive download.']
        : ['Simplify the existing workflow with a process change.', 'Run a limited in-product pilot before building a broader feature.'],
    functional, nonFunctional: ['Apply least-privilege access and collect only required fields.', 'Record auditable actions and report failures without losing user input.', 'Agree on acceptable latency and data retention with the owner before rollout.'],
    stories: [`As ${user}, I can complete the affected task with less manual effort so I can meet the stated outcome.`],
    acceptance, edgeCases: productivity ? ['Abandoned calls and missing wrap-up events.', 'Agents editing or discarding an assistive draft.', 'Work that spans multiple customer interactions.'] : exports ? ['Empty reports, midnight boundaries, and access changes during export.', 'Sensitive fields outside approved roles.'] : ['Empty data, permission changes, interrupted work, and retries.'],
    dependencies: current.map((entry) => `${entry.id} rev ${entry.revision}`).concat(['Workflow owner and engineering review', 'Baseline and pilot measurement']),
    metrics: [outcome, 'Compare the agreed primary metric across baseline and pilot periods. Track error or quality regressions as a guardrail.'],
    openQuestions: ['Who owns the rollout and metric review?', 'What baseline period, pilot duration, and acceptable quality threshold should be used?'].concat(exports ? ['Has the policy owner signed off on any sensitive export field exception?'] : []),
    sources, decisions,
    work: [
      { title: productivity ? 'Instrument after-call work and establish the baseline' : 'Verify the workflow and define the pilot baseline', description: `Measure the current process for ${user} against the stated outcome.`, acceptance: [acceptance[1], `Record the baseline for: ${outcome}`], dependencies: ['Workflow owner and analytics review'] },
      { title: productivity ? 'Pilot structured call wrap-up' : exports ? 'Build the role-scoped daily report export' : 'Implement the scoped workflow pilot', description: solution, acceptance, dependencies: current.map((entry) => entry.id).concat('Approved scope and pilot baseline') },
    ],
  };
}
