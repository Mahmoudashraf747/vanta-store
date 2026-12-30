// Seed data. Everything here is either a structural default or clearly labelled SAMPLE.
// No fake customers, orders, reviews, costs, suppliers, coupons or statistics are created.
import { nowIso } from './domain/time.js';

export const DEFAULT_SETTINGS = {
  store_name: 'VANTA',
  tagline: 'WEAR YOUR IDENTITY.',
  currency: 'EGP',
  free_shipping_threshold: 1500,
  cod_enabled: true,
  whatsapp_number: '',
  support_email: '',
  store_address: '',
  loyalty_enabled: true,
  points_earn_per_egp: 10,
  points_expiry_days: 365,
  points_per_redeem: 100,
  redeem_value_egp: 10,
  reviews_enabled: true,
  low_stock_threshold: 3,
  branding_flags: {
    logo_final: false,
    brand_name_checked: false,
    domain_connected: false,
    social_handles_set: false,
    legal_pages_reviewed: false,
  },
  shipping_note: 'Sample shipping rates. Confirm your real courier rates before launch.',
};

export const DEFAULT_CONTENT = {
  announcement: { text: 'SAMPLE CONTENT. Replace with your own announcement.' },
  hero: { eyebrow: 'VANTA private label', title: 'WEAR YOUR IDENTITY.', lede: 'Private-label streetwear, made for men in Egypt.' },
  about: { title: 'VANTA', body: 'Write your brand story here from the admin panel.' },
  footer: { note: '' },
  policies: { returns: '', shipping: '' },
  faq: [
    { q: 'How do I pay?', a: 'Cash on delivery is available. Online payment is not set up yet.' },
    { q: 'How long does delivery take?', a: 'Delivery time depends on your governorate. The estimate is shown at checkout.' },
    { q: 'Can I return an item?', a: 'Return terms are not published yet. Add your policy in Website Content.' },
  ],
};

// Sample shipping rates. Fees and days are placeholders the owner must confirm.
export const GOVERNORATES = [
  ['cairo', 'Cairo', 'القاهرة', 60, 1, 2],
  ['giza', 'Giza', 'الجيزة', 60, 1, 2],
  ['alexandria', 'Alexandria', 'الإسكندرية', 75, 2, 3],
  ['dakahlia', 'Dakahlia', 'الدقهلية', 75, 2, 4],
  ['red-sea', 'Red Sea', 'البحر الأحمر', 130, 3, 6],
  ['beheira', 'Beheira', 'البحيرة', 80, 2, 4],
  ['fayoum', 'Fayoum', 'الفيوم', 90, 2, 4],
  ['gharbia', 'Gharbia', 'الغربية', 75, 2, 4],
  ['ismailia', 'Ismailia', 'الإسماعيلية', 85, 2, 4],
  ['menofia', 'Menofia', 'المنوفية', 75, 2, 4],
  ['minya', 'Minya', 'المنيا', 110, 3, 5],
  ['qalyubia', 'Qalyubia', 'القليوبية', 65, 1, 3],
  ['new-valley', 'New Valley', 'الوادي الجديد', 150, 4, 7],
  ['suez', 'Suez', 'السويس', 85, 2, 4],
  ['aswan', 'Aswan', 'أسوان', 130, 3, 6],
  ['assiut', 'Assiut', 'أسيوط', 110, 3, 5],
  ['beni-suef', 'Beni Suef', 'بني سويف', 95, 2, 5],
  ['port-said', 'Port Said', 'بورسعيد', 85, 2, 4],
  ['damietta', 'Damietta', 'دمياط', 80, 2, 4],
  ['sharqia', 'Sharqia', 'الشرقية', 80, 2, 4],
  ['south-sinai', 'South Sinai', 'جنوب سيناء', 140, 3, 6],
  ['kafr-el-sheikh', 'Kafr El Sheikh', 'كفر الشيخ', 80, 2, 4],
  ['matrouh', 'Matrouh', 'مطروح', 120, 3, 6],
  ['luxor', 'Luxor', 'الأقصر', 120, 3, 5],
  ['qena', 'Qena', 'قنا', 120, 3, 5],
  ['north-sinai', 'North Sinai', 'شمال سيناء', 140, 4, 7],
  ['sohag', 'Sohag', 'سوهاج', 115, 3, 5],
];

