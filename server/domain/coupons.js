import { fail } from '../http.js';
import * as v from '../validate.js';
import { nowIso } from './time.js';

export function listCoupons(store) {
  return store.all("SELECT * FROM coupons WHERE source != 'rewards' OR used_count > 0 ORDER BY id DESC LIMIT 300").map(couponAdmin);
}

function couponAdmin(c) {
  return {
    id: c.id, code: c.code, kind: c.kind, value: c.value, minSubtotal: c.min_subtotal,
    startsAt: c.starts_at, endsAt: c.ends_at, usageLimit: c.usage_limit, usedCount: c.used_count,
    perCustomer: c.per_customer, active: Boolean(c.active), source: c.source,
  };
}

export function saveCoupon(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  const code = v.text(input.code, 'code', { required: true, min: 3, max: 32 }).toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(code)) fail(400, 'validation_failed', 'Use letters, numbers and dashes only in the code.', { field: 'code' });
  const kind = v.oneOf(input.kind, 'type', ['percent', 'fixed'], { required: true });
  const value = v.int(input.value, 'value', { min: 1, max: kind === 'percent' ? 100 : 100000 });
  const minSubtotal = v.int(input.minSubtotal, 'minimum order', { min: 0, max: 1000000, required: false, def: 0 });
  const startsAt = input.startsAt ? new Date(input.startsAt).toISOString() : null;
  const endsAt = input.endsAt ? new Date(input.endsAt).toISOString() : null;
  if (startsAt && endsAt && endsAt < startsAt) fail(400, 'validation_failed', 'The end date must be after the start date.', { field: 'endsAt' });
  const usageLimit = input.usageLimit === '' || input.usageLimit == null ? null : v.int(input.usageLimit, 'usage limit', { min: 1, max: 1000000 });
  const perCustomer = v.int(input.perCustomer, 'per customer', { min: 1, max: 100, required: false, def: 1 });
  const active = v.bool(input.active, true) ? 1 : 0;
  const dup = store.get('SELECT id FROM coupons WHERE code = ?', code);
  if (dup && dup.id !== id) fail(409, 'duplicate', 'Another coupon already uses this code.', { field: 'code' });
  const now = nowIso();
  return store.tx(() => {
    if (id) {
      if (!store.get('SELECT id FROM coupons WHERE id = ?', id)) fail(404, 'not_found', 'Coupon not found.');
      store.run(`UPDATE coupons SET code=?, kind=?, value=?, min_subtotal=?, starts_at=?, ends_at=?, usage_limit=?, per_customer=?, active=? WHERE id=?`,
        code, kind, value, minSubtotal, startsAt, endsAt, usageLimit, perCustomer, active, id);
    } else {
      id = store.run(`INSERT INTO coupons (code, kind, value, min_subtotal, starts_at, ends_at, usage_limit, used_count, per_customer, active, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'manual', ?)`, code, kind, value, minSubtotal, startsAt, endsAt, usageLimit, perCustomer, active, now).lastInsertRowid;
    }
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: id ? 'coupon.save' : 'coupon.create', entity: 'coupon', entityId: id, details: { code } });
    return couponAdmin(store.get('SELECT * FROM coupons WHERE id = ?', id));
  });
}

export function deleteCoupon(ctx, id) {
  const { store, audit, actor } = ctx;
  const c = store.get('SELECT * FROM coupons WHERE id = ?', id);
  if (!c) fail(404, 'not_found', 'Coupon not found.');
  if (c.used_count > 0) {
    store.run('UPDATE coupons SET active = 0 WHERE id = ?', id);
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'coupon.disable', entity: 'coupon', entityId: id });
    return { deleted: false, disabled: true };
  }
  store.run('DELETE FROM coupons WHERE id = ?', id);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'coupon.delete', entity: 'coupon', entityId: id });
  return { deleted: true, disabled: false };
}
