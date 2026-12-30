import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, Client, ADMIN_EMAIL, ADMIN_PASSWORD } from './helpers.js';

let s;
let guest;
let owner;
let staff;
let product;
let customer;
let otherCustomer;
let reference;
let orderId;

const PHONE = '01012345678';
const checkoutBody = (variantId, qty = 1) => ({
  fullName: 'Journey Buyer', phone: PHONE, governorate: 'cairo', city: 'Nasr City', street: 'Street 9',
  items: [{ variantId, qty }],
});
const COST_RE = /"(cost|unitCost|grossProfit|valueAtCost|unit_cost|supplier\w*|adminNotes|admin_notes)"/;

before(async () => {
  s = await startTestServer();
  guest = new Client(s.base);
  await guest.init();
  const list = await guest.req('GET', '/api/products');
  product = (await guest.req('GET', `/api/products/${list.data.items[0].slug}`)).data;

  owner = new Client(s.base);
  await owner.init();
  const login = await owner.req('POST', '/api/admin/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  assert.equal(login.status, 200);
  owner.csrf = (await owner.req('GET', '/api/session')).data.csrf;
  s.store.run('UPDATE variants SET stock = 20');

  const st = await owner.req('POST', '/api/admin/users', { email: 'staff2@example.com', name: 'Staff Two', password: 'StaffPass456', role: 'staff' });
  assert.equal(st.status, 200, JSON.stringify(st.data));
  staff = new Client(s.base);
  await staff.init();
  assert.equal((await staff.req('POST', '/api/admin/login', { email: 'staff2@example.com', password: 'StaffPass456' })).status, 200);
  staff.csrf = (await staff.req('GET', '/api/session')).data.csrf;
});

after(async () => { if (s) await s.close(); });

test('customer journey: register, checkout while signed in, see the order, tracking works', async () => {
  customer = new Client(s.base);
  await customer.init();
  const reg = await customer.req('POST', '/api/auth/register', { name: 'Journey Buyer', email: 'journey@example.com', password: 'JourneyPass123' });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  customer.csrf = reg.data.csrf;

  const variant = product.variants[0];
  const before = s.store.get('SELECT stock FROM variants WHERE id = ?', variant.id).stock;
  const r = await customer.req('POST', '/api/checkout', checkoutBody(variant.id, 1), { 'idempotency-key': 'journey-key-01' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  reference = r.data.order.reference;
  assert.match(reference, /^VNT-[A-Z0-9-]+$/);
  assert.equal(s.store.get('SELECT stock FROM variants WHERE id = ?', variant.id).stock, before - 1);
  orderId = s.store.get('SELECT id FROM orders WHERE reference = ?', reference).id;

  const list = await customer.req('GET', '/api/account/orders');
  const orders = Array.isArray(list.data) ? list.data : list.data.orders;
  assert.ok(orders.some((o) => o.reference === reference), 'order is listed on the account');

  const detail = await customer.req('GET', `/api/account/orders/${reference}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.status, 'Pending');
  assert.ok(detail.data.items.length >= 1);
  assert.ok(!COST_RE.test(JSON.stringify(detail.data)), 'customer order view has no cost or admin fields');

  const track = await guest.req('POST', '/api/orders/track', { reference, phone: PHONE });
  assert.equal(track.status, 200, JSON.stringify(track.data));
  assert.equal(track.data.status, 'Pending');
  assert.ok(!COST_RE.test(JSON.stringify(track.data)), 'tracking response has no cost or admin fields');
});

test('admin status change shows up on the customer order and is saved', async () => {
  const r = await owner.req('POST', `/api/admin/orders/${orderId}/status`, { status: 'Confirmed', note: 'QA' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const back = await customer.req('GET', `/api/account/orders/${reference}`);
  assert.equal(back.data.status, 'Confirmed');
  assert.equal(s.store.get('SELECT status FROM orders WHERE id = ?', orderId).status, 'Confirmed');
});

test('a second customer cannot read the first customer order, and admin routes reject customers and guests', async () => {
  otherCustomer = new Client(s.base);
  await otherCustomer.init();
  const reg = await otherCustomer.req('POST', '/api/auth/register', { name: 'Other Person', email: 'other@example.com', password: 'OtherPass123' });
  assert.equal(reg.status, 201);
  otherCustomer.csrf = reg.data.csrf;
  assert.equal((await otherCustomer.req('GET', `/api/account/orders/${reference}`)).status, 404);

  for (const client of [customer, guest]) {
    for (const url of ['/api/admin/overview', '/api/admin/orders', '/api/admin/analytics?grain=day', '/api/admin/settings']) {
      const r = await client.req('GET', url);
      assert.ok(r.status === 401 || r.status === 403, `${url} returned ${r.status}`);
    }
  }
  assert.equal((await staff.req('GET', '/api/admin/profit?days=30')).status, 403, 'staff cannot see owner-only profit');
});

test('analytics answers for each grain with real periods and category totals', async () => {
  for (const grain of ['day', 'week', 'month', 'year']) {
    const r = await owner.req('GET', `/api/admin/analytics?grain=${grain}&days=365`);
    assert.equal(r.status, 200, `grain ${grain}: ${JSON.stringify(r.data)}`);
    assert.ok(Array.isArray(r.data.periods), `grain ${grain} has periods`);
    assert.ok(Array.isArray(r.data.categories), 'categories present');
  }
  const day = await owner.req('GET', '/api/admin/analytics?grain=day&days=365');
  assert.ok(day.data.periods.some((p) => JSON.stringify(p).includes('1')), 'the new order shows in a period');
});

test('staff product save without cost keeps the stored cost', async () => {
  const detail = await owner.req('GET', `/api/admin/products/${product.id}`);
  assert.equal(detail.status, 200, JSON.stringify(detail.data));
  const body = { ...detail.data.product ?? detail.data, cost: 1234 };
  delete body.id;
  const set = await owner.req('PUT', `/api/admin/products/${product.id}`, { ...body, cost: 1234, description: 'Owner set the cost' });
  assert.equal(set.status, 200, JSON.stringify(set.data));
  assert.equal(s.store.get('SELECT cost FROM products WHERE id = ?', product.id).cost, 1234);

  const staffSave = await staff.req('PUT', `/api/admin/products/${product.id}`, { name: body.name, description: 'Staff edit', price: body.price, status: body.status, categoryId: body.categoryId, variants: body.variants, garment: body.garment, featured: body.featured });
  assert.equal(staffSave.status, 200, JSON.stringify(staffSave.data));
  assert.equal(s.store.get('SELECT cost FROM products WHERE id = ?', product.id).cost, 1234, 'cost survived a staff save');
});

test('sitemap lists active products and robots.txt keeps the admin out of search', async () => {
  const robots = await guest.req('GET', '/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(String(robots.data), /Disallow: \/admin/);
  const map = await guest.req('GET', '/sitemap.xml');
  assert.equal(map.status, 200);
  assert.match(String(map.data), new RegExp(`/#/product/${product.slug}`));
  assert.ok(!/admin/i.test(String(map.data)), 'sitemap does not mention the admin');
});
