import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const demoUsers = [
  { id: 'anika', name: 'Anika Shah', role: 'requester' },
  { id: 'meera', name: 'Meera Rao', role: 'product' },
  { id: 'rahul', name: 'Rahul Mehta', role: 'engineer' },
  { id: 'sana', name: 'Sana Patel', role: 'admin' },
  { id: 'dev', name: 'Dev Malhotra', role: 'requester' },
];

const digest = (input) => createHash('sha256').update(input).digest();
const sessionSeconds = 8 * 60 * 60;

export function createAuth(db, { demo, configuredUsers, secure }) {
  const users = demo ? demoUsers : JSON.parse(configuredUsers || '[]');
  if (!Array.isArray(users) || !users.length || users.some((user) => !/^[a-z0-9_-]{2,36}$/.test(user?.id) || typeof user.name !== 'string' || !user.name.trim() ||
      !['requester', 'product', 'engineer', 'admin'].includes(user.role) || (!demo && (typeof user.password !== 'string' || user.password.length < 12))) ||
      new Set(users.map((user) => user.id)).size !== users.length || (!demo && new Set(users.map((user) => user.password)).size !== users.length)) {
    throw new Error('Configure CREDRESOLVE_USERS with unique ids and passwords, names, and valid roles.');
  }
  const accounts = new Map(users.map(({ password, id, name, role }) => [id, { id, name, role, passwordHash: password ? digest(password) : null }]));
  const lookup = db.prepare('SELECT user_id FROM sessions WHERE id = ? AND expires > ?');
  const insert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?)');
  const remove = db.prepare('DELETE FROM sessions WHERE id = ?');
  const prune = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const emptyHash = digest(randomBytes(32));
  const tokenDigest = (token) => digest(demo ? `demo:${token}` : `account:${token}`).toString('hex');

  function sessionId(request) {
    const token = request.headers.cookie?.match(/(?:^|;\s*)cred_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    return token ? tokenDigest(token) : null;
  }

  function cookie(value, age) {
    return `cred_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
  }

  return {
    users: demo ? demoUsers : [],
    actor(request) {
      const session = sessionId(request);
      const user = session ? accounts.get(lookup.get(session, Date.now())?.user_id) : null;
      return user ? { id: user.id, name: user.name, role: user.role } : null;
    },
    login(request, response, id, password) {
      const user = accounts.get(id);
      if (!demo && !timingSafeEqual(digest(typeof password === 'string' ? password : ''), user?.passwordHash || emptyHash)) return false;
      if (!user) return false;
      const previous = sessionId(request);
      if (previous) remove.run(previous);
      prune.run(Date.now());
      const token = randomBytes(32).toString('hex');
      insert.run(tokenDigest(token), user.id, Date.now() + sessionSeconds * 1000);
      response.setHeader('Set-Cookie', cookie(token, sessionSeconds));
      return true;
    },
    logout(request, response) {
      const id = sessionId(request);
      if (id) remove.run(id);
      response.setHeader('Set-Cookie', cookie('', 0));
    },
  };
}
