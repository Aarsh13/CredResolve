import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { openStore } from './store.mjs';
import { createAuth } from './auth.mjs';
import { createAgent } from './agent.mjs';
import { createProvider } from './provider.mjs';
import { createGitHub } from './github.mjs';
import { createEvidenceGateway } from './evidence.mjs';
import { scenarios } from './fixtures.mjs';

const webFiles = {
  '/': ['../public/index.html', 'text/html; charset=utf-8'],
  '/style.css': ['../public/style.css', 'text/css; charset=utf-8'],
  '/app.js': ['../public/app.js', 'text/javascript; charset=utf-8'],
  '/icon.svg': ['../public/icon.svg', 'image/svg+xml'],
};
const reportUrl = new URL('../docs/evaluation-results.json', import.meta.url);
const loopback = new Set(['127.0.0.1', 'localhost', '::1']);

function problem(status, message) { return Object.assign(new Error(message), { status }); }

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function textField(body, key, limit = 2500, required = true) {
  const value = typeof body[key] === 'string' ? body[key].trim() : '';
  if ((required && !value) || value.length > limit) throw problem(400, `Provide ${key} within ${limit} characters.`);
  return value;
}

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') throw problem(415, 'Send application/json.');
  if (Number(request.headers['content-length']) > 14000) throw problem(413, 'The request is too large.');
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 14000) throw problem(413, 'The request is too large.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString());
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected an object');
    return body;
  } catch {
    throw problem(400, 'Send a valid JSON object.');
  }
}

