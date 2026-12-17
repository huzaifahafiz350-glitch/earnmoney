# Deployment (Cloudflare Workers Builds + D1 + R2)

Everything runs as one Worker named **`earnmoney`**. `wrangler.jsonc` is the production config, so a plain deploy works. The D1 database (`earnmoney-db`) and R2 bucket (`earnmoney-uploads`) have no IDs in the config: Wrangler creates them on the first deploy and reuses them afterwards.

## 1. Connect the repo (Cloudflare dashboard)

Workers & Pages → Create → Import a repository → pick `earnmoney`. Then, in the Worker's **Settings → Build**:

| Field | Value |
|---|---|
| Project / Worker name | `earnmoney` (must match `name` in `wrangler.jsonc`) |
| Production branch | `main` |
| Build command | *(leave empty)* (Wrangler runs `npx vite build` itself) |
| Deploy command | `npm run deploy` |
| Root directory | `/` |

`npm run deploy` = `wrangler deploy && wrangler d1 migrations apply DB --remote`: it deploys, creating the database and bucket the first time, and then creates or updates the tables.

If the migration step fails with a permissions error, edit the build's API token (Settings → Build → API token) so it has **D1: Edit**, or run `npm run db:migrate:remote` once from your computer after `npx wrangler login`.

## 2. Turnstile (bot protection, required)

Cloudflare dashboard → Turnstile → Add widget → add your Worker's domain (e.g. `earnmoney.<your-subdomain>.workers.dev`) → note the **site key** and **secret key**.
Without it, production login and registration are refused on purpose (fail closed).

## 3. Variables and secrets

Worker → **Settings → Variables and Secrets** → Add:

| Name | Type | Value |
|---|---|---|
| `APP_URL` | Text | your site URL, e.g. `https://earnmoney.<your-subdomain>.workers.dev` |
| `TURNSTILE_SITE_KEY` | Text | Turnstile site key |
| `TURNSTILE_SECRET_KEY` | Secret | Turnstile secret key |
| `ADMIN_SETUP_TOKEN` | Secret | a long random password you choose, used once to create the first admin |
| `UDDOKTAPAY_API_KEY` | Secret | later, when you turn on online payments |
| `EMAIL_API_KEY`, `EMAIL_FROM` | Secret | later, for email codes (Resend) |
| `SMS_API_URL`, `SMS_API_KEY`, `SMS_SENDER_ID` | Secret | later, for SMS codes |
| `AD_NETWORK_CALLBACK_SECRET` | Secret | only if you integrate an ad network |

`keep_vars: true` in `wrangler.jsonc` stops deploys from deleting these. After adding them, redeploy (Deployments → Retry, or push a commit).

## 4. After the first successful deploy

1. Open `https://<your-site>/admin/login` → **First-time setup**, enter `ADMIN_SETUP_TOKEN`, create the Super Admin. Setup is disabled forever once an admin exists.
2. Admin → Settings: site name, contact info, homepage text.
3. Admin → Packages: set real prices (seeded prices are placeholders).
4. Admin → Payment Gateways: UddoktaPay base URL (sandbox first) and manual bKash/Nagad/Rocket numbers.
5. Admin → Content: replace the legal pages with reviewed text.
6. Create a test campaign, fund it, add an ad, and run one full member flow end to end.

## Custom domain

Worker → Settings → Domains & Routes → Add custom domain. Then update `APP_URL` and add the domain to the Turnstile widget.

## Manual deploy (from your computer)

```bash
npx wrangler login
npm run deploy
```

## CI

`.github/workflows/ci.yml` runs type check, build and all tests on every push and pull request. It does not deploy; Cloudflare does.

## UddoktaPay

- Checkout: `POST {base_url}/api/checkout-v2`; verification: `POST {base_url}/api/verify-payment`, header `RT-UDDOKTAPAY-API-KEY`.
- Webhook URL: `https://<your-site>/api/payments/uddoktapay/webhook`. Return URL (sent automatically): `https://<your-site>/api/payments/uddoktapay/return`.
- A payment settles only after a server-to-server `verify-payment` returns `COMPLETED` with the expected amount.

## Migrations

Add a new numbered file to `migrations/` (e.g. `0003_add_x.sql`). Never edit an applied migration. `npm run deploy` applies pending ones.

## Rollback

- Code: Worker → Deployments → roll back, or `npx wrangler rollback`.
- Data: D1 Time Travel, see [SECURITY.md](SECURITY.md#backups-and-recovery).
