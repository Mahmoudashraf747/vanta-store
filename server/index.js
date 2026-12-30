import fs from 'node:fs';
import http from 'node:http';
import { loadConfig, loadDotEnv, resolveSessionSecret } from './config.js';
import { openDatabase, wrap } from './db.js';
import { seedDefaults, seedSampleCatalog } from './seed.js';
import { createAdmin } from './domain/admin.js';
import { purgeExpiredSessions } from './domain/sessions.js';
import { createApp } from './app.js';

export function prepareStore(cfg) {
  for (const dir of [cfg.dataDir, cfg.uploadsDir, cfg.backupsDir]) fs.mkdirSync(dir, { recursive: true });
  const store = wrap(openDatabase(cfg.dbPath));
  seedDefaults(store);
  if (cfg.seedSampleCatalog) seedSampleCatalog(store);
  return store;
}

// The first admin comes only from env (ADMIN_EMAIL and ADMIN_PASSWORD) and only when no admin exists.
// The password is never logged.
export function bootstrapAdmin(cfg, store) {
  const count = store.get('SELECT COUNT(*) AS n FROM admins').n;
  if (count > 0 || !cfg.adminBootstrapEmail || !cfg.adminBootstrapPassword) return null;
  const id = createAdmin(store, {
    email: cfg.adminBootstrapEmail, name: 'Owner', password: cfg.adminBootstrapPassword, role: 'owner',
  });
  console.log(`[vanta] First owner account created for ${cfg.adminBootstrapEmail}. The password from ADMIN_PASSWORD was used and is not stored in logs.`);
  return id;
}

export function start(env = process.env) {
  if (env === process.env) loadDotEnv();
  const cfg = loadConfig(env);
  const store = prepareStore(cfg);
  bootstrapAdmin(cfg, store);
  const secret = resolveSessionSecret(cfg);
  const handler = createApp({ cfg, store, secret });
  const server = http.createServer((req, res) => { handler(req, res); });
  const timer = setInterval(() => { try { purgeExpiredSessions(store); } catch { /* ignore */ } }, 15 * 60 * 1000);
  timer.unref();
  server.listen(cfg.port, cfg.host, () => {
    console.log(`[vanta] ${cfg.storeName} store running on port ${cfg.port}. Public URL: ${cfg.publicUrl}`);
  });
  return { server, store, cfg };
}

if (import.meta.url === `file://${process.argv[1]}`) start();
