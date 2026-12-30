import { fail } from '../http.js';
import * as v from '../validate.js';
import { hashPassword, verifyPassword, DUMMY_HASH, randomToken, sha256, normalizeEgyptPhone } from '../security.js';
import { nowIso, addDays } from './time.js';
import { destroySessionsFor } from './sessions.js';
import { publicOrder } from './orders.js';

const MAX_ADDRESSES = 10;

export function customerView(row) {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone || '', createdAt: row.created_at };
}

export function register(ctx, input) {
  const { store, audit } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 100 });
  const email = v.email(input.email, 'email', { required: true });
  const password = v.password(input.password);
  let phone = null;
  if (input.phone) {
    phone = normalizeEgyptPhone(String(input.phone));
    if (!phone) fail(400, 'validation_failed', 'Enter an Egyptian mobile number, for example 01012345678.', { field: 'phone' });
  }
  if (store.get('SELECT id FROM customers WHERE email = ?', email)) {
    fail(409, 'email_taken', 'An account already uses this email. Sign in, or reset your password.');
  }
  const now = nowIso();
  const id = store.run(
    'INSERT INTO customers (email, phone, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    email, phone, name, hashPassword(password), now, now,
  ).lastInsertRowid;
  audit.log({ actorType: 'customer', actorId: id, actorLabel: `customer ${id}`, action: 'customer.register', entity: 'customer', entityId: id });
  return customerView(store.get('SELECT * FROM customers WHERE id = ?', id));
}

export function login(ctx, input) {
  const email = v.email(input.email, 'email', { required: true });
  const password = typeof input.password === 'string' ? input.password : '';
  const row = ctx.store.get('SELECT * FROM customers WHERE email = ?', email);
  const ok = verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
  if (!row || !ok) fail(401, 'invalid_credentials', 'The email or password is not right.');
  return row;
}

export function requestReset(ctx, input) {
  const { store, mailer, cfg } = ctx;
  const email = v.email(input.email, 'email', { required: true });
  if (!mailer.configured) return { status: 'email_not_configured' };
  const row = store.get('SELECT id, email FROM customers WHERE email = ?', email);
  if (row) {
    const token = randomToken(32);
    const now = nowIso();
    store.run('INSERT INTO password_resets (customer_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
      row.id, sha256(token), addDays(1 / 24), now);
    mailer.send({
      to: row.email,
      subject: `${cfg.storeName}: reset your password`,
      text: `Use this link within one hour to choose a new password:\n${cfg.publicUrl}/#/reset?token=${token}\n\nIf you did not ask for this, ignore this email.`,
    }).catch(() => {});
  }
  return { status: 'sent' };
}

export function resetPassword(ctx, input) {
  const { store, audit } = ctx;
  const token = v.text(input.token, 'token', { required: true, max: 200 });
  const password = v.password(input.password);
  const row = store.get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(token));
  if (!row || row.used_at || row.expires_at < nowIso()) {
    fail(400, 'reset_invalid', 'This reset link is not valid or has expired. Request a new one.');
  }
  return store.tx(() => {
    store.run('UPDATE customers SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(password), nowIso(), row.customer_id);
    store.run('UPDATE password_resets SET used_at = ? WHERE id = ?', nowIso(), row.id);
    destroySessionsFor(store, 'customer', row.customer_id);
    audit.log({ actorType: 'customer', actorId: row.customer_id, actorLabel: `customer ${row.customer_id}`, action: 'customer.password_reset', entity: 'customer', entityId: row.customer_id });
    return true;
  });
}

export function updateProfile(ctx, customerId, input) {
  const { store } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 100 });
  let phone = null;
  if (input.phone) {
    phone = normalizeEgyptPhone(String(input.phone));
    if (!phone) fail(400, 'validation_failed', 'Enter an Egyptian mobile number, for example 01012345678.', { field: 'phone' });
  }
  store.run('UPDATE customers SET name = ?, phone = ?, updated_at = ? WHERE id = ?', name, phone, nowIso(), customerId);
  return customerView(store.get('SELECT * FROM customers WHERE id = ?', customerId));
}

