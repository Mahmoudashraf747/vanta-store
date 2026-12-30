import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fail, ok, raw } from '../http.js';
import * as v from '../validate.js';
import { adjust } from '../domain/loyalty.js';
import { listAudit, listRates, updateRate, updateSettings, updateContent, adminLogin, adminView, listAdmins, saveAdminUser, resetAdminPassword } from '../domain/admin.js';
import { listSupport, updateSupport } from '../domain/support.js';
import { listReviews, moderateReview } from '../domain/reviews.js';
import { listCoupons, saveCoupon, deleteCoupon } from '../domain/coupons.js';
import { adminProduct, adminList, saveProduct, addProductImage, deleteProductImage, bulkProducts, listCategories, saveCategory, deleteCategory } from '../domain/catalog.js';
import { listOrdersAdmin, orderDetailAdmin, changeOrderStatus, cancelOrderAdmin, addOrderNote, ordersCsv, listCustomersAdmin, customerDetailAdmin, inventoryList, inventorySummary, adjustStock, movements, listSuppliers, saveSupplier, deleteSupplier, listExpenses, saveExpense, deleteExpense, overview, analytics, profit } from '../domain/ops.js';

const COST_KEYS = new Set(['cost', 'unitCost', 'grossProfit', 'valueAtCost', 'unit_cost']);

// Staff never receive cost, profit or margin fields. Owners receive everything.
export function stripCost(value) {
  if (Array.isArray(value)) return value.map(stripCost);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(value)) {
      if (COST_KEYS.has(k)) continue;
      out[k] = stripCost(val);
    }
    return out;
  }
  return value;
}

const isOwner = (ctx) => ctx.admin && ctx.admin.role === 'owner';
const lowThreshold = (ctx) => Number(ctx.settings.get('low_stock_threshold', 3));
const idParam = (ctx, name = 'id') => v.int(ctx.params[name], name, { min: 1 });

// Wraps a handler so responses are filtered by role.
function admin(handler) {
  return async (ctx) => {
    const out = await handler(ctx);
    if (out && (out.__raw || out.__json)) return out;
    return isOwner(ctx) ? out : stripCost(out);
  };
}

