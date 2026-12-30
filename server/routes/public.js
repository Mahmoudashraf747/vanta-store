import { listPublicProducts, getPublicProduct, publicCategories } from '../domain/catalog.js';
import { quote, placeOrder, publicOrder, trackOrder } from '../domain/orders.js';
import { listRates } from '../domain/admin.js';
import { createSupport } from '../domain/support.js';
import { reviewState } from '../domain/reviews.js';
import { customerView } from '../domain/customers.js';
import { ok } from '../http.js';

export function publicConfig(ctx) {
  const s = ctx.settings.all();
  return {
    storeName: s.store_name || ctx.cfg.storeName,
    tagline: s.tagline || '',
    currency: 'EGP',
    // Only shown when the owner has entered a number. Never invented.
    whatsappNumber: s.whatsapp_number || null,
    supportEmail: s.support_email || null,
    codEnabled: Boolean(s.cod_enabled),
    loyaltyEnabled: Boolean(s.loyalty_enabled),
    reviewsEnabled: Boolean(s.reviews_enabled),
    freeShippingThreshold: Number(s.free_shipping_threshold) || 0,
    shippingNote: s.shipping_note || '',
    lowStockThreshold: Number(s.low_stock_threshold ?? 3),
    // Integrations the build does not have. The storefront shows "configuration required" for these.
    emailConfigured: Boolean(ctx.mailer.configured),
    onlinePaymentsConfigured: false,
    courierConfigured: false,
  };
}

const lowThreshold = (ctx) => Number(ctx.settings.get('low_stock_threshold', 3));

export function registerPublic(router) {
  router.get('/api/session', async (ctx) => {
    if (!ctx.visitor) ctx.startSession('visitor');
    return {
      csrf: ctx.visitor.csrf,
      customer: ctx.customer ? customerView(ctx.customer) : null,
      config: publicConfig(ctx),
    };
  });

  router.get('/api/config', async (ctx) => publicConfig(ctx));

  router.get('/api/content', async (ctx) => ctx.settings.content());

  router.get('/api/categories', async (ctx) => publicCategories(ctx.store));

  router.get('/api/products', async (ctx) => listPublicProducts(ctx.store, ctx.query, lowThreshold(ctx)));

  router.get('/api/products/:slug', async (ctx) => {
    const product = getPublicProduct(ctx.store, ctx.params.slug, lowThreshold(ctx));
    const row = ctx.store.get('SELECT id FROM products WHERE slug = ?', ctx.params.slug);
    const reviewsOn = Boolean(ctx.settings.get('reviews_enabled', true));
    const reviews = reviewsOn
      ? ctx.store.all(
        "SELECT rating, title, body, author_name, created_at FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 50",
        row.id,
      ).map((r) => ({ rating: r.rating, title: r.title, body: r.body, author: r.author_name, createdAt: r.created_at }))
      : [];
    return {
      ...product,
      reviews,
      reviewsEnabled: reviewsOn,
      myReview: ctx.customer && reviewsOn ? reviewState(ctx.store, ctx.customer.id, row.id) : null,
    };
  });

  router.get('/api/governorates', async (ctx) => listRates(ctx.store)
    .filter((r) => r.enabled)
    .map((r) => ({ code: r.code, nameEn: r.nameEn, nameAr: r.nameAr, fee: r.fee, minDays: r.minDays, maxDays: r.maxDays })));

  router.post('/api/cart/quote', async (ctx) => {
    const q = quote(ctx.store, {
      items: ctx.body.items,
      governorate: ctx.body.governorate,
      couponCode: ctx.body.coupon,
      customerId: ctx.customer ? ctx.customer.id : null,
      threshold: Number(ctx.settings.get('free_shipping_threshold', 1500)) || 0,
      lowThreshold: lowThreshold(ctx),
    });
    return {
      lines: q.lines, subtotal: q.subtotal, discount: q.discount, coupon: q.coupon, shipping: q.shipping,
      shippingFree: q.shippingFree, total: q.total, freeShippingThreshold: q.freeShippingThreshold, estimate: q.estimate,
    };
  }, { bodyLimit: 16 * 1024 });

  router.post('/api/checkout', async (ctx) => {
    ctx.rate(`checkout:${ctx.ip}`, 20, 10 * 60 * 1000);
    const settings = ctx.settings.all();
    const { order, replayed } = placeOrder(
      { store: ctx.store, audit: ctx.audit },
      ctx.body,
      {
        idemKey: ctx.idemKey,
        customerId: ctx.customer ? ctx.customer.id : null,
        sessionId: ctx.visitor ? ctx.visitor.id : null,
        settings,
        customerEmail: ctx.customer ? ctx.customer.email : null,
      },
    );
    return ok({ order: publicOrder(ctx.store, order), replayed }, replayed ? 200 : 201);
  }, { bodyLimit: 32 * 1024 });

  router.post('/api/orders/track', async (ctx) => {
    ctx.rate(`track:${ctx.ip}`, 30, 15 * 60 * 1000);
    return trackOrder(ctx.store, ctx.body.reference, ctx.body.phone);
  });

  router.post('/api/support', async (ctx) => {
    ctx.rate(`support:${ctx.ip}`, 5, 60 * 60 * 1000);
    const r = createSupport({ store: ctx.store, audit: ctx.audit }, ctx.body, ctx.customer ? ctx.customer.id : null);
    return ok({ status: r.status, message: 'We received your request. The store team will review it.' }, 201);
  }, { bodyLimit: 16 * 1024 });
}

