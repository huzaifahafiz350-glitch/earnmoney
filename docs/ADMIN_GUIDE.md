# Admin guide

The admin panel is at `/admin`. It uses its own login and session (separate from member accounts, cookie limited to `/api/admin`). The admin panel is in English; the public site and member dashboard are in Bangla and English.

## Roles

| Role | Can do |
|---|---|
| Super Admin | everything, including admins, roles, payment gateways and security settings |
| Admin | operations and finance, but not gateways, security settings or admin accounts |
| Moderator | view users and add notes, review rewards, view ad history and withdrawals, support tickets, fraud review |

Roles are editable in **Roles & Permissions**. Menu items a role cannot use are hidden, and the API enforces the same permissions.

## Daily workflow

1. **Dashboard**: check pending rewards, pending withdrawals, open tickets, fraud alerts, and the funding warning (shown if business-funded reward budgets exceed advertiser revenue).
2. **Reward Approvals**: review pending rewards. Flags show why a reward was held (shared IP, IP volume, IP change, open fraud case). Approve credits the member; reject returns the amount to the campaign budget.
3. **Withdrawal Requests**: approve → mark processing → send the money in bKash/Nagad/Rocket → **mark paid with the provider's transaction reference**. A reference can only be used once. With dual control on (Settings → Withdrawal), the person who approved cannot also mark it paid.
4. **Membership Payments**: for manual payments, check the reference in your bKash/Nagad/Rocket merchant account before clicking Verify. For UddoktaPay, use Recheck to re-query the gateway.
5. **Support Tickets** and **Contact Messages**.

## Advertisers, campaigns and ads

1. **Campaigns** → create a campaign for the advertiser (reward per view, daily view cap, dates).
2. **Fund** the campaign once the advertiser's payment has reached your account: enter gross amount, method, reference, and the platform fee %. Tick the confirmation box. The fee is booked as ad revenue; the rest becomes the reward budget. Business-funded budgets (promotions) are marked separately.
3. **Activate** the campaign (requires available budget).
4. **Advertisements** → add ads to the campaign: title, type (image/video/link), media (upload or HTTPS URL), required view seconds, daily limit per user, package eligibility.
5. Ads stop automatically when the campaign budget can't cover another reward, at the end date, or when paused.

## Money corrections

**Users → user → Adjust balance** credits or debits a member's available balance. A reason (at least 10 characters) is mandatory and the action is written to the audit log. A debit cannot exceed the available balance. Nothing in the ledger is ever deleted; mistakes are fixed with a reversing adjustment.

Suspending or closing a user blocks login and earning but never deletes their financial history.

## Reports

**Reports & Analytics** shows daily/weekly/monthly ad revenue, membership revenue, reward costs, withdrawals and business expenses, with a table view under each chart. Profit is calculated from verified revenue only. Membership deposits are shown separately and are never counted as ad revenue.

**Wallet Ledger** shows every journal entry, and **Ledger health** checks that all journals balance and cached wallets match the ledger.

## Settings you will likely change

| Section | Key settings |
|---|---|
| Rewards | approval mode (manual or auto), max daily reward per member, heartbeat interval, max completions per IP per day |
| Withdrawal | min and max amount, methods, open requests limit, dual control, require active membership |
| Registration | open/closed, require email/phone verification |
| Login / Security | lockout policy, session length, Turnstile on/off, rate limits |
| Maintenance | site-wide maintenance message (admins can still log in) |
| Referral | tracking only. There are no referral commissions, by design |

## Audit log

Every admin action (logins, settings changes, approvals, payouts, adjustments, status changes) is written to an append-only audit log with actor, target, IP and details. It cannot be edited or deleted, including by a Super Admin.
