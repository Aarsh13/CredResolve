import { readFile } from 'node:fs/promises';
import { openStore } from '../src/store.mjs';
import { sandboxBranches, testCandidate } from '../src/sandbox.mjs';

const file = process.argv[2];
if (!file) throw new Error('Pass the path to the sandbox proposal JSON file.');
const { candidateId, scope, expected } = JSON.parse(await readFile(file, 'utf8'));
if (candidateId !== 'settled-only' || !sandboxBranches.includes(scope?.branch) || !/^\d{4}-\d{2}-\d{2}$/.test(scope.day || '') || !Number.isSafeInteger(expected)) {
  throw new Error('The proposal must describe a supported collections sandbox candidate.');
}
const store = openStore(':memory:');
try {
  const results = testCandidate(store.db, { id: candidateId, scope });
  console.log(JSON.stringify(results, null, 2));
  if (!results.pass || expected !== results.reconciledTotal) process.exitCode = 1;
} finally {
  store.db.close();
}
