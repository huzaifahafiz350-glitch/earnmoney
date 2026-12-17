-- Rewards platform: initial schema
-- Money is stored as INTEGER poisha (1 BDT = 100 poisha). Timestamps are ISO-8601 UTC text.
PRAGMA foreign_keys = ON;

-- ───────────────────────── Identity ─────────────────────────
CREATE TABLE users (
  id                 TEXT PRIMARY KEY,
  user_code          TEXT NOT NULL UNIQUE,              -- public unique user id, e.g. U1000001
  full_name          TEXT NOT NULL,
  phone              TEXT NOT NULL UNIQUE,              -- normalised 01XXXXXXXXX
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash      TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  email_verified_at  TEXT,
  phone_verified_at  TEXT,
  referral_code      TEXT NOT NULL UNIQUE,
  referred_by        TEXT REFERENCES users(id),
  language           TEXT NOT NULL DEFAULT 'bn' CHECK (language IN ('bn','en')),
  failed_logins      INTEGER NOT NULL DEFAULT 0,
  locked_until       TEXT,
  suspended_reason   TEXT,
  last_login_at      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_users_created ON users(created_at);
CREATE INDEX idx_users_referred_by ON users(referred_by);

CREATE TABLE user_counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO user_counters (name, value) VALUES ('user_code', 1000000);

CREATE TABLE admin_roles (
  id           TEXT PRIMARY KEY,                         -- super_admin, admin, moderator, custom ids
  name         TEXT NOT NULL UNIQUE,
  description  TEXT,
  permissions  TEXT NOT NULL DEFAULT '[]',               -- JSON array of permission strings; "*" = all
  is_system    INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE admin_users (
  id             TEXT PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name      TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role_id        TEXT NOT NULL REFERENCES admin_roles(id),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TEXT,
  last_login_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- One table for customer and admin sessions; only a SHA-256 hash of the token is stored.
CREATE TABLE user_sessions (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  subject_type  TEXT NOT NULL CHECK (subject_type IN ('user','admin')),
  subject_id    TEXT NOT NULL,
  ip            TEXT,
  user_agent    TEXT,
  remember      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at    TEXT NOT NULL,
  revoked_at    TEXT
);
CREATE INDEX idx_sessions_subject ON user_sessions(subject_type, subject_id);

CREATE TABLE verification_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  purpose     TEXT NOT NULL CHECK (purpose IN ('verify_email','verify_phone','password_reset')),
  code_hash   TEXT NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TEXT NOT NULL,
  consumed_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_vcodes_user ON verification_codes(user_id, purpose);

CREATE TABLE user_notes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  admin_id    TEXT NOT NULL REFERENCES admin_users(id),
  note        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_user_notes_user ON user_notes(user_id);

-- ───────────────────────── Packages & memberships ─────────────────────────
CREATE TABLE packages (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  name_bn         TEXT,
  description     TEXT NOT NULL DEFAULT '',
  description_bn  TEXT NOT NULL DEFAULT '',
  price           INTEGER NOT NULL CHECK (price >= 0),
  duration_days   INTEGER NOT NULL CHECK (duration_days > 0),
  daily_ad_limit  INTEGER NOT NULL CHECK (daily_ad_limit >= 0),
  reward_eligible INTEGER NOT NULL DEFAULT 1 CHECK (reward_eligible IN (0,1)),
  is_active       INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  display_order   INTEGER NOT NULL DEFAULT 0,
  deleted_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE memberships (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id),
  package_id      TEXT NOT NULL REFERENCES packages(id),
  payment_id      TEXT,                                  -- payment_transactions.id
  status          TEXT NOT NULL DEFAULT 'pending_payment'
                  CHECK (status IN ('pending_payment','active','expired','cancelled','refunded')),
  -- snapshot of package terms at purchase time
  package_name    TEXT NOT NULL,
  price           INTEGER NOT NULL CHECK (price >= 0),
  duration_days   INTEGER NOT NULL,
  daily_ad_limit  INTEGER NOT NULL,
  reward_eligible INTEGER NOT NULL,
  starts_at       TEXT,
  expires_at      TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_memberships_user ON memberships(user_id, status);
CREATE INDEX idx_memberships_expiry ON memberships(status, expires_at);

-- ───────────────────────── Payments (membership fees) ─────────────────────────
CREATE TABLE payment_transactions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id),
  purpose          TEXT NOT NULL DEFAULT 'membership' CHECK (purpose IN ('membership')),
  membership_id    TEXT REFERENCES memberships(id),
  provider         TEXT NOT NULL CHECK (provider IN ('uddoktapay','manual')),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  status           TEXT NOT NULL DEFAULT 'initiated'
                   CHECK (status IN ('initiated','pending','completed','failed','cancelled','refunded')),
  provider_ref     TEXT,                                 -- gateway invoice id, or manual "method:trxid"
  provider_txn_id  TEXT,                                 -- bKash/Nagad transaction id reported by gateway/customer
  payment_method   TEXT,
  sender_number    TEXT,
  raw_verification TEXT,                                 -- JSON of last server-to-server verification
  verified_by      TEXT,                                 -- 'gateway' or admin id
  verified_at      TEXT,
  refund_status    TEXT CHECK (refund_status IN ('requested','refunded','rejected')),
  refund_reason    TEXT,
  admin_note       TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX uq_payment_provider_ref ON payment_transactions(provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE UNIQUE INDEX uq_payment_provider_txn ON payment_transactions(provider_txn_id) WHERE provider_txn_id IS NOT NULL AND status IN ('pending','completed','refunded');
CREATE INDEX idx_payments_user ON payment_transactions(user_id, created_at);
CREATE INDEX idx_payments_status ON payment_transactions(status, created_at);

-- ───────────────────────── Advertising ─────────────────────────
CREATE TABLE advertiser_campaigns (
  id                TEXT PRIMARY KEY,
  advertiser_name   TEXT NOT NULL,
  advertiser_email  TEXT,
  advertiser_phone  TEXT,
  title             TEXT NOT NULL,
  description       TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','exhausted','ended')),
  platform_fee_bps  INTEGER NOT NULL DEFAULT 3000 CHECK (platform_fee_bps BETWEEN 0 AND 10000), -- share of funding kept as ad revenue
  budget_funded     INTEGER NOT NULL DEFAULT 0 CHECK (budget_funded >= 0),   -- reward budget from verified fundings
  budget_spent      INTEGER NOT NULL DEFAULT 0 CHECK (budget_spent >= 0),    -- reserved for pending + credited rewards
  start_at          TEXT,
  end_at            TEXT,
  created_by        TEXT REFERENCES admin_users(id),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (budget_spent <= budget_funded)
);
CREATE INDEX idx_campaigns_status ON advertiser_campaigns(status);

-- Verified advertiser (or independent business) money that funds a campaign.
CREATE TABLE campaign_fundings (
  id               TEXT PRIMARY KEY,
  campaign_id      TEXT NOT NULL REFERENCES advertiser_campaigns(id),
  source           TEXT NOT NULL CHECK (source IN ('advertiser','business_funds')),
  gross_amount     INTEGER NOT NULL CHECK (gross_amount > 0),
  platform_fee     INTEGER NOT NULL CHECK (platform_fee >= 0),
  reward_budget    INTEGER NOT NULL CHECK (reward_budget >= 0),
  payment_method   TEXT NOT NULL,
  payment_reference TEXT NOT NULL,
  verified_by      TEXT NOT NULL REFERENCES admin_users(id),
  note             TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (payment_method, payment_reference),
  CHECK (platform_fee + reward_budget = gross_amount)
);
CREATE INDEX idx_fundings_campaign ON campaign_fundings(campaign_id);

CREATE TABLE advertisements (
  id                    TEXT PRIMARY KEY,
  campaign_id           TEXT NOT NULL REFERENCES advertiser_campaigns(id),
  ad_type               TEXT NOT NULL CHECK (ad_type IN ('admin','sponsored','network')),
  network_provider      TEXT,                            -- only for approved rewarded-ad networks
  title                 TEXT NOT NULL,
  title_bn              TEXT,
  description           TEXT NOT NULL DEFAULT '',
  image_url             TEXT,
  target_url            TEXT,
  video_url             TEXT,
  duration_seconds      INTEGER NOT NULL DEFAULT 30 CHECK (duration_seconds BETWEEN 5 AND 600),
  reward_amount         INTEGER NOT NULL CHECK (reward_amount >= 0),
  daily_view_limit      INTEGER NOT NULL DEFAULT 1000 CHECK (daily_view_limit > 0),
  per_user_daily_limit  INTEGER NOT NULL DEFAULT 1 CHECK (per_user_daily_limit BETWEEN 1 AND 10),
  eligible_package_ids  TEXT NOT NULL DEFAULT '[]',      -- JSON array; [] = all reward-eligible packages
  start_at              TEXT,
  end_at                TEXT,
  status                TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('active','inactive')),
  deleted_at            TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (ad_type <> 'network' OR network_provider IS NOT NULL)
);
CREATE INDEX idx_ads_campaign ON advertisements(campaign_id);
CREATE INDEX idx_ads_status ON advertisements(status);

CREATE TABLE ad_view_sessions (
  id                TEXT PRIMARY KEY,
  token_hash        TEXT NOT NULL UNIQUE,
  user_id           TEXT NOT NULL REFERENCES users(id),
  ad_id             TEXT NOT NULL REFERENCES advertisements(id),
  campaign_id       TEXT NOT NULL REFERENCES advertiser_campaigns(id),
  membership_id     TEXT NOT NULL REFERENCES memberships(id),
  view_date         TEXT NOT NULL,                       -- Asia/Dhaka calendar date
  status            TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started','completed','expired','rejected')),
  reward_amount     INTEGER NOT NULL,                    -- snapshot
  required_seconds  INTEGER NOT NULL,
  heartbeats        INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TEXT,
  started_at        TEXT NOT NULL,
  expires_at        TEXT NOT NULL,
  completed_at      TEXT,
  reject_reason     TEXT,
  ip                TEXT,
  user_agent        TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_avs_user_date ON ad_view_sessions(user_id, view_date);
CREATE INDEX idx_avs_ad_date ON ad_view_sessions(ad_id, view_date);
CREATE INDEX idx_avs_ip_date ON ad_view_sessions(ip, view_date);

CREATE TABLE ad_completions (
  id                  TEXT PRIMARY KEY,
  session_id          TEXT NOT NULL UNIQUE REFERENCES ad_view_sessions(id),
  user_id             TEXT NOT NULL REFERENCES users(id),
  ad_id               TEXT NOT NULL REFERENCES advertisements(id),
  view_date           TEXT NOT NULL,
  verification_method TEXT NOT NULL CHECK (verification_method IN ('server_session','network_callback')),
  external_ref        TEXT UNIQUE,                        -- network callback transaction id (replay protection)
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_completions_user_date ON ad_completions(user_id, view_date);

-- Concurrency-safe daily counters: CHECK constraints make a D1 batch fail (and roll back) at the limit.
CREATE TABLE user_daily_ad_usage (
  user_id       TEXT NOT NULL REFERENCES users(id),
  view_date     TEXT NOT NULL,
  completed     INTEGER NOT NULL DEFAULT 0,
  ad_limit      INTEGER NOT NULL,
  reward_total  INTEGER NOT NULL DEFAULT 0,
  reward_cap    INTEGER NOT NULL,
  PRIMARY KEY (user_id, view_date),
  CHECK (completed <= ad_limit),
  CHECK (reward_total <= reward_cap)
);

CREATE TABLE ad_daily_stats (
  ad_id       TEXT NOT NULL REFERENCES advertisements(id),
  view_date   TEXT NOT NULL,
  completed   INTEGER NOT NULL DEFAULT 0,
  view_limit  INTEGER NOT NULL,
  PRIMARY KEY (ad_id, view_date),
  CHECK (completed <= view_limit)
);

CREATE TABLE user_ad_daily (
  user_id    TEXT NOT NULL,
  ad_id      TEXT NOT NULL,
  view_date  TEXT NOT NULL,
  completed  INTEGER NOT NULL DEFAULT 0,
  max_views  INTEGER NOT NULL,
  PRIMARY KEY (user_id, ad_id, view_date),
  CHECK (completed <= max_views)
);

-- ───────────────────────── Ledger (double entry) ─────────────────────────
CREATE TABLE ledger_accounts (
  id            TEXT PRIMARY KEY,                        -- e.g. user:<id>:available, campaign:<id>:budget, sys:cash
  account_type  TEXT NOT NULL CHECK (account_type IN ('asset','liability','revenue','expense','equity')),
  name          TEXT NOT NULL,
  user_id       TEXT REFERENCES users(id),
  campaign_id   TEXT REFERENCES advertiser_campaigns(id),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE wallets (
  user_id          TEXT PRIMARY KEY REFERENCES users(id),
  available        INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
  pending          INTEGER NOT NULL DEFAULT 0 CHECK (pending >= 0),
  reserved         INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  total_earned     INTEGER NOT NULL DEFAULT 0 CHECK (total_earned >= 0),
  total_withdrawn  INTEGER NOT NULL DEFAULT 0 CHECK (total_withdrawn >= 0),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Journal header. Immutable once written.
CREATE TABLE wallet_transactions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT REFERENCES users(id),
  txn_type         TEXT NOT NULL CHECK (txn_type IN (
                     'ad_reward_pending','ad_reward_credit','ad_reward_reversal',
                     'membership_payment','membership_refund',
                     'withdrawal_reserve','withdrawal_release','withdrawal_payout',
                     'admin_adjustment','campaign_funding','business_expense')),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  status           TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed')),
  reference_type   TEXT,
  reference_id     TEXT,
  description      TEXT NOT NULL DEFAULT '',
  idempotency_key  TEXT NOT NULL UNIQUE,
  created_by       TEXT,                                 -- 'system', 'gateway', or admin id
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_wtx_user ON wallet_transactions(user_id, created_at);
CREATE INDEX idx_wtx_type ON wallet_transactions(txn_type, created_at);
CREATE INDEX idx_wtx_ref ON wallet_transactions(reference_type, reference_id);

CREATE TABLE ledger_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  txn_id      TEXT NOT NULL REFERENCES wallet_transactions(id),
  account_id  TEXT NOT NULL REFERENCES ledger_accounts(id),
  debit       INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit      INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK ((debit = 0) <> (credit = 0))
);
CREATE INDEX idx_entries_txn ON ledger_entries(txn_id);
CREATE INDEX idx_entries_account ON ledger_entries(account_id);

CREATE TRIGGER trg_wtx_no_update BEFORE UPDATE ON wallet_transactions
BEGIN SELECT RAISE(ABORT, 'wallet_transactions are immutable'); END;
CREATE TRIGGER trg_wtx_no_delete BEFORE DELETE ON wallet_transactions
BEGIN SELECT RAISE(ABORT, 'wallet_transactions are immutable'); END;
CREATE TRIGGER trg_entries_no_update BEFORE UPDATE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger_entries are immutable'); END;
CREATE TRIGGER trg_entries_no_delete BEFORE DELETE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger_entries are immutable'); END;

-- ───────────────────────── Rewards ─────────────────────────
CREATE TABLE reward_transactions (
  id               TEXT PRIMARY KEY,
  completion_id    TEXT NOT NULL UNIQUE REFERENCES ad_completions(id),
  user_id          TEXT NOT NULL REFERENCES users(id),
  ad_id            TEXT NOT NULL REFERENCES advertisements(id),
  campaign_id      TEXT NOT NULL REFERENCES advertiser_campaigns(id),
  amount           INTEGER NOT NULL CHECK (amount > 0),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','credited')),
  review_note      TEXT,
  reviewed_by      TEXT,
  reviewed_at      TEXT,
  credited_txn_id  TEXT REFERENCES wallet_transactions(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_rewards_user ON reward_transactions(user_id, created_at);
CREATE INDEX idx_rewards_status ON reward_transactions(status, created_at);

-- Only forward status transitions; amount and owner can never change; rows can't be deleted.
CREATE TRIGGER trg_reward_transition BEFORE UPDATE ON reward_transactions
WHEN NOT (
  (OLD.status = NEW.status AND OLD.status = 'pending') OR
  (OLD.status = 'pending'  AND NEW.status IN ('approved','rejected')) OR
  (OLD.status = 'approved' AND NEW.status = 'credited')
) OR NEW.amount <> OLD.amount OR NEW.user_id <> OLD.user_id OR NEW.completion_id <> OLD.completion_id
BEGIN SELECT RAISE(ABORT, 'invalid reward status transition'); END;
CREATE TRIGGER trg_reward_no_delete BEFORE DELETE ON reward_transactions
BEGIN SELECT RAISE(ABORT, 'reward_transactions cannot be deleted'); END;

-- ───────────────────────── Withdrawals ─────────────────────────
CREATE TABLE withdrawal_requests (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id),
  method             TEXT NOT NULL CHECK (method IN ('bkash','nagad','rocket')),
  account_name       TEXT NOT NULL,
  account_number     TEXT NOT NULL,
  amount             INTEGER NOT NULL CHECK (amount > 0),
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','processing','paid','rejected')),
  idempotency_key    TEXT NOT NULL UNIQUE,
  reserve_txn_id     TEXT NOT NULL REFERENCES wallet_transactions(id),
  settle_txn_id      TEXT REFERENCES wallet_transactions(id),
  payout_reference   TEXT,
  admin_note         TEXT,
  approved_by        TEXT,
  approved_at        TEXT,
  paid_by            TEXT,
  paid_at            TEXT,
  rejected_by        TEXT,
  rejected_at        TEXT,
  reject_reason      TEXT,
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (status <> 'paid' OR (payout_reference IS NOT NULL AND paid_by IS NOT NULL))
);
CREATE INDEX idx_withdrawals_user ON withdrawal_requests(user_id, created_at);
CREATE INDEX idx_withdrawals_status ON withdrawal_requests(status, created_at);
CREATE UNIQUE INDEX uq_withdrawal_payout_ref ON withdrawal_requests(method, payout_reference) WHERE payout_reference IS NOT NULL;

CREATE TRIGGER trg_withdrawal_transition BEFORE UPDATE OF status ON withdrawal_requests
WHEN OLD.status <> NEW.status AND NOT (
  (OLD.status = 'pending'    AND NEW.status IN ('approved','rejected')) OR
  (OLD.status = 'approved'   AND NEW.status IN ('processing','paid','rejected')) OR
  (OLD.status = 'processing' AND NEW.status IN ('paid','rejected'))
)
BEGIN SELECT RAISE(ABORT, 'invalid withdrawal status transition'); END;
CREATE TRIGGER trg_withdrawal_amount_locked BEFORE UPDATE OF amount, user_id, method, account_number ON withdrawal_requests
BEGIN SELECT RAISE(ABORT, 'withdrawal request details are immutable'); END;
CREATE TRIGGER trg_withdrawal_no_delete BEFORE DELETE ON withdrawal_requests
BEGIN SELECT RAISE(ABORT, 'withdrawal requests cannot be deleted'); END;

-- ───────────────────────── Business expenses ─────────────────────────
CREATE TABLE business_expenses (
  id           TEXT PRIMARY KEY,
  category     TEXT NOT NULL,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  incurred_on  TEXT NOT NULL,
  description  TEXT NOT NULL,
  txn_id       TEXT NOT NULL REFERENCES wallet_transactions(id),
  created_by   TEXT NOT NULL REFERENCES admin_users(id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_expenses_date ON business_expenses(incurred_on);

-- ───────────────────────── Notifications & support ─────────────────────────
CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),               -- NULL = broadcast to all customers
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'info' CHECK (kind IN ('info','success','warning','alert')),
  link        TEXT,
  created_by  TEXT,
  read_at     TEXT,                                     -- for direct notifications
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at);

CREATE TABLE notification_reads (
  notification_id TEXT NOT NULL REFERENCES notifications(id),
  user_id         TEXT NOT NULL REFERENCES users(id),
  read_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (notification_id, user_id)
);

CREATE TABLE support_tickets (
  id          TEXT PRIMARY KEY,
  ticket_no   INTEGER NOT NULL UNIQUE,
  user_id     TEXT NOT NULL REFERENCES users(id),
  category    TEXT NOT NULL CHECK (category IN ('account','payment','membership','ads','withdrawal','technical','other')),
  subject     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','awaiting_customer','answered','closed')),
  priority    TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high')),
  assigned_to TEXT REFERENCES admin_users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_tickets_user ON support_tickets(user_id, updated_at);
CREATE INDEX idx_tickets_status ON support_tickets(status, updated_at);

CREATE TABLE support_messages (
  id           TEXT PRIMARY KEY,
  ticket_id    TEXT NOT NULL REFERENCES support_tickets(id),
  sender_type  TEXT NOT NULL CHECK (sender_type IN ('user','admin')),
  sender_id    TEXT NOT NULL,
  body         TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_support_messages_ticket ON support_messages(ticket_id, created_at);

-- ───────────────────────── Settings & content ─────────────────────────
CREATE TABLE website_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,                            -- JSON
  is_public   INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0,1)),
  updated_by  TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE content_pages (
  slug        TEXT PRIMARY KEY,
  title_en    TEXT NOT NULL,
  title_bn    TEXT NOT NULL,
  body_en     TEXT NOT NULL DEFAULT '',                 -- limited markdown, rendered safely on the client
  body_bn     TEXT NOT NULL DEFAULT '',
  updated_by  TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE faqs (
  id             TEXT PRIMARY KEY,
  question_en    TEXT NOT NULL,
  question_bn    TEXT NOT NULL,
  answer_en      TEXT NOT NULL,
  answer_bn      TEXT NOT NULL,
  display_order  INTEGER NOT NULL DEFAULT 0,
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE contact_messages (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  phone       TEXT,
  topic       TEXT NOT NULL DEFAULT 'general',
  message     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','archived')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE payment_gateway_settings (
  provider    TEXT PRIMARY KEY CHECK (provider IN ('uddoktapay','manual')),
  enabled     INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  mode        TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox','live')),
  config      TEXT NOT NULL DEFAULT '{}',               -- non-secret JSON only; secrets live in Worker secrets
  updated_by  TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ───────────────────────── Security ─────────────────────────
CREATE TABLE audit_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type   TEXT NOT NULL CHECK (actor_type IN ('user','admin','system','gateway')),
  actor_id     TEXT,
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    TEXT,
  reason       TEXT,
  metadata     TEXT NOT NULL DEFAULT '{}',
  ip           TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_audit_actor ON audit_logs(actor_type, actor_id, created_at);
CREATE INDEX idx_audit_target ON audit_logs(target_type, target_id);
CREATE INDEX idx_audit_action ON audit_logs(action, created_at);
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs are append-only'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT, 'audit_logs are append-only'); END;

CREATE TABLE fraud_events (
  id           TEXT PRIMARY KEY,
  user_id      TEXT REFERENCES users(id),
  event_type   TEXT NOT NULL,
  severity     TEXT NOT NULL DEFAULT 'low' CHECK (severity IN ('low','medium','high')),
  details      TEXT NOT NULL DEFAULT '{}',
  ip           TEXT,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','dismissed')),
  reviewed_by  TEXT,
  review_note  TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_fraud_user ON fraud_events(user_id, created_at);
CREATE INDEX idx_fraud_status ON fraud_events(status, created_at);

CREATE TABLE rate_limits (
  key           TEXT PRIMARY KEY,
  window_start  INTEGER NOT NULL,
  count         INTEGER NOT NULL
);

CREATE TABLE webhook_events (
  id           TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  event_key    TEXT NOT NULL,
  payload      TEXT NOT NULL,
  result       TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (provider, event_key)
);

-- Guard table: inserting ok=0 fails the CHECK and aborts (rolls back) the whole D1 batch.
-- Used as `INSERT INTO _guard (ok) SELECT 0 WHERE changes() = 0` after conditional updates.
CREATE TABLE _guard (ok INTEGER NOT NULL CONSTRAINT guard_failed CHECK (ok = 1));
