import { inspectCollection, inspectSource, previewCandidate, sandboxScope, stageCandidate, testCandidate } from './sandbox.mjs';

const stopWords = new Set('a an and are as at be been by can could did do does for from has have how i in into is it me my need of on or our please so that the them they this to was we were what when where who why will with would you your'.split(' '));

function tokens(input) {
  return new Set((input.toLowerCase().match(/[a-z0-9]+/g) || []).filter((word) => word.length > 2 && !stopWords.has(word)));
}

function overlap(query, document) {
  const source = tokens(document);
  return [...query].filter((token) => source.has(token)).length;
}

export const readableTools = ['search_history', 'search_knowledge', 'inspect_logs', 'inspect_records', 'inspect_source'];

export function createTools(store) {
  const { db } = store;
  const logs = db.prepare('SELECT * FROM logs WHERE area = ? AND (? IS NULL OR scope = ?) AND (? IS NULL OR day = ?) ORDER BY day DESC, code LIMIT 10');

  function requireRole(actor, roles) {
    if (!roles.includes(actor.role)) throw Object.assign(new Error('Your role cannot perform this action.'), { status: 403 });
  }

  const implementations = {
    search_history(state, actor, { query }) {
      const terms = tokens(query);
      const matches = store.list(actor).filter((item) => item.id !== state.id && item.scenario === state.scenario).flatMap((item) => {
        const related = overlap(terms, item.title);
        const sameScope = Object.entries(state.facts).filter(([key]) => ['branch', 'day', 'queue'].includes(key))
          .every(([key, fact]) => item.facts[key]?.value.toLowerCase() === fact.value.toLowerCase());
        const duplicate = terms.size >= 3 && related === terms.size && terms.size === tokens(item.title).size && sameScope && !state.scenario;
        return related >= 2 ? [{ id: item.id, title: item.title, status: item.status, category: item.classification?.category, resolution: item.status === 'Resolved' ? item.resolution?.summary : null, related, duplicate }] : [];
      });
      for (const entry of store.knowledge().filter((entry) => entry.area === 'history')) {
        const titleWords = tokens(entry.title);
        const related = overlap(terms, entry.title);
        const duplicate = related >= 6 && related / terms.size >= 0.85 && related / titleWords.size >= 0.85;
        if (related >= 2) matches.push({ id: entry.id, title: entry.title, status: 'Resolved', resolution: entry.body, related, duplicate });
      }
      return matches.sort((a, b) => b.related - a.related).slice(0, 5);
    },
    search_knowledge(_state, _actor, { query, area }) {
      const terms = tokens(query);
      return store.knowledge().map((entry) => ({ ...entry, score: overlap(terms, `${entry.title} ${entry.area}`) + (entry.area === area ? 4 : 0) }))
        .filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
    },
    inspect_logs(state, _actor, { area }) {
      if (area === 'dialer') return logs.all(area, 'collections', 'collections', null, null);
      const scope = sandboxScope(state.facts);
      if (!scope) throw new Error('A supported branch and posting date are required to inspect collection logs.');
      return logs.all('collections', scope.branch, scope.branch, scope.day, scope.day);
    },
    inspect_records(state) {
      const scope = sandboxScope(state.facts);
      if (!scope) throw new Error('A supported branch and posting date are required to inspect collection records.');
      return inspectCollection(db, scope);
    },
    inspect_source(_state, _actor, { area }) {
      if (!['collections', 'dialer'].includes(area)) throw new Error('Source inspection is limited to the named sandbox applications.');
      return inspectSource(area);
    },
    stage_candidate(state, _actor, { records }) {
      if (state.classification?.category !== 'Bug' || state.conflicts.some((item) => !item.resolved)) throw new Error('Sandbox candidates require a classified bug without unresolved conflicts.');
      if (state.candidate) throw new Error('The request already has a sandbox candidate.');
      return stageCandidate(records);
    },
    run_tests(state) {
      if (!state.candidate) throw new Error('No sandbox candidate is staged.');
      return testCandidate(db, state.candidate);
    },
    preview_sandbox(state, actor) {
      requireRole(actor, ['engineer', 'admin']);
      if (!state.validatedCandidate || !state.approvals.some((item) => item.kind === 'sandbox' && item.version === state.validatedCandidate && item.status === 'Approved')) {
        throw new Error('The current candidate needs passing tests and engineer approval.');
      }
      return previewCandidate(db, state.candidate);
    },
    generate_prd(state, _actor, { document }) {
      if (!['New feature', 'Enhancement'].includes(state.classification?.category) || state.conflicts.some((item) => !item.resolved)) throw new Error('A product classification and reconciled requirements are required.');
      if (state.approvals.some((item) => item.status === 'Pending')) throw new Error('An approval is already pending.');
      return { ...document, version: state.prds.length + 1 };
    },
    request_approval(state, _actor, { kind }) {
      if (state.approvals.some((item) => item.status === 'Pending')) throw new Error('An approval is already pending.');
      const prd = state.prds.at(-1);
      if (kind === 'prd' && !prd) throw new Error('A PRD version is required.');
      if (kind === 'sandbox' && !state.validatedCandidate) throw new Error('A passing sandbox candidate is required.');
      return { kind, version: kind === 'prd' ? prd.version : state.validatedCandidate, status: 'Pending' };
    },
    create_tickets(state, actor, { version }) {
      requireRole(actor, ['product', 'admin']);
      if (state.conflicts.some((item) => !item.resolved)) throw new Error('Conflicts must be reconciled before ticket creation.');
      const prd = state.prds.at(-1);
      if (prd?.version !== version || !state.approvals.some((item) => item.kind === 'prd' && item.version === version && item.status === 'Approved')) {
        throw new Error('Creating tickets requires an approved current PRD.');
      }
      return prd.work.map((item, index) => ({ id: `ENG-${state.id.slice(0, 5).toUpperCase()}-${version}.${index + 1}`, ...item, version, status: 'To do', blocker: '', owner: 'Engineering' }));
    },
  };

  return {
    requireRole,
    run(name, state, actor, args) {
      const eventArgs = name === 'generate_prd' ? { sections: Object.keys(args.document) } : args;
      store.event(state.id, 'tool', name, actor.id, { phase: 'started', args: eventArgs });
      const start = performance.now();
      try {
        if (!Object.hasOwn(implementations, name)) throw new Error('Unknown tool.');
        const result = implementations[name](state, actor, args);
        const event = store.event(state.id, 'tool', name, actor.id, { phase: 'finished', ok: true, result, durationMs: Math.round(performance.now() - start) });
        return { ok: true, result, event };
      } catch (error) {
        const event = store.event(state.id, 'tool', name, actor.id, { phase: 'finished', ok: false, error: error.message, durationMs: Math.round(performance.now() - start) });
        return { ok: false, error: error.message, event };
      }
    },
  };
}