const IMAGE_TYPES = [
  { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];
function detectImage(buf) {
  for (const t of IMAGE_TYPES) {
    if (t.magic.every((b, i) => buf[i] === b)) return t.ext;
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export function registerAdmin(router) {
  const A = (section) => ({ auth: 'admin', section });
  const OWNER = 'owner-only';

  // ---- Session ----
  router.post('/api/admin/login', async (ctx) => {
    const email = String(ctx.body.email || '').trim().toLowerCase();
    ctx.rate(`admin-login:ip:${ctx.ip}`, 20, 15 * 60 * 1000);
    ctx.rate(`admin-login:email:${email}`, 8, 15 * 60 * 1000);
    const row = adminLogin(ctx.store, ctx.body);
    ctx.limiter.clear(`admin-login:email:${email}`);
    ctx.endSession('admin');
    ctx.startSession('admin', row.id);
    ctx.audit.log({ actorType: 'admin', actorId: row.id, actorLabel: row.email, action: 'admin.login', entity: 'admin', entityId: row.id });
    return { admin: adminView(row) };
  }, { bodyLimit: 8 * 1024 });

  router.post('/api/admin/logout', async (ctx) => {
    ctx.endSession('admin');
    return { ok: true };
  });

  router.get('/api/admin/session', async (ctx) => ({ admin: ctx.admin }), A('overview'));

  // ---- Overview and analytics ----
  router.get('/api/admin/overview', admin((ctx) => overview(ctx.store, lowThreshold(ctx))), A('overview'));
  router.get('/api/admin/analytics', admin((ctx) => analytics(ctx.store, { days: ctx.query.days, grain: ctx.query.grain, from: ctx.query.from, to: ctx.query.to })), A('overview'));

  // ---- Products ----
  router.get('/api/admin/products', admin((ctx) => adminList(ctx.store, ctx.query)), A('products'));
  router.get('/api/admin/products/:id', admin((ctx) => adminProduct(ctx.store, idParam(ctx))), A('products'));
  router.post('/api/admin/products', admin((ctx) => saveProduct({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A('products'));
  router.put('/api/admin/products/:id', admin((ctx) => saveProduct({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A('products'));
  router.post('/api/admin/products/bulk', admin((ctx) => {
    const ids = v.array(ctx.body.ids, 'ids', { max: 200 }).map((x) => v.int(x, 'id', { min: 1 }));
    return bulkProducts({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ids, String(ctx.body.action || ''));
  }), A('products'));

  // Image upload: base64 JSON. Magic bytes decide the type. The stored name is random.
  router.post('/api/admin/products/:id/images', admin(async (ctx) => {
    const productId = idParam(ctx);
    const data = String(ctx.body.data || '').replace(/^data:image\/\w+;base64,/, '');
    if (!data) fail(400, 'validation_failed', 'Choose a photo to upload.', { field: 'data' });
    const buf = Buffer.from(data, 'base64');
    if (!buf.length) fail(400, 'validation_failed', 'The photo could not be read.', { field: 'data' });
    if (buf.length > ctx.cfg.maxUploadBytes) fail(413, 'too_large', 'The photo is too large. Use a file under 3 MB.');
    const ext = detectImage(buf);
    if (!ext) fail(400, 'validation_failed', 'Upload a JPG, PNG or WebP photo.', { field: 'data' });
    const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
    const alt = v.text(ctx.body.alt, 'alt text', { max: 160 });
    const id = addProductImage({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, productId, name, alt);
    try {
      await fs.promises.mkdir(ctx.cfg.uploadsDir, { recursive: true });
      await fs.promises.writeFile(path.join(ctx.cfg.uploadsDir, name), buf, { flag: 'wx' });
    } catch {
      deleteProductImage({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, id);
      fail(500, 'server_error', 'The photo could not be saved. Please try again.');
    }
    return { id, url: `/uploads/${name}` };
  }), { auth: 'admin', section: 'products', bodyLimit: Math.ceil(imageBodyLimit()) });

  router.del('/api/admin/images/:id', admin(async (ctx) => {
    const file = deleteProductImage({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx));
    if (/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(file)) {
      await fs.promises.unlink(path.join(ctx.cfg.uploadsDir, file)).catch((e) => { if (e.code !== 'ENOENT') throw e; });
    }
    return { ok: true };
  }), A('products'));

  // ---- Categories ----
  router.get('/api/admin/categories', admin((ctx) => listCategories(ctx.store)), A('categories'));
  router.post('/api/admin/categories', admin((ctx) => saveCategory({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A('categories'));
  router.put('/api/admin/categories/:id', admin((ctx) => saveCategory({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A('categories'));
  router.del('/api/admin/categories/:id', admin((ctx) => {
    deleteCategory({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx));
    return { ok: true };
  }), A('categories'));

  // ---- Orders ----
  router.get('/api/admin/orders', admin((ctx) => listOrdersAdmin(ctx.store, ctx.query, lowThreshold(ctx))), A('orders'));
  router.get('/api/admin/orders/export.csv', async (ctx) => {
    const csv = ordersCsv(ctx.store, ctx.query);
    return raw(`﻿${csv}`, 'text/csv; charset=utf-8', 'vanta-orders.csv');
  }, A('orders'));
  router.get('/api/admin/orders/:id', admin((ctx) => orderDetailAdmin(ctx.store, idParam(ctx), isOwner(ctx))), A('orders'));
  router.post('/api/admin/orders/:id/status', admin((ctx) => changeOrderStatus(
    { store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), String(ctx.body.status || ''), ctx.body.note, ctx.settings.all(),
  )), A('orders'));
  router.post('/api/admin/orders/:id/cancel', admin((ctx) => cancelOrderAdmin(
    { store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), ctx.body.reason, ctx.settings.all(),
  )), A('orders'));
  router.post('/api/admin/orders/:id/notes', admin((ctx) => addOrderNote(
    { store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), ctx.body.note,
  )), A('orders'));

  // ---- Customers ----
  router.get('/api/admin/customers', admin((ctx) => listCustomersAdmin(ctx.store, ctx.query.q || '')), A('customers'));
  router.get('/api/admin/customers/:id', admin((ctx) => customerDetailAdmin(ctx.store, idParam(ctx), ctx.settings.all())), A('customers'));
  router.post('/api/admin/customers/:id/points', admin((ctx) => adjust(
    { store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx),
    v.int(ctx.body.delta, 'points', { min: -100000, max: 100000 }), String(ctx.body.reason || ''), ctx.idemKey, ctx.settings.all(),
  )), A('customers'));

  // ---- Inventory ----
  router.get('/api/admin/inventory', admin((ctx) => inventoryList(ctx.store, lowThreshold(ctx))), A('inventory'));
  router.get('/api/admin/inventory/summary', admin((ctx) => inventorySummary(ctx.store, lowThreshold(ctx))), A('inventory'));
  router.post('/api/admin/inventory/:id/adjust', admin((ctx) => adjustStock(
    { store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), v.int(ctx.body.delta, 'change', { min: -100000, max: 100000 }), ctx.body.reason,
  )), A('inventory'));
  router.get('/api/admin/inventory/:id/movements', admin((ctx) => movements(ctx.store, idParam(ctx))), A('inventory'));

  // ---- Coupons ----
  router.get('/api/admin/coupons', admin((ctx) => listCoupons(ctx.store)), A('coupons'));
  router.post('/api/admin/coupons', admin((ctx) => saveCoupon({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A('coupons'));
  router.put('/api/admin/coupons/:id', admin((ctx) => saveCoupon({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A('coupons'));
  router.del('/api/admin/coupons/:id', admin((ctx) => deleteCoupon({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx))), A('coupons'));

  // ---- Reviews ----
  router.get('/api/admin/reviews', admin((ctx) => listReviews(ctx.store, ctx.query.status || 'pending')), A('reviews'));
  router.post('/api/admin/reviews/:id/moderate', admin((ctx) => moderateReview({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), String(ctx.body.status || ''))), A('reviews'));

  // ---- Support ----
  router.get('/api/admin/support', admin((ctx) => listSupport(ctx.store, ctx.query.status || 'all')), A('support'));
  router.patch('/api/admin/support/:id', admin((ctx) => updateSupport({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), String(ctx.body.status || ''))), A('support'));

  // ---- Content ----
  router.get('/api/admin/content', admin((ctx) => ctx.settings.content()), A('content'));
  router.put('/api/admin/content/:key', admin((ctx) => updateContent({ settings: ctx.settings, audit: ctx.audit, actor: ctx.actor }, ctx.params.key, ctx.body.value !== undefined ? ctx.body.value : ctx.body)), A('content'));

  // ---- Customer experience (summary only) ----
  router.get('/api/admin/customer-experience', admin((ctx) => ({
    pendingReviews: ctx.store.get("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'").n,
    openSupport: ctx.store.get("SELECT COUNT(*) AS n FROM support_requests WHERE status != 'closed'").n,
    loyaltyEnabled: Boolean(ctx.settings.get('loyalty_enabled', false)),
    reviewsEnabled: Boolean(ctx.settings.get('reviews_enabled', true)),
  })), A('customer-experience'));

  // ---- Owner only ----
  router.get('/api/admin/suppliers', admin((ctx) => listSuppliers(ctx.store)), A(OWNER));
  router.post('/api/admin/suppliers', admin((ctx) => saveSupplier({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A(OWNER));
  router.put('/api/admin/suppliers/:id', admin((ctx) => saveSupplier({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A(OWNER));
  router.del('/api/admin/suppliers/:id', admin((ctx) => deleteSupplier({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx))), A(OWNER));

  router.get('/api/admin/expenses', admin((ctx) => listExpenses(ctx.store)), A(OWNER));
  router.post('/api/admin/expenses', admin((ctx) => saveExpense({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A(OWNER));
  router.put('/api/admin/expenses/:id', admin((ctx) => saveExpense({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A(OWNER));
  router.del('/api/admin/expenses/:id', admin((ctx) => deleteExpense({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx))), A(OWNER));

  router.get('/api/admin/profit', admin((ctx) => profit(ctx.store, Math.min(Math.max(Number(ctx.query.days) || 30, 1), 365))), A(OWNER));

  router.get('/api/admin/reports/orders.csv', async (ctx) => raw(`﻿${ordersCsv(ctx.store, ctx.query)}`, 'text/csv; charset=utf-8', 'vanta-report-orders.csv'), A(OWNER));
  router.get('/api/admin/reports/printable', async (ctx) => {
    const days = Math.min(Math.max(Number(ctx.query.days) || 30, 1), 365);
    const o = overview(ctx.store, lowThreshold(ctx));
    const p = profit(ctx.store, days);
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>VANTA report</title>
<style>body{font-family:Arial,sans-serif;color:#111;margin:32px}h1{font-size:22px}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #bbb;padding:6px;text-align:left;font-size:13px}@media print{button{display:none}}</style>
</head><body><h1>VANTA store report</h1><p>Generated ${esc(new Date().toISOString())}. Profit basis: ${esc(p.basis)}.</p>
<h2>Overview</h2><pre>${esc(JSON.stringify(o, null, 2))}</pre>
<h2>Profit (last ${days} days)</h2><pre>${esc(JSON.stringify(p, null, 2))}</pre>
<p><button onclick="window.print()">Print</button></p></body></html>`;
    return raw(html, 'text/html; charset=utf-8');
  }, A(OWNER));

  router.get('/api/admin/shipping', admin((ctx) => listRates(ctx.store)), A(OWNER));
  router.put('/api/admin/shipping/:code', admin((ctx) => updateRate({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, String(ctx.params.code), ctx.body)), A(OWNER));

  router.get('/api/admin/settings', admin((ctx) => ctx.settings.all()), A(OWNER));
  router.patch('/api/admin/settings', admin((ctx) => updateSettings({ settings: ctx.settings, audit: ctx.audit, actor: ctx.actor }, ctx.body)), A(OWNER));

  router.get('/api/admin/users', admin((ctx) => listAdmins(ctx.store)), A(OWNER));
  router.post('/api/admin/users', admin((ctx) => saveAdminUser({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, null)), A(OWNER));
  router.patch('/api/admin/users/:id', admin((ctx) => saveAdminUser({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, ctx.body, idParam(ctx))), A(OWNER));
  router.post('/api/admin/users/:id/password', admin((ctx) => {
    resetAdminPassword({ store: ctx.store, audit: ctx.audit, actor: ctx.actor }, idParam(ctx), ctx.body.password);
    return { ok: true };
  }), A(OWNER));

  router.get('/api/admin/audit', admin((ctx) => listAudit(ctx.store, Number(ctx.query.limit) || 200)), A(OWNER));
}

function imageBodyLimit() {
  // Base64 grows the photo by about a third. Keep a little headroom for the JSON wrapper.
  return 3 * 1024 * 1024 * 1.4 + 1024;
}

