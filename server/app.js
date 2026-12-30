import fs from 'node:fs';
import path from 'node:path';
import { createRouter, readBody, sendJson, sendError, HttpError, fail, ok, raw } from './http.js';
import { parseCookies, cookieString, signCookieValue, readSignedValue, Limiter, safeEqual } from './security.js';
import { createSession, loadSession, destroySession, lifetimeSeconds } from './domain/sessions.js';
import { canAccess } from './domain/admin.js';
import { createSettings, createAudit } from './domain/settings.js';
import { createMailer } from './domain/mailer.js';
import { registerPublic } from './routes/public.js';
import { registerAccount } from './routes/account.js';
import { registerAdmin } from './routes/admin.js';

export const COOKIES = { visitor: 'vanta_sid', customer: 'vanta_cust', admin: 'vanta_adm' };
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DEFAULT_BODY_LIMIT = 64 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8',
};
const CSP = [
  "default-src 'self'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", "script-src 'self'", "connect-src 'self'",
  "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');

export function createApp({ cfg, store, mailer = createMailer(cfg), secret, limiter = new Limiter() }) {
  const settings = createSettings(store);
  const audit = createAudit(store);
  const router = createRouter();
  registerPublic(router);
  registerAccount(router);
  registerAdmin(router);

  const rate = (key, max, windowMs) => {
    if (limiter.over(key, max)) fail(429, 'rate_limited', 'Too many attempts. Please wait a few minutes and try again.');
    limiter.hit(key, windowMs);
  };

  const clientIp = (req) => {
    if (cfg.trustProxy) {
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (fwd) return fwd;
    }
    return req.socket.remoteAddress || 'unknown';
  };

  const allowedOrigin = (req) => {
    const proto = (cfg.trustProxy && req.headers['x-forwarded-proto']) || (req.socket.encrypted ? 'https' : 'http');
    const origins = new Set([new URL(cfg.publicUrl).origin, `${proto}://${req.headers.host}`]);
    return origins;
  };

  async function handleApi(req, res, url) {
    const found = router.match(req.method, url.pathname);
    if (!found.route) {
      throw found.pathMatched
        ? new HttpError(405, 'method_not_allowed', 'This action is not allowed here.')
        : new HttpError(404, 'not_found', 'Not found.');
    }
    const { route, params } = found;
    const cookies = parseCookies(req.headers.cookie);
    const setCookies = [];

    // Visitor session (carries the CSRF token for every state change).
    const visitorRow = loadSession(store, readSignedValue(secret, cookies[COOKIES.visitor]), 'visitor');

    // Customer session.
    let customerSession = loadSession(store, readSignedValue(secret, cookies[COOKIES.customer]), 'customer');
    let customer = null;
    if (customerSession) {
      customer = store.get('SELECT * FROM customers WHERE id = ?', customerSession.subject_id);
      if (!customer) { destroySession(store, customerSession.id); customerSession = null; }
    }

    // Admin session.
    let adminSession = loadSession(store, readSignedValue(secret, cookies[COOKIES.admin]), 'admin');
    let admin = null;
    if (adminSession) {
      admin = store.get('SELECT * FROM admins WHERE id = ?', adminSession.subject_id);
      if (!admin || !admin.active) { destroySession(store, adminSession.id); adminSession = null; admin = null; }
    }

    const sessions = { visitor: visitorRow, customer: customerSession, admin: adminSession };

    const ctx = {
      req, params, query: Object.fromEntries(url.searchParams), body: {}, ip: clientIp(req),
      store, settings, audit, cfg, mailer, rate, limiter,
      visitor: visitorRow, customer, admin: admin ? { id: admin.id, email: admin.email, name: admin.name, role: admin.role } : null,
      customerSession, adminSession,
      actor: admin ? { type: 'admin', id: admin.id, label: admin.email } : customer ? { type: 'customer', id: customer.id, label: `customer ${customer.id}` } : { type: 'guest', id: null, label: 'guest' },
      startSession(kind, subjectId = null) {
        const s = createSession(store, kind, subjectId);
        sessions[kind] = { id: s.id, csrf: s.csrf, kind, subject_id: subjectId };
        setCookies.push(cookieString(COOKIES[kind], signCookieValue(secret, s.id), {
          maxAgeSec: lifetimeSeconds(kind), secure: cfg.cookieSecure,
        }));
        if (kind === 'visitor') ctx.visitor = sessions.visitor;
        if (kind === 'customer') ctx.customerSession = sessions.customer;
        if (kind === 'admin') ctx.adminSession = sessions.admin;
        return s;
      },
      endSession(kind) {
        if (sessions[kind]) destroySession(store, sessions[kind].id);
        sessions[kind] = null;
        setCookies.push(cookieString(COOKIES[kind], '', { maxAgeSec: 0, secure: cfg.cookieSecure }));
        if (kind === 'customer') { ctx.customer = null; ctx.customerSession = null; }
        if (kind === 'admin') { ctx.admin = null; ctx.adminSession = null; }
      },
    };

    // Server-side authorization, declared per route.
    const auth = route.opts.auth;
    if (auth === 'customer' && !ctx.customer) throw new HttpError(401, 'login_required', 'Please sign in to continue.');
    if (auth === 'admin') {
      if (!ctx.admin) throw new HttpError(401, 'admin_login_required', 'Please sign in to the admin.');
      if (!canAccess(ctx.admin.role, route.opts.section)) throw new HttpError(403, 'forbidden', 'Your account cannot open this section.');
    }

    if (MUTATING.has(req.method)) {
      const origin = req.headers.origin;
      if (origin && !allowedOrigin(req).has(origin)) throw new HttpError(403, 'origin_failed', 'This request came from an unknown website.');
      const token = req.headers['x-csrf-token'];
      if (!visitorRow || !token || !safeEqual(String(token), visitorRow.csrf)) {
        throw new HttpError(403, 'csrf_failed', 'Your session has expired. Refresh the page and try again.');
      }
      const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'];
      if (hasBody) {
        const type = String(req.headers['content-type'] || '');
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_type', 'Send the request as JSON.');
        const buf = await readBody(req, route.opts.bodyLimit || DEFAULT_BODY_LIMIT);
        if (buf.length) {
          let parsed;
          try { parsed = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'bad_json', 'The request could not be read.'); }
          ctx.body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
        }
      } else {
        await readBody(req, 0).catch(() => {});
      }
    }
    ctx.idemKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : '';

    const out = await route.handler(ctx);
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    if (out && out.__raw) {
      const headers = { 'Content-Type': out.type, 'Cache-Control': 'no-store' };
      if (out.filename) headers['Content-Disposition'] = `attachment; filename="${out.filename}"`;
      res.writeHead(200, headers);
      return res.end(out.text);
    }
    if (out && out.__json) return sendJson(res, out.status, out.body);
    return sendJson(res, 200, out === undefined ? { ok: true } : out);
  }

  async function serveFile(req, res, abs, cache) {
    let buf;
    try {
      const stat = await fs.promises.stat(abs);
      if (!stat.isFile()) return notFound(res);
      buf = await fs.promises.readFile(abs);
    } catch {
      return notFound(res);
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': buf.length,
      'Cache-Control': cache,
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  }

  function notFound(res) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }

  function handleStatic(req, res, url) {
    const p = url.pathname;
    if (p === '/' || p === '/index.html') return serveFile(req, res, path.join(cfg.publicDir, 'index.html'), 'no-cache');
    if (p === '/admin' || p === '/admin/' || p === '/admin.html') return serveFile(req, res, path.join(cfg.publicDir, 'admin', 'index.html'), 'no-cache');
    if (p === '/robots.txt') {
      const body = `User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${cfg.publicUrl}/sitemap.xml\n`;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return res.end(body);
    }
    if (p === '/sitemap.xml') {
      const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const urls = [{ loc: `${cfg.publicUrl}/` }];
      for (const pg of ['shop', 'about', 'help', 'track']) urls.push({ loc: `${cfg.publicUrl}/#/${pg}` });
      for (const pr of store.all("SELECT slug, updated_at FROM products WHERE status = 'active' ORDER BY id")) urls.push({ loc: `${cfg.publicUrl}/#/product/${encodeURIComponent(pr.slug)}`, lastmod: String(pr.updated_at).slice(0, 10) });
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n';
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return res.end(xml);
    }
    if (p === '/healthz') {
      store.get('SELECT 1 AS ok');
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end('{"ok":true}');
    }
    const up = /^\/uploads\/([a-f0-9]{32}\.(?:jpg|png|webp))$/.exec(p);
    if (up) return serveFile(req, res, path.join(cfg.uploadsDir, up[1]), 'public, max-age=86400');
    let rel;
    try { rel = decodeURIComponent(p.slice(1)); } catch { return notFound(res); }
    if (!rel || rel.includes('\0') || rel.split(/[\\/]/).includes('..')) return notFound(res);
    const abs = path.join(cfg.publicDir, rel);
    if (!abs.startsWith(cfg.publicDir + path.sep)) return notFound(res);
    return serveFile(req, res, abs, 'no-cache');
  }

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', CSP);
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res);
      return handleStatic(req, res, url);
    } catch (err) {
      if (res.headersSent) { res.end(); return undefined; }
      if (!(err instanceof HttpError)) {
        console.error('[vanta] request failed:', err && err.message);
        err = new HttpError(500, 'server_error', 'Something went wrong. Please try again.');
      }
      return sendError(res, err);
    }
  };
}
