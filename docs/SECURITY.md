# Security and integrity

## Business-model safeguards

These are enforced in code and in the database, not just by policy:

- **Rewards come only from funded campaign budgets.** A reward journal debits `campaign:<id>:budget`. A campaign budget can only be increased by a recorded advertiser or business funding (`campaign_fundings`, unique per payment reference). The database enforces `budget_spent <= budget_funded`.
- **Membership fees never fund rewards.** Membership payments credit `sys:membership_revenue`. There is no code path that moves membership revenue into a campaign budget.
- **No referral commissions.** Referral codes are tracked for analytics only. There is no reward or ledger type for referrals.
- **No guaranteed earnings.** Rewards depend on available ads and budgets. Public copy and the Responsible Rewards page say so.
- **Reports keep revenue types separate.** Profit uses verified ad revenue (platform fees) and other verified business revenue. Membership deposits are reported separately and never as ad revenue. The admin dashboard warns when business-funded reward budgets exceed advertiser revenue.
- **No third-party ad click incentives.** Built-in ads are your own advertisers' creatives. External ad networks are supported only via a signed server-to-server completion callback, and must permit rewarded views in their terms. Google AdSense must not be used for paid-to-watch.

## Ad view verification

- Starting a view creates a server session (random token, stored hashed). One open session per member at a time.
- Elapsed time is measured by the server from its own `started_at`. Browser timers are only a display.
- The client must send heartbeats at the configured interval; heartbeats arriving too fast are ignored. Completion needs enough heartbeats, enough server-measured time, a Turnstile token, and must happen within the grace window.
- Each session can complete once (`ad_completions.session_id` UNIQUE). Network callbacks are HMAC-SHA256 signed, timestamped (5 minute window) and their external reference is UNIQUE, so replays fail.
- Daily limits (per member, per ad per member, per ad, per IP) are enforced by counter tables with `CHECK` constraints inside the same atomic batch as the reward, so concurrent requests cannot exceed them.
- Rewards start as **pending**. Auto-approval (if enabled) only applies when there are no risk signals: high volume from one IP, more than 3 accounts on one IP per day, an open fraud case, or the IP changing during a view.

## Money integrity

- Integer poisha everywhere; no floating point.
- Double-entry ledger; every journal must balance before it is written.
- `wallet_transactions`, `ledger_entries`, `audit_logs` are append-only (UPDATE/DELETE blocked by triggers). Reward and withdrawal records can only move along allowed status transitions (triggers), and withdrawal payout details cannot change after submission.
- Cached balances have `CHECK (>= 0)`. Conditional updates are guarded so that if a precondition fails, the whole D1 batch rolls back.
- Idempotency keys on withdrawals, balance adjustments and payment settlement; UNIQUE constraints on provider transaction ids and payout references prevent double processing.
- A withdrawal is marked paid only by an authorised admin entering the payout reference; optional dual control requires a second admin.
- Every admin financial adjustment requires a reason and is audit-logged.

## Payments

- API keys live only in Worker secrets. The gateway config table rejects anything that looks like a secret.
- The return URL is treated only as a lookup key. Settlement happens only after a server-to-server verify call confirms `COMPLETED` and the exact amount and invoice.
- Webhooks are authenticated (API key header compared in constant time) and then re-verified with the gateway. Duplicate webhooks are no-ops.
- A membership is activated only after a verified payment, inside the same batch as the revenue journal.

## Accounts and sessions

- Passwords: PBKDF2-SHA256, 100,000 iterations, per-user salt; constant-time comparison.
- Session tokens are random, stored as SHA-256 hashes, HttpOnly + Secure + SameSite cookies. Admin sessions use a separate `SameSite=Strict` cookie scoped to `/api/admin`.
- Account lockout after repeated failed logins (configurable). Password change and reset revoke other sessions. Members can see and revoke their sessions.
- Suspended or closed accounts cannot log in or earn; their history is kept.
- RBAC with granular permissions checked on every admin route.

## Web protections

- CSRF: state-changing requests need a same-origin `Origin` (or the `X-Requested-With: fetch` header the app sends) and a JSON or multipart body. Webhooks are exempt and authenticated separately.
- Rate limiting (D1 fixed window) on login, registration, password reset, verification, ad actions, contact form, support tickets and admin login.
- Turnstile on registration, login, password reset, admin login, contact form, withdrawal requests and ad completion. In production it fails closed if not configured.
- Strict security headers and a Content Security Policy (`public/_headers` and API middleware). Markdown content is rendered without `innerHTML`.
- Input validation with zod on every endpoint; parameterised SQL only.
- Uploads: images only (PNG, JPEG, WebP, GIF), max 2 MB, stored in R2 under random names.

## Secrets

Never commit `.dev.vars`, `.env` files, API keys or tokens. `.gitignore` excludes them. Production secrets are set with `wrangler secret put` and CI uses GitHub encrypted secrets. Rotate a secret by setting a new value and redeploying.

## Backups and recovery

- **D1 Time Travel** keeps point-in-time history (30 days on paid plans). Restore with `npx wrangler d1 time-travel restore rewards-db --env production --timestamp <ISO time>`. Check the current bookmark first with `npx wrangler d1 time-travel info rewards-db --env production`.
- **Exports**: schedule `npx wrangler d1 export rewards-db --remote --env production --output backup-YYYYMMDD.sql` (for example weekly, from a trusted machine or a scheduled CI job writing to private storage). Exports contain personal data: store them encrypted and restrict access.
- **R2**: ad images are re-uploadable; enable bucket versioning or periodic copies if needed.
- Test a restore into a scratch database before you need it.

## Known limitations

- Email and SMS delivery need provider credentials; without them, verification codes are not sent in production.
- Fraud detection is rule-based (IP and velocity signals). Device fingerprinting and ML scoring are not included.
- The seeded legal pages are drafts and need professional review.
