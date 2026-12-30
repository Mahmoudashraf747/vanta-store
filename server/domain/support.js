import { fail } from '../http.js';
import * as v from '../validate.js';
import { nowIso } from './time.js';

const TOPICS = ['order', 'delivery', 'returns', 'sizing', 'account', 'other'];

export function createSupport(ctx, input, customerId = null) {
  const { store, audit } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 100 });
  const email = v.email(input.email, 'email', { required: true });
  const phone = v.text(input.phone, 'phone', { max: 20 });
  const orderReference = v.text(input.orderReference, 'order reference', { max: 20 }).toUpperCase();
  const topic = v.oneOf(input.topic || 'other', 'topic', TOPICS, { required: false, def: 'other' });
  const message = v.text(input.message, 'message', { required: true, min: 10, max: 2000 });
  const now = nowIso();
  const id = store.run(
    "INSERT INTO support_requests (customer_id, name, email, phone, order_reference, topic, message, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)",
    customerId, name, email, phone, orderReference, topic, message, now, now,
  ).lastInsertRowid;
  audit.log({ actorType: customerId ? 'customer' : 'guest', actorId: customerId, actorLabel: customerId ? `customer ${customerId}` : 'guest', action: 'support.create', entity: 'support', entityId: id });
  return { id, status: 'open' };
}

export function listSupport(store, status = 'all') {
  const where = status !== 'all' ? 'WHERE status = ?' : '';
  const args = status !== 'all' ? [status] : [];
  return store.all(`SELECT * FROM support_requests ${where} ORDER BY id DESC LIMIT 300`, ...args).map((r) => ({
    id: r.id, name: r.name, email: r.email, phone: r.phone, orderReference: r.order_reference, topic: r.topic,
    message: r.message, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  }));
}

export function updateSupport(ctx, id, status) {
  const { store, audit, actor } = ctx;
  v.oneOf(status, 'status', ['open', 'in_progress', 'closed'], { required: true });
  if (!store.get('SELECT id FROM support_requests WHERE id = ?', id)) fail(404, 'not_found', 'Request not found.');
  store.run('UPDATE support_requests SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), id);
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'support.status', entity: 'support', entityId: id, details: { status } });
  return true;
}

export { TOPICS };
