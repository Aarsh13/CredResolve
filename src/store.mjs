import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { applicationLogs, knowledge, payments, reconciliation } from './fixtures.mjs';

export const now = () => new Date().toISOString();
const parse = (value) => JSON.parse(value);

export function openStore(file, { followUpMs = 86400000 } = {}) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, creator TEXT NOT NULL, updated TEXT NOT NULL, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), actor TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id), kind TEXT NOT NULL, label TEXT NOT NULL, actor TEXT NOT NULL, data TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS knowledge (id TEXT PRIMARY KEY, area TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, revision TEXT NOT NULL, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, branch TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL, amount INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS reconciliation (branch TEXT NOT NULL, day TEXT NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(branch, day));
    CREATE TABLE IF NOT EXISTS logs (area TEXT NOT NULL, scope TEXT NOT NULL, day TEXT NOT NULL, level TEXT NOT NULL, code TEXT NOT NULL, message TEXT NOT NULL, PRIMARY KEY(area, scope, day, code));
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS requests_creator ON requests(creator, updated DESC);
    CREATE INDEX IF NOT EXISTS messages_request ON messages(request_id, id);
    CREATE INDEX IF NOT EXISTS audit_request ON audit(request_id, id);
  `);

  const statements = {
    insert: db.prepare('INSERT INTO requests VALUES (?, ?, ?, ?)'),
    save: db.prepare('UPDATE requests SET updated = ?, state = ? WHERE id = ?'),
    get: db.prepare('SELECT state FROM requests WHERE id = ?'),
    list: db.prepare('SELECT state FROM requests ORDER BY updated DESC'),
    listOwn: db.prepare('SELECT state FROM requests WHERE creator = ? ORDER BY updated DESC'),
    due: db.prepare(`SELECT state FROM requests WHERE json_extract(state, '$.followUp.dueAt') <= ?
      AND json_extract(state, '$.followUp.sentAt') IS NULL AND json_extract(state, '$.pendingTurn') IS NULL`),
    message: db.prepare('INSERT INTO messages (request_id, actor, name, role, body, at) VALUES (?, ?, ?, ?, ?, ?)'),
    messages: db.prepare('SELECT * FROM messages WHERE request_id = ? ORDER BY id'),
    addEvent: db.prepare('INSERT INTO audit (request_id, kind, label, actor, data, at) VALUES (?, ?, ?, ?, ?, ?)'),
    audit: db.prepare('SELECT * FROM audit WHERE request_id = ? ORDER BY id'),
    knowledge: db.prepare('SELECT * FROM knowledge ORDER BY id'),
  };

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    const insertKnowledge = db.prepare('INSERT OR IGNORE INTO knowledge VALUES (?, ?, ?, ?, ?, ?)');
    for (const entry of knowledge) insertKnowledge.run(entry.id, entry.area, entry.title, entry.status, entry.revision, entry.body);
    const insertPayment = db.prepare('INSERT OR IGNORE INTO payments VALUES (?, ?, ?, ?, ?)');
    for (const row of payments) insertPayment.run(...row);
    const insertTotal = db.prepare('INSERT OR IGNORE INTO reconciliation VALUES (?, ?, ?)');
    for (const row of reconciliation) insertTotal.run(...row);
    const insertLog = db.prepare('INSERT OR IGNORE INTO logs VALUES (?, ?, ?, ?, ?, ?)');
    for (const row of applicationLogs) insertLog.run(...row);
  });

  return {
    db, transaction,
    create(actor, title, scenario) {
      const state = {
        id: randomUUID(), creator: actor.id, creatorName: actor.name, title, scenario, created: now(), updated: now(),
        status: 'New', owner: 'CredResolve Agent', classification: null, facts: {}, conflicts: [], evidence: [],
        pending: [], blockers: [], prds: [], approvals: [], tickets: [], resolution: null, duplicateId: null,
        pendingTurn: null, agentMode: null, candidate: null, validatedCandidate: null, followUp: null,
      };
      statements.insert.run(state.id, state.creator, state.updated, JSON.stringify(state));
      return state;
    },
    save(state) {
      state.updated = now();
      const waitingOn = state.pending.length ? JSON.stringify([state.owner, state.pending]) : null;
      if (waitingOn !== (state.followUp?.waitingOn || null)) state.followUp = waitingOn ? { waitingOn, dueAt: Date.now() + followUpMs, sentAt: null } : null;
      statements.save.run(state.updated, JSON.stringify(state), state.id);
    },
    get(id) {
      const row = statements.get.get(id);
      return row ? parse(row.state) : null;
    },
    list(actor) {
      const rows = actor.role === 'requester' ? statements.listOwn.all(actor.id) : statements.list.all();
      return rows.map((row) => parse(row.state));
    },
    due: (time) => statements.due.all(time).map((row) => parse(row.state)),
    message(id, actor, body) {
      return Number(statements.message.run(id, actor.id, actor.name, actor.role, body, now()).lastInsertRowid);
    },
    messages: (id) => statements.messages.all(id),
    event(id, kind, label, actor, data = {}) {
      return Number(statements.addEvent.run(id, kind, label, actor, JSON.stringify(data), now()).lastInsertRowid);
    },
    audit: (id) => statements.audit.all(id).map((event) => ({ ...event, data: parse(event.data) })),
    knowledge: () => statements.knowledge.all(),
  };
}
