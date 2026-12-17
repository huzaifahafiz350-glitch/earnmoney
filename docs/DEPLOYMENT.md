# Deployment (Cloudflare Workers + D1 + R2)

Everything runs as one Worker named `rewards-platform`. Production config is `env.production` in `wrangler.jsonc`.
Nothing is live until you complete these steps and a deploy succeeds.

## 1. Cloudflare resources (one time)

```bash
npx wrangler login
npx wrangler d1 create rewards-db                 # copy the database_id it prints
npx wrangler r2 bucket create rewards-uploads
```

Create a Turnstile widget in the Cloudflare dashboard (Turnstile → Add widget) for your domain. Note the **site key** and **secret key**.

## 2. Fill in `wrangler.jsonc` → `env.production`

Replace every `REPLACE_WITH_...` value:

| Field | Value |
|---|---|
| `vars.APP_URL` | your public URL, e.g. `https://adreward.example.com` (used for CSRF origin checks and payment return URLs) |
| `vars.TURNSTILE_SITE_KEY` | Turnstile site key (public, safe to commit) |
| `d1_databases[0].database_id` | the id from `wrangler d1 create` (an identifier, not a secret) |

The CI workflow refuses to deploy while any `REPLACE_WITH_` placeholder remains.

To use a custom domain, add a `routes` entry (`{ "pattern": "adreward.example.com", "custom_domain": true }`) under `env.production`, or attach the domain in the dashboard after the first deploy.

## 3. Secrets (never committed)

```bash
npx wrangler secret put ADMIN_SETUP_TOKEN --env production
npx wrangler secret put TURNSTILE_SECRET_KEY --env production
# when ready:
npx wrangler secret put UDDOKTAPAY_API_KEY --env production
npx wrangler secret put EMAIL_API_KEY --env production
npx wrangler secret put EMAIL_FROM --env production
npx wrangler secret put SMS_API_URL --env production
npx wrangler secret put SMS_API_KEY --env production
npx wrangler secret put SMS_SENDER_ID --env production
npx wrangler secret put AD_NETWORK_CALLBACK_SECRET --env production   # only if you integrate an ad network
```

The Worker must exist before `secret put` works. If it doesn't yet, run the first deploy (step 5) and then set secrets; until `TURNSTILE_SECRET_KEY` is set, production login and registration are rejected (fail closed).

## 4. GitHub (automatic deploys)

In the repository: **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | How to get it |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Cloudflare dashboard → My Profile → API Tokens → Create Token → "Edit Cloudflare Workers" template, plus **D1: Edit** permission |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare dashboard → Workers & Pages → right sidebar |

`.github/workflows/ci-deploy.yml` then runs on every push and pull request: type check → build → tests. On `main` only, it also applies D1 migrations to production and runs `wrangler deploy --env production`. If the Cloudflare secrets are missing, the deploy job is skipped with a warning.

Optionally add a required reviewer to the `production` GitHub environment so deploys wait for approval.

## 5. Manual deploy (alternative to CI)

```bash
npm run db:migrate:remote      # applies migrations/ to the production D1
npm run deploy                 # builds the SPA and deploys the Worker
```

## 6. After the first deploy

1. Visit `https://<your-domain>/admin/login` → **First-time setup**, enter the `ADMIN_SETUP_TOKEN`, create the Super Admin.
2. Optionally rotate `ADMIN_SETUP_TOKEN` to a new random value (setup is permanently disabled once an admin exists anyway).
3. Admin → Settings: site name, contact info, homepage text.
4. Admin → Packages: set real prices (seeded prices are placeholders).
5. Admin → Payment Gateways: enter UddoktaPay base URL (sandbox first), enable it; set manual bKash/Nagad/Rocket receiving numbers.
6. Admin → Content: replace legal pages with reviewed text.
7. Create a test campaign, fund it, add an ad, and run one full member flow end to end in sandbox mode.

## UddoktaPay

- Checkout: `POST {base_url}/api/checkout-v2`; verification: `POST {base_url}/api/verify-payment`, header `RT-UDDOKTAPAY-API-KEY`.
- Webhook URL to configure in UddoktaPay: `https://<your-domain>/api/payments/uddoktapay/webhook`.
- Return URL (sent automatically): `https://<your-domain>/api/payments/uddoktapay/return`.
- A payment is only settled after a server-to-server `verify-payment` call returns `COMPLETED` with the expected amount. The return URL and webhook body are never trusted on their own.

## Migrations

Add a new numbered file to `migrations/` (e.g. `0003_add_x.sql`). Never edit an applied migration. CI applies pending migrations before deploying. Test locally first with `npm run db:migrate:local`.

## Rollback

- Code: `npx wrangler rollback --env production` (or redeploy a previous commit).
- Data: D1 Time Travel, see [SECURITY.md](SECURITY.md#backups-and-recovery).
