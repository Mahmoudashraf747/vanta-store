import { fail } from '../http.js';
import * as v from '../validate.js';
import { nowIso, addDays } from './time.js';
import { setStatus, cancelOrder, getOrderRow, STATUSES, ORDER_STATUS_TRANSITIONS, notify } from './orders.js';
import { stockStatus } from './catalog.js';
import { balance } from './loyalty.js';

// ---------- Orders (admin) ----------

export function listOrdersAdmin(store, q, lowThreshold, limit = 200) {
  const where = [];
  const args = [];
  if (q.status && q.status !== 'all') { where.push('o.status = ?'); args.push(q.status); }
  if (q.q) {
    const like = `%${String(q.q).trim()}%`;
    where.push('(o.reference LIKE ? OR o.phone LIKE ? OR o.full_name LIKE ? OR o.email LIKE ?)');
    args.push(like, like, like, like);
  }
  if (q.from) { where.push('o.created_at >= ?'); args.push(new Date(q.from).toISOString()); }
  if (q.to) { where.push('o.created_at < ?'); args.push(addDays(1, new Date(q.to))); }
  const sql = `SELECT o.*, (SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id = o.id) AS units
    FROM orders o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.id DESC LIMIT ${Math.min(Math.max(Number(limit) || 200, 1), 20000)}`;
  return store.all(sql, ...args).map(orderSummary);
}

function orderSummary(o) {
  return {
    id: o.id, reference: o.reference, status: o.status, createdAt: o.created_at, fullName: o.full_name, phone: o.phone,
    email: o.email, governorate: o.governorate, total: o.total, units: o.units, customerId: o.customer_id,
  };
}

export function orderDetailAdmin(store, id, canSeeCost) {
  const o = getOrderRow(store, id);
  if (!o) fail(404, 'not_found', 'Order not found.');
  const items = store.all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', id).map((i) => {
    const row = { name: i.name, size: i.size, color: i.color, sku: i.sku, qty: i.qty, unitPrice: i.unit_price, lineTotal: i.line_total, variantId: i.variant_id };
    if (canSeeCost) row.unitCost = i.unit_cost;
    return row;
  });
  const out = {
    ...orderSummary(o),
    city: o.city, street: o.street, details: o.details, customerNote: o.customer_note, adminNotes: o.admin_notes,
    subtotal: o.subtotal, shipping: o.shipping, discount: o.discount, couponCode: o.coupon_code,
    paymentMethod: 'cash_on_delivery', paymentStatus: o.payment_status,
    estFrom: o.est_from, estTo: o.est_to, cancelReason: o.cancel_reason, deliveredAt: o.delivered_at,
    items,
    history: store.all('SELECT status, note, actor, created_at FROM order_history WHERE order_id = ? ORDER BY id', id)
      .map((h) => ({ status: h.status, note: h.note, actor: h.actor, at: h.created_at })),
    allowedNext: ORDER_STATUS_TRANSITIONS[o.status] || [],
  };
  if (canSeeCost) out.grossProfit = o.subtotal - o.discount - items.reduce((s, i) => s + (i.unitCost || 0) * i.qty, 0);
  return out;
}

export function changeOrderStatus(ctx, id, status, note, settings) {
  return setStatus(ctx, id, status, v.text(note, 'note', { max: 300 }), settings);
}

export function cancelOrderAdmin(ctx, id, reason, settings) {
  return cancelOrder(ctx, id, v.text(reason, 'reason', { required: true, min: 3, max: 300 }), settings);
}

export function addOrderNote(ctx, id, note) {
  const { store, audit, actor } = ctx;
  const o = getOrderRow(store, id);
  if (!o) fail(404, 'not_found', 'Order not found.');
  const text = v.text(note, 'note', { required: true, min: 1, max: 1000 });
  store.run('UPDATE orders SET admin_notes = ?, updated_at = ? WHERE id = ?', text, nowIso(), id);
  store.run('INSERT INTO order_history (order_id, status, note, actor, created_at) VALUES (?, ?, ?, ?, ?)', id, o.status, `Note: ${text}`, actor.label, nowIso());
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'order.note', entity: 'order', entityId: id });
  return true;
}

// CSV helpers. Cells that start with a spreadsheet formula character are prefixed to stay plain text.
export function csvCell(x) {
  let s = x === null || x === undefined ? '' : String(x);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(rows, columns) {
  const head = columns.map((c) => csvCell(c[0])).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(typeof c[1] === 'function' ? c[1](r) : r[c[1]])).join(','));
  return [head, ...body].join('\r\n') + '\r\n';
}

