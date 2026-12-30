process.env.NO_PROXY = [process.env.NO_PROXY, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
process.env.no_proxy = process.env.NO_PROXY;
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { loadConfig } from '../server/config.js';
import { openDatabase, wrap } from '../server/db.js';
import { seedDefaults, seedSampleCatalog } from '../server/seed.js';
import { createAdmin } from '../server/domain/admin.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/domain/mailer.js';

export const ADMIN_EMAIL = 'owner@example.com';
export const ADMIN_PASSWORD = 'OwnerTest123';

// Starts the real request handler on a random port with a temp database.
export async function startTestServer({ mailerOverride = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vanta-test-'));
  const secret = 'x'.repeat(64);
  const cfg = loadConfig({ DATA_DIR: dir, SESSION_SECRET: secret, PUBLIC_URL: 'http://127.0.0.1', NODE_ENV: 'test' });
  fs.mkdirSync(cfg.uploadsDir, { recursive: true });
  const store = wrap(openDatabase(cfg.dbPath));
  seedDefaults(store);
  seedSampleCatalog(store);
  createAdmin(store, { email: ADMIN_EMAIL, name: 'Owner', password: ADMIN_PASSWORD, role: 'owner' });
  const mailer = mailerOverride || createMailer(cfg);
  const handler = createApp({ cfg, store, mailer, secret });
  const server = http.createServer((req, res) => { handler(req, res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base, store, cfg, mailer, dir,
    close: () => new Promise((r) => server.close(() => { store.raw.close(); fs.rmSync(dir, { recursive: true, force: true }); r(); })),
  };
}

// Minimal client with a cookie jar and CSRF handling, like a browser would do.
export class Client {
  constructor(base) { this.base = base; this.cookies = {}; this.csrf = ''; }
  cookieHeader() { return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '); }
  absorb(res) {
    const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (!value) delete this.cookies[name]; else this.cookies[name] = value;
    }
  }
  async req(method, url, body, headers = {}) {
    const h = { ...headers };
    if (this.cookieHeader()) h.cookie = this.cookieHeader();
    if (body !== undefined) h['content-type'] = 'application/json';
    if (method !== 'GET') h['x-csrf-token'] = this.csrf;
    const res = await fetch(this.base + url, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
    this.absorb(res);
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  }
  async init() {
    const r = await this.req('GET', '/api/session');
    this.csrf = r.data.csrf;
    return r.data;
  }
}
