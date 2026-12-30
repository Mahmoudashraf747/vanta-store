# VANTA store

VANTA is a men's streetwear store for Egyptian customers. It has a storefront, customer accounts, cash-on-delivery checkout, VANTA REWARDS points, reviews, and a staff/owner admin dashboard.

It runs on Node.js 22.13 or newer with no npm packages to install. The database is SQLite (built into Node). Older Node 22 releases (22.5 to 22.12) need the `--experimental-sqlite` flag, so use 22.13 or newer.

## 1. Run it on your computer

```
cd vanta-store
cp .env.example .env        # then edit values; npm start reads this file
npm start                   # http://localhost:3000
```

Open `http://localhost:3000` for the store and `http://localhost:3000/admin` for the admin dashboard.

Run the tests with `npm test`.

## 2. Create the first owner (admin) account

There is no default password. Create the owner from the command line:

```
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-password' npm run create-admin
```

Or run `npm run create-admin` and type the email and password when asked. The password must be at least 10 characters with letters and digits. Then sign in at `/admin`. Owners can add staff accounts from the Users page. Remove `ADMIN_PASSWORD` from your `.env` file after this step.

## 3. Environment variables

All settings are in `.env.example`. The important ones:

| Name | What it does |
| --- | --- |
| `DATA_DIR` | Folder for the database and backups. Must survive restarts. |
| `PUBLIC_URL` | Public address of the store, for example `https://shop.example.com`. |
| `SESSION_SECRET` | Long random string. Required in production. |
| `TRUST_PROXY` | Set to `1` behind Render or Nginx. |
| `SEED_SAMPLE_CATALOG` | `true` loads sample products marked "(sample)". Set `false` for a real launch. |
| `SMTP_*` | Reserved for email. The email sender is not built in yet, so leave these empty. The store reports email as not configured. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Only for creating the first owner. Remove them afterwards. |

The server reads `.env` in the project folder at start-up. Values already set in your shell or hosting panel take priority over `.env`.

## 4. Backups and sample products

```
npm run backup
```

This writes a copy of the database to `DATA_DIR/backups/` with the date and time in the file name. Copy that folder off the server every day. To restore, stop the app, replace `DATA_DIR/vanta.db` with a backup file, and start the app again.

To remove the sample products (only those with no orders) and load them again, run `npm run reset-sample-catalog`. For a real launch, set `SEED_SAMPLE_CATALOG=false` and add your own products in the admin.

## 5. Deploy

### Render (simplest)

1. Push this folder to a GitHub repository. The included `.gitignore` keeps `.env`, the data folder and `node_modules` out of it.
2. In Render, create a **Web Service** from the repository.
3. Build command: leave empty. Start command: `npm start`.
4. Add a **Disk** (for example 1 GB) mounted at `/var/data`.
5. Set environment variables: `NODE_ENV=production`, `DATA_DIR=/var/data`, `PUBLIC_URL=https://your-service.onrender.com`, `SESSION_SECRET` (a long random value), `TRUST_PROXY=1`, `SEED_SAMPLE_CATALOG=false`.
6. Deploy, then run `npm run create-admin` from the Render shell.

### VPS (Ubuntu with Node 22)

1. Copy the folder to `/srv/vanta-store` and set up `.env` there.
2. Run it with a process manager, for example `pm2 start npm --name vanta -- start`.
3. Put Nginx in front of it on port 80 and 443, forwarding to port 3000. Set `TRUST_PROXY=1`.
4. Add an HTTPS certificate (for example with Certbot).
5. Schedule `npm run backup` with cron every day.

## 6. Not configured yet

These are not connected in this version. The store does not pretend they work:

- Domain name and HTTPS certificate: you set these up on your host.
- Email sending (password reset, order emails): not built in yet. The `SMTP_*` settings are reserved for it, so setting them does not send mail. The store says email is not configured.
- WhatsApp messages: the WhatsApp number is set in Store settings. The floating button stays hidden until it is set.
- Courier shipping and tracking: not connected. Tracking shows the status the store team updates.
- Online payments: not connected. Cash on delivery only.
- Arabic (right-to-left) layout: not done yet. The store is in English.
- Product delete: products are archived instead of deleted, so order history stays correct.
- Cost and supplier figures: empty until you enter them. Profit figures are marked as estimated until real costs are set.
