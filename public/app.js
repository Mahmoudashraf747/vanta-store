/* VANTA storefront. Plain JS, no build step. All data comes from the API; nothing is invented here. */
(function () {
  'use strict';
  document.documentElement.classList.add('js');
  const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const egp = (n) => (n == null ? 'Shipping not set' : 'EGP ' + Math.round(Number(n) || 0).toLocaleString('en-US'));
  const PHONE_RE = /^(\+?20|0)?1[0125]\d{8}$/;
  const BAG_KEY = 'vanta.bag';
  const TRANSITIONS = {
    Pending: ['Confirmed', 'Cancelled'], Confirmed: ['Processing', 'Shipped', 'Cancelled'],
    Processing: ['Shipped', 'Cancelled'], Shipped: ['Delivered'], Delivered: [], Cancelled: [],
  };

  const S = { csrf: '', customer: null, config: {}, rates: null, content: {} };

  // ---------- API ----------
  async function api(method, url, body, headers = {}) {
    const h = { ...headers };
    if (body !== undefined) h['content-type'] = 'application/json';
    if (method !== 'GET') h['x-csrf-token'] = S.csrf;
    const res = await fetch(url, {
      method, headers: h, credentials: 'same-origin', body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || 'Something went wrong. Please try again.');
      err.status = res.status;
      err.code = data && data.error && data.error.code;
      err.details = (data && data.error && data.error.details) || {};
      throw err;
    }
    return data;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ---------- Bag (kept in this browser; prices are always re-checked on the server) ----------
  const bag = {
    all() { try { return JSON.parse(localStorage.getItem(BAG_KEY) || '[]'); } catch (e) { return []; } },
    save(list) { localStorage.setItem(BAG_KEY, JSON.stringify(list)); paintBadges(); },
    add(line) {
      const list = bag.all();
      const hit = list.find((l) => l.variantId === line.variantId);
      if (hit) hit.qty = Math.min(10, hit.qty + line.qty); else list.push(line);
      bag.save(list);
    },
    count() { return bag.all().reduce((n, l) => n + l.qty, 0); },
  };

  function paintBadges() {
    const n = bag.count();
    const rose = paintBadges.last !== undefined && n > paintBadges.last;
    paintBadges.last = n;
    $$('[data-count="bag"]').forEach((el) => {
      el.textContent = n; el.hidden = n === 0;
      if (rose && !REDUCED) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    });
    $('#bag-link').setAttribute('aria-label', `Bag, ${n} item${n === 1 ? '' : 's'}`);
    $$('[data-count="wish"]').forEach((el) => { el.hidden = true; });
  }

  // ---------- Layout helpers ----------
  function art(garment, hex, view) {
    try { return window.VantaArt.garmentSVG(garment || 'tee', hex || '#B8B8B8', view || 'front'); } catch (e) { return ''; }
  }

  function card(p) {
    const img = p.image ? `<img src="${esc(p.image.url)}" alt="${esc(p.image.alt)}" loading="lazy">` : art(p.garment, p.colors[0] && p.colors[0].hex);
    const badge = !p.inStock ? '<span class="badge sold">Sold out</span>' : p.lowStock ? '<span class="badge low">Low stock</span>' : '';
    return `<a class="card reveal" href="#/product/${esc(p.slug)}">
      <div class="media">${img}${badge}<span class="card-cta" aria-hidden="true">Choose size</span></div>
      <div class="card-body"><div class="card-name">${esc(p.name)}</div>
      <div class="price">${egp(p.price)}</div>
      ${p.sample ? '<div class="small muted">Sample item</div>' : ''}</div></a>`;
  }

  function setView(html, title) {
    $('#app').innerHTML = html;
    document.title = (title ? title + ' | ' : '') + 'VANTA';
    window.scrollTo(0, 0);
    closeMenus();
    initReveal();
  }

  // Scroll reveal: elements marked .reveal fade and rise once they are on screen.
  function initReveal() {
    const els = $$('#app .reveal');
    if (!els.length) return;
    if (REDUCED || !('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    els.forEach((el) => io.observe(el));
  }

  // Grey placeholder blocks shown while a page loads its data.
  function skeleton() {
    const cards = Array.from({ length: 4 }, () => '<div class="card sk-card" aria-hidden="true"><div class="media sk"></div><div class="card-body"><div class="sk sk-line w60"></div><div class="sk sk-line w35"></div></div></div>').join('');
    return `<section class="wrap page-pad" aria-busy="true" aria-label="Loading"><div class="sk sk-title"></div><div class="grid">${cards}</div></section>`;
  }

  function closeMenus() {
    document.body.classList.remove('menu-open', 'search-open');
    $('#drawer').classList.remove('open');
    $('#search').classList.remove('open');
  }

  function notConnected(title, text) {
    return `<div class="notice"><strong>${esc(title)}</strong><p>${esc(text)}</p></div>`;
  }

  // ---------- Pages ----------
  async function pageHome() {
    const [list, content] = await Promise.all([api('GET', '/api/products?sort=featured&pageSize=8'), api('GET', '/api/content')]);
    const H = content.hero || {};
    const hero = H.title || 'WEAR YOUR IDENTITY.';
    setView(`
      <section class="hero"><div class="wrap hero-grid">
        <div class="hero-copy">
          <p class="eyebrow">${esc(H.eyebrow || 'VANTA private label')}</p>
          <h1 class="hero-word">${esc(hero)}</h1>
          <p class="lede">${esc(H.lede || 'Men’s streetwear, made for Egypt.')}</p>
          <div class="cta"><a class="btn btn-primary" href="#/shop">Shop now</a><a class="btn btn-ghost" href="#/help">How it works</a></div>
        </div>
        <div class="hero-art" aria-hidden="true">${window.VantaArt.heroSVG()}</div>
      </div></section>
      <section class="section reveal"><div class="wrap">
        <div class="section-head"><h2>Featured</h2><a href="#/shop">View all</a></div>
        ${S.config.codEnabled ? '' : ''}
        <div class="grid">${list.items.map(card).join('') || '<p class="muted">No products are live yet.</p>'}</div>
      </div></section>
      <section class="section sec-alt reveal"><div class="wrap feat-grid">
        <div class="feat reveal"><h3>Cash on delivery</h3><p class="muted">Pay the courier when the order arrives. Online payment is not set up yet.</p></div>
        <div class="feat reveal"><h3>Track your order</h3><p class="muted">Use your order reference and phone number.</p></div>
        <div class="feat reveal"><h3>Egypt delivery</h3><p class="muted">${esc(S.config.shippingNote || 'Shipping fees depend on your governorate.')}</p></div>
      </div></section>`, 'Home');
  }

  async function pageShop(query) {
    const params = new URLSearchParams(query || '');
    const q = {};
    ['category', 'q', 'sort', 'color', 'size'].forEach((k) => { if (params.get(k)) q[k] = params.get(k); });
    if (params.get('inStock') === '1') q.inStock = '1';
    const [list, cats] = await Promise.all([api('GET', '/api/products?' + new URLSearchParams(q)), api('GET', '/api/categories')]);
    const sizes = Array.from(new Set(list.items.flatMap((p) => p.sizes)));
    setView(`
      <section class="page-head wrap"><p class="eyebrow">Shop</p><h1>All pieces</h1></section>
      <div class="wrap shop">
        <aside class="filters-col"><form class="filters" id="filters">
          <div class="fld"><label for="f-q">Search</label><input id="f-q" name="q" value="${esc(q.q || '')}"></div>
          <div class="fld"><label for="f-cat">Category</label><select id="f-cat" name="category"><option value="">All</option>
            ${cats.map((c) => `<option value="${esc(c.slug)}" ${q.category === c.slug ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
          <div class="fld"><label for="f-size">Size</label><select id="f-size" name="size"><option value="">Any</option>
            ${sizes.map((s) => `<option ${q.size === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
          <div class="fld"><label for="f-sort">Sort</label><select id="f-sort" name="sort">
            <option value="featured" ${q.sort === 'featured' ? 'selected' : ''}>Featured</option>
            <option value="price-asc" ${q.sort === 'price-asc' ? 'selected' : ''}>Price: low to high</option>
            <option value="price-desc" ${q.sort === 'price-desc' ? 'selected' : ''}>Price: high to low</option>
            <option value="newest" ${q.sort === 'newest' ? 'selected' : ''}>Newest</option></select></div>
          <label class="check"><input type="checkbox" name="inStock" value="1" ${q.inStock ? 'checked' : ''}> In stock only</label>
          <button class="btn btn-primary btn-block" type="submit">Apply</button>
        </form></aside>
        <div>
          <p class="small muted">${list.total} item${list.total === 1 ? '' : 's'}</p>
          <div class="grid">${list.items.map(card).join('') || '<p class="muted">Nothing matches these filters.</p>'}</div>
        </div>
      </div>`, 'Shop');
    $('#filters').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const p2 = new URLSearchParams();
      for (const [k, v] of fd.entries()) if (v) p2.set(k, v);
      location.hash = '#/shop' + (p2.toString() ? '?' + p2.toString() : '');
    });
  }

  let pdpState = null;
  async function pageProduct(slug) {
    const p = await api('GET', '/api/products/' + encodeURIComponent(slug));
    const colors = [];
    p.variants.forEach((v) => { if (!colors.some((c) => c.name === v.color)) colors.push({ name: v.color, hex: v.colorHex }); });
    pdpState = { product: p, color: colors[0] ? colors[0].name : null, size: null };
    const imgs = p.images && p.images.length ? p.images : [];
    const mainImg = imgs.length ? `<img src="${esc(imgs[0].url)}" alt="${esc(imgs[0].alt)}">` : art(p.garment, colors[0] && colors[0].hex, 'detail');
    const reviews = p.reviewsEnabled === false ? '' : `<section class="section"><h2>Reviews</h2>
      ${p.reviews.length ? p.reviews.map((r) => `<div class="card-body"><strong>${esc(r.title)}</strong> <span class="small muted">${'★'.repeat(r.rating)} by ${esc(r.author || 'Verified buyer')}</span><p>${esc(r.body)}</p></div>`).join('') : '<p class="muted">No approved reviews yet. Only verified buyers can review, after a delivered order.</p>'}
      </section>`;
    setView(`
      <div class="wrap crumbs"><a href="#/shop">Shop</a> / <span>${esc(p.name)}</span></div>
      <section class="wrap pdp">
        <div class="gallery"><div class="media">${mainImg}</div></div>
        <div class="info">
          <p class="eyebrow">${esc(p.category ? p.category.name : '')}${p.sample ? ' · Sample item' : ''}</p>
          <h1 class="pdp-title">${esc(p.name)}</h1>
          <div class="pdp-price">${egp(p.price)}</div>
          <p class="desc">${esc(p.description || '')}</p>
          <div class="fld"><span class="label">Colour: <span id="pick-color">${esc(pdpState.color || '')}</span></span>
            <div class="swatches" id="swatches">${colors.map((c) => `<button type="button" class="sw-dot ${c.name === pdpState.color ? 'on' : ''}" data-act="pick-color" data-value="${esc(c.name)}" style="background:${esc(c.hex)}" aria-label="${esc(c.name)}"></button>`).join('')}</div></div>
          <div class="fld"><span class="label">Size</span><div class="chips" id="sizes"></div><p class="small muted" id="size-note"></p></div>
          <div class="fld"><span class="label">Quantity</span><input id="pdp-qty" type="number" min="1" max="10" value="1" style="width:90px"></div>
          <button class="btn btn-primary btn-block" id="add-bag" type="button" data-act="add-bag">Add to bag</button>
          <p class="small muted" id="pdp-msg" role="status"></p>
          <div class="fld" style="margin-top:24px"><button class="btn btn-ghost btn-sm" type="button" data-act="wish-add" data-slug="${esc(p.slug)}">Save to wishlist</button></div>
        </div>
      </section>
      ${reviews}
      <section class="section sec-alt"><div class="wrap"><h2>You may also like</h2><div class="grid">${(p.related || []).map(card).join('')}</div></div></section>`, p.name);
    paintPdpChoices();
  }

  function paintPdpChoices() {
    const st = pdpState;
    const variants = st.product.variants.filter((v) => v.color === st.color);
    if (st.size && !variants.some((v) => v.size === st.size)) st.size = null;
    $('#sizes').innerHTML = variants.map((v) => `<button type="button" class="chip ${st.size === v.size ? 'on' : ''}" data-act="pick-size" data-value="${esc(v.size)}" ${v.available ? '' : 'disabled'} aria-pressed="${st.size === v.size}">${esc(v.size)}${v.available ? '' : ' (sold out)'}</button>`).join('');
    const picked = variants.find((v) => v.size === st.size);
    $('#size-note').textContent = picked ? (picked.stockStatus === 'low_stock' ? 'Low stock' : '') : 'Choose a size.';
    $('#pick-color').textContent = st.color || '';
    $$('#swatches .sw-dot').forEach((b) => b.classList.toggle('on', b.dataset.value === st.color));
  }

  function bindPdp() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !pdpState) return;
      const act = b.dataset.act;
      if (act === 'pick-color') { pdpState.color = b.dataset.value; paintPdpChoices(); }
      if (act === 'pick-size') { pdpState.size = b.dataset.value; paintPdpChoices(); }
      if (act === 'add-bag') {
        const st = pdpState;
        const msg = $('#pdp-msg');
        const v = st.product.variants.find((x) => x.color === st.color && x.size === st.size);
        if (!v) { msg.textContent = 'Choose a colour and size first.'; return; }
        if (!v.available) { msg.textContent = 'This size is sold out.'; return; }
        const qty = Math.max(1, Math.min(10, parseInt($('#pdp-qty').value, 10) || 1));
        bag.add({ variantId: v.id, slug: st.product.slug, name: st.product.name, color: v.color, size: v.size, qty });
        toast('Added to your bag');
        msg.textContent = 'Added to your bag.';
      }
      if (act === 'wish-add') wishlistAdd(b.dataset.slug);
    });
  }

  async function wishlistAdd(slug) {
    if (!S.customer) { location.hash = '#/account'; toast('Sign in to save items to your wishlist.'); return; }
    try { await api('POST', '/api/account/wishlist', { slug }); toast('Saved to your wishlist'); } catch (e) { toast(e.message); }
  }

  async function pageBag() {
    const lines = bag.all();
    if (!lines.length) {
      setView(`<section class="page-head wrap"><h1>Your bag</h1></section><div class="wrap empty"><p>Your bag is empty.</p><a class="btn btn-primary" href="#/shop">Shop the collection</a></div>`, 'Bag');
      return;
    }
    const quoteRes = await api('POST', '/api/cart/quote', { items: lines.map((l) => ({ variantId: l.variantId, qty: l.qty })), governorate: '' }).catch((e) => ({ error: e.message, lines: [] }));
    const priced = quoteRes.lines || [];
    setView(`
      <section class="page-head wrap"><h1>Your bag</h1></section>
      <div class="wrap split"><div>
        ${lines.map((l) => {
          const pl = priced.find((x) => x.variantId === l.variantId);
          return `<div class="hrow"><div class="hrow-info"><div class="hrow-name">${esc(l.name)}</div>
            <div class="hrow-meta small muted">${esc(l.color)} / ${esc(l.size)} · ${egp(pl ? pl.unitPrice : null)}</div>
            ${pl && pl.problem ? `<div class="err">${esc(pl.problem)}</div>` : ''}</div>
            <div class="hrow-actions"><label class="sr" for="q-${l.variantId}">Quantity</label>
            <select id="q-${l.variantId}" data-act="bag-qty" data-id="${l.variantId}">${[1,2,3,4,5,6,7,8,9,10].map((n) => `<option ${n === l.qty ? 'selected' : ''}>${n}</option>`).join('')}</select>
            <button class="link-btn" data-act="bag-remove" data-id="${l.variantId}">Remove</button></div></div>`;
        }).join('')}
      </div>
      <aside class="summary"><h2>Summary</h2>
        ${quoteRes.error ? `<div class="err">${esc(quoteRes.error)}</div>` : ''}
        <div class="value"><span>Subtotal</span><span>${egp(quoteRes.subtotal)}</span></div>
        <p class="small muted">Shipping is added at checkout, based on your governorate. Free shipping from ${egp(S.config.freeShippingThreshold)}.</p>
        <a class="btn btn-primary btn-block" href="#/checkout">Checkout</a>
      </aside></div>`, 'Bag');
    $$('[data-act="bag-qty"]').forEach((sel) => sel.addEventListener('change', (e) => {
      const list = bag.all();
      const l = list.find((x) => x.variantId === Number(e.target.dataset.id));
      if (l) { l.qty = Number(e.target.value); bag.save(list); pageBag(); }
    }));
    $$('[data-act="bag-remove"]').forEach((b) => b.addEventListener('click', () => {
      bag.save(bag.all().filter((x) => x.variantId !== Number(b.dataset.id))); pageBag();
    }));
  }

  async function ensureRates() {
    if (!S.rates) S.rates = await api('GET', '/api/governorates');
    return S.rates;
  }

  async function pageCheckout() {
    const lines = bag.all();
    if (!lines.length) { location.hash = '#/bag'; return; }
    const rates = await ensureRates();
    const cust = S.customer || {};
    const pending = sessionStorage.getItem('vanta.checkoutKey');
    if (!pending) sessionStorage.setItem('vanta.checkoutKey', 'chk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10));
    setView(`
      <section class="page-head wrap"><h1>Checkout</h1></section>
      <div class="wrap split"><form class="card-body" id="checkout" novalidate>
        <h2>Delivery details</h2>
        <div class="fields">
          <div class="fld"><label for="c-name">Full name</label><input id="c-name" name="fullName" autocomplete="name" value="${esc(cust.name || '')}" required><div class="form-err" data-err="fullName"></div></div>
          <div class="fld"><label for="c-phone">Egyptian mobile</label><input id="c-phone" name="phone" inputmode="tel" placeholder="01xxxxxxxxx" value="${esc(cust.phone || '')}" required><div class="form-err" data-err="phone"></div></div>
          <div class="fld"><label for="c-gov">Governorate</label><select id="c-gov" name="governorate" required><option value="">Choose</option>
            ${rates.map((r) => `<option value="${esc(r.code)}">${esc(r.nameEn)}</option>`).join('')}</select><div class="form-err" data-err="governorate"></div></div>
          <div class="fld"><label for="c-city">City or district</label><input id="c-city" name="city" required><div class="form-err" data-err="city"></div></div>
          <div class="fld span2"><label for="c-street">Street, building, apartment</label><input id="c-street" name="street" required><div class="form-err" data-err="street"></div></div>
          <div class="fld span2"><label for="c-note">Note for the courier (optional)</label><input id="c-note" name="customerNote"></div>
          <div class="fld"><label for="c-coupon">Discount code (optional)</label><input id="c-coupon" name="coupon"><div class="form-err" data-err="coupon"></div></div>
        </div>
        <h2 style="margin-top:28px">Payment</h2>
        <label class="radio"><input type="radio" name="pay" checked> Cash on delivery</label>
        <p class="small muted">Pay the courier in cash when your order arrives. Online card payment is not connected yet.</p>
        <div class="form-err" id="checkout-err" role="alert"></div>
        <button class="btn btn-primary btn-block" type="submit" id="place">Place order</button>
      </form>
      <aside class="summary" id="sum"><h2>Your order</h2><p class="muted">Choose a governorate to see the shipping fee.</p></aside></div>`, 'Checkout');
    const form = $('#checkout');
    const refresh = async () => {
      const fd = new FormData(form);
      try {
        const q = await api('POST', '/api/cart/quote', { items: bag.all().map((l) => ({ variantId: l.variantId, qty: l.qty })), governorate: fd.get('governorate'), coupon: fd.get('coupon') || undefined });
        $('#sum').innerHTML = `<h2>Your order</h2>
          ${q.lines.map((l) => `<div class="line"><span>${esc(l.name)} × ${l.qty}</span><span>${egp(l.lineTotal)}</span></div>`).join('')}
          <div class="line"><span>Subtotal</span><span>${egp(q.subtotal)}</span></div>
          ${q.discount ? `<div class="line"><span>Discount (${esc(q.coupon)})</span><span>-${egp(q.discount)}</span></div>` : ''}
          <div class="line"><span>Shipping</span><span>${q.shipping == null ? 'Choose a governorate' : q.shippingFree ? 'Free' : egp(q.shipping)}</span></div>
          <div class="total"><span>Total</span><span>${egp(q.total)}</span></div>
          ${q.estimate ? `<p class="small muted">Estimated delivery ${esc(q.estimate.from)} to ${esc(q.estimate.to)}</p>` : ''}
          <p class="small muted">Prices are confirmed by the store when the order is placed.</p>`;
      } catch (e) {
        $('#sum').innerHTML = `<h2>Your order</h2><div class="err">${esc(e.message)}</div>`;
      }
    };
    form.addEventListener('change', refresh);
    refresh();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      $$('[data-err]').forEach((n) => { n.textContent = ''; });
      $('#checkout-err').textContent = '';
      const fd = new FormData(form);
      const body = {
        fullName: (fd.get('fullName') || '').trim(), phone: (fd.get('phone') || '').trim(), governorate: fd.get('governorate'),
        city: (fd.get('city') || '').trim(), street: (fd.get('street') || '').trim(), customerNote: (fd.get('customerNote') || '').trim(),
        coupon: (fd.get('coupon') || '').trim() || undefined,
        items: bag.all().map((l) => ({ variantId: l.variantId, qty: l.qty })),
      };
      const bad = {};
      if (body.fullName.length < 2) bad.fullName = 'Enter your full name.';
      if (!PHONE_RE.test(body.phone.replace(/\s/g, ''))) bad.phone = 'Enter an Egyptian mobile number, for example 01012345678.';
      if (!body.governorate) bad.governorate = 'Choose your governorate.';
      if (body.city.length < 2) bad.city = 'Enter your city or district.';
      if (body.street.length < 5) bad.street = 'Enter your street and building.';
      if (Object.keys(bad).length) {
        Object.entries(bad).forEach(([k, m]) => { const n = $(`[data-err="${k}"]`); if (n) n.textContent = m; });
        return;
      }
      const btn = $('#place');
      btn.disabled = true;
      btn.textContent = 'Placing order...';
      try {
        const key = sessionStorage.getItem('vanta.checkoutKey');
        const res = await api('POST', '/api/checkout', body, { 'idempotency-key': key });
        sessionStorage.removeItem('vanta.checkoutKey');
        bag.save([]);
        sessionStorage.setItem('vanta.lastOrder', JSON.stringify(res.order));
        location.hash = '#/order/' + encodeURIComponent(res.order.reference);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Place order';
        if (err.details && err.details.field) {
          const n = $(`[data-err="${err.details.field}"]`);
          if (n) n.textContent = err.message;
        }
        $('#checkout-err').textContent = err.message;
      }
    });
  }

  function pageConfirm(ref) {
    let o = null;
    try { o = JSON.parse(sessionStorage.getItem('vanta.lastOrder') || 'null'); } catch (e) { o = null; }
    if (!o || o.reference !== ref) {
      setView(`<section class="wrap page-pad"><h1>Order ${esc(ref)}</h1>
        ${notConnected('Order details', 'Open Track an order with this reference and your phone number to see the latest status.')}
        <a class="btn btn-primary" href="#/track">Track an order</a></section>`, 'Order');
      return;
    }
    setView(`<section class="wrap page-pad">
      <p class="eyebrow">Order placed</p>
      <h1>Thank you. Your order is in.</h1>
      <p class="lede">Your order reference is <strong>${esc(o.reference)}</strong>. Keep it with your phone number to track the order.</p>
      <div class="notice"><strong>Payment:</strong> Cash on delivery. Pay the courier when the order arrives.<br>
      <strong>Status:</strong> ${esc(o.status)}. The store team confirms each order.<br>
      <strong>Notifications:</strong> No SMS or email is sent yet. Check the status with the track page.</div>
      <p class="small muted">Estimated delivery: ${o.delivery && o.delivery.estimateFrom ? esc(o.delivery.estimateFrom) + ' to ' + esc(o.delivery.estimateTo) : 'shown after the store confirms'}</p>
      <div class="total"><span>Total</span><span>${egp(o.total)}</span></div>
      <p><a class="btn btn-primary" href="#/track">Track this order</a></p>
    </section>`, 'Order placed');
  }

  function pageTrack() {
    setView(`<section class="page-head wrap"><h1>Track an order</h1></section>
      <div class="wrap page-pad" style="max-width:560px">
        <form id="track" class="card-body" novalidate>
          <div class="fld"><label for="t-ref">Order reference</label><input id="t-ref" name="reference" placeholder="VNT-XXXXXXXX" required></div>
          <div class="fld"><label for="t-phone">Phone number used at checkout</label><input id="t-phone" name="phone" inputmode="tel" required></div>
          <button class="btn btn-primary" type="submit">Find my order</button>
          <div class="form-err" id="t-err" role="alert"></div>
        </form>
        <div id="t-out"></div>
        <p class="small muted">Courier tracking is not connected. The status shown is updated by the store team.</p>
      </div>`, 'Track');
    $('#track').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      $('#t-err').textContent = '';
      try {
        const o = await api('POST', '/api/orders/track', { reference: fd.get('reference'), phone: fd.get('phone') });
        $('#t-out').innerHTML = `<div class="card-body"><h2>${esc(o.reference)}</h2>
          <p>Status: <strong>${esc(o.status)}</strong></p>
          <ul>${(o.history || []).map((h) => `<li>${esc(h.status)} · ${esc(new Date(h.at).toLocaleString('en-GB'))}</li>`).join('')}</ul>
          <p class="small muted">Total ${egp(o.total)}</p></div>`;
      } catch (err) {
        $('#t-out').innerHTML = '';
        $('#t-err').textContent = err.message;
      }
    });
  }

  function faqItems() {
    const list = Array.isArray((S.content || {}).faq) ? S.content.faq.filter((f) => f && f.q && f.a) : [];
    if (list.length) return list.map((f) => `<details class="guide"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
    return `          <details class="guide" open><summary>How do I pay?</summary><p>Cash on delivery. You pay the courier when the order arrives. Online payment is not connected yet.</p></details>
          <details class="guide"><summary>How do I know my size?</summary><p>Each product page lists the sizes in stock. Pick the size you wear in VANTA pieces.</p></details>
          <details class="guide"><summary>Where do you deliver?</summary><p>Choose your governorate at checkout to see the fee and estimated days.</p></details>
          <details class="guide"><summary>Can I return an item?</summary><p>Returns are handled by the store team. Use the form to ask about an order.</p></details>`;
  }

  function pageHelp() {
    setView(`<section class="page-head wrap"><p class="eyebrow">Help</p><h1>Questions and answers</h1></section>
      <div class="wrap page-pad two">
        <div>
          ${faqItems()}
        </div>
        <form id="support" class="card-body" novalidate>
          <h2>Ask the store team</h2>
          <div class="fld"><label for="s-name">Name</label><input id="s-name" name="name" required></div>
          <div class="fld"><label for="s-email">Email</label><input id="s-email" name="email" type="email" required></div>
          <div class="fld"><label for="s-phone">Phone (optional)</label><input id="s-phone" name="phone" inputmode="tel"></div>
          <div class="fld"><label for="s-ref">Order reference (optional)</label><input id="s-ref" name="orderReference"></div>
          <div class="fld"><label for="s-topic">Topic</label><select id="s-topic" name="topic"><option value="order">Order</option><option value="delivery">Delivery</option><option value="returns">Returns</option><option value="sizing">Sizing</option><option value="account">Account</option><option value="other">Other</option></select></div>
          <div class="fld"><label for="s-msg">Message</label><textarea id="s-msg" name="message" rows="5" required></textarea></div>
          <button class="btn btn-primary" type="submit">Send</button>
          <div class="form-err" id="s-err" role="alert"></div>
        </form>
      </div>`, 'Help');
    $('#support').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      try {
        const r = await api('POST', '/api/support', body);
        e.target.innerHTML = `<div class="notice">${esc(r.message)}</div>`;
      } catch (err) {
        $('#s-err').textContent = err.message;
      }
    });
  }

  function pageAbout() {
    const c = S.content || {};
    setView(`<section class="page-head wrap"><p class="eyebrow">About</p><h1>${esc((c.about && c.about.title) || 'VANTA')}</h1></section>
      <div class="wrap page-pad"><p class="lede">${esc((c.about && c.about.body) || 'VANTA is a men’s streetwear private label for Egyptian customers. Wear your identity.')}</p></div>`, 'About');
  }

  async function pageWishlist() {
    if (!S.customer) { pageSignIn('Sign in to see your wishlist.'); return; }
    const w = await api('GET', '/api/account/wishlist');
    const items = w.items || w || [];
    setView(`<section class="page-head wrap"><h1>Wishlist</h1></section>
      <div class="wrap page-pad">${items.length ? `<div class="grid">${items.map(card).join('')}</div>` : '<p class="muted">Your wishlist is empty.</p>'}</div>`, 'Wishlist');
  }

  function pageSignIn(note) {
    setView(`<section class="page-head wrap"><h1>Account</h1></section>
      <div class="wrap page-pad two">
        <form id="login" class="card-body" novalidate>
          <h2>Sign in</h2>${note ? `<p class="muted">${esc(note)}</p>` : ''}
          <div class="fld"><label for="l-email">Email</label><input id="l-email" name="email" type="email" autocomplete="email" required></div>
          <div class="fld"><label for="l-pass">Password</label><input id="l-pass" name="password" type="password" autocomplete="current-password" required></div>
          <button class="btn btn-primary" type="submit">Sign in</button>
          <div class="form-err" id="l-err" role="alert"></div>
          <p class="small"><a href="#/forgot">Forgot password?</a></p>
        </form>
        <form id="register" class="card-body" novalidate>
          <h2>Create account</h2>
          <div class="fld"><label for="r-name">Name</label><input id="r-name" name="name" required></div>
          <div class="fld"><label for="r-email">Email</label><input id="r-email" name="email" type="email" autocomplete="email" required></div>
          <div class="fld"><label for="r-phone">Egyptian mobile (optional)</label><input id="r-phone" name="phone" inputmode="tel"></div>
          <div class="fld"><label for="r-pass">Password</label><input id="r-pass" name="password" type="password" autocomplete="new-password" required><p class="small muted">At least 10 characters, with a letter and a number.</p></div>
          <button class="btn btn-primary" type="submit">Create account</button>
          <div class="form-err" id="r-err" role="alert"></div>
        </form>
      </div>`, 'Account');
    $('#login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await api('POST', '/api/auth/login', { email: fd.get('email'), password: fd.get('password') });
        S.customer = r.customer;
        await refreshSession();
        location.hash = '#/account';
      } catch (err) { $('#l-err').textContent = err.message; }
    });
    $('#register').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await api('POST', '/api/auth/register', Object.fromEntries(fd.entries()));
        S.customer = r.customer;
        S.csrf = r.csrf || S.csrf;
        await refreshSession();
        location.hash = '#/account';
      } catch (err) { $('#r-err').textContent = err.message; }
    });
  }

  function pageForgot() {
    setView(`<section class="page-head wrap"><h1>Forgot password</h1></section>
      <div class="wrap page-pad" style="max-width:560px"><form id="forgot" class="card-body" novalidate>
        <div class="fld"><label for="f-email">Email</label><input id="f-email" name="email" type="email" required></div>
        <button class="btn btn-primary" type="submit">Send reset link</button>
        <div id="f-out" role="status"></div></form></div>`, 'Forgot password');
    $('#forgot').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await api('POST', '/api/auth/forgot', { email: new FormData(e.target).get('email') }).catch((err) => ({ error: err.message }));
      $('#f-out').innerHTML = r.error ? `<div class="err">${esc(r.error)}</div>`
        : r.status === 'email_not_configured'
          ? notConnected('Email is not connected', 'This store cannot send reset emails yet. Contact the store team through Help to reset your password.')
          : '<div class="notice">If this email has an account, a reset link is on its way.</div>';
    });
  }

  async function pageAccount() {
    if (!S.customer) { pageSignIn(); return; }
    const [orders, rewards, notes] = await Promise.all([
      api('GET', '/api/account/orders').catch(() => []),
      api('GET', '/api/account/rewards').catch(() => null),
      api('GET', '/api/account/notifications').catch(() => []),
    ]);
    const list = Array.isArray(orders) ? orders : (orders.orders || []);
    const noteList = Array.isArray(notes) ? notes : (notes.items || []);
    setView(`<section class="page-head wrap"><p class="eyebrow">Account</p><h1>Hello, ${esc(S.customer.name)}</h1>
      <p><button class="btn btn-ghost btn-sm" data-act="logout">Sign out</button></p></section>
      <div class="wrap page-pad two">
        <div class="card-body"><h2>Orders</h2>
          ${list.length ? list.map((o) => `<div class="hrow"><div><strong><a href="#/account/orders/${encodeURIComponent(o.reference)}">${esc(o.reference)}</a></strong><div class="small muted">${esc(o.status)} · ${egp(o.total)}</div></div></div>`).join('') : '<p class="muted">No orders yet.</p>'}
        </div>
        <div class="card-body"><h2>Notifications</h2>
          ${noteList.length ? noteList.map((n) => `<p><strong>${esc(n.title)}</strong><br><span class="small muted">${esc(n.body)}</span></p>`).join('') : '<p class="muted">No notifications.</p>'}
          <h2 style="margin-top:24px">VANTA REWARDS</h2>
          ${rewards && rewards.balance != null ? `<p>Points balance: <strong>${esc(rewards.balance)}</strong></p>` : notConnected('VANTA REWARDS', 'Points show here once rewards are active.')}
          <p class="small"><a href="#/account/rewards">VANTA REWARDS history</a> · <a href="#/wishlist">Wishlist</a> · <a href="#/track">Track an order</a></p>
        </div>
      </div>`, 'Account');
    $('[data-act="logout"]').addEventListener('click', async () => {
      await api('POST', '/api/auth/logout', {}).catch(() => null);
      S.customer = null;
      await refreshSession();
      location.hash = '#/';
    });
  }

  async function pageAccountOrder(ref) {
    if (!S.customer) { pageSignIn('Sign in to see this order.'); return; }
    const o = await api('GET', '/api/account/orders/' + encodeURIComponent(ref));
    const items = (o.items || []).map((i) => `<div class="hrow"><div><strong>${esc(i.name)}</strong><div class="small muted">${esc(i.size || '')} ${esc(i.color || '')} · Qty ${esc(i.qty)}</div></div><div>${egp(i.lineTotal)}</div></div>`).join('');
    const hist = (o.history || []).map((h) => `<li>${esc(h.status)} · ${esc(new Date(h.at).toLocaleString('en-GB'))}</li>`).join('');
    setView(`<section class="page-head wrap"><p class="eyebrow">Order</p><h1>${esc(o.reference)}</h1>
      <p><a href="#/account">Back to my account</a></p></section>
      <div class="wrap page-pad two">
        <div class="card-body"><h2>Items</h2>${items || '<p class="muted">No items.</p>'}</div>
        <div class="card-body"><h2>Summary</h2>
          <p>Status: <strong>${esc(o.status)}</strong></p>
          <p class="small muted">Payment: Cash on delivery</p>
          <div class="hrow"><div>Subtotal</div><div>${egp(o.subtotal)}</div></div>
          <div class="hrow"><div>Shipping</div><div>${egp(o.shipping)}</div></div>
          ${o.discount ? `<div class="hrow"><div>Discount${o.coupon ? ' (' + esc(o.coupon) + ')' : ''}</div><div>-${egp(o.discount)}</div></div>` : ''}
          <div class="hrow"><div><strong>Total</strong></div><div><strong>${egp(o.total)}</strong></div></div>
          ${hist ? `<h2 style="margin-top:20px">History</h2><ul>${hist}</ul>` : ''}
          <p class="small muted">Courier tracking is not connected. The status shown is updated by the store team.</p>
        </div>
      </div>`, o.reference);
  }

  async function pageRewards() {
    if (!S.customer) { pageSignIn('Sign in to see your VANTA REWARDS.'); return; }
    const r = await api('GET', '/api/account/rewards');
    const rows = (r.transactions || []).map((t) => `<div class="hrow"><div><strong>${esc(t.note || t.kind)}</strong><div class="small muted">${esc(new Date(t.createdAt).toLocaleDateString('en-GB'))}</div></div><div>${t.points > 0 ? '+' : ''}${esc(t.points)}</div></div>`).join('');
    const canRedeem = r.enabled && Number(r.balance) >= Number(r.pointsPerRedeem);
    setView(`<section class="page-head wrap"><p class="eyebrow">Account</p><h1>VANTA REWARDS</h1>
      <p><a href="#/account">Back to my account</a></p></section>
      <div class="wrap page-pad">
        ${r.enabled ? '' : '<div class="notice">VANTA REWARDS is not active right now.</div>'}
        <div class="card-body">
          <p>Points balance: <strong>${esc(r.balance)}</strong></p>
          <p class="small muted">${esc(r.pointsPerRedeem)} points = ${egp(r.redeemValueEgp)} off your next order. Points expiring in the next 30 days: ${esc(r.expiringWithin30Days)}.</p>
          <button class="btn btn-primary" type="button" data-act="redeem" ${canRedeem ? '' : 'disabled'}>Redeem ${esc(r.pointsPerRedeem)} points</button>
          <div class="form-err" id="rw-err" role="alert"></div>
        </div>
        <div class="card-body"><h2>History</h2>${rows || '<p class="muted">No points yet.</p>'}</div>
      </div>`, 'VANTA REWARDS');
    const btn = $('[data-act="redeem"]');
    if (btn) btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
        const res = await api('POST', '/api/account/rewards/redeem', {}, { 'idempotency-key': key });
        toast('Coupon ' + ((res.coupon && res.coupon.code) || '') + ' created.');
        pageRewards();
      } catch (err) {
        $('#rw-err').textContent = err.message;
        btn.disabled = false;
      }
    });
  }

  function pageNotFound() {
    setView(`<section class="wrap page-pad"><h1>Page not found</h1><p><a class="btn btn-primary" href="#/">Back to home</a></p></section>`, 'Not found');
  }

  // ---------- Router ----------
  const routes = [
    [/^\/?$/, () => pageHome()],
    [/^\/shop\/?$/, (q) => pageShop(q)],
    [/^\/product\/([a-z0-9-]+)$/, (_, m) => pageProduct(m[1])],
    [/^\/bag$/, () => pageBag()],
    [/^\/checkout$/, () => pageCheckout()],
    [/^\/order\/(VNT-[A-Z0-9-]+)$/, (_, m) => pageConfirm(decodeURIComponent(m[1]))],
    [/^\/track$/, () => pageTrack()],
    [/^\/help$/, () => pageHelp()],
    [/^\/about$/, () => pageAbout()],
    [/^\/wishlist$/, () => pageWishlist()],
    [/^\/account$/, () => pageAccount()],
    [/^\/forgot$/, () => pageForgot()],
    [/^\/account\/orders\/(VNT-[A-Z0-9-]+)$/, (_, m) => pageAccountOrder(decodeURIComponent(m[1]))],
    [/^\/account\/rewards$/, () => pageRewards()],
  ];

  async function route() {
    const raw = location.hash.replace(/^#/, '') || '/';
    const [path, query = ''] = raw.split('?');
    const cleanPath = path.replace(/\/+$/, '') || '/';
    for (const [re, fn] of routes) {
      const m = cleanPath.match(re);
      if (m) {
        $('#app').innerHTML = skeleton();
        try { await fn(query, m); } catch (err) {
          setView(`<section class="wrap page-pad">${notConnected('Something did not load', err.message || 'Please try again.')}</section>`, 'Error');
        }
        return;
      }
    }
    pageNotFound();
  }

  async function refreshSession() {
    const s = await api('GET', '/api/session');
    S.csrf = s.csrf;
    S.customer = s.customer;
    S.config = s.config || {};
    paintBadges();
    const contact = $('#foot-contact');
    contact.textContent = S.config.supportEmail ? 'Support: ' + S.config.supportEmail : 'Customer care contact: not set yet.';
    if (S.config.whatsappNumber) {
      if (!$('#wa-float')) {
        const a = document.createElement('a');
        a.id = 'wa-float';
        a.className = 'btn btn-ghost btn-sm';
        a.target = '_blank';
        a.rel = 'noopener';
        a.href = 'https://wa.me/' + S.config.whatsappNumber.replace(/\D/g, '');
        a.textContent = 'WhatsApp us';
        a.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:50';
        document.body.appendChild(a);
      }
    } else if ($('#wa-float')) { $('#wa-float').remove(); }
  }

  function bindGlobal() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'menu-toggle' || act === 'menu-open') { $('#drawer').classList.add('open'); document.body.classList.add('menu-open'); b.setAttribute('aria-expanded', 'true'); }
      if (act === 'menu-close') closeMenus();
      if (act === 'search-open') { $('#search').classList.add('open'); document.body.classList.add('search-open'); setTimeout(() => $('#q-input').focus(), 50); }
      if (act === 'search-close') closeMenus();
    });
    $('#search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#q-input').value.trim();
      closeMenus();
      location.hash = '#/shop' + (q ? '?q=' + encodeURIComponent(q) : '');
    });
    window.addEventListener('hashchange', route);
    // Header gets a tighter, darker bar once the page is scrolled.
    const header = $('.site-header');
    let ticking = false;
    const onScroll = () => { ticking = false; header.classList.toggle('scrolled', window.scrollY > 8); };
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; window.requestAnimationFrame(onScroll); } }, { passive: true });
    onScroll();
  }

  async function boot() {
    bindGlobal();
    bindPdp();
    try {
      await refreshSession();
      S.content = await api('GET', '/api/content').catch(() => ({}));
    } catch (e) {
      $('#app').innerHTML = notConnected('The store is not reachable', 'Please refresh the page. If this keeps happening, try again later.');
      return;
    }
    paintBadges();
    route();
  }

  boot();
})();