const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const COLOR_HEX = { Black: '#090909', Charcoal: '#2b2b2b', Stone: '#5e5c57', Bone: '#d9d5cc', White: '#F5F5F5', Grey: '#7a7a7a', Silver: '#B8B8B8' };

const CATEGORIES = [
  ['oversized-tees', 'Oversized T-Shirts'],
  ['basic-tees', 'Basic T-Shirts'],
  ['hoodies', 'Hoodies'],
  ['sweatshirts', 'Sweatshirts'],
  ['cargo', 'Cargo Pants'],
  ['joggers', 'Joggers'],
  ['accessories', 'Accessories'],
];

// Sample products. Stock is per size and applied to every colour. Cost is intentionally left empty.
const SAMPLE_PRODUCTS = [
  ['void-oversized-tee', 'Void Oversized Tee', 'oversized-tees', 680, ['Black', 'Charcoal', 'Bone'], [6, 9, 4, 2, 0], 'tee', 'A dropped-shoulder oversized tee in heavyweight cotton jersey, with a boxy body and a clean, unbranded chest.'],
  ['monolith-oversized-tee', 'Monolith Oversized Tee', 'oversized-tees', 720, ['Black', 'Silver'], [3, 5, 7, 6, 2], 'tee', 'An oversized fit with a longer hem and a subtle chest panel. Made to layer under an open shirt or a jacket.'],
  ['core-basic-tee', 'Core Basic Tee', 'basic-tees', 320, ['Black', 'White', 'Grey'], [12, 15, 15, 10, 6], 'tee', 'An everyday regular-fit tee in soft combed cotton, built to keep its shape after many washes.'],
  ['essential-basic-tee', 'Essential Basic Tee', 'basic-tees', 290, ['Black', 'Charcoal'], [8, 10, 10, 8, 4], 'tee', 'A lighter basic tee with a crew neck and a tailored sleeve. The one to wear under everything.'],
  ['concrete-hoodie', 'Concrete Hoodie', 'hoodies', 1250, ['Black', 'Charcoal', 'Stone'], [2, 4, 5, 3, 0], 'hoodie', 'A heavy brushed-fleece hoodie with a dropped shoulder, a double-layer hood and a kangaroo pocket.'],
  ['signal-heavy-hoodie', 'Signal Heavy Hoodie', 'hoodies', 1390, ['Black', 'Bone'], [0, 4, 6, 4, 2], 'hoodie', 'A structured heavyweight hoodie with a relaxed body and reinforced seams at the shoulders.'],
  ['night-crew-sweatshirt', 'Night Crew Sweatshirt', 'sweatshirts', 950, ['Black', 'Charcoal', 'Silver'], [5, 6, 6, 4, 2], 'sweat', 'A crewneck sweatshirt in a fleece-back cotton blend, with ribbed cuffs and hem.'],
  ['grid-crewneck', 'Grid Crewneck', 'sweatshirts', 1050, ['Black', 'Bone'], [3, 3, 5, 5, 1], 'sweat', 'A boxy crewneck with a tonal grid texture knitted into the front panel.'],
  ['cargo-drift-pants', 'Cargo Drift Pants', 'cargo', 1190, ['Black', 'Stone'], [4, 6, 8, 5, 3], 'cargo', 'Relaxed cargo pants with six pockets, a drawcord waist and a tapered leg that sits above the shoe.'],
  ['utility-cargo-pant', 'Utility Cargo Pant', 'cargo', 1290, ['Black', 'Charcoal'], [0, 2, 4, 4, 0], 'cargo', 'A wide utility cargo with a reinforced knee panel and hook-and-loop pocket closures.'],
  ['tech-jogger', 'Tech Jogger', 'joggers', 850, ['Black', 'Charcoal', 'Silver'], [6, 8, 8, 6, 4], 'jogger', 'A lightweight stretch jogger with a tapered cuff, a zip pocket and an internal drawcord.'],
  ['relaxed-fleece-jogger', 'Relaxed Fleece Jogger', 'joggers', 920, ['Black', 'Bone'], [4, 5, 5, 3, 0], 'jogger', 'A soft fleece jogger with a relaxed leg and ribbed cuffs, built for the day and the commute.'],
  ['logo-cap', 'Logo Cap', 'accessories', 350, ['Black', 'Silver'], [25], 'cap', 'A six-panel cap in cotton twill with an embroidered crest and an adjustable strap.'],
  ['canvas-tote', 'Canvas Tote', 'accessories', 480, ['Black', 'Bone'], [14], 'tote', 'A heavy canvas tote with reinforced handles, big enough for a laptop and a change of clothes.'],
  ['oversized-long-sleeve', 'Oversized Long Sleeve', 'oversized-tees', 790, ['Black', 'Bone'], [3, 5, 6, 4, 1], 'tee', 'An oversized long-sleeve tee with a ribbed neck and dropped shoulders for the colder months.'],
  ['crest-beanie', 'Crest Beanie', 'accessories', 260, ['Black', 'Silver', 'Charcoal'], [18], 'beanie', 'A fine-knit beanie with a folded cuff and a small embroidered crest.'],
];