export function changePassword(ctx, customerId, input, keepSessionId) {
  const { store } = ctx;
  const row = store.get('SELECT * FROM customers WHERE id = ?', customerId);
  const current = typeof input.currentPassword === 'string' ? input.currentPassword : '';
  if (!verifyPassword(current, row.password_hash)) fail(401, 'invalid_credentials', 'The current password is not right.');
  const password = v.password(input.newPassword, 'newPassword');
  store.run('UPDATE customers SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(password), nowIso(), customerId);
  store.run("DELETE FROM sessions WHERE kind = 'customer' AND subject_id = ? AND id != ?", customerId, keepSessionId || '');
  return true;
}

// Addresses

function addressView(a) {
  return { id: a.id, label: a.label, fullName: a.full_name, phone: a.phone, governorate: a.governorate, city: a.city, street: a.street, details: a.details, isDefault: Boolean(a.is_default) };
}

export function listAddresses(store, customerId) {
  return store.all('SELECT * FROM addresses WHERE customer_id = ? ORDER BY is_default DESC, id', customerId).map(addressView);
}

function cleanAddress(store, input) {
  const label = v.text(input.label, 'label', { max: 40 });
  const fullName = v.text(input.fullName, 'full name', { required: true, min: 2, max: 100 });
  const phone = normalizeEgyptPhone(String(input.phone || ''));
  if (!phone) fail(400, 'validation_failed', 'Enter an Egyptian mobile number, for example 01012345678.', { field: 'phone' });
  const governorate = v.text(input.governorate, 'governorate', { required: true, max: 40 });
  if (!store.get('SELECT code FROM shipping_rates WHERE code = ? AND enabled = 1', governorate)) {
    fail(400, 'validation_failed', 'Choose a governorate we deliver to.', { field: 'governorate' });
  }
  return {
    label,
    fullName,
    phone,
    governorate,
    city: v.text(input.city, 'city', { required: true, min: 2, max: 80 }),
    street: v.text(input.street, 'street address', { required: true, min: 4, max: 200 }),
    details: v.text(input.details, 'building or landmark', { max: 300 }),
    isDefault: v.bool(input.isDefault, false),
  };
}

export function saveAddress(ctx, customerId, input, id = null) {
  const { store } = ctx;
  const a = cleanAddress(store, input);
  return store.tx(() => {
    if (id) {
      const own = store.get('SELECT id FROM addresses WHERE id = ? AND customer_id = ?', id, customerId);
      if (!own) fail(404, 'not_found', 'Address not found.');
      store.run('UPDATE addresses SET label=?, full_name=?, phone=?, governorate=?, city=?, street=?, details=? WHERE id=?',
        a.label, a.fullName, a.phone, a.governorate, a.city, a.street, a.details, id);
    } else {
      const count = store.get('SELECT COUNT(*) AS n FROM addresses WHERE customer_id = ?', customerId).n;
      if (count >= MAX_ADDRESSES) fail(409, 'limit', `You can save up to ${MAX_ADDRESSES} addresses.`);
      id = store.run('INSERT INTO addresses (customer_id, label, full_name, phone, governorate, city, street, details, is_default) VALUES (?,?,?,?,?,?,?,?,0)',
        customerId, a.label, a.fullName, a.phone, a.governorate, a.city, a.street, a.details).lastInsertRowid;
    }
    if (a.isDefault) {
      store.run('UPDATE addresses SET is_default = 0 WHERE customer_id = ?', customerId);
      store.run('UPDATE addresses SET is_default = 1 WHERE id = ?', id);
    }
    return listAddresses(store, customerId).find((x) => x.id === Number(id));
  });
}

export function deleteAddress(store, customerId, id) {
  const r = store.run('DELETE FROM addresses WHERE id = ? AND customer_id = ?', id, customerId);
  if (r.changes !== 1) fail(404, 'not_found', 'Address not found.');
  return true;
}

// Wishlist (server-synced)

export function wishlistFor(store, customerId) {
  return store.all(
    `SELECT p.id, p.slug, p.name, p.price FROM wishlist w JOIN products p ON p.id = w.product_id
     WHERE w.customer_id = ? AND p.status = 'active' ORDER BY w.created_at DESC`,
    customerId,
  ).map((p) => ({ id: p.id, slug: p.slug, name: p.name.replace(/ \(sample\)$/, ''), price: p.price }));
}

export function setWishlist(store, customerId, slug, on) {
  const p = store.get("SELECT id FROM products WHERE slug = ? AND status = 'active'", slug);
  if (!p) fail(404, 'not_found', 'Product not found.');
  if (on) store.run('INSERT OR IGNORE INTO wishlist (customer_id, product_id, created_at) VALUES (?, ?, ?)', customerId, p.id, nowIso());
  else store.run('DELETE FROM wishlist WHERE customer_id = ? AND product_id = ?', customerId, p.id);
  return wishlistFor(store, customerId);
}

// Notifications

export function notificationsFor(store, customerId) {
  const items = store.all('SELECT id, kind, title, body, read_at, created_at FROM notifications WHERE customer_id = ? ORDER BY id DESC LIMIT 100', customerId)
    .map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, read: Boolean(n.read_at), createdAt: n.created_at }));
  const unread = store.get('SELECT COUNT(*) AS n FROM notifications WHERE customer_id = ? AND read_at IS NULL', customerId).n;
  return { items, unread };
}

