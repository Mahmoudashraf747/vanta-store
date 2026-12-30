import { fail } from '../http.js';
import * as v from '../validate.js';
import { nowIso } from './time.js';

// Only customers with a Delivered order that contains the product may review it, once per product.
export function verifiedBuyerOrder(store, customerId, productId) {
  return store.get(
    `SELECT o.id FROM orders o JOIN order_items oi ON oi.order_id = o.id
     WHERE o.customer_id = ? AND oi.product_id = ? AND o.status = 'Delivered' ORDER BY o.id DESC LIMIT 1`,
    customerId, productId,
  );
}

export function reviewState(store, customerId, productId) {
  const existing = store.get('SELECT id, status FROM reviews WHERE product_id = ? AND customer_id = ?', productId, customerId);
  const buyer = verifiedBuyerOrder(store, customerId, productId);
  return {
    canReview: Boolean(buyer) && !existing,
    alreadyReviewed: Boolean(existing),
    myReviewStatus: existing ? existing.status : null,
  };
}

export function createReview(ctx, customerId, productSlug, input) {
  const { store, audit } = ctx;
  const product = store.get("SELECT id FROM products WHERE slug = ? AND status = 'active'", productSlug);
  if (!product) fail(404, 'not_found', 'Product not found.');
  const rating = v.int(input.rating, 'rating', { min: 1, max: 5 });
  const title = v.text(input.title, 'title', { max: 120 });
  const body = v.text(input.body, 'review', { max: 2000, min: 0 });
  const customer = store.get('SELECT name FROM customers WHERE id = ?', customerId);
  if (!verifiedBuyerOrder(store, customerId, product.id)) {
    fail(403, 'not_verified_buyer', 'Only customers who received this product can review it.');
  }
  if (store.get('SELECT id FROM reviews WHERE product_id = ? AND customer_id = ?', product.id, customerId)) {
    fail(409, 'already_reviewed', 'You have already reviewed this product.');
  }
  const first = (customer.name || 'Customer').trim().split(/\s+/)[0];
  const id = store.run(
    "INSERT INTO reviews (product_id, customer_id, order_id, rating, title, body, author_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
    product.id, customerId, verifiedBuyerOrder(store, customerId, product.id).id, rating, title, body, first, nowIso(),
  ).lastInsertRowid;
  audit.log({ actorType: 'customer', actorId: customerId, actorLabel: `customer ${customerId}`, action: 'review.create', entity: 'review', entityId: id });
  return { id, status: 'pending' };
}

export function listReviews(store, status = 'pending') {
  const where = status && status !== 'all' ? 'WHERE r.status = ?' : '';
  const args = status && status !== 'all' ? [status] : [];
  return store.all(
    `SELECT r.id, r.rating, r.title, r.body, r.author_name, r.status, r.created_at, p.name AS product, p.slug
     FROM reviews r JOIN products p ON p.id = r.product_id ${where} ORDER BY r.id DESC LIMIT 300`, ...args,
  ).map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, author: r.author_name, status: r.status, createdAt: r.created_at, product: r.product.replace(/ \(sample\)$/, ''), slug: r.slug }));
}

export function moderateReview(ctx, id, status) {
  const { store, audit, actor } = ctx;
  if (!['approved', 'rejected', 'pending'].includes(status)) fail(400, 'validation_failed', 'Choose approved, rejected or pending.', { field: 'status' });
  const r = store.get('SELECT id FROM reviews WHERE id = ?', id);
  if (!r) fail(404, 'not_found', 'Review not found.');
  store.run('UPDATE reviews SET status = ?, moderated_at = ? WHERE id = ?', status, nowIso(), id);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'review.moderate', entity: 'review', entityId: id, details: { status } });
  return true;
}