export function ordersCsv(store, q) {
  const rows = listOrdersAdmin(store, { ...q }, 0, 20000);
  return toCsv(rows, [
    ['Reference', 'reference'], ['Date', 'createdAt'], ['Status', 'status'], ['Name', 'fullName'], ['Phone', 'phone'],
    ['Governorate', 'governorate'], ['Units', 'units'], ['Total EGP', 'total'],
  ]);
}

// ---------- Customers (admin) ----------

export function listCustomersAdmin(store, q) {
  const like = `%${String(q || '').trim()}%`;
  return store.all(
    `SELECT c.id, c.name, c.email, c.phone, c.created_at,
       (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders,
       (SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.customer_id = c.id AND o.status != 'Cancelled') AS spend
     FROM customers c WHERE c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? ORDER BY c.id DESC LIMIT 200`, like, like, like,
  ).map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone || '', createdAt: c.created_at, orders: c.orders, spend: c.spend }));
}

export function customerDetailAdmin(store, id, settings) {
  const c = store.get('SELECT id, name, email, phone, created_at FROM customers WHERE id = ?', id);
  if (!c) fail(404, 'not_found', 'Customer not found.');
  return {
    id: c.id, name: c.name, email: c.email, phone: c.phone || '', createdAt: c.created_at,
    rewardsBalance: balance(store, id),
    rewardsEnabled: Boolean(settings.loyalty_enabled),
    orders: store.all('SELECT id, reference, status, total, created_at FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 100', id)
      .map((o) => ({ id: o.id, reference: o.reference, status: o.status, total: o.total, createdAt: o.created_at })),
    reviews: store.get('SELECT COUNT(*) AS n FROM reviews WHERE customer_id = ?', id).n,
    rewards: store.all('SELECT points, kind, note, created_at FROM loyalty_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 100', id)
      .map((r) => ({ points: r.points, kind: r.kind, note: r.note, createdAt: r.created_at })),
  };
}

// ---------- Inventory ----------

export function inventoryList(store, lowThreshold) {
  return store.all(
    `SELECT vr.id, vr.sku, vr.size, vr.color, vr.stock, vr.active, p.id AS pid, p.name, p.cost, p.price
     FROM variants vr JOIN products p ON p.id = vr.product_id ORDER BY p.name, vr.size, vr.color`,
  ).map((r) => ({
    variantId: r.id, sku: r.sku, product: r.name.replace(/ \(sample\)$/, ''), productId: r.pid, size: r.size, color: r.color,
    stock: r.stock, active: Boolean(r.active), status: stockStatus(r.stock, lowThreshold), cost: r.cost, price: r.price,
    stockValueCost: r.cost === null ? null : r.cost * r.stock,
  }));
}

export function inventorySummary(store, lowThreshold) {
  const rows = inventoryList(store, lowThreshold);
  const costKnown = rows.filter((r) => r.cost !== null);
  return {
    variants: rows.length,
    lowStock: rows.filter((r) => r.status === 'low_stock').length,
    outOfStock: rows.filter((r) => r.status === 'out_of_stock').length,
    units: rows.reduce((s, r) => s + r.stock, 0),
    valueAtCost: costKnown.reduce((s, r) => s + r.stockValueCost, 0),
    variantsWithoutCost: rows.length - costKnown.length,
  };
}

export function adjustStock(ctx, variantId, delta, reason) {
  const { store, audit, actor } = ctx;
  const d = v.int(delta, 'change', { min: -100000, max: 100000 });
  if (d === 0) fail(400, 'validation_failed', 'The change cannot be zero.', { field: 'change' });
  const why = v.text(reason, 'reason', { required: true, min: 3, max: 200 });
  return store.tx(() => {
    const row = store.get('SELECT id, stock FROM variants WHERE id = ?', variantId);
    if (!row) fail(404, 'not_found', 'Variant not found.');
    if (row.stock + d < 0) fail(409, 'negative_stock', 'Stock cannot go below zero.');
    store.run('UPDATE variants SET stock = stock + ? WHERE id = ?', d, variantId);
    store.run('INSERT INTO inventory_movements (variant_id, delta, reason, actor, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      variantId, d, 'adjustment', actor.label, why, nowIso());
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'inventory.adjust', entity: 'variant', entityId: variantId, details: { delta: d, reason: why } });
    return store.get('SELECT id, stock FROM variants WHERE id = ?', variantId);
  });
}

