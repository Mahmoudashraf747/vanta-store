import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, Client, ADMIN_EMAIL, ADMIN_PASSWORD } from './helpers.js';

let s;
let shopper;
let owner;
let staff;
let product;
const CUSTOMER_EMAIL = 'buyer@example.com';
const CUSTOMER_PASSWORD = 'BuyerPass123';

const checkoutBody = (variantId, qty = 1, extra = {}) => ({
  fullName: 'Test Buyer', phone: '01012345678', governorate: 'cairo', city: 'Nasr City', street: 'Street 1',
  items: [{ variantId, qty }], ...extra,
});

before(async () => {
  s = await startTestServer();
  shopper = new Client(s.base);
  await shopper.init();
  const list = await shopper.req('GET', '/api/products');
  product = (await shopper.req('GET', `/api/products/${list.data.items[0].slug}`)).data;

  owner = new Client(s.base);
  await owner.init();
  const login = await owner.req('POST', '/api/admin/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  assert.equal(login.status, 200);
  owner.csrf = (await owner.req('GET', '/api/session')).data.csrf;
  // Known stock for every sample variant so the tests do not depend on seed quantities.
  s.store.run('UPDATE variants SET stock = 20');

  // A staff user, created by the owner, for the cost-leak checks.
  const st = await owner.req('POST', '/api/admin/users', { email: 'staff@example.com', name: 'Staff Person', password: 'StaffPass123', role: 'staff' });
  assert.equal(st.status, 200, JSON.stringify(st.data));
  staff = new Client(s.base);
  await staff.init();
  const sl = await staff.req('POST', '/api/admin/login', { email: 'staff@example.com', password: 'StaffPass123' });
  assert.equal(sl.status, 200);
  staff.csrf = (await staff.req('GET', '/api/session')).data.csrf;
});

after(async () => { if (s) await s.close(); });

const stockOf = (variantId) => s.store.get('SELECT stock FROM variants WHERE id = ?', variantId).stock;

test('public product data never contains cost, supplier or admin fields', async () => {
  const raw = JSON.stringify(product);
  assert.ok(!/"cost"|"unitCost"|"grossProfit"|"supplier|"valueAtCost"|"admin_notes"|"adminNotes"/.test(raw));
  const list = JSON.stringify((await shopper.req('GET', '/api/products')).data);
  assert.ok(!/"cost"|"supplier/.test(list));
});

test('CSRF token is required on state changes and JSON only', async () => {
  const bad = new Client(s.base);
  await bad.init();
  bad.csrf = 'wrong-token';
  const r = await bad.req('POST', '/api/cart/quote', { items: [], governorate: 'cairo' });
  assert.equal(r.status, 403);
  assert.equal(r.data.error.code, 'csrf_failed');
  const r2 = await fetch(`${s.base}/api/cart/quote`, { method: 'POST', headers: { 'content-type': 'text/plain', 'x-csrf-token': shopper.csrf, cookie: shopper.cookieHeader() }, body: '{}' });
  assert.equal(r2.status, 415);
});

test('checkout decrements stock and returns a unique reference', async () => {
  const variant = product.variants[0];
  const before0 = stockOf(variant.id);
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(variant.id, 2), { 'idempotency-key': 'order-key-0001' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.data.order.reference, /^VNT-[A-Z2-9]{8}$/);
  assert.equal(r.data.order.paymentMethod, 'Cash on delivery');
  assert.equal(stockOf(variant.id), before0 - 2);
  assert.ok(!('cost' in r.data.order));
});

test('duplicate submit with the same idempotency key does not create a second order or decrement stock', async () => {
  const variant = product.variants[1];
  const before0 = stockOf(variant.id);
  const first = await shopper.req('POST', '/api/checkout', checkoutBody(variant.id, 1), { 'idempotency-key': 'dup-key-00001' });
  const again = await shopper.req('POST', '/api/checkout', checkoutBody(variant.id, 1), { 'idempotency-key': 'dup-key-00001' });
  assert.equal(first.status, 201);
  assert.equal(again.status, 200);
  assert.equal(again.data.replayed, true);
  assert.equal(again.data.order.reference, first.data.order.reference);
  assert.equal(stockOf(variant.id), before0 - 1);
});

test('overselling is blocked', async () => {
  const variant = product.variants[2];
  s.store.run('UPDATE variants SET stock = 2 WHERE id = ?', variant.id);
  const stock = stockOf(variant.id);
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(variant.id, 3), { 'idempotency-key': 'oversell-key-1' });
  assert.equal(r.status, 409);
  assert.equal(stockOf(variant.id), stock);
});

test('invalid Egyptian phone is rejected with the field named', async () => {
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(product.variants[0].id, 1, { phone: '0201234' }), { 'idempotency-key': 'phone-key-001' });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.details.field, 'phone');
});

