# Testing report

**Latest run:** 2026-12-17, Node 22, Vitest 4.1 inside the Cloudflare Workers runtime (workerd) with a real local D1 database that has all migrations applied.

| Check | Result |
|---|---|
| `npx tsc -b` (worker, client, tests) | passed, no errors |
| `npx vite build` (production SPA) | passed |
| `npx wrangler deploy --dry-run --env production` | passed (bundle and bindings resolve) |
| `npm test` | **5 files, 63 tests passed** |
| Local smoke test (`wrangler dev`) | home page, SPA deep links, `/api/public/bootstrap`, `/api/public/packages`, register, member dashboard: all 200 |

## What the tests cover

Tests call the real Worker `fetch` handler, so routing, middleware (CSRF, auth, RBAC), validation, SQL, triggers and constraints are all exercised together.

### test/auth.test.ts

- registration > creates a user with unique id, wallet and ledger accounts, and logs in
- registration > validates input and rejects duplicates
- registration > normalises +880 phone numbers
- login > accepts email or phone, rejects wrong password and locks after repeated failures
- login > blocks suspended accounts and revokes their sessions
- login > logout revokes the session server-side
- password reset > resets with a valid one-time code and invalidates old sessions
- password reset > does not reveal whether an account exists
- verification > verifies email with OTP
- request security > rejects cross-site state-changing requests
- request security > rejects non-JSON bodies
- request security > sets HttpOnly SameSite session cookies

### test/payments.test.ts

- packages > lists the seeded placeholder packages from the database
- manual payment → membership > does not activate until an admin verifies, then activates exactly once
- manual payment → membership > rejects a reused transaction ID
- manual payment → membership > admin rejection cancels the pending membership
- manual payment → membership > refund reverses membership revenue and ends the membership
- UddoktaPay verification > activates only after a COMPLETED server-to-server verification with the right amount
- UddoktaPay verification > will not reuse one invoice for a different payment
- UddoktaPay verification > rejects webhooks without the correct API key
- UddoktaPay verification > never activates from return-URL query parameters alone

### test/ads.test.ts

- advertisement eligibility > requires an active, verified membership
- advertisement eligibility > refuses ads whose campaign is not funded/active
- advertisement eligibility > lists available ads with daily progress
- advertisement completion & rewards > records a pending reward funded from the campaign budget
- advertisement completion & rewards > never rewards based on a browser timer: too-early completion is refused
- advertisement completion & rewards > requires server-recorded presence heartbeats
- advertisement completion & rewards > rejects a wrong session token and replays of a completed session
- advertisement completion & rewards > prevents concurrent duplicate claims of one session
- advertisement completion & rewards > enforces one completion per ad per day
- advertisement completion & rewards > enforces the membership's daily ad limit across ads
- advertisement completion & rewards > enforces the max daily reward cap
- advertisement completion & rewards > stops the campaign when the budget is exhausted
- advertisement completion & rewards > budget can't be overdrawn even when sessions were started before exhaustion
- reward review > approval credits available balance; rejection returns money to the campaign budget
- reward review > auto mode credits immediately when there are no risk signals
- reward review > auto mode still sends risky completions (many accounts on one IP) to manual review
- reward review > historical reward rows cannot be altered or deleted
- ad network callback > requires a valid HMAC signature and cannot be replayed

### test/wallet.test.ts

- withdrawals > reserves funds immediately and is idempotent
- withdrawals > enforces limits, open-request cap and sufficient balance
- withdrawals > concurrent requests can never overdraw the balance
- withdrawals > approve → processing → paid requires a payout reference and settles the ledger
- withdrawals > rejection releases reserved funds
- withdrawals > dual control: approver cannot also confirm payment
- ledger integrity > balances never go negative at the database level
- ledger integrity > debit adjustments cannot overdraw and require a reason
- ledger integrity > journal entries and audit logs are immutable
- ledger integrity > trial balance is balanced and cached wallets match the ledger

### test/admin.test.ts

- admin authentication & roles > setup only works once and needs the secret token
- admin authentication & roles > customer sessions cannot reach the admin API
- admin authentication & roles > moderators have limited permissions
- admin authentication & roles > admins cannot manage admin accounts or security settings
- dynamic settings & content > settings are validated, persisted and public ones are exposed
- dynamic settings & content > package CRUD changes what customers see, without altering existing memberships
- dynamic settings & content > content pages are editable and served publicly
- dynamic settings & content > refuses secrets pasted into gateway config
- reports > separates membership revenue from verified ad revenue
- reports > expenses reduce profit
- support & notifications > ticket round trip notifies the customer
- support & notifications > broadcast notifications reach every customer
- maintenance & cron > expires memberships past their end date and keeps financial history
- maintenance & cron > maintenance mode blocks customer API but not admin

## Not covered by automated tests

- Browser UI behaviour (no end-to-end browser tests yet; Playwright is a good next step).
- Real UddoktaPay, email and SMS providers (the gateway is tested with a stubbed fetcher; providers are not called).
- Real Turnstile verification (test and dev environments skip it; production fails closed).
- Production deployment: not performed. Requires a Cloudflare account, the values in docs/DEPLOYMENT.md and GitHub secrets.

## How to run

```bash
npm install
npm test               # all tests
npx vitest run test/ads.test.ts    # one file
npm run typecheck
```
