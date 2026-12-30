import { nowIso } from './time.js';

// Settings and content are stored as JSON strings. Reads return parsed values.
export function createSettings(store) {
  return {
    all() {
      const out = {};
      for (const r of store.all('SELECT key, value FROM settings')) out[r.key] = JSON.parse(r.value);
      return out;
    },
    get(key, fallback = null) {
      const r = store.get('SELECT value FROM settings WHERE key = ?', key);
      return r ? JSON.parse(r.value) : fallback;
    },
    set(key, value) {
      store.run(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        key, JSON.stringify(value), nowIso(),
      );
    },
    content() {
      const out = {};
      for (const r of store.all('SELECT key, value FROM content')) out[r.key] = JSON.parse(r.value);
      return out;
    },
    setContent(key, value) {
      store.run(
        'INSERT INTO content (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        key, JSON.stringify(value), nowIso(),
      );
    },
  };
}

export function createAudit(store) {
  return {
    log({ actorType, actorId = null, actorLabel = '', action, entity = '', entityId = '', details = {} }) {
      store.run(
        'INSERT INTO audit_log (actor_type, actor_id, actor_label, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        actorType, actorId, actorLabel, action, entity, String(entityId ?? ''), JSON.stringify(details), nowIso(),
      );
    },
  };
}
