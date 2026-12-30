import { fail } from '../http.js';
import * as v from '../validate.js';
import { hashPassword, verifyPassword, DUMMY_HASH } from '../security.js';
import { nowIso } from './time.js';

export const ROLES = ['owner', 'staff'];

// Owner can do everything. Staff can work with orders, products, inventory, reviews and support.
const STAFF_OK = new Set([
  'overview', 'orders', 'products', 'categories', 'customers', 'inventory', 'coupons', 'reviews',
  'content', 'support', 'customer-experience',
]);
export function canAccess(role, section) {
  if (role === 'owner') return true;
  return STAFF_OK.has(section);
}

export function adminView(row) {
  return { id: row.id, email: row.email, name: row.name, role: row.role, active: Boolean(row.active), lastLoginAt: row.last_login_at, createdAt: row.created_at };
}

export function createAdmin(store, { email, name, password, role }) {
  const e = v.email(email, 'email', { required: true });
  const n = v.text(name, 'name', { required: true, min: 2, max: 100 });
  const p = v.password(password);
  const r = v.oneOf(role || 'staff', 'role', ROLES, { required: true });
  if (store.get('SELECT id FROM admins WHERE email = ?', e)) fail(409, 'duplicate', 'An admin with this email already exists.');
  const id = store.run('INSERT INTO admins (email, name, password_hash, role, active, created_at) VALUES (?, ?, ?, ?, 1, ?)',
    e, n, hashPassword(p), r, nowIso()).lastInsertRowid;
  return id;
}

export function adminLogin(store, input) {
  const email = v.email(input.email, 'email', { required: true });
  const password = typeof input.password === 'string' ? input.password : '';
  const row = store.get('SELECT * FROM admins WHERE email = ?', email);
  const ok = verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
  if (!row || !ok || !row.active) fail(401, 'invalid_credentials', 'The email or password is not right.');
  store.run('UPDATE admins SET last_login_at = ? WHERE id = ?', nowIso(), row.id);
  return row;
}

export function listAdmins(store) {
  return store.all('SELECT * FROM admins ORDER BY id').map(adminView);
}

export function saveAdminUser(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  if (id) {
    const row = store.get('SELECT * FROM admins WHERE id = ?', id);
    if (!row) fail(404, 'not_found', 'User not found.');
    const role = v.oneOf(input.role || row.role, 'role', ROLES, { required: true });
    const active = input.active === undefined ? row.active : v.bool(input.active) ? 1 : 0;
    if (row.id === actor.id && (role !== 'owner' || !active)) fail(409, 'self_lock', 'You cannot remove your own owner access.');
    if (row.role === 'owner' && (role !== 'owner' || !active)) {
      const owners = store.get("SELECT COUNT(*) AS n FROM admins WHERE role = 'owner' AND active = 1").n;
      if (owners <= 1) fail(409, 'last_owner', 'At least one active owner must remain.');
    }
    store.run('UPDATE admins SET role = ?, active = ? WHERE id = ?', role, active, id);
    if (!active) store.run("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ?", id);
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'admin.update', entity: 'admin', entityId: id, details: { role, active: Boolean(active) } });
    return adminView(store.get('SELECT * FROM admins WHERE id = ?', id));
  }
  const newId = createAdmin(store, { email: input.email, name: input.name, password: input.password, role: input.role });
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'admin.create', entity: 'admin', entityId: newId, details: { role: input.role } });
  return adminView(store.get('SELECT * FROM admins WHERE id = ?', newId));
}

export function resetAdminPassword(ctx, id, password) {
  const { store, audit, actor } = ctx;
  if (!store.get('SELECT id FROM admins WHERE id = ?', id)) fail(404, 'not_found', 'User not found.');
  const p = v.password(password, 'password');
  store.run('UPDATE admins SET password_hash = ? WHERE id = ?', hashPassword(p), id);
  store.run("DELETE FROM sessions WHERE kind = 'admin' AND subject_id = ?", id);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'admin.password_reset', entity: 'admin', entityId: id });
  return true;
}

// Settings and content. Only whitelisted keys can be changed.