export function movements(store, variantId) {
  const where = variantId ? 'WHERE m.variant_id = ?' : '';
  const args = variantId ? [variantId] : [];
  return store.all(`SELECT m.*, vr.sku FROM inventory_movements m JOIN variants vr ON vr.id = m.variant_id ${where} ORDER BY m.id DESC LIMIT 300`, ...args)
    .map((m) => ({ id: m.id, sku: m.sku, delta: m.delta, reason: m.reason, orderId: m.order_id, actor: m.actor, note: m.note, createdAt: m.created_at }));
}

// ---------- Suppliers and expenses (owner) ----------

export function listSuppliers(store) {
  return store.all('SELECT * FROM suppliers ORDER BY id DESC').map((s) => ({ id: s.id, name: s.name, contact: s.contact, notes: s.notes, createdAt: s.created_at }));
}

export function saveSupplier(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 100 });
  const contact = v.text(input.contact, 'contact', { max: 200 });
  const notes = v.text(input.notes, 'notes', { max: 1000 });
  if (id) {
    if (!store.get('SELECT id FROM suppliers WHERE id = ?', id)) fail(404, 'not_found', 'Supplier not found.');
    store.run('UPDATE suppliers SET name=?, contact=?, notes=? WHERE id=?', name, contact, notes, id);
  } else {
    id = store.run('INSERT INTO suppliers (name, contact, notes, created_at) VALUES (?, ?, ?, ?)', name, contact, notes, nowIso()).lastInsertRowid;
  }
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'supplier.save', entity: 'supplier', entityId: id });
  return listSuppliers(store).find((s) => s.id === Number(id));
}

export function deleteSupplier(ctx, id) {
  const { store, audit, actor } = ctx;
  const r = store.run('DELETE FROM suppliers WHERE id = ?', id);
  if (r.changes !== 1) fail(404, 'not_found', 'Supplier not found.');
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'supplier.delete', entity: 'supplier', entityId: id });
  return true;
}

export function listExpenses(store) {
  return store.all('SELECT * FROM expenses ORDER BY incurred_on DESC, id DESC LIMIT 500').map((e) => ({ id: e.id, label: e.label, amount: e.amount, category: e.category, incurredOn: e.incurred_on }));
}

export function saveExpense(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  const label = v.text(input.label, 'label', { required: true, min: 2, max: 120 });
  const amount = v.int(input.amount, 'amount', { min: 0, max: 100000000 });
  const category = v.text(input.category, 'category', { max: 40 }) || 'other';
  const incurredOn = v.text(input.incurredOn, 'date', { required: true, max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(incurredOn)) fail(400, 'validation_failed', 'Use the date format YYYY-MM-DD.', { field: 'date' });
  if (id) {
    store.run('UPDATE expenses SET label=?, amount=?, category=?, incurred_on=? WHERE id=?', label, amount, category, incurredOn, id);
  } else {
    id = store.run('INSERT INTO expenses (label, amount, category, incurred_on, created_at) VALUES (?, ?, ?, ?, ?)', label, amount, category, incurredOn, nowIso()).lastInsertRowid;
  }
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'expense.save', entity: 'expense', entityId: id, details: { amount } });
  return true;
}

export function deleteExpense(ctx, id) {
  const { store, audit, actor } = ctx;
  const r = store.run('DELETE FROM expenses WHERE id = ?', id);
  if (r.changes !== 1) fail(404, 'not_found', 'Expense not found.');
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'expense.delete', entity: 'expense', entityId: id });
  return true;
}

// ---------- Overview, analytics, profit ----------

export function overview(store, lowThreshold) {
  const since = (days) => addDays(-days);
  const kpi = (from) => store.get("SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE status != 'Cancelled' AND created_at >= ?", from);
  const byStatus = store.all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status');
  const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of byStatus) statusCounts[r.status] = r.n;
  return {
    last7Days: kpi(since(7)),
    last30Days: kpi(since(30)),
    statusCounts,
    openSupport: store.get("SELECT COUNT(*) AS n FROM support_requests WHERE status != 'closed'").n,
    pendingReviews: store.get("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'").n,
    customers: store.get('SELECT COUNT(*) AS n FROM customers').n,
    inventory: inventorySummary(store, lowThreshold),
  };
}

