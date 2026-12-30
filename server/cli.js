import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { loadConfig, loadDotEnv } from './config.js';
import { openDatabase, wrap } from './db.js';
import { prepareStore } from './index.js';
import { createAdmin } from './domain/admin.js';
import { seedSampleCatalog } from './seed.js';

loadDotEnv();
const cfg = loadConfig(process.env);
const cmd = process.argv[2];

let pipedLines = null;
async function ask(question) {
  if (process.stdin.isTTY) {
    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); });
    });
  }
  if (!pipedLines) {
    let data = '';
    for await (const chunk of process.stdin) data += chunk;
    pipedLines = data.split(/\r?\n/);
  }
  process.stdout.write(question);
  return (pipedLines.shift() ?? '').trim();
}

async function createAdminCli() {
  const email = process.env.ADMIN_EMAIL || await ask('Owner email: ');
  const password = process.env.ADMIN_PASSWORD || await ask('Owner password (min 10 characters, letters and digits): ');
  if (!email || !password) {
    console.error('Owner account not created: an email and a password are needed. Set ADMIN_EMAIL and ADMIN_PASSWORD, or run this in a terminal.');
    process.exitCode = 1;
    return;
  }
  try {
    const store = prepareStore(cfg);
    const id = createAdmin(store, { email, name: 'Owner', password, role: 'owner' });
    console.log(`Owner account created (id ${id}).`);
  } catch (err) {
    console.error(`Owner account not created: ${err.message || 'unknown error'}`);
    process.exitCode = 1;
  }
}

function backup() {
  fs.mkdirSync(cfg.backupsDir, { recursive: true });
  const store = wrap(openDatabase(cfg.dbPath));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(cfg.backupsDir, `vanta-${stamp}.db`);
  store.raw.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  console.log(`Backup written to ${file}`);
}

function resetSample() {
  const store = prepareStore({ ...cfg, seedSampleCatalog: false });
  const removed = store.run(`DELETE FROM products WHERE sample = 1 AND id NOT IN (SELECT DISTINCT product_id FROM order_items WHERE product_id IS NOT NULL)`).changes;
  console.log(`Removed ${removed} unused sample products.`);
  console.log(`Reseeded ${seedSampleCatalog(store)} sample products.`);
}

if (cmd === 'create-admin') await createAdminCli();
else if (cmd === 'backup') backup();
else if (cmd === 'reset-sample-catalog') resetSample();
else { console.log('Usage: node server/cli.js create-admin | backup | reset-sample-catalog'); process.exitCode = 1; }
