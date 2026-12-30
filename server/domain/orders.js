import { nowIso, addDays, dateOnly } from './time.js';
import { fail } from '../http.js';
import { randomToken } from '../security.js';
import * as v from '../validate.js';
import { normalizeEgyptPhone } from '../security.js';
import { earnForOrder } from './loyalty.js';
import { stockStatus } from './catalog.js';

export const STATUSES = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const TRANSITIONS = {
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Processing', 'Shipped', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newReference(store) {
  for (let i = 0; i < 20; i++) {
    const bytes = randomToken(12);
    let ref = 'VNT-';
    for (let j = 0; j < 8; j++) ref += ALPHABET[bytes.charCodeAt(j) % ALPHABET.length];
    if (!store.get('SELECT id FROM orders WHERE reference = ?', ref)) return ref;
  }
  throw new Error('Could not generate a unique order reference.');
}

export function getShippingRate(store, code) {
  return store.get('SELECT * FROM shipping_rates WHERE code = ? AND enabled = 1', code);
}

// Coupon checks. Returns the discount in EGP or throws a clear message.
export function checkCoupon(store, code, subtotal, customerId) {
  if (!code) return null;
  const c = store.get('SELECT * FROM coupons WHERE code = ? COLLATE NOCASE', String(code).trim());
  const bad = (message) => fail(400, 'coupon_invalid', message, { field: 'coupon' });
  if (!c || !c.active) bad('This coupon code is not valid.');
  const now = nowIso();
  if (c.starts_at && c.starts_at > now) bad('This coupon is not active yet.');
  if (c.ends_at && c.ends_at < now) bad('This coupon has expired.');
  if (c.customer_id && c.customer_id !== customerId) bad('This coupon is not valid for this account.');
  if (subtotal < c.min_subtotal) bad(`This coupon needs an order of at least EGP ${c.min_subtotal.toLocaleString('en-US')}.`);
  if (c.usage_limit !== null && c.used_count >= c.usage_limit) bad('This coupon has been fully used.');
  if (customerId) {
    const used = store.get("SELECT COUNT(*) AS n FROM coupon_uses WHERE coupon_id = ? AND customer_id = ? AND state = 'active'", c.id, customerId).n;
    if (used >= c.per_customer) bad('You have already used this coupon.');
  } else if (c.per_customer > 0 && c.source === 'rewards') {
    bad('Sign in to use this coupon.');
  }
  const raw = c.kind === 'percent' ? Math.floor((subtotal * c.value) / 100) : c.value;
  return { id: c.id, code: c.code, amount: Math.min(raw, subtotal) };
}

// Reads items, prices them from the database, and computes totals. Writes nothing.
export function quote(store, { items, governorate, couponCode, customerId, threshold, lowThreshold = 3 }) {
  const list = v.array(items, 'items', { max: 30 });
  if (!list.length) fail(400, 'validation_failed', 'Your bag is empty.', { field: 'items' });
  const merged = new Map();
  list.forEach((it, i) => {
    const variantId = v.int(it && it.variantId, `items[${i}].variantId`, { min: 1 });
    const qty = v.int(it && it.qty, `items[${i}].qty`, { min: 1, max: 10 });
    merged.set(variantId, (merged.get(variantId) || 0) + qty);
  });
  const lines = [];
  const problems = [];
  for (const [variantId, qty] of merged) {
    const row = store.get(
      `SELECT vr.id AS vid, vr.size, vr.color, vr.stock, vr.active AS vactive, vr.sku,
              p.id AS pid, p.name, p.price, p.status
       FROM variants vr JOIN products p ON p.id = vr.product_id WHERE vr.id = ?`, variantId,
    );
    if (!row || !row.vactive || row.status !== 'active') {
      problems.push({ variantId, reason: 'unavailable' });
      continue;
    }
    if (row.stock < qty) problems.push({ variantId, reason: 'out_of_stock', available: row.stock });
    lines.push({
      variantId, productId: row.pid, name: row.name.replace(/ \(sample\)$/, ''), size: row.size, color: row.color, sku: row.sku,
      qty, unitPrice: row.price, lineTotal: row.price * qty, stockStatus: stockStatus(row.stock, lowThreshold),
    });
  }
  if (problems.length) {
    const outOfStock = problems.find((p) => p.reason === 'out_of_stock');
    if (outOfStock) fail(409, 'out_of_stock', 'Some items do not have enough stock. Please update your bag.', { items: problems });
    fail(409, 'unavailable', 'Some items are no longer available. Please update your bag.', { items: problems });
  }
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const rate = governorate ? getShippingRate(store, governorate) : null;
  if (governorate && !rate) fail(400, 'validation_failed', 'Choose a governorate we deliver to.', { field: 'governorate' });
  const freeShip = threshold > 0 && subtotal >= threshold;
  const shipping = rate ? (freeShip ? 0 : rate.fee) : null;
  const coupon = checkCoupon(store, couponCode, subtotal, customerId);
  const discount = coupon ? coupon.amount : 0;
  const total = shipping === null ? null : subtotal - discount + shipping;
  return {
    lines,
    subtotal,
    discount,
    coupon: coupon ? coupon.code : null,
    shipping,
    shippingFree: freeShip,
    total,
    freeShippingThreshold: threshold,
    estimate: rate ? { from: dateOnly(addDays(rate.min_days)), to: dateOnly(addDays(rate.max_days)) } : null,
    couponObj: coupon,
    rate,
  };
}