const GRAIN = {
  daily: "strftime('%Y-%m-%d', o.created_at)",
  weekly: "strftime('%Y-W%W', o.created_at)",
  monthly: "strftime('%Y-%m', o.created_at)",
  yearly: "strftime('%Y', o.created_at)",
};
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Real order data only. Cancelled orders are excluded from every figure.
export function analytics(store, opts = {}) {
  const grain = Object.hasOwn(GRAIN, opts.grain) ? opts.grain : 'daily';
  const days = Math.min(Math.max(Number(opts.days) || 30, 1), 3650);
  const hasRange = DAY_RE.test(opts.from || '') && DAY_RE.test(opts.to || '');
  const from = hasRange ? new Date(`${opts.from}T00:00:00Z`).toISOString() : addDays(-days);
  const to = hasRange ? addDays(1, new Date(`${opts.to}T00:00:00Z`)) : null;
  const where = "o.status != 'Cancelled' AND o.created_at >= ?" + (to ? ' AND o.created_at < ?' : '');
  const args = to ? [from, to] : [from];
  const totals = store.get(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(o.total),0) AS revenue,
       (SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi JOIN orders o2 ON o2.id = oi.order_id WHERE o2.status != 'Cancelled' AND o2.created_at >= ?${to ? ' AND o2.created_at < ?' : ''}) AS units
     FROM orders o WHERE ${where}`, ...args, ...args,
  );
  const periods = store.all(
    `SELECT ${GRAIN[grain]} AS period, COUNT(*) AS orders, COALESCE(SUM(o.total),0) AS revenue FROM orders o WHERE ${where} GROUP BY period ORDER BY period`, ...args,
  );
  const topProducts = store.all(
    `SELECT oi.name, SUM(oi.qty) AS units, SUM(oi.line_total) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE ${where} GROUP BY oi.name ORDER BY units DESC, revenue DESC LIMIT 10`, ...args,
  ).map((r) => ({ name: r.name.replace(/ \(sample\)$/, ''), units: r.units, revenue: r.revenue }));
  const categories = store.all(
    `SELECT COALESCE(c.name, 'Uncategorised') AS category, SUM(oi.qty) AS units, SUM(oi.line_total) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
     WHERE ${where} GROUP BY category ORDER BY revenue DESC`, ...args,
  );
  const governorates = store.all(
    `SELECT o.governorate, COUNT(*) AS orders FROM orders o WHERE ${where} GROUP BY o.governorate ORDER BY orders DESC LIMIT 10`, ...args,
  );
  return {
    grain,
    range: hasRange ? { from: opts.from, to: opts.to } : { days },
    totals: { orders: totals.orders, revenue: totals.revenue, units: totals.units, averageOrder: totals.orders ? Math.round(totals.revenue / totals.orders) : 0 },
    periods,
    topProducts,
    categories,
    governorates,
  };
}

export function profit(store, days = 30) {
  const from = addDays(-days);
  const lines = store.all(
    `SELECT oi.qty, oi.line_total, oi.unit_cost FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status != 'Cancelled' AND o.created_at >= ?`, from,
  );
  const revenue = store.get("SELECT COALESCE(SUM(total - shipping),0) AS n FROM orders WHERE status != 'Cancelled' AND created_at >= ?", from).n;
  const discounts = store.get("SELECT COALESCE(SUM(discount),0) AS n FROM orders WHERE status != 'Cancelled' AND created_at >= ?", from).n;
  const cogs = lines.reduce((s, l) => s + (l.unit_cost === null ? 0 : l.unit_cost * l.qty), 0);
  const missing = lines.filter((l) => l.unit_cost === null).length;
  const expensesTotal = store.get('SELECT COALESCE(SUM(amount),0) AS n FROM expenses WHERE incurred_on >= ?', from.slice(0, 10)).n;
  const grossProfit = revenue - cogs;
  return {
    days,
    revenueExShipping: revenue,
    discounts,
    cogs,
    grossProfit,
    expenses: expensesTotal,
    netProfit: grossProfit - expensesTotal,
    basis: missing === 0 && lines.length > 0 ? 'actual' : 'estimated',
    linesWithoutCost: missing,
    note: missing > 0 ? 'Some order lines have no cost recorded, so this figure is an estimate.' : '',
  };
}

export function notifyCustomer(store, customerId, title, body) {
  notify(store, customerId, 'admin', title, body);
}
