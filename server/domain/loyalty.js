import { nowIso, addDays } from './time.js';
import { fail } from '../http.js';
import { randomToken } from '../security.js';

// Points ledger. Each earn or credit row carries `remaining` and `expires_at`.
// Debits consume the earliest-expiring lots first (FIFO). Balance is the SUM of `points`.

export function balance(store, customerId) {
  return store.get('SELECT COALESCE(SUM(points), 0) AS b FROM loyalty_entries WHERE customer_id = ?', customerId).b;
}

export function expireDue(store, customerId) {
  const now = nowIso();
  const lots = store.all(
    "SELECT id, remaining FROM loyalty_entries WHERE customer_id = ? AND remaining > 0 AND expires_at IS NOT NULL AND expires_at <= ?",
    customerId, now,
  );
  for (const lot of lots) {
    store.run('INSERT OR IGNORE INTO loyalty_entries (customer_id, points, kind, remaining, expires_at, actor, note, idem_key, created_at) VALUES (?, ?, ?, 0, NULL, ?, ?, ?, ?)',
      customerId, -lot.remaining, 'expire', 'system', `Points expired (lot ${lot.id})`, `expire:lot:${lot.id}`, now);
    store.run('UPDATE loyalty_entries SET remaining = 0 WHERE id = ?', lot.id);
  }
  return lots.length;
}

// Removes `amount` points from the earliest lots. Caller must check availability first.
function consumeFifo(store, customerId, amount) {
  let left = amount;
  const lots = store.all(
    'SELECT id, remaining FROM loyalty_entries WHERE customer_id = ? AND remaining > 0 ORDER BY expires_at ASC, id ASC',
    customerId,
  );
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(lot.remaining, left);
    store.run('UPDATE loyalty_entries SET remaining = remaining - ? WHERE id = ?', take, lot.id);
    left -= take;
  }
  if (left > 0) fail(409, 'insufficient_points', 'Not enough points.');
}

export function earnForOrder(store, order, netSpend, settings) {
  if (!settings.loyalty_enabled || !order.customer_id) return 0;
  const key = `earn:order:${order.id}`;
  if (store.get('SELECT id FROM loyalty_entries WHERE idem_key = ?', key)) return 0;
  const points = Math.floor(Math.max(0, netSpend) / Math.max(1, settings.points_earn_per_egp));
  if (points <= 0) return 0;
  const now = nowIso();
  store.run(
    'INSERT INTO loyalty_entries (customer_id, points, kind, remaining, expires_at, order_id, idem_key, actor, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    order.customer_id, points, 'earn', points, addDays(settings.points_expiry_days, new Date(now)), order.id, key, 'system', `Earned from order ${order.reference}`, now,
  );
  return points;
}

export function ledgerFor(store, customerId, settings) {
  expireDue(store, customerId);
  const soonCutoff = addDays(30);
  const expiring = store.get(
    'SELECT COALESCE(SUM(remaining),0) AS n FROM loyalty_entries WHERE customer_id = ? AND remaining > 0 AND expires_at IS NOT NULL AND expires_at <= ?',
    customerId, soonCutoff,
  ).n;
  const rows = store.all('SELECT id, points, kind, note, expires_at, created_at FROM loyalty_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 100', customerId);
  return {
    enabled: Boolean(settings.loyalty_enabled),
    balance: balance(store, customerId),
    expiringWithin30Days: expiring,
    pointsPerRedeem: settings.points_per_redeem,
    redeemValueEgp: settings.redeem_value_egp,
    pointsEarnPerEgp: settings.points_earn_per_egp,
    transactions: rows.map((r) => ({ id: r.id, points: r.points, kind: r.kind, note: r.note, expiresAt: r.expires_at, createdAt: r.created_at })),
  };
}

