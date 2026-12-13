import dialerConfig from '../sandbox/dialer-config.json' with { type: 'json' };

export const sandboxBranches = ['Mumbai', 'Pune'];

const baseline = `SELECT COALESCE(SUM(amount), 0) AS total
FROM payments WHERE branch = ? AND day = ?`;
const settledOnly = `${baseline} AND status = 'settled'`;

export function sandboxScope(facts) {
  const branch = sandboxBranches.find((name) => name.toLowerCase() === facts.branch?.value.toLowerCase());
  const day = facts.day?.value;
  return branch && /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? { branch, day } : null;
}

export function inspectCollection(db, scope) {
  const { branch, day } = scope;
  const rows = db.prepare('SELECT id, status, amount FROM payments WHERE branch = ? AND day = ? ORDER BY id').all(branch, day);
  const ledger = db.prepare('SELECT total FROM reconciliation WHERE branch = ? AND day = ?').get(branch, day);
  const { total } = db.prepare(baseline).get(branch, day);
  return { scope, currency: 'INR', rows, dashboardTotal: total, reconciledTotal: ledger?.total ?? null, reproduced: Boolean(ledger && ledger.total !== total),
    excludedStatuses: rows.filter((row) => ['pending', 'failed', 'void'].includes(row.status)).map((row) => row.status),
  };
}

export function inspectSource(area) {
  if (area === 'dialer') {
    return { path: 'sandbox/dialer-config.json', source: dialerConfig };
  }
  return { path: 'src/sandbox.mjs', source: baseline, finding: 'The current query has no payment-status filter.' };
}

export function stageCandidate({ scope, rows, reproduced }) {
  if (!reproduced || !rows.some((row) => ['pending', 'failed', 'void'].includes(row.status))) {
    throw new Error('A reproduced mismatch and evidence of noncontributing payment statuses are required.');
  }
  return {
    id: 'settled-only', scope, path: 'src/sandbox.mjs',
    rationale: 'Test whether excluding every non-settled status reconciles this sandbox scope.',
    diff: `  ${baseline.split('\n')[0]}\n- ${baseline.split('\n')[1]}\n+ ${settledOnly.split('\n')[1]}`,
  };
}

export function testCandidate(db, candidate) {
  const { scope } = candidate;
  const result = inspectCollection(db, scope);
  const { total } = db.prepare(settledOnly).get(scope.branch, scope.day);
  const reversals = result.rows.filter((row) => row.status === 'reversal');
  const settled = result.rows.filter((row) => row.status === 'settled').reduce((sum, row) => sum + row.amount, 0);
  const reversalTotal = reversals.reduce((sum, row) => sum + row.amount, 0);
  const otherScope = db.prepare('SELECT branch, day FROM reconciliation WHERE branch != ? OR day != ? ORDER BY branch, day LIMIT 1').get(scope.branch, scope.day);
  const routedTotal = (target) => db.prepare(target.branch === scope.branch && target.day === scope.day ? settledOnly : baseline).get(target.branch, target.day).total;
  const expectedOther = db.prepare(baseline).get(otherScope.branch, otherScope.day).total;
  const checks = [
    { name: 'Matches independent reconciliation snapshot', expected: result.reconciledTotal, actual: total, pass: total === result.reconciledTotal },
    { name: 'Pending and failed payments contribute zero', expected: settled, actual: total, pass: total === settled },
    { name: 'Posted reversals reduce net collections', expected: settled + reversalTotal, actual: total, pass: total === settled + reversalTotal, applicable: Boolean(reversals.length) },
    { name: 'Candidate stays inside the request’s scope', expected: expectedOther, actual: routedTotal(otherScope), pass: routedTotal(otherScope) === expectedOther },
  ];
  return { scope, baselineTotal: result.dashboardTotal, candidateTotal: total, reconciledTotal: result.reconciledTotal, checks, pass: checks.every((check) => check.pass), reversals };
}

export function previewCandidate(db, candidate) {
  const original = inspectCollection(db, candidate.scope);
  return { scope: candidate.scope, before: original.dashboardTotal, after: db.prepare(settledOnly).get(candidate.scope.branch, candidate.scope.day).total, reference: original.reconciledTotal, currency: 'INR' };
}
