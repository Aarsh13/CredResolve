import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const suffix = randomBytes(5).toString('hex');
const name = `credresolve-smoke-${suffix}`;
const image = `credresolve:smoke-${suffix}`;
const account = { id: 'smoke', name: 'Container smoke test', role: 'requester', password: randomBytes(18).toString('hex') };
const payload = 'Container persistence smoke test';

function docker(args, { quiet = false, allowFailure = false, timeout = 30000 } = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', timeout });
  if (allowFailure) return result.status === 0;
  if (result.error) throw new Error(`Docker invocation failed: ${result.error.code || result.error.message}`);
  if (result.status !== 0) throw new Error(`Docker ${args[0]} returned exit code ${result.status}.${quiet && result.stderr ? ` ${result.stderr.trim()}` : ''}`);
  return result.stdout;
}

const start = () => docker(['run', '-d', '--name', name, '--network', 'none',
  '--env', `CREDRESOLVE_USERS=${JSON.stringify([account])}`, '--mount', `type=volume,source=${name},target=/app/data`, image],
{ quiet: true });

async function ready() {
  const probe = "fetch('http://127.0.0.1:3000/healthz').then(async r=>{if(!r.ok||!(await r.json()).database)process.exit(1)}).catch(()=>process.exit(1))";
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (docker(['exec', name, 'node', '-e', probe], { quiet: true, allowFailure: true })) return;
    await delay(400);
  }
  docker(['logs', name], { allowFailure: true });
  throw new Error('The CredResolve container did not become healthy.');
}

const requestScript = `
  import assert from 'node:assert/strict';
  const [mode, rawAccount, payload] = process.argv.slice(1);
  const { id, password } = JSON.parse(rawAccount);
  const home = 'http://127.0.0.1:3000';
  const options = (body, cookie) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const login = await fetch(home + '/api/login', options({ id, password }));
  assert.equal(login.status, 200);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  if (mode === 'write') {
    const response = await fetch(home + '/api/requests', options({ message: payload }, cookie));
    assert.equal(response.status, 201);
  } else {
    const response = await fetch(home + '/api/requests', { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    assert((await response.json()).some(request => request.title === payload));
  }
`;
const checkRequest = (mode) => docker(['exec', name, 'node', '--input-type=module', '-e', requestScript, mode, JSON.stringify(account), payload], { quiet: true });

docker(['info', '--format', '{{.ServerVersion}}'], { quiet: true });
try {
  docker(['build', '-t', image, '.'], { timeout: 600000 });
  start();
  await ready();
  checkRequest('write');
  docker(['rm', '-f', name], { quiet: true });
  start();
  await ready();
  checkRequest('read');
  console.log('Docker image build, authenticated startup and named-volume persistence verified.');
} finally {
  for (const args of [['rm', '-f', name], ['volume', 'rm', name], ['image', 'rm', image]]) docker(args, { quiet: true, allowFailure: true });
}
