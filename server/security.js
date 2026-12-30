import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const got = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem,
  });
  return crypto.timingSafeEqual(got, expected);
}

// A dummy hash lets login take the same time whether or not the email exists.
export const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function sign(secret, value) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

export function signCookieValue(secret, id) {
  return `${id}.${sign(secret, id)}`;
}

// Returns the session id if the signature is valid, otherwise null.
export function readSignedValue(secret, raw) {
  if (typeof raw !== 'string') return null;
  const i = raw.lastIndexOf('.');
  if (i < 1) return null;
  const id = raw.slice(0, i);
  const sig = Buffer.from(raw.slice(i + 1));
  const expected = Buffer.from(sign(secret, id));
  if (sig.length !== expected.length) return null;
  return crypto.timingSafeEqual(sig, expected) ? id : null;
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    let v = part.slice(i + 1).trim();
    try { v = decodeURIComponent(v); } catch { /* keep raw */ }
    if (!(k in out)) out[k] = v;
  }
  return out;
}

export function cookieString(name, value, { maxAgeSec, secure, path = '/' }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, 'HttpOnly', 'SameSite=Lax'];
  if (maxAgeSec !== undefined) parts.push(`Max-Age=${Math.floor(maxAgeSec)}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

// In-memory fixed-window limiter. Counters reset on restart, which is acceptable for a single instance.
export class Limiter {
  constructor() { this.map = new Map(); }

  // Returns true when the key is over its limit inside the window.
  over(key, max) {
    const e = this.map.get(key);
    return Boolean(e && e.reset > Date.now() && e.count >= max);
  }

  hit(key, windowMs) {
    const now = Date.now();
    let e = this.map.get(key);
    if (!e || e.reset <= now) {
      e = { count: 0, reset: now + windowMs };
      this.map.set(key, e);
    }
    e.count += 1;
    if (this.map.size > 50000) this.prune();
    return e.count;
  }

  clear(key) { this.map.delete(key); }

  prune() {
    const now = Date.now();
    for (const [k, e] of this.map) if (e.reset <= now) this.map.delete(k);
  }
}

// Egyptian mobile numbers: 01[0125] followed by 8 digits. Accepts +20 / 20 / 0 prefixes and normalises to 01xxxxxxxxx.
export function normalizeEgyptPhone(input) {
  if (typeof input !== 'string') return null;
  let s = input.replace(/[\s\-()]/g, '');
  s = s.replace(/^\+/, '');
  if (s.startsWith('0020')) s = s.slice(4);
  else if (s.startsWith('20') && s.length === 12) s = s.slice(2);
  if (/^01[0125]\d{8}$/.test(s)) return s;
  return null;
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