function parseAddress(input) {
  const fullName = v.text(input.fullName, 'full name', { required: true, min: 2, max: 100 });
  const phone = normalizeEgyptPhone(input.phone);
  if (!phone) fail(400, 'validation_failed', 'Enter an Egyptian mobile number, for example 01012345678.', { field: 'phone' });
  const email = input.email ? v.email(input.email, 'email', { required: false }) : null;
  const governorate = v.text(input.governorate, 'governorate', { required: true, max: 40 });
  const city = v.text(input.city, 'city', { required: true, min: 2, max: 80 });
  const street = v.text(input.street, 'street address', { required: true, min: 4, max: 200 });
  const details = v.text(input.details, 'building or landmark', { max: 300 });
  return { fullName, phone, email, governorate, city, street, details };
}

export function placeOrder(ctx, input, { idemKey, customerId, sessionId, settings, customerEmail }) {
  const { store, audit } = ctx;
  if (!settings.cod_enabled) fail(409, 'disabled', 'Cash on delivery is not available right now.');
  if (!idemKey || idemKey.length < 8 || idemKey.length > 100) fail(400, 'validation_failed', 'Missing order key. Refresh the page and try again.', { field: 'Idempotency-Key' });
  const addr = parseAddress(input);
  const note = v.text(input.note, 'note', { max: 500 });
  const scope = customerId ? `customer:${customerId}` : `session:${sessionId}`;
  const prior = store.get('SELECT id FROM orders WHERE idem_scope = ? AND idem_key = ?', scope, idemKey);
  if (prior) return { order: getOrderRow(store, prior.id), replayed: true };
  const threshold = Number(settings.free_shipping_threshold) || 0;

  return store.tx(() => {
    const again = store.get('SELECT id FROM orders WHERE idem_scope = ? AND idem_key = ?', scope, idemKey);
    if (again) return { order: getOrderRow(store, again.id), replayed: true };
    const q = quote(store, { items: input.items, governorate: addr.governorate, couponCode: input.coupon, customerId, threshold });
    const now = nowIso();
    const email = customerEmail || addr.email || null;
    const reference = newReference(store);
    const orderId = store.run(
      `INSERT INTO orders (reference, customer_id, status, full_name, phone, email, governorate, city, street, details, customer_note,
         subtotal, shipping, discount, total, coupon_code, payment_method, payment_status, idem_scope, idem_key, est_from, est_to, created_at, updated_at)
       VALUES (?, ?, 'Pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cod', 'cash_on_delivery_due', ?, ?, ?, ?, ?, ?)`,
      reference, customerId || null, addr.fullName, addr.phone, email, addr.governorate, addr.city, addr.street, addr.details, note,
      q.subtotal, q.shipping, q.discount, q.total, q.coupon, scope, idemKey, q.estimate.from, q.estimate.to, now, now,
    ).lastInsertRowid;
    for (const line of q.lines) {
      const cost = store.get('SELECT cost FROM products WHERE id = ?', line.productId).cost;
      const upd = store.run('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?', line.qty, line.variantId, line.qty);
      if (upd.changes !== 1) fail(409, 'out_of_stock', 'Some items just sold out. Please update your bag.', { items: [{ variantId: line.variantId, reason: 'out_of_stock' }] });
      store.run(
        'INSERT INTO order_items (order_id, product_id, variant_id, name, size, color, sku, qty, unit_price, unit_cost, line_total) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        orderId, line.productId, line.variantId, line.name, line.size, line.color, line.sku, line.qty, line.unitPrice, cost, line.lineTotal,
      );
      store.run('INSERT INTO inventory_movements (variant_id, delta, reason, order_id, actor, note, created_at) VALUES (?,?,?,?,?,?,?)',
        line.variantId, -line.qty, 'order', orderId, 'checkout', reference, now);
    }
    store.run('INSERT INTO order_history (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)', orderId, 'Pending', 'Order received (cash on delivery)', 'checkout', now);
    if (q.couponObj) {
      store.run('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?', q.couponObj.id);
      store.run("INSERT INTO coupon_uses (coupon_id, order_id, customer_id, state, created_at) VALUES (?, ?, ?, 'active', ?)", q.couponObj.id, orderId, customerId || null, now);
    }
    audit.log({ actorType: customerId ? 'customer' : 'guest', actorId: customerId || null, actorLabel: customerId ? `customer ${customerId}` : 'guest', action: 'order.create', entity: 'order', entityId: orderId, details: { reference, total: q.total } });
    return { order: getOrderRow(store, orderId), replayed: false };
  });
}

