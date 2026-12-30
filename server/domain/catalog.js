import { nowIso } from './time.js';
import { fail, HttpError } from '../http.js';
import * as v from '../validate.js';

const PAGE_SIZE = 24;

export function stockStatus(stock, lowThreshold) {
  if (stock <= 0) return 'out_of_stock';
  if (stock <= lowThreshold) return 'low_stock';
  return 'in_stock';
}

function imageUrl(file) {
  return `/uploads/${file}`;
}

function ratingFor(store, productId) {
  const r = store.get("SELECT ROUND(AVG(rating), 1) AS avg, COUNT(*) AS count FROM reviews WHERE product_id = ? AND status = 'approved'", productId);
  return { average: r.count ? r.avg : null, count: r.count };
}

// Public product shape. Never includes cost, supplier, or raw stock quantities.
function publicCard(store, p, lowThreshold) {
  const variants = store.all('SELECT color, color_hex, size, stock FROM variants WHERE product_id = ? AND active = 1', p.id);
  const colors = [];
  const sizes = [];
  for (const vr of variants) {
    if (!colors.some((c) => c.name === vr.color)) colors.push({ name: vr.color, hex: vr.color_hex });
    if (!sizes.includes(vr.size)) sizes.push(vr.size);
  }
  const img = store.get('SELECT file, alt FROM product_images WHERE product_id = ? ORDER BY sort, id LIMIT 1', p.id);
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category_slug ? { slug: p.category_slug, name: p.category_name } : null,
    price: p.price,
    compareAt: p.compare_at,
    featured: Boolean(p.featured),
    garment: p.garment,
    createdAt: p.created_at,
    image: img ? { url: imageUrl(img.file), alt: img.alt || p.name } : null,
    colors,
    sizes,
    inStock: variants.some((vr) => vr.stock > 0),
    lowStock: variants.some((vr) => stockStatus(vr.stock, lowThreshold) === 'low_stock'),
    rating: ratingFor(store, p.id),
    sample: Boolean(p.sample),
  };
}

