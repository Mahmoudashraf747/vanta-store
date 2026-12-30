import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function bool(v, def = false) {
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function int(v, def) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}

// Loads configuration from environment variables only. Nothing secret is hardcoded.
export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
  const publicUrl = (env.PUBLIC_URL || 'http://localhost:3000').replace(/\/+$/, '');
  let secure = false;
  try { secure = new URL(publicUrl).protocol === 'https:'; } catch { /* validated below */ }

  const cfg = {
    root: ROOT,
    env: env.NODE_ENV || 'development',
    host: env.HOST || '0.0.0.0',
    port: int(env.PORT, 3000),
    publicUrl,
    cookieSecure: secure,
    trustProxy: bool(env.TRUST_PROXY, false),
    dataDir,
    dbPath: path.join(dataDir, 'vanta.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    backupsDir: path.join(dataDir, 'backups'),
    publicDir: path.join(ROOT, 'public'),
    sessionSecret: env.SESSION_SECRET || '',
    storeName: env.STORE_NAME || 'VANTA',
    supportEmail: env.SUPPORT_EMAIL || '',
    seedSampleCatalog: bool(env.SEED_SAMPLE_CATALOG, true),
    adminBootstrapEmail: env.ADMIN_EMAIL || '',
    adminBootstrapPassword: env.ADMIN_PASSWORD || '',
    maxUploadBytes: int(env.MAX_UPLOAD_BYTES, 3 * 1024 * 1024),
    smtp: {
      host: env.SMTP_HOST || '',
      port: int(env.SMTP_PORT, 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM || '',
      implicitTls: bool(env.SMTP_IMPLICIT_TLS, false),
    },
  };

  if (cfg.env === 'production' && !env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET must be set in production (use a long random string).');
  }
  if (cfg.env === 'production' && !cfg.cookieSecure) {
    console.warn('[config] PUBLIC_URL is not https. Session cookies will not be marked Secure.');
  }
  if (cfg.sessionSecret && cfg.sessionSecret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters.');
  }
  return cfg;
}

// Returns the configured secret, or creates one on first run and stores it in the data folder.
export function resolveSessionSecret(cfg) {
  if (cfg.sessionSecret) return cfg.sessionSecret;
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const file = path.join(cfg.dataDir, '.session-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  console.warn('[config] SESSION_SECRET not set. A random one was saved in the data folder. Set SESSION_SECRET in your environment for production.');
  return secret;
}

export function smtpConfigured(cfg) {
  return Boolean(cfg.smtp.host && cfg.smtp.from);
}

// Reads KEY=VALUE lines from a .env file into process.env. Values already set in the
// environment win, so Render, a VPS or the shell can still override the file.
export function loadDotEnv(file = path.join(ROOT, '.env'), target = process.env) {
  if (!fs.existsSync(file)) return false;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    if (target[key] === undefined || target[key] === '') target[key] = value;
  }
  return true;
}