const SETTING_RULES = {
  store_name: (x) => v.text(x, 'store name', { required: true, min: 2, max: 60 }),
  tagline: (x) => v.text(x, 'tagline', { max: 120 }),
  free_shipping_threshold: (x) => v.int(x, 'free shipping threshold', { min: 0, max: 1000000 }),
  cod_enabled: (x) => v.bool(x),
  whatsapp_number: (x) => {
    const s = v.text(x, 'WhatsApp number', { max: 20 });
    if (s && !/^\+?\d{8,15}$/.test(s.replace(/\s/g, ''))) fail(400, 'validation_failed', 'Enter the WhatsApp number with country code digits only, for example 201012345678.', { field: 'whatsapp_number' });
    return s.replace(/\s/g, '');
  },
  support_email: (x) => (x ? v.email(x, 'support email', { required: false }) : ''),
  loyalty_enabled: (x) => v.bool(x),
  points_earn_per_egp: (x) => v.int(x, 'points per EGP', { min: 1, max: 1000 }),
  points_expiry_days: (x) => v.int(x, 'points expiry days', { min: 30, max: 1825 }),
  points_per_redeem: (x) => v.int(x, 'points per redeem', { min: 1, max: 100000 }),
  redeem_value_egp: (x) => v.int(x, 'redeem value', { min: 1, max: 100000 }),
  reviews_enabled: (x) => v.bool(x),
  low_stock_threshold: (x) => v.int(x, 'low stock threshold', { min: 0, max: 1000 }),
  shipping_note: (x) => v.text(x, 'shipping note', { max: 300 }),
};

const CONTENT_KEYS = ['announcement', 'hero', 'about', 'footer', 'faq', 'policies'];

export function updateSettings(ctx, patch) {
  const { settings, audit, actor } = ctx;
  if (!v.isPlainObject(patch)) fail(400, 'validation_failed', 'Send the settings as an object.');
  const changed = {};
  for (const [k, val] of Object.entries(patch)) {
    if (k === 'branding_flags') {
      const flags = {};
      for (const [fk, fv] of Object.entries(val || {})) flags[fk] = Boolean(fv);
      settings.set('branding_flags', flags);
      changed[k] = true;
      continue;
    }
    if (!SETTING_RULES[k]) fail(400, 'validation_failed', `The setting "${k}" cannot be changed here.`, { field: k });
    settings.set(k, SETTING_RULES[k](val));
    changed[k] = true;
  }
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'settings.update', entity: 'settings', entityId: '', details: { keys: Object.keys(changed) } });
  return settings.all();
}

export function updateContent(ctx, key, value) {
  const { settings, audit, actor } = ctx;
  if (!CONTENT_KEYS.includes(key)) fail(400, 'validation_failed', 'Unknown content section.', { field: 'key' });
  if (key === 'hero' || key === 'about' || key === 'announcement' || key === 'footer') {
    if (!v.isPlainObject(value)) fail(400, 'validation_failed', 'Send the content as an object.');
    const clean = {};
    for (const [k, val] of Object.entries(value)) clean[k] = v.text(val, k, { max: 600 });
    value = clean;
  } else if (key === 'faq') {
    const list = v.array(value, 'faq', { max: 60 });
    value = list.map((q, i) => ({ q: v.text(q && q.q, `question ${i + 1}`, { required: true, max: 200 }), a: v.text(q && q.a, `answer ${i + 1}`, { required: true, max: 2000 }) }));
  } else if (key === 'policies') {
    if (!v.isPlainObject(value)) fail(400, 'validation_failed', 'Send the policies as an object.');
    value = { returns: v.text(value.returns, 'returns policy', { max: 4000 }), shipping: v.text(value.shipping, 'shipping policy', { max: 4000 }) };
  }
  settings.setContent(key, value);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'content.update', entity: 'content', entityId: key });
  return settings.content();
}

// Shipping rates (owner)

export function listRates(store) {
  return store.all('SELECT * FROM shipping_rates ORDER BY name_en').map((r) => ({
    code: r.code, nameEn: r.name_en, nameAr: r.name_ar, fee: r.fee, minDays: r.min_days, maxDays: r.max_days, enabled: Boolean(r.enabled),
  }));
}

export function updateRate(ctx, code, input) {
  const { store, audit, actor } = ctx;
  if (!store.get('SELECT code FROM shipping_rates WHERE code = ?', code)) fail(404, 'not_found', 'Governorate not found.');
  const fee = v.int(input.fee, 'fee', { min: 0, max: 100000 });
  const minDays = v.int(input.minDays, 'minimum days', { min: 0, max: 60 });
  const maxDays = v.int(input.maxDays, 'maximum days', { min: minDays, max: 90 });
  const enabled = v.bool(input.enabled, true) ? 1 : 0;
  store.run('UPDATE shipping_rates SET fee = ?, min_days = ?, max_days = ?, enabled = ? WHERE code = ?', fee, minDays, maxDays, enabled, code);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'shipping.update', entity: 'shipping_rate', entityId: code, details: { fee, minDays, maxDays, enabled: Boolean(enabled) } });
  return listRates(store).find((r) => r.code === code);
}

export function listAudit(store, limit = 200) {
  return store.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', Math.min(Math.max(limit, 1), 500)).map((r) => ({
    id: r.id, actorType: r.actor_type, actorLabel: r.actor_label, action: r.action, entity: r.entity, entityId: r.entity_id,
    details: JSON.parse(r.details || '{}'), createdAt: r.created_at,
  }));
}