export function markNotificationsRead(store, customerId, id) {
  if (id) store.run('UPDATE notifications SET read_at = ? WHERE id = ? AND customer_id = ? AND read_at IS NULL', nowIso(), id, customerId);
  else store.run('UPDATE notifications SET read_at = ? WHERE customer_id = ? AND read_at IS NULL', nowIso(), customerId);
  return notificationsFor(store, customerId);
}

// Orders

export function ordersFor(store, customerId) {
  return store.all('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 200', customerId)
    .map((o) => {
      const full = publicOrder(store, o);
      return { reference: full.reference, status: full.status, createdAt: full.createdAt, total: full.total, items: full.items.length };
    });
}

export function orderForCustomer(store, customerId, reference) {
  const o = store.get('SELECT * FROM orders WHERE reference = ? AND customer_id = ?', String(reference || '').toUpperCase(), customerId);
  if (!o) fail(404, 'not_found', 'Order not found.');
  return publicOrder(store, o);
}

// Data export and account deletion

export function exportData(store, customerId) {
  const c = store.get('SELECT * FROM customers WHERE id = ?', customerId);
  return {
    exportedAt: nowIso(),
    profile: customerView(c),
    addresses: listAddresses(store, customerId),
    orders: ordersFor(store, customerId).map((o) => orderForCustomer(store, customerId, o.reference)),
    wishlist: wishlistFor(store, customerId),
    rewards: store.all('SELECT points, kind, note, created_at FROM loyalty_entries WHERE customer_id = ? ORDER BY id', customerId)
      .map((r) => ({ points: r.points, kind: r.kind, note: r.note, createdAt: r.created_at })),
    reviews: store.all('SELECT rating, title, body, status, created_at FROM reviews WHERE customer_id = ? ORDER BY id', customerId),
    notifications: notificationsFor(store, customerId).items,
    supportRequests: store.all('SELECT topic, message, status, created_at FROM support_requests WHERE customer_id = ? ORDER BY id', customerId),
  };
}

export function deleteAccount(ctx, customerId, password) {
  const { store, audit } = ctx;
  const row = store.get('SELECT * FROM customers WHERE id = ?', customerId);
  if (!verifyPassword(String(password || ''), row.password_hash)) fail(401, 'invalid_credentials', 'The password is not right.');
  return store.tx(() => {
    audit.log({ actorType: 'customer', actorId: customerId, actorLabel: `customer ${customerId}`, action: 'customer.delete', entity: 'customer', entityId: customerId });
    store.run('DELETE FROM customers WHERE id = ?', customerId);
    store.run("DELETE FROM sessions WHERE kind = 'customer' AND subject_id = ?", customerId);
    return true;
  });
}
