# AdReward BD: membership, advertising and rewards platform

A membership and advertiser-funded rewards platform for Bangladesh (BDT ৳, Bangla and English, responsive, installable PWA).
Members buy a time-limited membership, watch verified sponsored ads, and earn rewards that are paid **only from budgets advertisers (or the business) have actually funded**. Admins control packages, ads, campaigns, rewards, withdrawals, content and settings from a full admin panel.

> **Not an MLM, not pay-to-earn.** Membership fees are recorded as membership revenue and are never moved into reward budgets. A reward can only be created against a funded campaign budget, so new members' money can never pay existing members. There are no referral commissions and no guaranteed earnings. See [docs/SECURITY.md](docs/SECURITY.md#business-model-safeguards).

## Stack

| Layer | Choice |
|---|---|
| Hosting | One Cloudflare Worker: serves the React SPA as static assets and the API under `/api/*` |
| API | [Hono](https://hono.dev) + [zod](https://zod.dev) validation, TypeScript |
| Database | Cloudflare D1 (SQLite), versioned SQL migrations in `migrations/` |
| File storage | Cloudflare R2 (ad images) |
| Bot protection | Cloudflare Turnstile |
| Scheduled jobs | Worker cron every 15 min (expire memberships, end campaigns, clean sessions) |
| Frontend | React 19, React Router 7, TanStack Query, Tailwind CSS 4, Recharts, Vite 8 |
| Tests | Vitest 4 running inside the real Workers runtime with a real D1 (`@cloudflare/vitest-plugin`) |
| CI/CD | GitHub Actions runs type check, build and tests; Cloudflare Workers Builds deploys `main` and applies D1 migrations |

## Project structure

```
migrations/            0001_init.sql (schema, triggers), 0002_seed.sql (roles, settings, demo packages, pages)
src/shared/            code used by both sides: money helpers, permissions, zod schemas
src/worker/            the API Worker
  index.ts             Hono app, route mounting, error handler, cron handler
  middleware/          security headers, CSRF, maintenance gate, auth + RBAC
  lib/                 ledger, rewards engine, withdrawals, membership, sessions, crypto,
                       rate limit, Turnstile, fraud signals, audit log, notifications
  lib/gateway/         UddoktaPay client
  routes/              auth, public, memberships, payments, ads, wallet, account, support
  routes/admin/        admin auth, users, catalog (packages/campaigns/ads), finance, reports, system
src/client/            the React app
  pages/public/        Home, Packages, FAQ, content pages, Contact, Login/Register/Forgot
  pages/dashboard/     Overview, Ads (player), Membership, Wallet, Withdrawals, Notifications, Support, Profile
  pages/admin/         21 admin sections
  lib/                 API client, i18n (en/bn), formatting, safe Markdown renderer, Turnstile
public/                PWA manifest, service worker, icon, _headers (CSP and security headers)
test/                  63 integration tests (auth, payments, ads/rewards, wallet/withdrawals, admin)
docs/                  deployment, admin guide, security, testing report
```

## Quick start (local)

Requirements: Node.js 22+, npm.

```bash
npm install
cp .dev.vars.example .dev.vars        # then edit ADMIN_SETUP_TOKEN
npm run db:migrate:local              # creates the local D1 database and seeds it
npm run dev                           # API on :8787 (wrangler) + web on :5173 (vite, proxies /api)
```

Open http://localhost:5173. To create the first admin, go to `/admin/login`, choose **First-time setup**, and paste the `ADMIN_SETUP_TOKEN` from `.dev.vars`. That screen stops working once an admin exists.

In development, email and SMS codes are printed to the wrangler console and also returned in the API response, so you can test verification without a provider. This never happens when `ENVIRONMENT=production`.

To run the built app locally exactly as Cloudflare serves it: `npm run preview` (http://localhost:8787).

| Script | What it does |
|---|---|
| `npm run dev` | local API + hot-reloading frontend |
| `npm run build` | type check and build the SPA into `dist/client` |
| `npm test` | all tests in the Workers runtime |
| `npm run typecheck` | `tsc -b` for worker, client and tests |
| `npm run db:migrate:local` / `db:migrate:remote` | apply D1 migrations locally / to production |
| `npm run deploy` | build, deploy and apply production migrations (what Cloudflare runs) |

## Configuration

`wrangler.jsonc` is the production config. **Variables** `APP_URL` and `TURNSTILE_SITE_KEY` are set in the Cloudflare dashboard (kept across deploys by `keep_vars`).
**Secrets** are never in the repo. Locally they go in `.dev.vars` (git-ignored, also overrides `ENVIRONMENT` to development); in production, in the dashboard as type Secret or with `npx wrangler secret put NAME`. The full list with explanations is in [.dev.vars.example](.dev.vars.example):

| Secret | Needed for |
|---|---|
| `ADMIN_SETUP_TOKEN` | creating the first Super Admin |
| `TURNSTILE_SECRET_KEY` | bot checks on login, registration, ad completion (production fails closed without it) |
| `UDDOKTAPAY_API_KEY` | online membership payments |
| `AD_NETWORK_CALLBACK_SECRET` | optional signed server-to-server ad network callbacks |
| `EMAIL_API_KEY`, `EMAIL_FROM` | password reset and verification emails |
| `SMS_API_URL`, `SMS_API_KEY`, `SMS_SENDER_ID` | phone OTP |

**Business settings** (site name, homepage text, limits, reward approval mode, withdrawal rules, maintenance mode, security policy, payment methods) are stored in D1 and edited in **Admin → Settings / Security / Payment Gateways**. No redeploy is needed to change them.

## How money flows

All amounts are integers in **poisha** (৳1 = 100 poisha). Every balance change is a balanced double-entry journal (`wallet_transactions` + `ledger_entries`), both immutable by database triggers. `wallets` is a cached balance table with `CHECK (>= 0)`, updated in the same atomic D1 batch as the journal, so balances can never go negative and history can never be edited.

1. **Advertiser funds a campaign** (admin records a verified payment): gross is split into platform fee (ad revenue) and the campaign reward budget.
2. **Member watches an ad**: the server opens a session, measures elapsed time itself, requires heartbeats and a Turnstile check, then creates a **pending** reward debited from that campaign's budget. When the budget runs out, the ad stops automatically.
3. **Review**: rewards are approved by staff (default) or auto-approved when there are no risk signals. Approved rewards move to the member's available balance.
4. **Withdrawal**: the amount moves to a reserved balance; staff approve, mark processing, and only after paying via bKash/Nagad/Rocket record the payout reference to mark it paid. Rejection returns the reserve.
5. **Membership payment** (UddoktaPay or manual verification) is recorded as membership revenue only. It never touches reward budgets.

## Deployment

Step-by-step instructions (Cloudflare resources, secrets, GitHub secrets, first admin): **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

## Further docs

- [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md): day-to-day operation of the admin panel
- [docs/SECURITY.md](docs/SECURITY.md): threat model, controls, backups, business-model safeguards
- [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md): what is tested and the latest results

## Before going live

- Replace the placeholder package prices, gateway accounts and legal pages (Privacy, Terms, Refund, Responsible Rewards) with reviewed text. The seeded pages are drafts, not legal advice.
- Get a lawyer to confirm the model is compliant in Bangladesh, including payment-provider rules.
- Only use ad networks whose terms allow rewarded views. Never use Google AdSense for paid-to-watch.
- Configure real email and SMS providers, then turn on verification requirements in Admin → Settings.
