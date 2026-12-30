/* VANTA admin. Plain browser script, no inline handlers (CSP). Uses the JSON API only. */
(() => {
  'use strict';

  const OWNER_ONLY = ['suppliers', 'profit', 'shipping', 'settings', 'loyalty', 'users', 'audit', 'reports'];
  const STAFF_SECTIONS = ['overview', 'analytics', 'orders', 'products', 'categories', 'customers', 'inventory', 'coupons', 'reviews', 'support', 'content', 'customer-experience'];
  const NAV = [
    { grp: 'Store' },
    { id: 'overview', label: 'Overview', ic: 'M4 13h4v7H4zM10 4h4v16h-4zM16 9h4v11h-4z' },
    { id: 'analytics', label: 'Analytics', ic: 'M4 19V5M4 19h16M8 15l4-4 3 3 5-6' },
    { id: 'orders', label: 'Orders', ic: 'M5 7h14v13H5zM9 7V5h6v2' },
    { id: 'customers', label: 'Customers', ic: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6' },
    { grp: 'Catalog' },
    { id: 'products', label: 'Products', ic: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10' },
    { id: 'categories', label: 'Categories', ic: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z' },
    { id: 'inventory', label: 'Inventory', ic: 'M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8' },
    { id: 'coupons', label: 'Coupons', ic: 'M3 8h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z' },
    { id: 'reviews', label: 'Reviews', ic: 'M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.8 7.1 19.2l.9-5.5-4-3.9 5.5-.8z' },
    { id: 'support', label: 'Support', ic: 'M4 5h16v11H9l-5 4z' },
    { grp: 'Website' },
    { id: 'content', label: 'Website content', ic: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5' },
    { id: 'customer-experience', label: 'Customer experience', ic: 'M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11z' },
    { grp: 'Owner', owner: true },
    { id: 'suppliers', label: 'Suppliers and cost', owner: true, ic: 'M3 7h11v9H3zM14 10h4l3 3v3h-7' },
    { id: 'profit', label: 'Profit and expenses', owner: true, ic: 'M4 17l5-5 4 4 7-8M15 8h5v5' },
    { id: 'loyalty', label: 'Loyalty', owner: true, ic: 'M12 3l3 6 6 .9-4.5 4.3 1 6.3L12 17.5 6.5 20.5l1-6.3L3 9.9 9 9z' },
    { id: 'shipping', label: 'Shipping', owner: true, ic: 'M2 7h12v9H2zM14 10h4l4 4v2h-8' },
    { id: 'settings', label: 'Store settings', owner: true, ic: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12h2M18 12h2M12 4v2M12 18v2' },
    { id: 'reports', label: 'Reports', owner: true, ic: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6' },
    { id: 'users', label: 'Admin users', owner: true, ic: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c1-3 3-4 6-4s5 1 6 4' },
    { id: 'audit', label: 'Audit log', owner: true, ic: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5' },
  ];
  const TITLES = Object.fromEntries(NAV.filter((n) => n.id).map((n) => [n.id, n.label]));
  TITLES.products = 'Products';
  TITLES['product-new'] = 'New product';
  TITLES['product'] = 'Product';
  TITLES.order = 'Order';
  TITLES.customer = 'Customer';

  const ORDER_STATUSES = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
  const GARMENTS = ['tee', 'hoodie', 'sweat', 'cargo', 'jogger', 'cap', 'tote', 'beanie'];
  const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

  const S = { csrf: '', admin: null, cats: [], orders: { rows: [], sort: { key: 'createdAt', dir: -1 } }, products: { rows: [] }, inv: { rows: [] } };

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const egp = (n) => 'EGP ' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const dt = (s) => (s ? new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const day = (s) => (s ? new Date(s).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : '');
  const label = (k) => String(k).replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const isOwner = () => S.admin && S.admin.role === 'owner';
  const pill = (text, tone) => `<span class="pill ${tone || ''}">${esc(text)}</span>`;
  const statusTone = (s) => ({ Delivered: 'good', Cancelled: 'bad', Pending: 'warn', Processing: 'warn', active: 'good', draft: 'warn', archived: 'bad', low_stock: 'warn', out_of_stock: 'bad', in_stock: 'good', approved: 'good', rejected: 'bad', open: 'warn', in_progress: 'warn', closed: 'good', pending: 'warn' }[s] || '');
  const cleanForm = (form) => {
    const out = {};
    for (const el of $$('[name]', form)) {
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else if (el.type === 'number') { if (el.value !== '') out[el.name] = Number(el.value); }
      else if (el.value !== '') out[el.name] = el.value;
      else out[el.name] = null;
    }
    return out;
  };
  const opt = (list, cur) => list.map((v) => `<option value="${esc(v.value ?? v)}" ${String(v.value ?? v) === String(cur ?? '') ? 'selected' : ''}>${esc(v.label ?? v)}</option>`).join('');

  async function api(method, url, body) {
    const headers = { accept: 'application/json' };
    const opts = { method, headers, credentials: 'same-origin' };
    if (method !== 'GET') {
      headers['content-type'] = 'application/json';
      headers['x-csrf-token'] = S.csrf;
      opts.body = JSON.stringify(body === undefined ? {} : body);
    }
    const res = await fetch(url, opts);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || 'Something went wrong. Please try again.');
      err.status = res.status;
      err.code = data && data.error ? data.error.code : '';
      err.details = data && data.error ? data.error.details : null;
      if (res.status === 401 && url.startsWith('/api/admin') && url !== '/api/admin/login') showLogin();
      throw err;
    }
    return data;
  }

  let toastTimer = null;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, 3800);
  }
  const errText = (e) => e.message || 'Something went wrong. Please try again.';

  function openModal(title, html) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    $('#modal').hidden = false;
    const first = $('#modal-body input, #modal-body select, #modal-body textarea, #modal-body button');
    if (first) first.focus();
  }
  function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }

  function setView(html, title) {
    $('#view').innerHTML = html;
    if (title) $('#title').textContent = title;
  }
  const loading = () => setView('<div class="loading">Loading...</div>');

  // ---------- boot and auth ----------
  function show(id) {
    for (const s of ['boot', 'login', 'shell']) $('#' + s).hidden = s !== id;
  }
  function showLogin() {
    S.admin = null;
    show('login');
    $('#login-form').reset();
    $('#login-err').hidden = true;
    $('#login-form [name=email]').focus();
  }

  async function refreshCsrf() {
    const s = await api('GET', '/api/session');
    S.csrf = s.csrf;
  }

  async function boot() {
    show('boot');
    try {
      await refreshCsrf();
      const r = await api('GET', '/api/admin/session');
      S.admin = r.admin;
      enterShell();
    } catch (e) {
      showLogin();
    }
  }

  function enterShell() {
    show('shell');
    $('#who').textContent = `${S.admin.name} (${S.admin.role})`;
    buildNav();
    route();
  }

  function buildNav() {
    const owner = isOwner();
    const html = NAV.filter((n) => owner || !n.owner).map((n) => {
      if (n.grp) return owner && n.owner && n.grp === 'Owner' ? `<div class="grp">${esc(n.grp)}</div>` : (n.grp === 'Owner' ? '' : `<div class="grp">${esc(n.grp)}</div>`);
      return `<a href="#/${n.id}" data-nav="${n.id}" title="${esc(n.label)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${n.ic}"/></svg><span>${esc(n.label)}</span></a>`;
    }).join('');
    $('#nav').innerHTML = html;
  }

  function allowed(sec) {
    if (isOwner()) return true;
    return STAFF_SECTIONS.includes(sec) && !OWNER_ONLY.includes(sec);
  }

  // ---------- router ----------
  async function route() {
    if (!S.admin) return;
    const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    const sec = parts[0] || 'overview';
    const arg = parts[1];
    closeNav();
    $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === sec || (sec === 'products' && a.dataset.nav === 'products') || (sec === 'orders' && a.dataset.nav === 'orders') || (sec === 'customers' && a.dataset.nav === 'customers')));
    if (!allowed(sec)) {
      setView('<div class="empty">This page is not available for your role.</div>', 'Not available');
      return;
    }
    const views = {
      overview: vOverview, analytics: vAnalytics, orders: vOrders, customers: vCustomers, products: vProducts,
      categories: vCategories, inventory: vInventory, coupons: vCoupons, reviews: vReviews, support: vSupport,
      content: vContent, 'customer-experience': vCustomerExperience, suppliers: vSuppliers, profit: vProfit,
      loyalty: vLoyalty, shipping: vShipping, settings: vSettings, reports: vReports, users: vUsers, audit: vAudit,
    };
    try {
      if (sec === 'orders' && arg) return await vOrder(arg);
      if (sec === 'customers' && arg) return await vCustomer(arg);
      if (sec === 'products' && arg === 'new') return await vProductEdit(null);
      if (sec === 'products' && arg) return await vProductEdit(arg);
      const fn = views[sec];
      if (!fn) { setView('<div class="empty">Page not found.</div>', 'Not found'); return; }
      await fn();
    } catch (e) {
      if (e.status === 401) return;
      setView(`<div class="card"><p class="err">${esc(errText(e))}</p><button class="btn ghost" data-act="reload">Try again</button></div>`);
    }
  }

  function go(hash) { location.hash = hash; }

  // ---------- shared UI pieces ----------
  function barChart(rows, key, labelKey) {
    if (!rows.length) return '<div class="empty">No orders in this range yet. Charts only show real orders.</div>';
    const W = 640, H = 230, L = 46, B = 40, T = 12;
    const max = Math.max(1, ...rows.map((r) => Number(r[key]) || 0));
    const plotH = H - B - T;
    const slot = (W - L - 8) / rows.length;
    const bw = Math.max(4, slot * 0.7);
    const step = Math.max(1, Math.ceil(rows.length / 8));
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const y = T + plotH - (plotH * i) / 4;
      const v = (max * i) / 4;
      g += `<line class="grid-l" x1="${L}" x2="${W - 8}" y1="${y}" y2="${y}"/><text class="axis" x="${L - 6}" y="${y + 4}" text-anchor="end">${esc(Math.round(v).toLocaleString('en-US'))}</text>`;
    }
    rows.forEach((r, i) => {
      const v = Number(r[key]) || 0;
      const h = (v / max) * plotH;
      const x = L + i * slot + (slot - bw) / 2;
      const y = T + plotH - h;
      g += `<rect class="bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"><title>${esc(r[labelKey])}: ${esc(v.toLocaleString('en-US'))}</title></rect>`;
      if (i % step === 0) g += `<text class="axis" x="${(x + bw / 2).toFixed(1)}" y="${H - 14}" text-anchor="middle">${esc(String(r[labelKey]).slice(0, 10))}</text>`;
    });
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${g}</svg>`;
  }

  function hbars(rows, labelKey, valueKey, fmt) {
    if (!rows.length) return '<div class="empty">No data in this range yet.</div>';
    const max = Math.max(1, ...rows.map((r) => Number(r[valueKey]) || 0));
    return `<div class="bars-h">${rows.map((r) => `<div class="row"><span>${esc(r[labelKey])}</span><div class="track"><div class="fill" style="width:${((Number(r[valueKey]) || 0) / max * 100).toFixed(1)}%"></div></div><span class="num">${esc(fmt ? fmt(r[valueKey]) : num(r[valueKey]))}</span></div>`).join('')}</div>`;
  }

  function table(cols, rows, empty) {
    if (!rows.length) return `<div class="empty">${esc(empty || 'Nothing here yet.')}</div>`;
    return `<div class="table-wrap"><table><thead><tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}">${c.head}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''}">${c.cell(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function kpis(items) {
    return `<div class="kpis">${items.map((k) => `<div class="kpi"><div class="l">${esc(k.label)}</div><div class="v">${k.value}</div>${k.sub ? `<div class="muted" style="font-size:12px;margin-top:4px">${esc(k.sub)}</div>` : ''}</div>`).join('')}</div>`;
  }

  // ---------- overview ----------
  async function vOverview() {
    loading();
    const [o, sup] = await Promise.all([api('GET', '/api/admin/overview'), Promise.resolve(null)]);
    const inv = o.inventory || {};
    const counts = o.statusCounts || {};
    const items = [
      { label: 'Orders, last 7 days', value: num(o.last7Days.orders), sub: egp(o.last7Days.revenue) + ' revenue' },
      { label: 'Orders, last 30 days', value: num(o.last30Days.orders), sub: egp(o.last30Days.revenue) + ' revenue' },
      { label: 'Open support requests', value: num(o.openSupport) },
      { label: 'Reviews waiting', value: num(o.pendingReviews) },
      { label: 'Customers', value: num(o.customers) },
      { label: 'Low stock items', value: num(inv.lowStock), sub: num(inv.outOfStock) + ' out of stock' },
    ];
    if (inv.valueAtCost !== undefined) items.push({ label: 'Stock value at cost', value: egp(inv.valueAtCost), sub: 'Owner only' });
    if (inv.variantsWithoutCost !== undefined) items.push({ label: 'Items without cost', value: num(inv.variantsWithoutCost), sub: 'Add cost to get real profit' });
    setView(`
      ${kpis(items)}
      <div class="two">
        <div class="card"><h2>Orders by status</h2>
          <div class="actions">${ORDER_STATUSES.map((s) => `<a class="pill ${statusTone(s)}" href="#/orders?status=${s}">${esc(s)}: ${num(counts[s] || 0)}</a>`).join('')}</div>
          <p class="muted" style="margin-top:14px">Start with new orders. Confirm them, then update the status as they ship.</p>
          <div class="actions" style="margin-top:12px"><a class="btn" href="#/orders">Open orders</a><a class="btn ghost" href="#/support">Support</a><a class="btn ghost" href="#/reviews">Reviews</a></div>
        </div>
        <div class="card"><h2>Quick links</h2>
          <div class="actions"><a class="btn ghost" href="#/products/new">Add product</a><a class="btn ghost" href="#/inventory">Stock</a><a class="btn ghost" href="#/analytics">Analytics</a><a class="btn ghost" href="#/content">Edit website text</a></div>
        </div>
      </div>`, 'Overview');
  }

  // ---------- analytics ----------
  async function vAnalytics() {
    setView(`
      <div class="card">
        <form class="toolbar" data-form="analytics" id="an-form">
          <label>Period<select name="grain"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
          <label>Last<select name="days"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="365">12 months</option><option value="3650">All time (up to 10 years)</option></select></label>
          <label>From (optional)<input type="date" name="from"></label>
          <label>To (optional)<input type="date" name="to"></label>
          <button class="btn" type="submit">Apply</button>
        </form>
        <p class="muted" style="font-size:12px;margin:0">Cancelled orders are not counted. From and To override the Last setting when both are filled in.</p>
      </div>
      <div id="an-out"><div class="loading">Loading...</div></div>`, 'Analytics');
    await loadAnalytics();
  }

  async function loadAnalytics() {
    const form = $('#an-form');
    if (!form) return;
    const q = new URLSearchParams();
    const grain = form.grain.value; q.set('grain', grain);
    if (form.from.value && form.to.value) { q.set('from', form.from.value); q.set('to', form.to.value); }
    else q.set('days', form.days.value);
    const out = $('#an-out');
    out.innerHTML = '<div class="loading">Loading...</div>';
    try {
      const a = await api('GET', '/api/admin/analytics?' + q.toString());
      const t = a.totals || {};
      out.innerHTML = `
        ${kpis([
          { label: 'Orders', value: num(t.orders) },
          { label: 'Revenue', value: egp(t.revenue), sub: 'Including shipping, after discounts' },
          { label: 'Units sold', value: num(t.units) },
          { label: 'Average order', value: egp(t.averageOrder) },
        ])}
        <div class="card"><h2>Revenue by ${esc(a.grain)} period</h2>${barChart(a.periods || [], 'revenue', 'period')}</div>
        <div class="two">
          <div class="card"><h2>Best sellers</h2>${table([
            { head: 'Product', cell: (r) => esc(r.name) },
            { head: 'Units', num: true, cell: (r) => num(r.units) },
            { head: 'Revenue', num: true, cell: (r) => egp(r.revenue) },
          ], a.topProducts || [], 'No sales in this range yet.')}</div>
          <div class="card"><h2>Sales by category</h2>${table([
            { head: 'Category', cell: (r) => esc(r.category) },
            { head: 'Units', num: true, cell: (r) => num(r.units) },
            { head: 'Revenue', num: true, cell: (r) => egp(r.revenue) },
          ], a.categories || [], 'No sales in this range yet.')}</div>
        </div>
        <div class="two">
          <div class="card"><h2>Orders by period</h2>${table([
            { head: 'Period', cell: (r) => esc(r.period) },
            { head: 'Orders', num: true, cell: (r) => num(r.orders) },
            { head: 'Revenue', num: true, cell: (r) => egp(r.revenue) },
          ], a.periods || [], 'No orders in this range yet.')}</div>
          <div class="card"><h2>Orders by governorate</h2>${hbars(a.governorates || [], 'governorate', 'orders')}</div>
        </div>`;
    } catch (e) {
      out.innerHTML = `<div class="card"><p class="err">${esc(errText(e))}</p></div>`;
    }
  }

  // ---------- orders ----------
  function orderFilterHtml(f) {
    return `<form class="toolbar" data-form="orders-filter">
      <label>Search<input name="q" value="${esc(f.q || '')}" placeholder="Reference, name, phone, email"></label>
      <label>Status<select name="status"><option value="">All</option>${opt(ORDER_STATUSES, f.status)}</select></label>
      <label>From<input type="date" name="from" value="${esc(f.from || '')}"></label>
      <label>To<input type="date" name="to" value="${esc(f.to || '')}"></label>
      <button class="btn" type="submit">Filter</button>
      <a class="btn ghost" data-csv="orders" href="#" id="orders-csv">Download CSV</a>
    </form>`;
  }

  async function vOrders() {
    const hash = new URLSearchParams(location.hash.split('?')[1] || '');
    const f = { q: '', status: hash.get('status') || '', from: '', to: '' };
    setView(`<div class="card" id="orders-card">${orderFilterHtml(f)}<div id="orders-table"><div class="loading">Loading...</div></div></div>`, 'Orders');
    await loadOrders(f);
  }

  function ordersQuery(form) {
    const q = new URLSearchParams();
    for (const k of ['q', 'status', 'from', 'to']) if (form[k] && form[k].value) q.set(k, form[k].value);
    return q.toString();
  }

  async function loadOrders(f) {
    const q = new URLSearchParams();
    for (const k of ['q', 'status', 'from', 'to']) if (f[k]) q.set(k, f[k]);
    const rows = await api('GET', '/api/admin/orders?' + q.toString());
    S.orders.rows = rows;
    const csv = $('#orders-csv');
    if (csv) csv.href = '/api/admin/orders/export.csv' + (q.toString() ? '?' + q.toString() : '');
    renderOrdersTable();
  }

  function renderOrdersTable() {
    const { rows, sort } = S.orders;
    const sorted = [...rows].sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
    });
    const th = (key, head, num) => `<th class="${num ? 'num' : ''}"><button data-act="order-sort" data-key="${key}" aria-label="Sort by ${esc(head)}">${esc(head)}${sort.key === key ? (sort.dir > 0 ? ' &#9650;' : ' &#9660;') : ''}</button></th>`;
    const body = sorted.length ? `<div class="table-wrap"><table><thead><tr>
      ${th('reference', 'Reference')}${th('createdAt', 'Date')}${th('fullName', 'Customer')}${th('governorate', 'Governorate')}${th('units', 'Units', true)}${th('total', 'Total', true)}${th('status', 'Status')}
      </tr></thead><tbody>${sorted.map((o) => `<tr>
        <td><a href="#/orders/${o.id}">${esc(o.reference)}</a></td>
        <td>${esc(dt(o.createdAt))}</td>
        <td>${esc(o.fullName)}<div class="muted" style="font-size:12px">${esc(o.phone)}</div></td>
        <td>${esc(o.governorate)}</td>
        <td class="num">${num(o.units)}</td>
        <td class="num">${egp(o.total)}</td>
        <td>${pill(o.status, statusTone(o.status))}</td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty">No orders match these filters.</div>';
    $('#orders-table').innerHTML = body + `<p class="muted" style="font-size:12px;margin-top:10px">Shows up to 200 orders. Use Download CSV for the full list.</p>`;
  }

  async function vOrder(id) {
    loading();
    const o = await api('GET', '/api/admin/orders/' + encodeURIComponent(id));
    const owner = isOwner();
    const next = o.allowedNext || [];
    const closed = ['Delivered', 'Cancelled'].includes(o.status);
    setView(`
      <p><a href="#/orders">&larr; All orders</a></p>
      <div class="two">
        <div class="card"><h2>${esc(o.reference)} ${pill(o.status, statusTone(o.status))}</h2>
          <dl class="kv">
            <dt>Placed</dt><dd>${esc(dt(o.createdAt))}</dd>
            <dt>Customer</dt><dd>${esc(o.fullName)}</dd>
            <dt>Phone</dt><dd>${esc(o.phone)}</dd>
            <dt>Email</dt><dd>${esc(o.email || '')}</dd>
            <dt>Address</dt><dd>${esc([o.street, o.city, o.governorate].filter(Boolean).join(', '))}${o.details ? '<br>' + esc(o.details) : ''}</dd>
            <dt>Customer note</dt><dd>${esc(o.customerNote || '')}</dd>
            <dt>Payment</dt><dd>${esc(o.paymentMethod)} (${esc(o.paymentStatus)})</dd>
            <dt>Coupon</dt><dd>${esc(o.couponCode || '')}</dd>
            <dt>Estimated delivery</dt><dd>${esc(day(o.estFrom))}${o.estTo ? ' to ' + esc(day(o.estTo)) : ''}</dd>
          </dl>
        </div>
        <div class="card"><h2>Totals</h2>
          <dl class="kv">
            <dt>Items</dt><dd>${egp(o.subtotal)}</dd>
            <dt>Shipping</dt><dd>${egp(o.shipping)}</dd>
            <dt>Discount</dt><dd>- ${egp(o.discount)}</dd>
            <dt>Total</dt><dd><strong>${egp(o.total)}</strong></dd>
            ${owner ? `<dt>Gross profit (estimated)</dt><dd>${o.grossProfit === null || o.grossProfit === undefined ? 'Not known, some items have no cost' : egp(o.grossProfit)}</dd>` : ''}
          </dl>
        </div>
      </div>
      <div class="card"><h2>Items</h2>${table([
        { head: 'Item', cell: (r) => `${esc(r.name)}<div class="muted" style="font-size:12px">${esc([r.size, r.color, r.sku].filter(Boolean).join(' / '))}</div>` },
        { head: 'Qty', num: true, cell: (r) => num(r.qty) },
        { head: 'Unit price', num: true, cell: (r) => egp(r.unitPrice) },
        ...(owner ? [{ head: 'Unit cost', num: true, cell: (r) => (r.unitCost === null || r.unitCost === undefined ? 'Not set' : egp(r.unitCost)) }] : []),
        { head: 'Line total', num: true, cell: (r) => egp(r.lineTotal) },
      ], o.items || [])}</div>
      <div class="two">
        <div class="card"><h2>Update status</h2>
          ${closed ? '<p class="muted">This order is closed. No more status changes.</p>' : next.length ? `
          <label>Note for the customer history (optional)<textarea id="order-note" maxlength="300"></textarea></label>
          <div class="actions">${next.map((s) => `<button class="btn ${s === 'Cancelled' ? 'danger' : 'ghost'}" data-act="order-status" data-id="${o.id}" data-status="${esc(s)}" ${s === 'Cancelled' ? 'data-cancel="1"' : ''}>Mark as ${esc(s)}</button>`).join('')}</div>` : '<p class="muted">No next step for this order.</p>'}
        </div>
        <div class="card"><h2>Internal note</h2>
          <form data-form="order-note" data-id="${o.id}">
            <label>Note for the team<textarea name="note" required maxlength="500">${esc(o.adminNotes || '')}</textarea></label>
            <div class="form-actions"><button class="btn" type="submit">Save note</button></div>
          </form>
          ${closed ? '' : `<form data-form="order-cancel" data-id="${o.id}" style="margin-top:16px">
            <label>Cancel this order: reason (at least 3 letters)<input name="reason" minlength="3" maxlength="200" required></label>
            <div class="form-actions"><button class="btn danger" type="submit">Cancel order and return stock</button></div>
          </form>`}
        </div>
      </div>
      <div class="card"><h2>History</h2>${table([
        { head: 'When', cell: (r) => esc(dt(r.at)) },
        { head: 'Status', cell: (r) => esc(r.status) },
        { head: 'Note', cell: (r) => esc(r.note || '') },
        { head: 'By', cell: (r) => esc(r.actor || '') },
      ], o.history || [], 'No history yet.')}</div>`, 'Order ' + o.reference);
  }

  // ---------- customers ----------
  async function vCustomers() {
    setView(`<div class="card"><form class="toolbar" data-form="customers-search"><label>Search<input name="q" placeholder="Name, email or phone"></label><button class="btn" type="submit">Search</button></form><div id="cust-table"><div class="loading">Loading...</div></div></div>`, 'Customers');
    await loadCustomers('');
  }
  async function loadCustomers(q) {
    const rows = await api('GET', '/api/admin/customers?q=' + encodeURIComponent(q || ''));
    $('#cust-table').innerHTML = table([
      { head: 'Name', cell: (r) => `<a href="#/customers/${r.id}">${esc(r.name)}</a>` },
      { head: 'Email', cell: (r) => esc(r.email) },
      { head: 'Phone', cell: (r) => esc(r.phone || '') },
      { head: 'Joined', cell: (r) => esc(day(r.createdAt)) },
      { head: 'Orders', num: true, cell: (r) => num(r.orders) },
      { head: 'Spend', num: true, cell: (r) => egp(r.spend) },
    ], rows, 'No customers found.');
  }

  async function vCustomer(id) {
    loading();
    const c = await api('GET', '/api/admin/customers/' + encodeURIComponent(id));
    setView(`
      <p><a href="#/customers">&larr; All customers</a></p>
      <div class="two">
        <div class="card"><h2>${esc(c.name)}</h2>
          <dl class="kv"><dt>Email</dt><dd>${esc(c.email)}</dd><dt>Phone</dt><dd>${esc(c.phone || '')}</dd><dt>Joined</dt><dd>${esc(day(c.createdAt))}</dd><dt>Reviews</dt><dd>${num(c.reviews)}</dd></dl>
        </div>
        <div class="card"><h2>VANTA REWARDS</h2>
          ${c.rewardsEnabled === false ? '<p class="muted">Rewards are switched off in Loyalty settings.</p>' : `
          <p>Balance: <strong>${num(c.rewardsBalance)} points</strong></p>
          <form data-form="points" data-id="${c.id}" class="toolbar">
            <label>Points (use minus to take away)<input type="number" name="delta" step="1" required></label>
            <label>Reason<input name="reason" minlength="3" maxlength="120" required></label>
            <button class="btn" type="submit">Save</button>
          </form>`}
        </div>
      </div>
      <div class="card"><h2>Orders</h2>${table([
        { head: 'Reference', cell: (r) => `<a href="#/orders/${r.id}">${esc(r.reference)}</a>` },
        { head: 'Date', cell: (r) => esc(day(r.createdAt)) },
        { head: 'Status', cell: (r) => pill(r.status, statusTone(r.status)) },
        { head: 'Total', num: true, cell: (r) => egp(r.total) },
      ], c.orders || [], 'No orders yet.')}</div>
      <div class="card"><h2>Rewards history</h2>${table([
        { head: 'Date', cell: (r) => esc(dt(r.createdAt)) },
        { head: 'Points', num: true, cell: (r) => (r.points > 0 ? '+' : '') + num(r.points) },
        { head: 'Kind', cell: (r) => esc(r.kind) },
        { head: 'Note', cell: (r) => esc(r.note || '') },
      ], c.rewards || [], 'No rewards activity yet.')}</div>`, 'Customer');
  }

  // ---------- products ----------
  async function vProducts() {
    const cats = await api('GET', '/api/admin/categories');
    S.cats = cats;
    setView(`
      <div class="card">
        <form class="toolbar" data-form="products-filter">
          <label>Search<input name="q" placeholder="Product name"></label>
          <label>Status<select name="status"><option value="">All</option>${opt(['draft', 'active', 'archived'])}</select></label>
          <label>Category<select name="category"><option value="">All</option>${opt(cats.map((c) => ({ value: c.slug, label: c.name })))}</select></label>
          <button class="btn" type="submit">Filter</button>
          <a class="btn primary" href="#/products/new">Add product</a>
        </form>
        <p class="muted" style="font-size:12px;margin:0 0 10px">Products are removed by archiving them. Archived products are hidden from the store.</p>
        <div class="bulk">
          <select id="bulk-action" aria-label="Bulk action" style="width:auto"><option value="activate">Set to active</option><option value="draft">Set to draft</option><option value="archive">Archive</option><option value="feature">Feature on home</option><option value="unfeature">Remove from featured</option></select>
          <button class="btn ghost sm" data-act="bulk-apply">Apply to selected</button>
          <span class="muted" id="bulk-count">0 selected</span>
        </div>
        <div id="prod-table"><div class="loading">Loading...</div></div>
      </div>`, 'Products');
    await loadProducts();
  }

  async function loadProducts() {
    const form = $('[data-form=products-filter]');
    const q = new URLSearchParams();
    if (form) for (const k of ['q', 'status', 'category']) if (form[k].value) q.set(k, form[k].value);
    const rows = await api('GET', '/api/admin/products?' + q.toString());
    S.products.rows = rows;
    $('#prod-table').innerHTML = table([
      { head: `<input type="checkbox" class="chk" data-chg="check-all" aria-label="Select all">`, cell: (r) => `<input type="checkbox" class="chk row-chk" data-id="${r.id}" data-chg="row-check" aria-label="Select ${esc(r.name)}">` },
      { head: '', cell: (r) => (r.image ? `<img class="thumb" src="${esc(r.image)}" alt="">` : '<span class="thumb"></span>') },
      { head: 'Name', cell: (r) => `<a href="#/products/${r.id}">${esc(r.name)}</a>${r.sample ? ' <span class="pill">sample</span>' : ''}<div class="muted" style="font-size:12px">${esc(r.category || '')}</div>` },
      { head: 'Price', num: true, cell: (r) => egp(r.price) },
      ...(isOwner() ? [{ head: 'Cost', num: true, cell: (r) => (r.cost === null || r.cost === undefined ? 'Not set' : egp(r.cost)) }] : []),
      { head: 'Stock', num: true, cell: (r) => num(r.totalStock) },
      { head: 'Sizes and colors', num: true, cell: (r) => num(r.variantCount) },
      { head: 'Status', cell: (r) => pill(r.status, statusTone(r.status)) + (r.featured ? ' <span class="pill">featured</span>' : '') },
    ], rows, 'No products match these filters.');
    updateBulkCount();
  }

  function updateBulkCount() {
    const n = $$('.row-chk:checked').length;
    const el = $('#bulk-count');
    if (el) el.textContent = n + ' selected';
  }

  function variantRow(v, idx) {
    const isNew = !v || !v.id;
    return `<tr data-vid="${v && v.id ? v.id : ''}">
      <td><input name="size" value="${esc(v ? v.size : '')}" aria-label="Size" required maxlength="20" style="min-width:70px"></td>
      <td><input name="color" value="${esc(v ? v.color : '')}" aria-label="Color" required maxlength="40" style="min-width:110px"></td>
      <td><input name="colorHex" value="${esc(v ? v.colorHex || '' : '')}" aria-label="Color code (hex)" placeholder="#000000" maxlength="7" style="min-width:100px"></td>
      <td class="num">${isNew ? `<input type="number" name="initialStock" min="0" step="1" value="0" aria-label="Starting stock" style="width:90px">` : `<span aria-label="Stock">${num(v.stock)}</span><div class="muted" style="font-size:11px">Change in Inventory</div>`}</td>
      <td><label class="row" style="margin:0"><input type="checkbox" class="chk" name="active" ${!v || v.active ? 'checked' : ''}> On</label></td>
      <td><button type="button" class="btn ghost sm" data-act="variant-remove" aria-label="Remove this size and color">Remove</button></td>
    </tr>`;
  }

  async function vProductEdit(id) {
    loading();
    const cats = S.cats.length ? S.cats : await api('GET', '/api/admin/categories');
    S.cats = cats;
    const isNew = !id;
    const p = isNew ? { status: 'draft', garment: 'tee', variants: [], images: [], price: '', compareAt: '', cost: '', featured: false } : await api('GET', '/api/admin/products/' + encodeURIComponent(id));
    const owner = isOwner();
    const variants = p.variants || [];
    setView(`
      <p><a href="#/products">&larr; All products</a></p>
      <form class="card" data-form="product" data-id="${isNew ? '' : p.id}" id="product-form">
        <h2>${isNew ? 'New product' : esc(p.name)} ${p.sample ? pill('sample', '') : ''}</h2>
        <div class="form-grid">
          <label>Name<input name="name" required maxlength="120" value="${esc(p.name || '')}"></label>
          <label>Category<select name="categoryId" required>${cats.map((c) => `<option value="${c.id}" ${String(c.id) === String(p.categoryId) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
          <label>Garment type<select name="garment">${opt(GARMENTS, p.garment)}</select></label>
          <label>Status<select name="status">${opt(['draft', 'active', 'archived'], p.status)}</select></label>
          <label>Price (EGP)<input type="number" name="price" min="0" step="1" required value="${esc(p.price ?? '')}"></label>
          <label>Compare-at price (EGP, optional)<input type="number" name="compareAt" min="0" step="1" value="${esc(p.compareAt ?? '')}"></label>
          ${owner ? `<label>Cost per item (EGP, owner only)<input type="number" name="cost" min="0" step="1" value="${esc(p.cost ?? '')}" placeholder="Leave empty if not known"></label>` : ''}
          <label class="row"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}> Feature on the home page</label>
        </div>
        <label>Description<textarea name="description" maxlength="2000">${esc(p.description || '')}</textarea></label>

        <h3 style="margin-top:8px">Sizes and colors</h3>
        <p class="muted" style="font-size:12px;margin-top:0">Each size and color is one stock item. Removing a row hides it from the store. Stock changes are made in Inventory.</p>
        <div class="table-wrap"><table id="variants"><thead><tr><th>Size</th><th>Color</th><th>Color code</th><th class="num">Stock</th><th>Active</th><th></th></tr></thead>
          <tbody>${variants.map((v, i) => variantRow(v, i)).join('')}</tbody></table></div>
        <div class="actions" style="margin-top:10px"><button type="button" class="btn ghost sm" data-act="variant-add">Add size or color</button></div>

        <div class="form-actions"><button class="btn primary" type="submit">${isNew ? 'Create product' : 'Save changes'}</button></div>
      </form>
      ${isNew ? '<p class="note">Save the product first, then you can add photos.</p>' : `
      <div class="card" style="margin-top:16px"><h2>Photos</h2>
        <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))" id="images">
          ${(p.images || []).map((im) => `<div class="card" style="padding:10px;margin:0"><img src="${esc(im.url)}" alt="${esc(im.alt || '')}" style="width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:6px;background:#1f1f1f"><div class="muted" style="font-size:12px;margin:6px 0">${esc(im.alt || 'No description')}</div><button class="btn danger sm" data-act="image-del" data-id="${im.id}">Remove photo</button></div>`).join('') || '<p class="muted">No photos yet.</p>'}
        </div>
        <form data-form="image-upload" data-id="${p.id}" class="toolbar" style="margin-top:14px">
          <label>Photo (JPG, PNG or WebP, up to 3 MB)<input type="file" name="file" accept="image/jpeg,image/png,image/webp" required></label>
          <label>Description for the photo<input name="alt" maxlength="160" placeholder="Front view, black tee"></label>
          <button class="btn" type="submit">Upload photo</button>
        </form>
      </div>
      <div class="card"><h2>Archive</h2><p class="muted">Archiving hides this product from the store. Use status Archived above, or the bulk action on the products list.</p></div>`}
    `, isNew ? 'New product' : p.name);
    S.editing = { variants };
  }

  function readVariants() {
    return $$('#variants tbody tr').map((tr) => {
      const g = (n) => tr.querySelector(`[name=${n}]`);
      const row = {
        size: g('size').value.trim(),
        color: g('color').value.trim(),
        colorHex: g('colorHex').value.trim() || null,
        active: g('active').checked,
      };
      const vid = tr.dataset.vid;
      if (vid) row.id = Number(vid);
      else if (g('initialStock')) row.initialStock = Number(g('initialStock').value || 0);
      return row;
    });
  }

  // ---------- categories ----------
  async function vCategories() {
    const rows = await api('GET', '/api/admin/categories');
    S.cats = rows;
    setView(`<div class="card"><div class="bulk"><button class="btn primary sm" data-act="cat-new">Add category</button></div>
      ${table([
        { head: 'Name', cell: (r) => esc(r.name) },
        { head: 'Link name', cell: (r) => `<span class="muted">${esc(r.slug)}</span>` },
        { head: 'Order', num: true, cell: (r) => num(r.sort) },
        { head: 'Products', num: true, cell: (r) => num(r.productCount) },
        { head: 'Shown', cell: (r) => pill(r.active ? 'shown' : 'hidden', r.active ? 'good' : '') },
        { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="cat-edit" data-id="${r.id}">Edit</button><button class="btn danger sm" data-act="cat-del" data-id="${r.id}">Delete</button></div>` },
      ], rows, 'No categories yet.')}
      <p class="muted" style="font-size:12px">A category with products cannot be deleted. Move or archive its products first.</p></div>`, 'Categories');
  }

  // ---------- inventory ----------
  async function vInventory() {
    const [sum, rows] = await Promise.all([api('GET', '/api/admin/inventory/summary'), api('GET', '/api/admin/inventory')]);
    S.inv.rows = rows;
    const sumItems = Object.entries(sum || {}).filter(([, v]) => typeof v === 'number' || typeof v === 'string').map(([k, v]) => ({ label: label(k), value: /value|cost/i.test(k) && !/without|count|variants/i.test(k) ? egp(v) : num(v) }));
    setView(`
      ${kpis(sumItems)}
      <div class="card">
        <form class="toolbar" data-form="inv-filter">
          <label>Search<input name="q" placeholder="Product, size, color or code"></label>
          <label>Status<select name="status"><option value="">All</option><option value="low_stock">Low stock</option><option value="out_of_stock">Out of stock</option></select></label>
          <button class="btn" type="submit">Filter</button>
        </form>
        <div id="inv-table"></div>
      </div>`, 'Inventory');
    renderInventory();
  }

  function renderInventory() {
    const form = $('[data-form=inv-filter]');
    const q = form ? form.q.value.trim().toLowerCase() : '';
    const st = form ? form.status.value : '';
    const rows = S.inv.rows.filter((r) => (!st || r.status === st) && (!q || [r.product, r.size, r.color, r.sku].join(' ').toLowerCase().includes(q)));
    $('#inv-table').innerHTML = table([
      { head: 'Product', cell: (r) => `<a href="#/products/${r.productId}">${esc(r.product)}</a>` },
      { head: 'Size', cell: (r) => esc(r.size) },
      { head: 'Color', cell: (r) => esc(r.color) },
      { head: 'Code', cell: (r) => `<span class="muted">${esc(r.sku)}</span>` },
      { head: 'Stock', num: true, cell: (r) => num(r.stock) },
      { head: 'Status', cell: (r) => pill(String(r.status).replace('_', ' '), statusTone(r.status)) },
      ...(isOwner() ? [{ head: 'Cost', num: true, cell: (r) => (r.cost === null || r.cost === undefined ? 'Not set' : egp(r.cost)) }] : []),
      { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="stock-adjust" data-id="${r.variantId}" data-label="${esc(r.product + ' ' + r.size + ' ' + r.color)}">Adjust</button><button class="btn ghost sm" data-act="stock-moves" data-id="${r.variantId}">History</button></div>` },
    ], rows, 'No stock items match.');
  }

  // ---------- coupons ----------
  async function vCoupons() {
    const rows = await api('GET', '/api/admin/coupons');
    S.coupons = rows;
    setView(`<div class="card"><div class="bulk"><button class="btn primary sm" data-act="coupon-new">New coupon</button></div>
      ${table([
        { head: 'Code', cell: (r) => `<strong>${esc(r.code)}</strong>${r.source && r.source !== 'manual' ? ` <span class="pill">${esc(r.source)}</span>` : ''}` },
        { head: 'Discount', cell: (r) => (r.kind === 'percent' ? r.value + '%' : egp(r.value)) },
        { head: 'Min order', num: true, cell: (r) => egp(r.minSubtotal) },
        { head: 'Valid', cell: (r) => esc([r.startsAt ? day(r.startsAt) : 'Any time', r.endsAt ? 'until ' + day(r.endsAt) : ''].join(' ')) },
        { head: 'Used', num: true, cell: (r) => num(r.usedCount) + (r.usageLimit ? ' of ' + num(r.usageLimit) : '') },
        { head: 'Active', cell: (r) => pill(r.active ? 'active' : 'off', r.active ? 'good' : '') },
        { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="coupon-edit" data-id="${r.id}">Edit</button><button class="btn danger sm" data-act="coupon-del" data-id="${r.id}">Delete</button></div>` },
      ], rows, 'No coupons yet.')}</div>`, 'Coupons');
  }

  function couponForm(c) {
    c = c || { kind: 'percent', active: true };
    const d = (x) => (x ? String(x).slice(0, 10) : '');
    return `<form data-form="coupon" data-id="${c.id || ''}">
      <div class="form-grid">
        <label>Code<input name="code" required minlength="3" maxlength="32" value="${esc(c.code || '')}" style="text-transform:uppercase"></label>
        <label>Type<select name="kind">${opt([{ value: 'percent', label: 'Percent off' }, { value: 'fixed', label: 'Fixed EGP off' }], c.kind)}</select></label>
        <label>Value<input type="number" name="value" min="1" step="1" required value="${esc(c.value ?? '')}"></label>
        <label>Minimum order (EGP)<input type="number" name="minSubtotal" min="0" step="1" value="${esc(c.minSubtotal ?? 0)}"></label>
        <label>Starts (optional)<input type="date" name="startsAt" value="${esc(d(c.startsAt))}"></label>
        <label>Ends (optional)<input type="date" name="endsAt" value="${esc(d(c.endsAt))}"></label>
        <label>Total uses allowed (optional)<input type="number" name="usageLimit" min="1" step="1" value="${esc(c.usageLimit ?? '')}"></label>
        <label>Uses per customer (optional)<input type="number" name="perCustomer" min="1" step="1" value="${esc(c.perCustomer ?? '')}"></label>
      </div>
      <label class="row"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Active</label>
      <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save coupon</button></div>
    </form>`;
  }

  // ---------- reviews ----------
  async function vReviews() {
    setView(`<div class="card"><div class="tabs" role="group" aria-label="Filter reviews">${['pending', 'approved', 'rejected', 'all'].map((s) => `<button data-act="reviews-tab" data-status="${s}" aria-pressed="${s === 'pending'}">${label(s)}</button>`).join('')}</div><div id="rev-table"><div class="loading">Loading...</div></div></div>`, 'Reviews');
    await loadReviews('pending');
  }
  async function loadReviews(status) {
    $$('[data-act=reviews-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.status === status)));
    const rows = await api('GET', '/api/admin/reviews?status=' + status);
    $('#rev-table').innerHTML = table([
      { head: 'Product', cell: (r) => esc(r.product) },
      { head: 'Rating', num: true, cell: (r) => esc(r.rating) + '/5' },
      { head: 'Review', cell: (r) => `<strong>${esc(r.title || '')}</strong><div class="muted" style="font-size:13px">${esc(r.body || '')}</div><div class="muted" style="font-size:12px">${esc(r.author || '')} &middot; ${esc(day(r.createdAt))}</div>` },
      { head: 'Status', cell: (r) => pill(r.status, statusTone(r.status)) },
      { head: '', cell: (r) => `<div class="actions">${r.status !== 'approved' ? `<button class="btn ghost sm" data-act="review" data-id="${r.id}" data-status="approved">Approve</button>` : ''}${r.status !== 'rejected' ? `<button class="btn danger sm" data-act="review" data-id="${r.id}" data-status="rejected">Reject</button>` : ''}</div>` },
    ], rows, 'No reviews in this group.');
  }

  // ---------- support ----------
  async function vSupport() {
    setView(`<div class="card"><div class="tabs" role="group" aria-label="Filter requests">${['all', 'open', 'in_progress', 'closed'].map((s) => `<button data-act="support-tab" data-status="${s}" aria-pressed="${s === 'all'}">${label(s)}</button>`).join('')}</div><div id="sup-table"><div class="loading">Loading...</div></div></div>`, 'Support');
    await loadSupport('all');
  }
  async function loadSupport(status) {
    $$('[data-act=support-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.status === status)));
    const rows = await api('GET', '/api/admin/support?status=' + status);
    $('#sup-table').innerHTML = table([
      { head: 'Date', cell: (r) => esc(dt(r.createdAt)) },
      { head: 'Customer', cell: (r) => `${esc(r.name)}<div class="muted" style="font-size:12px">${esc(r.email || '')} ${esc(r.phone || '')}</div>` },
      { head: 'Topic', cell: (r) => `${esc(r.topic || '')}${r.orderReference ? `<div class="muted" style="font-size:12px">Order ${esc(r.orderReference)}</div>` : ''}` },
      { head: 'Message', cell: (r) => `<div style="max-width:360px;white-space:pre-wrap">${esc(r.message)}</div>` },
      { head: 'Status', cell: (r) => `<label style="margin:0"><span class="sr">Status</span><select data-chg="support-status" data-id="${r.id}" style="width:auto">${opt([{ value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In progress' }, { value: 'closed', label: 'Closed' }], r.status)}</select></label>` },
    ], rows, 'No requests in this group.');
  }

  // ---------- content ----------
  async function vContent() {
    const c = await api('GET', '/api/admin/content');
    const v = (k, f, d = '') => ((c[k] || {})[f] ?? d);
    const faq = Array.isArray(c.faq) ? c.faq : [];
    setView(`
      <div class="note">These texts show on the store. Sample text is marked as sample. Replace it before you launch.</div>
      <form class="card" data-form="content" data-key="announcement"><h2>Announcement bar</h2>
        <label>Text<input name="text" maxlength="200" value="${esc(v('announcement', 'text'))}"></label>
        <div class="form-actions"><button class="btn" type="submit">Save announcement</button></div></form>
      <form class="card" data-form="content" data-key="hero"><h2>Home page top</h2>
        <label>Small line above the title<input name="eyebrow" maxlength="80" value="${esc(v('hero', 'eyebrow'))}"></label>
        <label>Title<input name="title" maxlength="80" value="${esc(v('hero', 'title'))}"></label>
        <label>Short text<textarea name="lede" maxlength="300">${esc(v('hero', 'lede'))}</textarea></label>
        <div class="form-actions"><button class="btn" type="submit">Save home text</button></div></form>
      <form class="card" data-form="content" data-key="about"><h2>About page</h2>
        <label>Title<input name="title" maxlength="80" value="${esc(v('about', 'title'))}"></label>
        <label>Story<textarea name="body" maxlength="4000" style="min-height:160px">${esc(v('about', 'body'))}</textarea></label>
        <div class="form-actions"><button class="btn" type="submit">Save about page</button></div></form>
      <form class="card" data-form="content" data-key="footer"><h2>Footer note</h2>
        <label>Note<textarea name="note" maxlength="300">${esc(v('footer', 'note'))}</textarea></label>
        <div class="form-actions"><button class="btn" type="submit">Save footer note</button></div></form>
      <form class="card" data-form="content" data-key="policies"><h2>Returns and shipping policy</h2>
        <label>Returns<textarea name="returns" maxlength="4000" style="min-height:120px">${esc(v('policies', 'returns'))}</textarea></label>
        <label>Shipping<textarea name="shipping" maxlength="4000" style="min-height:120px">${esc(v('policies', 'shipping'))}</textarea></label>
        <div class="form-actions"><button class="btn" type="submit">Save policies</button></div></form>
      <form class="card" data-form="content" data-key="faq" id="faq-form"><h2>Help and FAQ</h2>
        <div id="faq-rows">${faq.map((f) => faqRow(f)).join('')}</div>
        <div class="actions" style="margin:10px 0"><button type="button" class="btn ghost sm" data-act="faq-add">Add question</button></div>
        <div class="form-actions"><button class="btn" type="submit">Save FAQ</button></div></form>`, 'Website content');
  }
  function faqRow(f) {
    return `<div class="card faq-row" style="padding:12px;margin-bottom:10px"><label>Question<input name="q" maxlength="200" value="${esc(f.q || '')}"></label><label>Answer<textarea name="a" maxlength="1000">${esc(f.a || '')}</textarea></label><button type="button" class="btn danger sm" data-act="faq-del">Remove</button></div>`;
  }

  // ---------- customer experience ----------
  async function vCustomerExperience() {
    const c = await api('GET', '/api/admin/customer-experience');
    setView(`${kpis([
      { label: 'Reviews waiting', value: num(c.pendingReviews) },
      { label: 'Open support requests', value: num(c.openSupport) },
      { label: 'Loyalty rewards', value: c.loyaltyEnabled ? 'On' : 'Off' },
      { label: 'Product reviews', value: c.reviewsEnabled ? 'On' : 'Off' },
    ])}
    <div class="card"><h2>What to do next</h2><div class="actions"><a class="btn ghost" href="#/reviews">Check reviews</a><a class="btn ghost" href="#/support">Answer support</a><a class="btn ghost" href="#/customers">Customers</a></div></div>`, 'Customer experience');
  }

  // ---------- owner: suppliers and cost ----------
  async function vSuppliers() {
    const [sup, ov] = await Promise.all([api('GET', '/api/admin/suppliers'), api('GET', '/api/admin/overview')]);
    const inv = ov.inventory || {};
    setView(`
      ${kpis([
        { label: 'Stock value at cost', value: egp(inv.valueAtCost) },
        { label: 'Items without cost', value: num(inv.variantsWithoutCost), sub: 'Set cost to get real profit' },
        { label: 'Suppliers', value: num(sup.length) },
      ])}
      <div class="card"><h2>Suppliers</h2>
        <div class="bulk"><button class="btn primary sm" data-act="supplier-new">Add supplier</button></div>
        ${table([
          { head: 'Name', cell: (r) => esc(r.name) },
          { head: 'Contact', cell: (r) => esc(r.contact || '') },
          { head: 'Notes', cell: (r) => esc(r.notes || '') },
          { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="supplier-edit" data-id="${r.id}">Edit</button><button class="btn danger sm" data-act="supplier-del" data-id="${r.id}">Delete</button></div>` },
        ], sup, 'No suppliers yet.')}
      </div>
      <div class="note">Cost per item is set on each product. Landed cost (shipping and duty) is not tracked yet, so cost is the purchase cost only.</div>`, 'Suppliers and cost');
  }

  // ---------- owner: profit ----------
  async function vProfit() {
    const days = S.profitDays || 30;
    const [p, ex] = await Promise.all([api('GET', '/api/admin/profit?days=' + days), api('GET', '/api/admin/expenses')]);
    S.expenses = ex;
    const basisLabel = p.basis === 'actual' ? 'Actual: every sold item has a cost' : 'Estimated: some sold items have no cost';
    setView(`
      <div class="card"><div class="toolbar"><label>Period<select data-chg="profit-days">${[7, 30, 90, 365].map((d) => `<option value="${d}" ${d === days ? 'selected' : ''}>Last ${d} days</option>`).join('')}</select></label></div>
        <p><span class="pill ${p.basis === 'actual' ? 'good' : 'warn'}">${esc(basisLabel)}</span></p>
        ${p.linesWithoutCost ? `<p class="muted">${num(p.linesWithoutCost)} sold lines have no cost, so their cost counts as zero.</p>` : ''}
      </div>
      ${kpis([
        { label: 'Revenue (no shipping)', value: egp(p.revenueExShipping) },
        { label: 'Discounts', value: egp(p.discounts) },
        { label: 'Cost of goods', value: egp(p.cogs) },
        { label: 'Gross profit', value: egp(p.grossProfit) },
        { label: 'Expenses', value: egp(p.expenses) },
        { label: 'Net profit', value: egp(p.netProfit) },
      ])}
      <div class="card"><h2>Expenses</h2>
        <div class="bulk"><button class="btn primary sm" data-act="expense-new">Add expense</button></div>
        ${table([
          { head: 'Date', cell: (r) => esc(day(r.incurredOn)) },
          { head: 'Label', cell: (r) => esc(r.label) },
          { head: 'Category', cell: (r) => esc(r.category) },
          { head: 'Amount', num: true, cell: (r) => egp(r.amount) },
          { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="expense-edit" data-id="${r.id}">Edit</button><button class="btn danger sm" data-act="expense-del" data-id="${r.id}">Delete</button></div>` },
        ], ex, 'No expenses recorded.')}
      </div>
      <p class="note">${esc(p.note || '')}</p>`, 'Profit and expenses');
  }

  // ---------- owner: loyalty ----------
  async function vLoyalty() {
    const s = await api('GET', '/api/admin/settings');
    setView(`
      <form class="card" data-form="settings-patch" data-fields="loyalty_enabled,points_earn_per_egp,points_expiry_days,points_per_redeem,redeem_value_egp">
        <h2>VANTA REWARDS</h2>
        <p class="muted">Points are only given for delivered orders and only from real orders. Nothing is shown to customers as a balance until they earn points.</p>
        <div class="form-grid">
          <label class="row"><input type="checkbox" name="loyalty_enabled" ${s.loyalty_enabled ? 'checked' : ''}> Rewards on</label>
          <label>Points per EGP spent<input type="number" name="points_earn_per_egp" min="0" step="1" value="${esc(s.points_earn_per_egp ?? 10)}"></label>
          <label>Points expire after (days, 30 to 1825)<input type="number" name="points_expiry_days" min="30" max="1825" step="1" value="${esc(s.points_expiry_days ?? 365)}"></label>
          <label>Points needed per redeem<input type="number" name="points_per_redeem" min="1" step="1" value="${esc(s.points_per_redeem ?? 100)}"></label>
          <label>EGP off per redeem<input type="number" name="redeem_value_egp" min="1" step="1" value="${esc(s.redeem_value_egp ?? 10)}"></label>
        </div>
        <div class="form-actions"><button class="btn primary" type="submit">Save rewards settings</button></div>
      </form>`, 'Loyalty');
  }

  // ---------- owner: shipping ----------
  async function vShipping() {
    const rows = await api('GET', '/api/admin/shipping');
    setView(`<div class="card"><p class="muted">Fee, delivery days and on or off for each governorate. Changes apply to new orders only.</p>
      <div class="table-wrap"><table><thead><tr><th>Governorate</th><th class="num">Fee (EGP)</th><th class="num">Min days</th><th class="num">Max days</th><th>On</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-code="${esc(r.code)}">
        <td>${esc(r.nameEn)}<div class="muted" style="font-size:12px" dir="rtl">${esc(r.nameAr || '')}</div></td>
        <td class="num"><input type="number" min="0" step="1" name="fee" value="${esc(r.fee)}" aria-label="Fee for ${esc(r.nameEn)}" style="width:110px"></td>
        <td class="num"><input type="number" min="0" max="60" step="1" name="minDays" value="${esc(r.minDays)}" aria-label="Minimum days for ${esc(r.nameEn)}" style="width:90px"></td>
        <td class="num"><input type="number" min="0" max="60" step="1" name="maxDays" value="${esc(r.maxDays)}" aria-label="Maximum days for ${esc(r.nameEn)}" style="width:90px"></td>
        <td><input type="checkbox" class="chk" name="enabled" ${r.enabled ? 'checked' : ''} aria-label="On for ${esc(r.nameEn)}"></td>
        <td><button class="btn ghost sm" data-act="rate-save" data-code="${esc(r.code)}">Save</button></td>
      </tr>`).join('')}
      </tbody></table></div></div>`, 'Shipping');
  }

  // ---------- owner: settings ----------
  async function vSettings() {
    const s = await api('GET', '/api/admin/settings');
    const bf = s.branding_flags || {};
    const flags = [
      ['logo_final', 'Final logo is ready'],
      ['brand_name_checked', 'Brand name checked'],
      ['domain_connected', 'Domain is connected'],
      ['social_handles_set', 'Social media handles set'],
      ['legal_pages_reviewed', 'Legal pages reviewed'],
    ];
    setView(`
      <form class="card" data-form="settings-patch" data-fields="store_name,tagline,free_shipping_threshold,cod_enabled,whatsapp_number,support_email,reviews_enabled,low_stock_threshold,shipping_note,branding_flags">
        <h2>Store details</h2>
        <div class="form-grid">
          <label>Store name<input name="store_name" maxlength="80" value="${esc(s.store_name || '')}"></label>
          <label>Tagline<input name="tagline" maxlength="120" value="${esc(s.tagline || '')}"></label>
          <label>Free shipping from (EGP)<input type="number" name="free_shipping_threshold" min="0" step="1" value="${esc(s.free_shipping_threshold ?? 0)}"></label>
          <label>Support email<input type="email" name="support_email" maxlength="120" value="${esc(s.support_email || '')}"></label>
          <label>WhatsApp number (digits with country code, 8 to 15 digits)<input name="whatsapp_number" inputmode="numeric" pattern="[0-9]{8,15}" value="${esc(s.whatsapp_number || '')}" placeholder="Leave empty to hide the WhatsApp button"></label>
          <label>Low stock alert at (units)<input type="number" name="low_stock_threshold" min="0" step="1" value="${esc(s.low_stock_threshold ?? 3)}"></label>
        </div>
        <label>Shipping note shown to customers<textarea name="shipping_note" maxlength="300">${esc(s.shipping_note || '')}</textarea></label>
        <div class="bool" style="margin:6px 0 12px">
          <label class="row"><input type="checkbox" name="cod_enabled" ${s.cod_enabled ? 'checked' : ''}> Cash on delivery on</label>
          <label class="row"><input type="checkbox" name="reviews_enabled" ${s.reviews_enabled ? 'checked' : ''}> Product reviews on</label>
        </div>
        <h3>Launch checklist</h3>
        <p class="muted" style="font-size:12px;margin-top:0">These are for your own tracking. They do not change how the store works.</p>
        <div class="form-grid">${flags.map(([k, t]) => `<label class="row"><input type="checkbox" name="bf_${k}" ${bf[k] ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
        <div class="form-actions"><button class="btn primary" type="submit">Save settings</button></div>
      </form>
      <div class="note">Email and WhatsApp messages to customers are only sent after the developer connects a provider. Until then the store does not claim they were sent.</div>`, 'Store settings');
  }

  // ---------- owner: reports ----------
  async function vReports() {
    setView(`
      <div class="two">
        <div class="card"><h2>Orders CSV</h2><p class="muted">All orders, for Excel. Set the dates to limit the list.</p>
          <form data-form="report-csv" class="toolbar"><label>From<input type="date" name="from"></label><label>To<input type="date" name="to"></label><button class="btn" type="submit">Download</button></form></div>
        <div class="card"><h2>Printable report</h2><p class="muted">Opens a page you can print or save as PDF.</p>
          <form data-form="report-print" class="toolbar"><label>Period<select name="days"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select></label><button class="btn" type="submit">Open report</button></form></div>
      </div>`, 'Reports');
  }

  // ---------- owner: users ----------
  async function vUsers() {
    const rows = await api('GET', '/api/admin/users');
    S.users = rows;
    setView(`<div class="card"><div class="bulk"><button class="btn primary sm" data-act="user-new">Add admin user</button></div>
      ${table([
        { head: 'Name', cell: (r) => esc(r.name) },
        { head: 'Email', cell: (r) => esc(r.email) },
        { head: 'Role', cell: (r) => esc(r.role) },
        { head: 'Active', cell: (r) => pill(r.active ? 'active' : 'off', r.active ? 'good' : 'bad') },
        { head: 'Last sign in', cell: (r) => esc(dt(r.lastLoginAt) || 'Never') },
        { head: '', cell: (r) => `<div class="actions"><button class="btn ghost sm" data-act="user-edit" data-id="${r.id}">Edit</button><button class="btn ghost sm" data-act="user-pass" data-id="${r.id}">Set password</button></div>` },
      ], rows, 'No admin users.')}
      <p class="muted" style="font-size:12px">Staff can work on orders, products, stock, customers, support and content. Only the owner sees cost, profit, settings and this page.</p></div>`, 'Admin users');
  }

  // ---------- owner: audit ----------
  async function vAudit() {
    const rows = await api('GET', '/api/admin/audit?limit=200');
    setView(`<div class="card">${table([
      { head: 'When', cell: (r) => esc(dt(r.createdAt)) },
      { head: 'Who', cell: (r) => esc(r.actorLabel || r.actorType) },
      { head: 'Action', cell: (r) => esc(r.action) },
      { head: 'Item', cell: (r) => esc([r.entity, r.entityId].filter(Boolean).join(' ')) },
      { head: 'Details', cell: (r) => `<span class="muted" style="font-size:12px">${esc(JSON.stringify(r.details || {}).slice(0, 160))}</span>` },
    ], rows, 'No activity yet.')}</div>`, 'Audit log');
  }

  // ---------- product images and product forms are in actions below ----------
  // ---------- modals used by actions ----------
  function categoryForm(c) {
    c = c || { active: true, sort: 0 };
    return `<form data-form="category" data-id="${c.id || ''}">
      <label>Name<input name="name" required minlength="2" maxlength="80" value="${esc(c.name || '')}"></label>
      <label>Order (lower numbers first)<input type="number" name="sort" min="0" step="1" value="${esc(c.sort ?? 0)}"></label>
      <label class="row"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Shown in the store</label>
      <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save</button></div>
    </form>`;
  }
  function supplierForm(s) {
    s = s || {};
    return `<form data-form="supplier" data-id="${s.id || ''}">
      <label>Name<input name="name" required minlength="2" maxlength="100" value="${esc(s.name || '')}"></label>
      <label>Contact<input name="contact" maxlength="200" value="${esc(s.contact || '')}"></label>
      <label>Notes<textarea name="notes" maxlength="1000">${esc(s.notes || '')}</textarea></label>
      <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save</button></div>
    </form>`;
  }
  function expenseForm(e) {
    e = e || { category: 'other', incurredOn: new Date().toISOString().slice(0, 10) };
    return `<form data-form="expense" data-id="${e.id || ''}">
      <label>What was it for<input name="label" required minlength="2" maxlength="120" value="${esc(e.label || '')}"></label>
      <div class="form-grid">
        <label>Amount (EGP)<input type="number" name="amount" min="0" step="1" required value="${esc(e.amount ?? '')}"></label>
        <label>Date<input type="date" name="incurredOn" required value="${esc(e.incurredOn || '')}"></label>
        <label>Category<input name="category" maxlength="40" value="${esc(e.category || 'other')}"></label>
      </div>
      <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save</button></div>
    </form>`;
  }
  function userForm(u) {
    const role = u ? u.role : 'staff';
    return `<form data-form="user" data-id="${u ? u.id : ''}">
      ${u ? '' : `<label>Email<input type="email" name="email" required maxlength="120"></label><label>Name<input name="name" required minlength="2" maxlength="100"></label><label>Password (at least 12 characters)<input type="password" name="password" required minlength="12" autocomplete="new-password"></label>`}
      ${u ? `<p><strong>${esc(u.name)}</strong> <span class="muted">${esc(u.email)}</span></p>` : ''}
      <label>Role<select name="role">${opt([{ value: 'staff', label: 'Staff' }, { value: 'owner', label: 'Owner (full access)' }], role)}</select></label>
      ${u ? `<label class="row"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Can sign in</label>` : ''}
      <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save</button></div>
    </form>`;
  }

  // ---------- actions ----------
  async function reloadCurrent() { await route(); }

  async function doAction(act, el) {
    try {
      switch (act) {
        case 'side-toggle': {
          const collapsed = document.body.classList.toggle('collapsed');
          try { localStorage.setItem('vanta-admin-collapsed', collapsed ? '1' : '0'); } catch (e) { /* storage not available */ }
          el.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
          return;
        }
        case 'side-open': document.body.classList.add('nav-open'); return;
        case 'side-close': closeNav(); return;
        case 'logout':
          await api('POST', '/api/admin/logout');
          await refreshCsrf().catch(() => {});
          showLogin();
          return;
        case 'reload': return reloadCurrent();
        case 'modal-close': return closeModal();
        case 'order-sort': {
          const key = el.dataset.key;
          const o = S.orders;
          o.sort = { key, dir: o.sort.key === key ? -o.sort.dir : 1 };
          renderOrdersTable();
          return;
        }
        case 'order-status': {
          const status = el.dataset.status;
          const note = (($('#order-note') || {}).value || '').trim();
          if (status === 'Cancelled') { toast('To cancel, use the reason box below.'); return; }
          if (!window.confirm(`Change this order to ${status}?`)) return;
          await api('POST', `/api/admin/orders/${el.dataset.id}/status`, { status, note: note || undefined });
          toast('Status saved');
          return route();
        }
        case 'bulk-apply': {
          const ids = $$('.row-chk:checked').map((i) => Number(i.dataset.id));
          if (!ids.length) { toast('Select at least one product first.', true); return; }
          const action = $('#bulk-action').value;
          if (action === 'archive' && !window.confirm(`Archive ${ids.length} product(s)? They will be hidden from the store.`)) return;
          const r = await api('POST', '/api/admin/products/bulk', { ids, action });
          toast(`Done for ${r && r.updated !== undefined ? r.updated : ids.length} product(s)`);
          return loadProducts();
        }
        case 'variant-add': {
          const body = $('#variants tbody');
          body.insertAdjacentHTML('beforeend', variantRow(null, body.children.length));
          $('#variants tbody tr:last-child input[name=size]').focus();
          return;
        }
        case 'variant-remove': {
          const tr = el.closest('tr');
          if (tr.dataset.vid && !window.confirm('Remove this size and color? It will be hidden from the store.')) return;
          tr.remove();
          return;
        }
        case 'image-del': {
          if (!window.confirm('Remove this photo?')) return;
          await api('DELETE', '/api/admin/images/' + el.dataset.id);
          toast('Photo removed');
          return route();
        }
        case 'stock-adjust': {
          const f = `<form data-form="stock" data-id="${el.dataset.id}">
            <p><strong>${esc(el.dataset.label)}</strong></p>
            <label>Change (plus adds stock, minus removes it)<input type="number" name="delta" step="1" required></label>
            <label>Reason<select name="reason">${opt([{ value: 'restock', label: 'Restock' }, { value: 'correction', label: 'Count correction' }, { value: 'damaged', label: 'Damaged or lost' }, { value: 'other', label: 'Other' }])}</select></label>
            <label>Note (optional)<input name="note" maxlength="160"></label>
            <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`;
          return openModal('Adjust stock', f);
        }
        case 'stock-moves': {
          const rows = await api('GET', `/api/admin/inventory/${el.dataset.id}/movements`);
          return openModal('Stock history', table([
            { head: 'When', cell: (r) => esc(dt(r.createdAt)) },
            { head: 'Change', num: true, cell: (r) => (r.delta > 0 ? '+' : '') + num(r.delta) },
            { head: 'Reason', cell: (r) => esc(r.reason) + (r.orderId ? ` (order #${esc(r.orderId)})` : '') },
            { head: 'By', cell: (r) => esc(r.actor || '') },
          ], rows, 'No stock changes yet.'));
        }
        case 'reviews-tab': return loadReviews(el.dataset.status);
        case 'review': {
          await api('POST', `/api/admin/reviews/${el.dataset.id}/moderate`, { status: el.dataset.status });
          toast('Review ' + el.dataset.status);
          return loadReviews(($('[data-act=reviews-tab][aria-pressed=true]') || {}).dataset?.status || 'pending');
        }
        case 'support-tab': return loadSupport(el.dataset.status);
        case 'faq-add': {
          $('#faq-rows').insertAdjacentHTML('beforeend', faqRow({ q: '', a: '' }));
          $('#faq-rows .faq-row:last-child input').focus();
          return;
        }
        case 'faq-del': el.closest('.faq-row').remove(); return;
        case 'rate-save': {
          const tr = el.closest('tr');
          const body = { fee: Number(tr.querySelector('[name=fee]').value), minDays: Number(tr.querySelector('[name=minDays]').value), maxDays: Number(tr.querySelector('[name=maxDays]').value), enabled: tr.querySelector('[name=enabled]').checked };
          await api('PUT', '/api/admin/shipping/' + encodeURIComponent(el.dataset.code), body);
          toast('Shipping saved');
          return;
        }
        case 'cat-new': return openModal('New category', categoryForm());
        case 'cat-edit': {
          const c = S.cats.find((x) => String(x.id) === String(el.dataset.id));
          return openModal('Edit category', categoryForm(c));
        }
        case 'cat-del': {
          if (!window.confirm('Delete this category? This only works when it has no products.')) return;
          await api('DELETE', '/api/admin/categories/' + el.dataset.id);
          toast('Category deleted');
          return route();
        }
        case 'coupon-new': return openModal('New coupon', couponForm());
        case 'coupon-edit': return openModal('Edit coupon', couponForm((S.coupons || []).find((x) => String(x.id) === String(el.dataset.id))));
        case 'coupon-del': {
          if (!window.confirm('Delete this coupon?')) return;
          await api('DELETE', '/api/admin/coupons/' + el.dataset.id);
          toast('Coupon deleted');
          return route();
        }
        case 'supplier-new': return openModal('New supplier', supplierForm());
        case 'supplier-edit': {
          const list = await api('GET', '/api/admin/suppliers');
          return openModal('Edit supplier', supplierForm(list.find((x) => String(x.id) === String(el.dataset.id))));
        }
        case 'supplier-del': {
          if (!window.confirm('Delete this supplier?')) return;
          await api('DELETE', '/api/admin/suppliers/' + el.dataset.id);
          toast('Supplier deleted');
          return route();
        }
        case 'expense-new': return openModal('New expense', expenseForm());
        case 'expense-edit': return openModal('Edit expense', expenseForm((S.expenses || []).find((x) => String(x.id) === String(el.dataset.id))));
        case 'expense-del': {
          if (!window.confirm('Delete this expense?')) return;
          await api('DELETE', '/api/admin/expenses/' + el.dataset.id);
          toast('Expense deleted');
          return route();
        }
        case 'user-new': return openModal('New admin user', userForm(null));
        case 'user-edit': return openModal('Edit admin user', userForm((S.users || []).find((x) => String(x.id) === String(el.dataset.id))));
        case 'user-pass': {
          const f = `<form data-form="user-pass" data-id="${el.dataset.id}">
            <label>New password (at least 12 characters)<input type="password" name="password" required minlength="12" autocomplete="new-password"></label>
            <p class="muted" style="font-size:12px">This signs the user out everywhere.</p>
            <div class="form-actions"><button class="btn ghost" type="button" data-act="modal-close">Cancel</button><button class="btn primary" type="submit">Set password</button></div></form>`;
          return openModal('Set password', f);
        }
        case 'order-cancel-go': return;
        default: return;
      }
    } catch (e) {
      if (e.status === 401) return;
      toast(errText(e), true);
    }
  }

  function closeNav() { document.body.classList.remove('nav-open'); }

  // ---------- form handlers ----------
  async function doForm(form) {
    const kind = form.dataset.form;
    const id = form.dataset.id;
    const btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try {
      switch (kind) {
        case 'analytics': return loadAnalytics();
        case 'orders-filter': {
          const f = { q: form.q.value.trim(), status: form.status.value, from: form.from.value, to: form.to.value };
          return loadOrders(f);
        }
        case 'customers-search': return loadCustomers(form.q.value.trim());
        case 'products-filter': return loadProducts();
        case 'inv-filter': return renderInventory();
        case 'order-note': {
          await api('POST', `/api/admin/orders/${id}/notes`, { note: form.note.value.trim() });
          toast('Note saved');
          return;
        }
        case 'order-cancel': {
          const reason = form.reason.value.trim();
          if (!window.confirm('Cancel this order? Stock goes back on the shelf and the customer is told, if email is set up.')) return;
          await api('POST', `/api/admin/orders/${id}/cancel`, { reason });
          toast('Order cancelled');
          return route();
        }
        case 'points': {
          await api('POST', `/api/admin/customers/${id}/points`, { delta: Number(form.delta.value), reason: form.reason.value.trim() });
          toast('Points saved');
          return route();
        }
        case 'product': {
          const body = {
            name: form.elements.name.value.trim(),
            categoryId: Number(form.categoryId.value),
            garment: form.garment.value,
            status: form.status.value,
            price: Number(form.price.value),
            compareAt: form.compareAt.value === '' ? null : Number(form.compareAt.value),
            featured: form.featured.checked,
            description: form.description.value.trim(),
            variants: readVariants(),
          };
          if (form.cost) body.cost = form.cost.value === '' ? null : Number(form.cost.value);
          if (!body.variants.length) { toast('Add at least one size and color.', true); return; }
          if (id) {
            await api('PUT', '/api/admin/products/' + id, body);
            toast('Product saved');
            return route();
          }
          const r = await api('POST', '/api/admin/products', body);
          toast('Product created. You can add photos now.');
          go('#/products/' + (r.id || ''));
          return;
        }
        case 'image-upload': {
          const file = form.file.files[0];
          if (!file) { toast('Choose a photo first.', true); return; }
          if (file.size > MAX_IMAGE_BYTES) { toast('This photo is bigger than 3 MB. Please choose a smaller one.', true); return; }
          const data = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(r.result);
            r.onerror = () => rej(new Error('Could not read this photo. Try another file.'));
            r.readAsDataURL(file);
          });
          await api('POST', `/api/admin/products/${id}/images`, { data, alt: form.alt.value.trim() });
          toast('Photo added');
          return route();
        }
        case 'stock': {
          await api('POST', `/api/admin/inventory/${id}/adjust`, { delta: Number(form.delta.value), reason: form.reason.value, note: form.note.value.trim() || undefined });
          closeModal();
          toast('Stock saved');
          return route();
        }
        case 'coupon': {
          const body = cleanForm(form);
          body.code = String(body.code || '').toUpperCase();
          body.active = form.active.checked;
          await api(id ? 'PUT' : 'POST', '/api/admin/coupons' + (id ? '/' + id : ''), body);
          closeModal();
          toast('Coupon saved');
          return route();
        }
        case 'review-status': return;
        case 'content': {
          const key = form.dataset.key;
          let value;
          if (key === 'faq') {
            value = $$('#faq-rows .faq-row').map((r) => ({ q: r.querySelector('[name=q]').value.trim(), a: r.querySelector('[name=a]').value.trim() })).filter((f) => f.q && f.a);
          } else {
            value = {};
            for (const el of $$('[name]', form)) value[el.name] = el.value.trim();
          }
          await api('PUT', '/api/admin/content/' + key, { value });
          toast('Saved. The store shows the new text right away.');
          return;
        }
        case 'category': {
          const body = { name: form.elements.name.value.trim(), sort: Number(form.sort.value || 0), active: form.active.checked };
          await api(id ? 'PUT' : 'POST', '/api/admin/categories' + (id ? '/' + id : ''), body);
          closeModal();
          toast('Category saved');
          return route();
        }
        case 'supplier': {
          const body = { name: form.elements.name.value.trim(), contact: form.contact.value.trim(), notes: form.notes.value.trim() };
          await api(id ? 'PUT' : 'POST', '/api/admin/suppliers' + (id ? '/' + id : ''), body);
          closeModal();
          toast('Supplier saved');
          return route();
        }
        case 'expense': {
          const body = { label: form.label.value.trim(), amount: Number(form.amount.value), incurredOn: form.incurredOn.value, category: form.category.value.trim() || 'other' };
          await api(id ? 'PUT' : 'POST', '/api/admin/expenses' + (id ? '/' + id : ''), body);
          closeModal();
          toast('Expense saved');
          return route();
        }
        case 'settings-patch': {
          const fields = (form.dataset.fields || '').split(',');
          const body = {};
          for (const f of fields) {
            if (f === 'branding_flags') continue;
            const el = form.querySelector(`[name="${f}"]`);
            if (!el) continue;
            if (el.type === 'checkbox') body[f] = el.checked;
            else if (el.type === 'number') body[f] = el.value === '' ? 0 : Number(el.value);
            else body[f] = el.value.trim();
          }
          if (fields.includes('branding_flags')) {
            body.branding_flags = {};
            for (const el of $$('[name^="bf_"]', form)) body.branding_flags[el.name.slice(3)] = el.checked;
          }
          await api('PATCH', '/api/admin/settings', body);
          toast('Saved');
          return;
        }
        case 'report-csv': {
          const q = new URLSearchParams();
          if (form.from.value) q.set('from', form.from.value);
          if (form.to.value) q.set('to', form.to.value);
          window.location.href = '/api/admin/reports/orders.csv' + (q.toString() ? '?' + q.toString() : '');
          return;
        }
        case 'report-print': {
          window.open('/api/admin/reports/printable?days=' + encodeURIComponent(form.days.value), '_blank', 'noopener');
          return;
        }
        case 'user': {
          if (id) {
            await api('PATCH', '/api/admin/users/' + id, { role: form.role.value, active: form.active ? form.active.checked : undefined });
          } else {
            await api('POST', '/api/admin/users', { email: form.email.value.trim(), name: form.elements.name.value.trim(), password: form.password.value, role: form.role.value });
          }
          closeModal();
          toast('User saved');
          return route();
        }
        case 'user-pass': {
          await api('POST', `/api/admin/users/${id}/password`, { password: form.password.value });
          closeModal();
          toast('Password set. The user is signed out everywhere.');
          return;
        }
        default: return;
      }
    } catch (e) {
      if (e.status === 401) return;
      toast(errText(e), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ---------- wiring ----------
  document.addEventListener('click', (e) => {
    if (e.target.id === 'modal') { closeModal(); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
    doAction(el.dataset.act, el);
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-chg]');
    if (!el) return;
    const kind = el.dataset.chg;
    if (kind === 'check-all') {
      $$('.row-chk').forEach((c) => { c.checked = el.checked; });
      updateBulkCount();
    } else if (kind === 'row-check') {
      updateBulkCount();
    } else if (kind === 'support-status') {
      api('PATCH', '/api/admin/support/' + el.dataset.id, { status: el.value })
        .then(() => toast('Request updated'))
        .catch((err) => toast(errText(err), true));
    } else if (kind === 'profit-days') {
      S.profitDays = Number(el.value);
      route();
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form.id === 'login-form') {
      e.preventDefault();
      doLogin(form);
      return;
    }
    if (form.dataset && form.dataset.form) {
      e.preventDefault();
      doForm(form);
    }
  });

  async function doLogin(form) {
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    $('#login-err').hidden = true;
    try {
      const r = await api('POST', '/api/admin/login', { email: form.email.value.trim(), password: form.password.value });
      form.password.value = '';
      await refreshCsrf();
      S.admin = r.admin;
      if (!location.hash || location.hash === '#') location.hash = '#/';
      enterShell();
    } catch (err) {
      $('#login-err').textContent = err.status === 429 ? 'Too many tries. Wait a few minutes and try again.' : 'The email or password is not right.';
      $('#login-err').hidden = false;
    } finally {
      btn.disabled = false;
    }
  }

  window.addEventListener('hashchange', () => { if (S.admin) route(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#modal').hidden) closeModal();
      else closeNav();
    }
  });

  try {
    if (localStorage.getItem('vanta-admin-collapsed') === '1' && window.innerWidth > 860) {
      document.body.classList.add('collapsed');
      const b = $('[data-act=side-toggle]');
      if (b) b.setAttribute('aria-label', 'Expand sidebar');
    }
  } catch (e) { /* storage not available */ }

  boot();
})();