export function redeem(ctx, customerId, idemKey, settings) {
  const { store, audit } = ctx;
  if (!settings.loyalty_enabled) fail(409, 'disabled', 'VANTA REWARDS is not active right now.');
  const key = `redeem:${customerId}:${idemKey}`;
  const prior = store.get('SELECT coupon_id FROM loyalty_entries WHERE idem_key = ?', key);
  if (prior) {
    return { coupon: couponView(store.get('SELECT * FROM coupons WHERE id = ?', prior.coupon_id)), replayed: true };
  }
  const cost = settings.points_per_redeem;
  return store.tx(() => {
    expireDue(store, customerId);
    if (balance(store, customerId) < cost) fail(409, 'insufficient_points', `You need at least ${cost} points to redeem.`);
    consumeFifo(store, customerId, cost);
    const now = nowIso();
    let code;
    do { code = `VNT-RW-${randomToken(6).replace(/[^A-Za-z0-9]/g, 'X').slice(0, 8).toUpperCase()}`; } while (store.get('SELECT id FROM coupons WHERE code = ?', code));
    const couponId = store.run(
      `INSERT INTO coupons (code, kind, value, min_subtotal, starts_at, ends_at, usage_limit, used_count, per_customer, customer_id, active, source, created_at)
       VALUES (?, 'fixed', ?, 0, ?, ?, 1, 0, 1, ?, 1, 'rewards', ?)`,
      code, settings.redeem_value_egp, now, addDays(90), customerId, now,
    ).lastInsertRowid;
    store.run(
      'INSERT INTO loyalty_entries (customer_id, points, kind, remaining, coupon_id, idem_key, actor, note, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)',
      customerId, -cost, 'redeem', couponId, key, 'customer', `Redeemed ${cost} points for a ${settings.redeem_value_egp} EGP coupon`, now,
    );
    audit.log({ actorType: 'customer', actorId: customerId, actorLabel: `customer ${customerId}`, action: 'loyalty.redeem', entity: 'coupon', entityId: couponId, details: { points: cost } });
    return { coupon: couponView(store.get('SELECT * FROM coupons WHERE id = ?', couponId)), replayed: false };
  });
}

export function couponView(c) {
  if (!c) return null;
  return { code: c.code, kind: c.kind, value: c.value, endsAt: c.ends_at, singleUse: c.usage_limit === 1 };
}

// Admin adjustment with a reason and audit entry. Positive credits create a new lot.
export function adjust(ctx, customerId, delta, reason, idemKey, settings) {
  const { store, audit, actor } = ctx;
  if (!customerId || !store.get('SELECT id FROM customers WHERE id = ?', customerId)) fail(404, 'not_found', 'Customer not found.');
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) fail(400, 'validation_failed', 'Points must be a whole number that is not zero.', { field: 'points' });
  if (!reason || reason.trim().length < 3) fail(400, 'validation_failed', 'Write a short reason for this change.', { field: 'reason' });
  const key = idemKey ? `adjust:${customerId}:${idemKey}` : null;
  if (key && store.get('SELECT id FROM loyalty_entries WHERE idem_key = ?', key)) return { replayed: true, balance: balance(store, customerId) };
  return store.tx(() => {
    expireDue(store, customerId);
    const now = nowIso();
    if (delta > 0) {
      store.run(
        'INSERT INTO loyalty_entries (customer_id, points, kind, remaining, expires_at, idem_key, actor, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        customerId, delta, 'adjust_credit', delta, addDays(settings.points_expiry_days), key, actor.label, reason.trim(), now,
      );
    } else {
      if (balance(store, customerId) < -delta) fail(409, 'insufficient_points', 'This would make the balance negative.');
      consumeFifo(store, customerId, -delta);
      store.run(
        'INSERT INTO loyalty_entries (customer_id, points, kind, remaining, idem_key, actor, note, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)',
        customerId, delta, 'adjust_debit', key, actor.label, reason.trim(), now,
      );
    }
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'loyalty.adjust', entity: 'customer', entityId: customerId, details: { delta, reason: reason.trim() } });
    return { replayed: false, balance: balance(store, customerId) };
  });
}