export function getOrderRow(store, id) {
  return store.get('SELECT * FROM orders WHERE id = ?', id);
}

function itemsFor(store, orderId, canSeeCost) {
  return store.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', orderId).map((i) => {
    const base = { name: i.name, size: i.size, color: i.color, sku: i.sku, qty: i.qty, unitPrice: i.unit_price, lineTotal: i.line_total, productId: i.product_id, variantId: i.variant_id };
    if (canSeeCost) base.unitCost = i.unit_cost;
    return base;
  });
}

// Customer and guest view. Never includes cost, admin notes, or internal actors.
export function publicOrder(store, o) {
  return {
    reference: o.reference,
    status: o.status,
    createdAt: o.created_at,
    deliveredAt: o.delivered_at,
    cancelledAt: o.cancelled_at,
    customerNote: o.customer_note,
    items: itemsFor(store, o.id, false),
    subtotal: o.subtotal,
    shipping: o.shipping,
    discount: o.discount,
    coupon: o.coupon_code,
    total: o.total,
    paymentMethod: 'Cash on delivery',
    paymentStatus: o.status === 'Cancelled' ? 'cancelled' : o.status === 'Delivered' ? 'collected' : 'due_on_delivery',
    delivery: { governorate: o.governorate, city: o.city, estimateFrom: o.est_from, estimateTo: o.est_to },
    history: store.all('SELECT status, created_at FROM order_history WHERE order_id = ? ORDER BY id', o.id)
      .map((h) => ({ status: h.status, at: h.created_at })),
  };
}

export function trackOrder(store, reference, phone) {
  const ref = String(reference || '').trim().toUpperCase();
  const p = normalizeEgyptPhone(String(phone || ''));
  if (!ref || !p) fail(400, 'validation_failed', 'Enter the order reference and the phone number used at checkout.');
  const o = store.get('SELECT * FROM orders WHERE reference = ? AND phone = ?', ref, p);
  if (!o) fail(404, 'not_found', 'We could not find an order with these details. Check the reference and phone number.');
  return publicOrder(store, o);
}