export function seedDefaults(store) {
  const now = nowIso();
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    store.run('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', key, JSON.stringify(value), now);
  }
  // Remove keys from earlier versions so they do not linger in the database.
  store.run("DELETE FROM content WHERE key IN ('hero_title', 'hero_subtitle', 'footer_note')");
  for (const [key, value] of Object.entries(DEFAULT_CONTENT)) {
    store.run('INSERT OR IGNORE INTO content (key, value, updated_at) VALUES (?, ?, ?)', key, JSON.stringify(value), now);
  }
  const rates = store.get('SELECT COUNT(*) AS n FROM shipping_rates').n;
  if (rates === 0) {
    for (const [code, en, ar, fee, min, max] of GOVERNORATES) {
      store.run('INSERT INTO shipping_rates (code, name_en, name_ar, fee, min_days, max_days, enabled) VALUES (?, ?, ?, ?, ?, ?, 1)', code, en, ar, fee, min, max);
    }
  }
  const cats = store.get('SELECT COUNT(*) AS n FROM categories').n;
  if (cats === 0) {
    CATEGORIES.forEach(([slug, name], i) => {
      store.run('INSERT INTO categories (slug, name, sort, active) VALUES (?, ?, ?, 1)', slug, name, i);
    });
  }
}

export function seedSampleCatalog(store) {
  const existing = store.get('SELECT COUNT(*) AS n FROM products').n;
  if (existing > 0) return 0;
  const now = nowIso();
  let count = 0;
  for (const [slug, name, cat, price, colors, stockBySize, garment, description] of SAMPLE_PRODUCTS) {
    const cid = store.get('SELECT id FROM categories WHERE slug = ?', cat).id;
    const pid = store.run(
      `INSERT INTO products (slug, name, category_id, description, price, cost, garment, status, featured, sample, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, 'active', 0, 1, ?, ?)`,
      slug, `${name} (sample)`, cid, description, price, garment, now, now,
    ).lastInsertRowid;
    const sizes = stockBySize.length === 1 ? ['One Size'] : SIZES;
    for (const color of colors) {
      sizes.forEach((size, i) => {
        const sku = `SMP-${slug.toUpperCase().replace(/-/g, '').slice(0, 10)}-${color.slice(0, 3).toUpperCase()}-${size.replace(/\s/g, '').toUpperCase()}`;
        store.run(
          'INSERT INTO variants (product_id, size, color, color_hex, sku, stock, active) VALUES (?, ?, ?, ?, ?, ?, 1)',
          pid, size, color, COLOR_HEX[color] || '#B8B8B8', sku, stockBySize[i] ?? 0,
        );
      });
    }
    count += 1;
  }
  return count;
}