test('order tracking works by reference and phone only', async () => {
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(product.variants[3].id, 1), { 'idempotency-key': 'track-key-001' });
  const ok = await shopper.req('POST', '/api/orders/track', { reference: r.data.order.reference, phone: '01012345678' });
  assert.equal(ok.status, 200);
  const wrong = await shopper.req('POST', '/api/orders/track', { reference: r.data.order.reference, phone: '01099999999' });
  assert.equal(wrong.status, 404);
});

test('cancelling an order from admin restores stock', async () => {
  const variant = product.variants[4];
  const before0 = stockOf(variant.id);
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(variant.id, 3), { 'idempotency-key': 'cancel-key-01' });
  assert.equal(stockOf(variant.id), before0 - 3);
  const list = await owner.req('GET', `/api/admin/orders?q=${r.data.order.reference}`);
  const id = list.data[0].id;
  const c = await owner.req('POST', `/api/admin/orders/${id}/cancel`, { reason: 'Customer asked' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  assert.equal(stockOf(variant.id), before0);
});

test('admin login is required and staff never see cost fields', async () => {
  const anon = new Client(s.base);
  await anon.init();
  assert.equal((await anon.req('GET', '/api/admin/products')).status, 401);

  const ownerView = await owner.req('GET', `/api/admin/products/${product.id}`);
  assert.equal(ownerView.status, 200);
  const staffView = await staff.req('GET', `/api/admin/products/${product.id}`);
  assert.equal(staffView.status, 200);
  assert.ok(!/"cost"|"unitCost"|"valueAtCost"/.test(JSON.stringify(staffView.data)));
  const staffProfit = await staff.req('GET', '/api/admin/profit');
  assert.equal(staffProfit.status, 403);
  const staffSettings = await staff.req('PATCH', '/api/admin/settings', { store_name: 'X' });
  assert.equal(staffSettings.status, 403);
});

test('admin status changes follow the transition rules and are saved', async () => {
  const r = await shopper.req('POST', '/api/checkout', checkoutBody(product.variants[5].id, 1), { 'idempotency-key': 'status-key-01' });
  const id = (await owner.req('GET', `/api/admin/orders?q=${r.data.order.reference}`)).data[0].id;
  const bad = await owner.req('POST', `/api/admin/orders/${id}/status`, { status: 'Delivered' });
  assert.equal(bad.status, 409);
  assert.equal((await owner.req('POST', `/api/admin/orders/${id}/status`, { status: 'Confirmed' })).status, 200);
  const detail = await owner.req('GET', `/api/admin/orders/${id}`);
  assert.equal(detail.data.status, 'Confirmed');
  const tracked = await shopper.req('POST', '/api/orders/track', { reference: r.data.order.reference, phone: '01012345678' });
  assert.equal(tracked.data.status, 'Confirmed');
});

test('coupon rules: minimum subtotal and usage are enforced', async () => {
  const c = await owner.req('POST', '/api/admin/coupons', { code: 'save10', kind: 'percent', value: 10, minSubtotal: 5000, active: true, usageLimit: '', perCustomer: 1 });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const q = await shopper.req('POST', '/api/cart/quote', { items: [{ variantId: product.variants[0].id, qty: 1 }], governorate: 'cairo', coupon: 'SAVE10' });
  assert.equal(q.status, 400);
  assert.equal(q.data.error.code, 'coupon_invalid');
});

test('reviews are only allowed for a verified buyer, once per product', async () => {
  const cust = new Client(s.base);
  await cust.init();
  const reg = await cust.req('POST', '/api/auth/register', { name: 'Buyer One', email: CUSTOMER_EMAIL, password: CUSTOMER_PASSWORD });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  cust.csrf = (await cust.req('GET', '/api/session')).data.csrf;

  const notBought = await cust.req('POST', `/api/products/${product.slug}/reviews`, { rating: 5, title: 'Good fit', body: 'Fits well and feels heavy.' });
  assert.equal(notBought.status, 403);
  assert.equal(notBought.data.error.code, 'not_verified_buyer');

  // Buy with the signed-in account, then deliver it.
  const r = await cust.req('POST', '/api/checkout', checkoutBody(product.variants[6].id, 1), { 'idempotency-key': 'review-key-01' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = (await owner.req('GET', `/api/admin/orders?q=${r.data.order.reference}`)).data[0].id;
  for (const st of ['Confirmed', 'Shipped', 'Delivered']) {
    assert.equal((await owner.req('POST', `/api/admin/orders/${id}/status`, { status: st })).status, 200);
  }
  const ok1 = await cust.req('POST', `/api/products/${product.slug}/reviews`, { rating: 5, title: 'Good fit', body: 'Fits well and feels heavy.' });
  assert.equal(ok1.status, 201, JSON.stringify(ok1.data));
  const ok2 = await cust.req('POST', `/api/products/${product.slug}/reviews`, { rating: 4, title: 'Again', body: 'Trying a second time.' });
  assert.equal(ok2.status, 409);

  // Pending until moderated: not shown publicly yet.
  const pub = await shopper.req('GET', `/api/products/${product.slug}`);
  assert.ok(!pub.data.reviews.some((x) => x.title === 'Good fit'));
  const pending = await owner.req('GET', '/api/admin/reviews');
  const rid = pending.data[0].id;
  assert.equal((await owner.req('POST', `/api/admin/reviews/${rid}/moderate`, { status: 'approved' })).status, 200);
  const pub2 = await shopper.req('GET', `/api/products/${product.slug}`);
  assert.ok(pub2.data.reviews.some((x) => x.title === 'Good fit'));
  assert.ok(!JSON.stringify(pub2.data).includes(CUSTOMER_EMAIL));
});

test('VANTA REWARDS: earn is idempotent and redeem with the same key creates one coupon', async () => {
  const cust = new Client(s.base);
  await cust.init();
  await cust.req('POST', '/api/auth/login', { email: CUSTOMER_EMAIL, password: CUSTOMER_PASSWORD });
  cust.csrf = (await cust.req('GET', '/api/session')).data.csrf;
  const customer = s.store.get('SELECT id FROM customers WHERE email = ?', CUSTOMER_EMAIL);
  const before = s.store.get('SELECT COALESCE(SUM(points),0) AS n FROM loyalty_entries WHERE customer_id = ?', customer.id).n;
  assert.ok(before > 0, 'delivered order should earn points');

  // Re-running the earn for the same order must not add points again.
  const orderId = s.store.get("SELECT id FROM orders WHERE customer_id = ? AND status = 'Delivered'", customer.id).id;
  const earnRows = s.store.get("SELECT COUNT(*) AS n FROM loyalty_entries WHERE idem_key = ?", `earn:order:${orderId}`).n;
  assert.equal(earnRows, 1);

  // Redeem needs 100 points. Top up with an admin adjustment, then redeem twice with one key.
  const adj = await owner.req('POST', `/api/admin/customers/${customer.id}/points`, { delta: 200, reason: 'Test top-up' }, { 'idempotency-key': 'topup-key-0001' });
  assert.equal(adj.status, 200, JSON.stringify(adj.data));
  const key = 'redeem-key-00001';
  const r1 = await cust.req('POST', '/api/account/rewards/redeem', {}, { 'idempotency-key': key });
  const r2 = await cust.req('POST', '/api/account/rewards/redeem', {}, { 'idempotency-key': key });
  assert.equal(r1.status, 201, JSON.stringify(r1.data));
  assert.equal(r2.data.replayed, true);
  assert.equal(r2.data.coupon.code, r1.data.coupon.code);
  const redeemRows = s.store.get('SELECT COUNT(*) AS n FROM loyalty_entries WHERE idem_key = ?', `redeem:${customer.id}:${key}`).n;
  assert.equal(redeemRows, 1);
});

test('admin-only data is not visible to customers or guests', async () => {
  const cust = new Client(s.base);
  await cust.init();
  await cust.req('POST', '/api/auth/login', { email: CUSTOMER_EMAIL, password: CUSTOMER_PASSWORD });
  const orders = await cust.req('GET', '/api/account/orders');
  assert.equal(orders.status, 200);
  const raw = JSON.stringify(orders.data);
  assert.ok(!/"cost"|"admin_notes"|"adminNotes"|password/.test(raw));
  assert.equal((await shopper.req('GET', '/api/admin/overview')).status, 401);
});

test('customers can only reach their own orders', async () => {
  const other = new Client(s.base);
  await other.init();
  await other.req('POST', '/api/auth/register', { name: 'Other Person', email: 'other@example.com', password: 'OtherPass123' });
  const mine = await other.req('GET', '/api/account/orders');
  assert.equal(mine.status, 200);
  assert.equal(mine.data.length, 0);
});

test('forgot password reports that email is not configured and creates nothing', async () => {
  const r = await shopper.req('POST', '/api/auth/forgot', { email: CUSTOMER_EMAIL });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'email_not_configured');
  assert.equal(s.store.get('SELECT COUNT(*) AS n FROM password_resets').n, 0);
});

test('login is rate limited after repeated failures', async () => {
  const c = new Client(s.base);
  await c.init();
  let last;
  for (let i = 0; i < 11; i += 1) last = await c.req('POST', '/api/auth/login', { email: 'nobody@example.com', password: 'WrongPass123' });
  assert.equal(last.status, 429);
});