export function createApp({ file = 'data/credresolve.sqlite', demo = true, configuredUsers, secure = false, key, model, transport, followUpMs, github: githubOptions, evidence: evidenceOptions } = {}) {
  const github = createGitHub(githubOptions);
  const evidence = createEvidenceGateway(evidenceOptions);
  const store = openStore(file, { followUpMs });
  const auth = createAuth(store.db, { demo, configuredUsers, secure });
  const provider = createProvider({ key, model, transport });
  const agent = createAgent(store, (onCall) => createProvider({ key, model, onCall, transport }));
  const reminders = setInterval(() => {
    try { agent.followUpDue(); } catch (failure) { process.stderr.write(`Follow-up processing failed: ${failure.message}\n`); }
  }, 60000).unref();
  const loginAttempts = new Map();

  function track(request, success = false) {
    const ip = request.socket.remoteAddress;
    const stamp = Date.now();
    if (success) { loginAttempts.delete(ip); return; }
    if (demo) return;
    for (const [address, entry] of loginAttempts) if (entry.expires <= stamp) loginAttempts.delete(address);
    const entry = loginAttempts.get(ip) || { times: 0, expires: stamp + 60000 };
    if (entry.times >= 12) throw problem(429, 'Too many login attempts. Try again in a minute.');
    entry.times += 1;
    loginAttempts.set(ip, entry);
  }

  const detail = (state) => ({ ...state, messages: store.messages(state.id), audit: store.audit(state.id), busy: agent.busy(state.id) });
  const summarize = (state) => ({ id: state.id, title: state.title, updated: state.updated, created: state.created, status: state.status, owner: state.owner, creatorName: state.creatorName, category: state.classification?.category ?? null, confidence: state.classification?.confidence ?? null, scenario: state.scenario });
  const jobs = new Set();
  function background(work, id) {
    const job = work().catch((failure) => process.stderr.write(`Agent turn ${id}: ${failure.message}\n`)).finally(() => jobs.delete(job));
    jobs.add(job);
  }

  const server = createServer(async (request, response) => {
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'same-origin');
    try {
      const method = request.method;
      const url = new URL(request.url, 'http://localhost');
      const path = url.pathname;
      const authority = URL.parse(`http://${request.headers.host || ''}`);
      if (demo && (!authority || !loopback.has(authority.hostname.replace(/^\[|\]$/g, '')))) throw problem(403, 'The demo workspace is available on a loopback address only.');
      if (method === 'GET' && Object.hasOwn(webFiles, path)) {
        const [relative, type] = webFiles[path];
        const body = await readFile(new URL(relative, import.meta.url));
        response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        response.end(body);
        return;
      }
      if (method === 'GET' && path === '/healthz') {
        const { database } = store.db.prepare('SELECT 1 AS database').get();
        return json(response, 200, { status: 'ok', database: database === 1 });
      }
      if (!path.startsWith('/api/')) throw problem(404, 'Page not found.');
      if (method === 'POST' && request.headers.origin && URL.parse(request.headers.origin)?.host !== authority?.host) throw problem(403, 'This action must originate from the same site.');
      const actor = auth.actor(request);
      if (method === 'GET' && path === '/api/session') return json(response, 200, { actor, demo, users: auth.users, provider: { mode: provider.mode, model: provider.model }, github: actor && github ? { repository: github.repository } : null, evidenceConnected: Boolean(actor && evidence) });
      if (method === 'POST' && path === '/api/login') {
        track(request);
        const body = await readBody(request);
        if (!auth.login(request, response, textField(body, 'id', 36), textField(body, 'password', 200, !demo))) throw problem(401, 'The account or password is incorrect.');
        track(request, true);
        return json(response, 200, { signedIn: true });
      }
      if (method === 'POST' && path === '/api/logout') {
        await readBody(request);
        auth.logout(request, response);
        return json(response, 200, { signedOut: true });
      }
      if (!actor) throw problem(401, 'Sign in to open the workspace.');

      if (method === 'GET' && path === '/api/scenarios') return json(response, 200, demo ? scenarios : []);
      if (method === 'GET' && path === '/api/knowledge') return json(response, 200, store.knowledge());
      if (method === 'GET' && path === '/api/evaluation') {
        const result = await readFile(reportUrl, 'utf8').then(JSON.parse).catch((failure) => {
          if (failure.code === 'ENOENT') return null;
          throw failure;
        });
        return json(response, 200, result);
      }
      if (method === 'GET' && path === '/api/requests') return json(response, 200, store.list(actor).map(summarize));
      if (method === 'POST' && path === '/api/requests') {
        const body = await readBody(request);
        const scenario = demo ? scenarios.find((item) => item.id === body.scenario) : null;
        if (body.scenario && !scenario) throw problem(400, 'This scenario is unavailable.');
        const message = scenario?.message || textField(body, 'message');
        const title = textField(body, 'title', 115, false) || message.split(/\n/)[0].slice(0, 115);
        const started = agent.start(actor, title, scenario?.id || null, message);
        background(started.run, started.state.id);
        return json(response, 201, detail(store.get(started.state.id)));
      }

      const route = path.match(/^\/api\/requests\/([a-f0-9-]{36})(?:\/([a-z-]+))?$/);
      if (!route) throw problem(404, 'Page not found.');
      const [, id, action] = route;
      const body = method === 'POST' && action ? await readBody(request) : null;
      const state = store.get(id);
      if (!state || (actor.role === 'requester' && state.creator !== actor.id)) throw problem(404, 'Request not found.');
      if (method === 'GET' && !action) return json(response, 200, detail(state));
      if (method !== 'POST' || !action) throw problem(404, 'Page not found.');
      if (action === 'message') {
        const message = textField(body, 'message');
        if (state.pendingTurn || agent.busy(state.id)) throw problem(409, 'The agent is still processing a saved message.');
        if (state.status === 'Resolved') throw problem(409, 'Reopen this request before adding a message.');
        background(() => agent.submit(state, actor, message), id);
      } else if (action === 'resolve-conflict') {
        await agent.resolveConflict(state, actor, { conflictId: body.conflictId, messageId: body.messageId, reason: textField(body, 'reason', 700) });
      } else if (action === 'retry') {
        if (!state.pendingTurn || agent.busy(state.id)) throw problem(409, 'No interrupted agent turn is available.');
        background(() => agent.retry(state), id);
      } else if (['github-publish-pr', 'github-publish-issue', 'github-push-status', 'github-pull-status'].includes(action)) {
        await agent.githubAction(state, actor, action, { ticketId: textField(body, 'ticketId', 60, action !== 'github-publish-pr') }, github);
      } else if (action === 'inspect-external-evidence') {
        await agent.externalEvidence(state, actor, { component: textField(body, 'component', 60), day: textField(body, 'day', 10, false) }, evidence);
      } else {
        const reason = textField(body, 'reason', 700, false);
        agent.action(state, actor, action, { ...body, reason });
      }
      return json(response, 200, detail(store.get(id)));
    } catch (failure) {
      if (response.destroyed) return;
      if (!failure.status) process.stderr.write(`${failure.stack}\n`);
      json(response, failure.status || 500, { error: failure.status ? failure.message : 'An unexpected server error occurred.' });
    }
  });

  return { server, store, runDueFollowUps: agent.followUpDue, async close() {
    clearInterval(reminders);
    await new Promise((resolve) => server.close(resolve));
    await Promise.allSettled(jobs);
    store.db.close();
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const demo = process.env.DEMO_MODE ? process.env.DEMO_MODE === 'true' : loopback.has(host);
  const followUpHours = Number(process.env.FOLLOW_UP_HOURS || 24);
  if (!Number.isFinite(followUpHours) || followUpHours <= 0) throw new Error('FOLLOW_UP_HOURS must be a positive number.');
  if (demo && !loopback.has(host)) throw new Error('The demonstration role switcher requires a loopback host.');
  const app = createApp({ file: process.env.DATABASE_PATH, demo, configuredUsers: process.env.CREDRESOLVE_USERS, secure: process.env.COOKIE_SECURE === 'true', key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL, followUpMs: followUpHours * 3600000,
    github: { repository: process.env.GITHUB_REPOSITORY, token: process.env.GITHUB_TOKEN, base: process.env.GITHUB_PR_BASE },
    evidence: { endpoint: process.env.EVIDENCE_ENDPOINT, token: process.env.EVIDENCE_TOKEN } });
  app.server.listen(port, host, () => {
    const address = app.server.address();
    process.stdout.write(`CredResolve running at http://${host.includes(':') ? `[${host}]` : host}:${address.port} (${process.env.OPENAI_API_KEY ? 'OpenAI' : 'deterministic demo rules'})\n`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().catch(console.error));
}