const BASE_SELECT = `SELECT p.*, c.slug AS category_slug, c.name AS category_name
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;

export function listPublicProducts(store, query, lowThreshold) {
  const where = ["p.status = 'active'"];
  const args = [];
  if (query.category) { where.push('c.slug = ?'); args.push(String(query.category)); }
  if (query.q) { where.push('(p.name LIKE ? OR p.description LIKE ?)'); args.push(`%${String(query.q).slice(0, 80)}%`, `%${String(query.q).slice(0, 80)}%`); }
  if (query.minPrice) { where.push('p.price >= ?'); args.push(Number(query.minPrice) || 0); }
  if (query.maxPrice) { where.push('p.price <= ?'); args.push(Number(query.maxPrice) || 0); }
  if (query.size) {
    where.push('EXISTS (SELECT 1 FROM variants vs WHERE vs.product_id = p.id AND vs.active = 1 AND vs.size = ?)');
    args.push(String(query.size));
  }
  if (query.color) {
    where.push('EXISTS (SELECT 1 FROM variants vc WHERE vc.product_id = p.id AND vc.active = 1 AND vc.color = ?)');
    args.push(String(query.color));
  }
  if (query.inStock === '1') {
    where.push('EXISTS (SELECT 1 FROM variants vi WHERE vi.product_id = p.id AND vi.active = 1 AND vi.stock > 0)');
  }
  const sorts = {
    featured: 'p.featured DESC, p.id ASC',
    newest: 'p.created_at DESC, p.id DESC',
    'price-asc': 'p.price ASC, p.id ASC',
    'price-desc': 'p.price DESC, p.id ASC',
  };
  const order = sorts[query.sort] || sorts.featured;
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const total = store.get(`SELECT COUNT(*) AS n FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${where.join(' AND ')}`, ...args).n;
  const rows = store.all(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);
  return {
    items: rows.map((p) => publicCard(store, p, lowThreshold)),
    page,
    pageSize: PAGE_SIZE,
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export function getPublicProduct(store, slug, lowThreshold) {
  const p = store.get(`${BASE_SELECT} WHERE p.slug = ? AND p.status = 'active'`, slug);
  if (!p) fail(404, 'not_found', 'This product is not available.');
  const card = publicCard(store, p, lowThreshold);
  const images = store.all('SELECT file, alt FROM product_images WHERE product_id = ? ORDER BY sort, id', p.id)
    .map((i) => ({ url: imageUrl(i.file), alt: i.alt || p.name }));
  const variants = store.all('SELECT id, size, color, color_hex, stock FROM variants WHERE product_id = ? AND active = 1 ORDER BY id', p.id)
    .map((vr) => ({
      id: vr.id,
      size: vr.size,
      color: vr.color,
      colorHex: vr.color_hex,
      available: vr.stock > 0,
      stockStatus: stockStatus(vr.stock, lowThreshold),
    }));
  const reviews = store.all(
    `SELECT r.rating, r.title, r.body, r.created_at, COALESCE(r.author_name, '') AS author
     FROM reviews r WHERE r.product_id = ? AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 50`, p.id,
  ).map((r) => ({ rating: r.rating, title: r.title, body: r.body, createdAt: r.created_at, author: firstName(r.author) }));
  const related = store.all(
    `${BASE_SELECT} WHERE p.status = 'active' AND p.id != ? AND p.category_id IS ? ORDER BY p.featured DESC, p.id LIMIT 4`,
    p.id, p.category_id,
  ).map((rp) => publicCard(store, rp, lowThreshold));
  return {
    ...card,
    description: p.description,
    images: images.length ? images : (card.image ? [card.image] : []),
    variants,
    reviews,
    related,
  };
}

function firstName(full) {
  const f = String(full || '').trim().split(/\s+/)[0];
  return f ? `${f.slice(0, 1).toUpperCase()}.` : 'Verified buyer';
}

// Admin product view: includes cost, status, and raw stock.
export function adminProduct(store, id) {
  const p = store.get(`${BASE_SELECT} WHERE p.id = ?`, id);
  if (!p) return null;
  const variants = store.all('SELECT * FROM variants WHERE product_id = ? ORDER BY id', id).map((vr) => ({
    id: vr.id, size: vr.size, color: vr.color, colorHex: vr.color_hex, sku: vr.sku, stock: vr.stock, active: Boolean(vr.active),
  }));
  const images = store.all('SELECT id, file, alt, sort FROM product_images WHERE product_id = ? ORDER BY sort, id', id)
    .map((i) => ({ id: i.id, url: imageUrl(i.file), alt: i.alt, sort: i.sort }));
  return {
    id: p.id,
    slug: p.slug,
    name: p.name.replace(/ \(sample\)$/, ''),
    sample: Boolean(p.sample),
    categoryId: p.category_id,
    category: p.category_slug,
    description: p.description,
    price: p.price,
    compareAt: p.compare_at,
    cost: p.cost,
    garment: p.garment,
    status: p.status,
    featured: Boolean(p.featured),
    variants,
    images,
    updatedAt: p.updated_at,
  };
}

export function adminList(store, query) {
  const where = ['1=1'];
  const args = [];
  if (query.status) { where.push('p.status = ?'); args.push(query.status); }
  if (query.q) { where.push('(p.name LIKE ? OR p.slug LIKE ?)'); args.push(`%${query.q}%`, `%${query.q}%`); }
  if (query.category) { where.push('c.slug = ?'); args.push(query.category); }
  const rows = store.all(`${BASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 500`, ...args);
  return rows.map((p) => {
    const stock = store.get('SELECT COALESCE(SUM(stock),0) AS s, COUNT(*) AS n FROM variants WHERE product_id = ? AND active = 1', p.id);
    const img = store.get('SELECT file FROM product_images WHERE product_id = ? ORDER BY sort, id LIMIT 1', p.id);
    return {
      id: p.id, slug: p.slug, name: p.name, category: p.category_slug, price: p.price, cost: p.cost,
      status: p.status, featured: Boolean(p.featured), totalStock: stock.s, variantCount: stock.n,
      image: img ? imageUrl(img.file) : null, sample: Boolean(p.sample),
    };
  });
}

function resolveCategory(store, value) {
  if (value === undefined || value === null || value === '') return null;
  const row = typeof value === 'number'
    ? store.get('SELECT id FROM categories WHERE id = ?', value)
    : store.get('SELECT id FROM categories WHERE slug = ?', String(value));
  if (!row) fail(400, 'validation_failed', 'Choose a valid category.', { field: 'category' });
  return row.id;
}

function validateVariants(list) {
  const seen = new Set();
  return v.array(list, 'variants', { max: 200 }).map((raw, i) => {
    const size = v.text(raw.size, `variants[${i}].size`, { required: true, max: 20 });
    const color = v.text(raw.color, `variants[${i}].color`, { required: true, max: 40 });
    const colorHex = raw.colorHex ? v.text(raw.colorHex, 'colorHex', { max: 9 }) : '#B8B8B8';
    if (!/^#[0-9a-fA-F]{3,8}$/.test(colorHex)) throw new HttpError(400, 'validation_failed', 'Colour code must look like #B8B8B8.', { field: 'colorHex' });
    const key = `${size.toLowerCase()}|${color.toLowerCase()}`;
    if (seen.has(key)) fail(400, 'validation_failed', `The size ${size} in ${color} is listed twice.`, { field: 'variants' });
    seen.add(key);
    return { id: raw.id ? v.int(raw.id, 'variant id', { min: 1 }) : null, size, color, colorHex, active: v.bool(raw.active, true), initialStock: raw.initialStock === undefined ? 0 : v.int(raw.initialStock, 'stock', { min: 0, max: 100000 }) };
  });
}

function skuFor(slug, color, size, n) {
  const clean = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return `${clean(slug).slice(0, 12)}-${clean(color)}-${clean(size)}${n ? `-${n}` : ''}`;
}

export function saveProduct(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 120 });
  const description = v.text(input.description, 'description', { max: 4000 });
  const price = v.int(input.price, 'price', { min: 0, max: 1000000 });
  const compareAt = input.compareAt === null || input.compareAt === '' || input.compareAt === undefined ? null : v.int(input.compareAt, 'compare-at price', { min: 0, max: 1000000 });
  // Staff saves do not send cost. A missing cost on an update keeps the stored value.
  const keepCost = input.cost === undefined && id ? ((store.get('SELECT cost FROM products WHERE id = ?', id) || {}).cost ?? null) : undefined;
  const cost = keepCost !== undefined ? keepCost : input.cost === null || input.cost === '' || input.cost === undefined ? null : v.int(input.cost, 'cost', { min: 0, max: 1000000 });
  const garment = v.oneOf(input.garment || 'tee', 'garment', ['tee', 'hoodie', 'sweat', 'cargo', 'jogger', 'cap', 'tote', 'beanie'], { required: false, def: 'tee' });
  const status = v.oneOf(input.status || 'draft', 'status', ['draft', 'active', 'archived'], { required: false, def: 'draft' });
  const featured = v.bool(input.featured, false) ? 1 : 0;
  const categoryId = resolveCategory(store, input.categoryId ?? input.category);
  const variants = validateVariants(input.variants);
  const now = nowIso();

  return store.tx(() => {
    let productId = id;
    let slug;
    if (id) {
      const cur = store.get('SELECT id, slug FROM products WHERE id = ?', id);
      if (!cur) fail(404, 'not_found', 'Product not found.');
      slug = input.slug ? v.slug(input.slug) : cur.slug;
      const clash = store.get('SELECT id FROM products WHERE slug = ? AND id != ?', slug, id);
      if (clash) fail(409, 'conflict', 'Another product already uses this link name.', { field: 'slug' });
      store.run(
        `UPDATE products SET slug=?, name=?, category_id=?, description=?, price=?, compare_at=?, cost=?, garment=?, status=?, featured=?, updated_at=? WHERE id=?`,
        slug, name, categoryId, description, price, compareAt, cost, garment, status, featured, now, id,
      );
    } else {
      slug = input.slug ? v.slug(input.slug) : v.slugify(name);
      let base = slug;
      let n = 2;
      while (store.get('SELECT id FROM products WHERE slug = ?', slug)) slug = `${base}-${n++}`;
      productId = store.run(
        `INSERT INTO products (slug, name, category_id, description, price, compare_at, cost, garment, status, featured, sample, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?)`,
        slug, name, categoryId, description, price, compareAt, cost, garment, status, featured, now, now,
      ).lastInsertRowid;
    }

    const keep = new Set();
    for (const vr of variants) {
      if (vr.id) {
        const row = store.get('SELECT id FROM variants WHERE id = ? AND product_id = ?', vr.id, productId);
        if (!row) fail(400, 'validation_failed', 'A variant does not belong to this product.', { field: 'variants' });
        store.run('UPDATE variants SET size=?, color=?, color_hex=?, active=? WHERE id=?', vr.size, vr.color, vr.colorHex, vr.active ? 1 : 0, vr.id);
        keep.add(vr.id);
      } else {
        const clash = store.get('SELECT id FROM variants WHERE product_id = ? AND lower(size) = lower(?) AND lower(color) = lower(?)', productId, vr.size, vr.color);
        if (clash) { keep.add(clash.id); store.run('UPDATE variants SET active=?, color_hex=? WHERE id=?', vr.active ? 1 : 0, vr.colorHex, clash.id); continue; }
        let sku = skuFor(slug, vr.color, vr.size, 0);
        let n = 1;
        while (store.get('SELECT id FROM variants WHERE sku = ?', sku)) sku = skuFor(slug, vr.color, vr.size, n++);
        const vid = store.run(
          'INSERT INTO variants (product_id, size, color, color_hex, sku, stock, active) VALUES (?,?,?,?,?,?,?)',
          productId, vr.size, vr.color, vr.colorHex, sku, vr.initialStock, vr.active ? 1 : 0,
        ).lastInsertRowid;
        keep.add(vid);
        if (vr.initialStock > 0) {
          store.run('INSERT INTO inventory_movements (variant_id, delta, reason, actor, note, created_at) VALUES (?,?,?,?,?,?)', vid, vr.initialStock, 'initial', actor.label, 'Initial stock when variant was created', now);
        }
      }
    }
    // Variants not in the submitted list are hidden, never deleted, so order history stays intact.
    for (const row of store.all('SELECT id FROM variants WHERE product_id = ?', productId)) {
      if (!keep.has(row.id)) store.run('UPDATE variants SET active = 0 WHERE id = ?', row.id);
    }
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: id ? 'product.update' : 'product.create', entity: 'product', entityId: productId, details: { name, status, price } });
    return productId;
  });
}

export function addProductImage(ctx, productId, file, alt) {
  const { store, audit, actor } = ctx;
  if (!store.get('SELECT id FROM products WHERE id = ?', productId)) fail(404, 'not_found', 'Product not found.');
  const count = store.get('SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?', productId).n;
  if (count >= 8) fail(400, 'validation_failed', 'A product can have up to 8 photos.', { field: 'images' });
  const sort = store.get('SELECT COALESCE(MAX(sort),0)+1 AS s FROM product_images WHERE product_id = ?', productId).s;
  const id = store.run('INSERT INTO product_images (product_id, file, alt, sort) VALUES (?,?,?,?)', productId, file, alt || '', sort).lastInsertRowid;
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'product.image_add', entity: 'product', entityId: productId, details: { imageId: id } });
  return id;
}

export function deleteProductImage(ctx, imageId) {
  const row = ctx.store.get('SELECT id, product_id, file FROM product_images WHERE id = ?', imageId);
  if (!row) fail(404, 'not_found', 'Photo not found.');
  ctx.store.run('DELETE FROM product_images WHERE id = ?', imageId);
  ctx.audit.log({ actorType: ctx.actor.type, actorId: ctx.actor.id, actorLabel: ctx.actor.label, action: 'product.image_delete', entity: 'product', entityId: row.product_id, details: { imageId } });
  return row.file;
}

export function bulkProducts(ctx, ids, action) {
  const { store, audit, actor } = ctx;
  const map = { activate: "status = 'active'", archive: "status = 'archived'", draft: "status = 'draft'", feature: 'featured = 1', unfeature: 'featured = 0' };
  if (!map[action]) fail(400, 'validation_failed', 'Choose a valid bulk action.', { field: 'action' });
  if (!ids.length || ids.length > 200) fail(400, 'validation_failed', 'Select between 1 and 200 products.', { field: 'ids' });
  const now = nowIso();
  let changed = 0;
  store.tx(() => {
    for (const id of ids) {
      const r = store.run(`UPDATE products SET ${map[action]}, updated_at = ? WHERE id = ?`, now, id);
      changed += r.changes;
    }
  });
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: `product.bulk_${action}`, entity: 'product', entityId: ids.join(','), details: { count: changed } });
  return changed;
}

export function listCategories(store) {
  return store.all(`SELECT c.id, c.slug, c.name, c.sort, c.active,
    (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS productCount
    FROM categories c ORDER BY c.sort, c.id`).map((c) => ({ ...c, active: Boolean(c.active) }));
}

export function publicCategories(store) {
  return store.all('SELECT id, slug, name, sort FROM categories WHERE active = 1 ORDER BY sort, id');
}

export function saveCategory(ctx, input, id = null) {
  const { store, audit, actor } = ctx;
  const name = v.text(input.name, 'name', { required: true, min: 2, max: 80 });
  const sort = v.int(input.sort ?? 0, 'sort', { min: 0, max: 10000, required: false });
  const active = v.bool(input.active, true) ? 1 : 0;
  let slug = input.slug ? v.slug(input.slug) : v.slugify(name);
  if (id) {
    const clash = store.get('SELECT id FROM categories WHERE slug = ? AND id != ?', slug, id);
    if (clash) fail(409, 'conflict', 'Another category uses this link name.', { field: 'slug' });
    store.run('UPDATE categories SET slug=?, name=?, sort=?, active=? WHERE id=?', slug, name, sort, active, id);
    audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'category.update', entity: 'category', entityId: id });
    return id;
  }
  let base = slug; let n = 2;
  while (store.get('SELECT id FROM categories WHERE slug = ?', slug)) slug = `${base}-${n++}`;
  const newId = store.run('INSERT INTO categories (slug, name, sort, active) VALUES (?,?,?,?)', slug, name, sort, active).lastInsertRowid;
  audit.log({ actorType: actor.type, actorId: actor.id, actorLabel: actor.label, action: 'category.create', entity: 'category', entityId: newId });
  return newId;
}

export function deleteCategory(ctx, id) {
  const n = ctx.store.get('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', id).n;
  if (n > 0) fail(409, 'conflict', 'This category still has products. Move them first, or hide the category instead.');
  ctx.store.run('DELETE FROM categories WHERE id = ?', id);
  ctx.audit.log({ actorType: ctx.actor.type, actorId: ctx.actor.id, actorLabel: ctx.actor.label, action: 'category.delete', entity: 'category', entityId: id });
}
