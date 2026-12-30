import { randomToken } from '../security.js';
import { nowIso, addDays } from './time.js';

const LIFETIME_DAYS = { visitor: 30, customer: 30, admin: 0.5 };

// Server-side sessions. The cookie holds only a signed id. The csrf token is stored here.
export function createSession(store, kind, subjectId = null) {
  const id = randomToken(32);
  const csrf = randomToken(24);
  const now = nowIso();
  store.run(
    'INSERT INTO sessions (id, kind, subject_id, csrf, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, kind, subjectId, csrf, now, now, addDays(LIFETIME_DAYS[kind]),
  );
  return { id, csrf, expiresAt: addDays(LIFETIME_DAYS[kind]) };
}

export function loadSession(store, id, kind) {
  if (!id) return null;
  const row = store.get('SELECT * FROM sessions WHERE id = ?', id);
  if (!row) return null;
  if (row.expires_at < nowIso()) { store.run('DELETE FROM sessions WHERE id = ?', id); return null; }
  if (kind && row.kind !== kind) return null;
  return row;
}

export function destroySession(store, id) {
  if (id) store.run('DELETE FROM sessions WHERE id = ?', id);
}

export function destroySessionsFor(store, kind, subjectId) {
  store.run('DELETE FROM sessions WHERE kind = ? AND subject_id = ?', kind, subjectId);
}

export function purgeExpiredSessions(store) {
  store.run('DELETE FROM sessions WHERE expires_at < ?', nowIso());
}

export function lifetimeSeconds(kind) {
  return Math.round(LIFETIME_DAYS[kind] * 86400);
}
