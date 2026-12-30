import { register, login, requestReset, resetPassword, updateProfile, changePassword, listAddresses, saveAddress, deleteAddress, wishlistFor, setWishlist, notificationsFor, markNotificationsRead, ordersFor, orderForCustomer, exportData, deleteAccount, customerView } from '../domain/customers.js';
import { ledgerFor, redeem } from '../domain/loyalty.js';
import { createReview } from '../domain/reviews.js';
import { fail, ok } from '../http.js';
import * as v from '../validate.js';

const CUSTOMER = { auth: 'customer' };

export function registerAccount(router) {
  // ---- Auth (public) ----
  router.post('/api/auth/register', async (ctx) => {
    ctx.rate(`register:${ctx.ip}`, 10, 60 * 60 * 1000);
    const row = register({ store: ctx.store, audit: ctx.audit }, ctx.body);
    ctx.endSession('customer');
    ctx.startSession('customer', row.id);
    return ok({ customer: row, csrf: ctx.visitor.csrf }, 201);
  }, { bodyLimit: 16 * 1024 });

  router.post('/api/auth/login', async (ctx) => {
    const email = String(ctx.body.email || '').trim().toLowerCase();
    ctx.rate(`login:ip:${ctx.ip}`, 30, 15 * 60 * 1000);
    ctx.rate(`login:email:${email}`, 10, 15 * 60 * 1000);
    const row = login({ store: ctx.store }, ctx.body);
    ctx.limiter.clear(`login:email:${email}`);
    ctx.endSession('customer');
    ctx.startSession('customer', row.id);
    ctx.audit.log({ actorType: 'customer', actorId: row.id, actorLabel: `customer ${row.id}`, action: 'customer.login', entity: 'customer', entityId: row.id });
    return { customer: customerView(row) };
  }, { bodyLimit: 8 * 1024 });

  router.post('/api/auth/logout', async (ctx) => {
    ctx.endSession('customer');
    return { ok: true };
  });

  router.post('/api/auth/forgot', async (ctx) => {
    const email = String(ctx.body.email || '').trim().toLowerCase();
    ctx.rate(`forgot:ip:${ctx.ip}`, 10, 60 * 60 * 1000);
    ctx.rate(`forgot:email:${email}`, 5, 60 * 60 * 1000);
    return requestReset(ctx, ctx.body);
  }, { bodyLimit: 8 * 1024 });

  router.post('/api/auth/reset', async (ctx) => {
    ctx.rate(`reset:ip:${ctx.ip}`, 20, 60 * 60 * 1000);
    resetPassword(ctx, ctx.body);
    return { ok: true, message: 'Your password was changed. Please sign in again.' };
  }, { bodyLimit: 8 * 1024 });

  // ---- Account (customer only) ----
  router.get('/api/account', async (ctx) => ({ customer: customerView(ctx.customer) }), CUSTOMER);

  router.patch('/api/account', async (ctx) => ({ customer: customerView(updateProfile(ctx, ctx.customer.id, ctx.body)) }), CUSTOMER);

  router.post('/api/account/password', async (ctx) => {
    ctx.rate(`pwchange:${ctx.customer.id}`, 10, 60 * 60 * 1000);
    changePassword(ctx, ctx.customer.id, ctx.body, ctx.customerSession ? ctx.customerSession.id : null);
    return { ok: true };
  }, CUSTOMER);

  router.post('/api/account/delete', async (ctx) => {
    deleteAccount(ctx, ctx.customer.id, ctx.body.password);
    ctx.endSession('customer');
    return { ok: true };
  }, CUSTOMER);

  router.get('/api/account/export', async (ctx) => exportData(ctx.store, ctx.customer.id), CUSTOMER);

  router.get('/api/account/addresses', async (ctx) => listAddresses(ctx.store, ctx.customer.id), CUSTOMER);
  router.post('/api/account/addresses', async (ctx) => saveAddress(ctx, ctx.customer.id, ctx.body), CUSTOMER);
  router.put('/api/account/addresses/:id', async (ctx) => saveAddress(ctx, ctx.customer.id, ctx.body, v.int(ctx.params.id, 'address', { min: 1 })), CUSTOMER);
  router.del('/api/account/addresses/:id', async (ctx) => {
    deleteAddress(ctx.store, ctx.customer.id, v.int(ctx.params.id, 'address', { min: 1 }));
    return { ok: true };
  }, CUSTOMER);

  router.get('/api/account/orders', async (ctx) => ordersFor(ctx.store, ctx.customer.id), CUSTOMER);
  router.get('/api/account/orders/:reference', async (ctx) => orderForCustomer(ctx.store, ctx.customer.id, ctx.params.reference), CUSTOMER);

  router.get('/api/account/wishlist', async (ctx) => wishlistFor(ctx.store, ctx.customer.id), CUSTOMER);
  router.post('/api/account/wishlist', async (ctx) => {
    setWishlist(ctx.store, ctx.customer.id, v.slug(ctx.body.slug, 'product'), true);
    return wishlistFor(ctx.store, ctx.customer.id);
  }, CUSTOMER);
  router.del('/api/account/wishlist/:slug', async (ctx) => {
    setWishlist(ctx.store, ctx.customer.id, v.slug(ctx.params.slug, 'product'), false);
    return wishlistFor(ctx.store, ctx.customer.id);
  }, CUSTOMER);

  router.get('/api/account/notifications', async (ctx) => notificationsFor(ctx.store, ctx.customer.id), CUSTOMER);
  router.post('/api/account/notifications/:id/read', async (ctx) => {
    markNotificationsRead(ctx.store, ctx.customer.id, v.int(ctx.params.id, 'notification', { min: 1 }));
    return notificationsFor(ctx.store, ctx.customer.id);
  }, CUSTOMER);

  router.get('/api/account/rewards', async (ctx) => ledgerFor(ctx.store, ctx.customer.id, ctx.settings.all()), CUSTOMER);
  router.post('/api/account/rewards/redeem', async (ctx) => {
    const settings = ctx.settings.all();
    if (!settings.loyalty_enabled) fail(409, 'loyalty_disabled', 'VANTA REWARDS is not active right now.');
    const r = redeem(ctx, ctx.customer.id, ctx.idemKey, settings);
    return ok({ coupon: r.coupon, replayed: r.replayed }, r.replayed ? 200 : 201);
  }, CUSTOMER);

  // ---- Reviews (verified buyers only; checked in the domain layer) ----
  router.post('/api/products/:slug/reviews', async (ctx) => {
    if (!ctx.settings.get('reviews_enabled', true)) fail(409, 'reviews_disabled', 'Reviews are not open right now.');
    ctx.rate(`review:${ctx.customer.id}`, 10, 60 * 60 * 1000);
    const r = createReview(ctx, ctx.customer.id, ctx.params.slug, ctx.body);
    return ok(r, 201);
  }, { auth: 'customer', bodyLimit: 16 * 1024 });
}