// Shared status-change logic for admin and tests.
export function setStatus(ctx, orderId, nextStatus, note, settings) {
  const { store, audit, actor } = ctx;
  const o = getOrderRow(store, orderId);
  if (!o) fail(404, 'not_found', 'Order not found.');
  if (!STATUSES.includes(nextStatus)) fail(400, 'validation_failed', 'Choose a valid status.', { field: 'status' });
  if (nextStatus === 'Cancelled') return cancelOrder(ctx, orderId, note || 'Cancelled by store', settings);
  if (!TRANSITIONS[o.status].includes(nextStatus)) {
    fail(409, 'invalid_transition', `An order that is ${o.status} cannot move to ${nextStatus}.`);
  }
  const now = nowIso();
  return store.tx(() => {
    const fields = ['status = ?', 'updated_at = ?'];
    const args = [nextStatus, now];
    if (nextStatus === 'Delivered') { fields.push('delivered_at = ?'); args.push(now); }
    store.run(`UPDATE orders SET ${fields.join(', ')} WHERE id = ?`, ...args, orderId);
    store.run('INSERT INTO order_history (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)', orderId, nextStatus, note || '', actor.label, now);
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'order.status', entity: 'order', entityId: orderId, details: { from: o.status, to: nextStatus } });
    let points = 0;
    if (nextStatus === 'Delivered') {
      const netSpend = o.subtotal - o.discount;
      points = earnForOrder(store, { ...o, id: orderId }, netSpend, settings);
    }
    if (o.customer_id) {
      notify(store, o.customer_id, 'order_status', `Order ${o.reference}: ${nextStatus}`, statusMessage(nextStatus));
      if (points > 0) notify(store, o.customer_id, 'points', 'You earned VANTA REWARDS points', `${points} points were added for order ${o.reference}.`);
    }
    return getOrderRow(store, orderId);
  });
}

function statusMessage(s) {
  return ({
    Confirmed: 'We confirmed your order.',
    Processing: 'Your order is being prepared.',
    Shipped: 'Your order is on its way.',
    Delivered: 'Your order was delivered. Thank you for wearing VANTA.',
    Pending: 'We received your order.',
    Cancelled: 'This order was cancelled.',
  })[s] || '';
}

export function cancelOrder(ctx, orderId, reason, settings) {
  const { store, audit, actor } = ctx;
  const o = getOrderRow(store, orderId);
  if (!o) fail(404, 'not_found', 'Order not found.');
  if (!TRANSITIONS[o.status].includes('Cancelled')) fail(409, 'invalid_transition', `An order that is ${o.status} cannot be cancelled.`);
  const now = nowIso();
  return store.tx(() => {
    const items = store.all('SELECT variant_id, qty FROM order_items WHERE order_id = ?', orderId);
    for (const it of items) {
      if (!it.variant_id) continue;
      store.run('UPDATE variants SET stock = stock + ? WHERE id = ?', it.qty, it.variant_id);
      store.run('INSERT INTO inventory_movements (variant_id, delta, reason, order_id, actor, note, created_at) VALUES (?,?,?,?,?,?,?)',
        it.variant_id, it.qty, 'order_cancelled', orderId, actor.label, `Stock restored for ${o.reference}`, now);
    }
    const uses = store.all("SELECT id, coupon_id FROM coupon_uses WHERE order_id = ? AND state = 'active'", orderId);
    for (const u of uses) {
      store.run("UPDATE coupon_uses SET state = 'reversed' WHERE id = ?", u.id);
      store.run('UPDATE coupons SET used_count = MAX(used_count - 1, 0) WHERE id = ?', u.coupon_id);
    }
    store.run("UPDATE orders SET status = 'Cancelled', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ?", reason || '', now, now, orderId);
    store.run('INSERT INTO order_history (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)', orderId, 'Cancelled', reason || '', actor.label, now);
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'order.cancel', entity: 'order', entityId: orderId, details: { from: o.status, reason: reason || '' } });
    if (o.customer_id) notify(store, o.customer_id, 'order_status', `Order ${o.reference}: Cancelled`, statusMessage('Cancelled'));
    return getOrderRow(store, orderId);
  });
}

export function notify(store, customerId, kind, title, body) {
  store.run('INSERT INTO notifications (customer_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)', customerId, kind, title, body || '', nowIso());
}

export const ORDER_STATUS_TRANSITIONS = TRANSITIONS;
