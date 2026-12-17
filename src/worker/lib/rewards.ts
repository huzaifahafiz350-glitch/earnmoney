import type { Env } from "../env";
import { auditStmt } from "./audit";
import { randomToken, sha256 } from "./crypto";
import { fraudStmt, rewardRiskSignals } from "./fraud";
import { acct, txnStmts } from "./ledger";
import { currentMembership } from "./membership";
import { notifyUserStmt } from "./notify";
import { getSetting } from "./settings";
import { HttpError, addSeconds, constraintName, dhakaDate, guardStmt, jsonParse, newId, nowIso } from "./util";

type AdRow = {
  id: string; campaign_id: string; ad_type: string; network_provider: string | null; title: string; title_bn: string | null;
  description: string; image_url: string | null; target_url: string | null; video_url: string | null; duration_seconds: number;
  reward_amount: number; daily_view_limit: number; per_user_daily_limit: number; eligible_package_ids: string;
  start_at: string | null; end_at: string | null; status: string;
  c_status: string; c_start: string | null; c_end: string | null; budget_funded: number; budget_spent: number;
};

const AD_SELECT = `SELECT a.*, c.status AS c_status, c.start_at AS c_start, c.end_at AS c_end, c.budget_funded, c.budget_spent
  FROM advertisements a JOIN advertiser_campaigns c ON c.id = a.campaign_id`;

function inWindow(now: string, start: string | null, end: string | null) {
  return (!start || start <= now) && (!end || end > now);
}

/** Server-side eligibility. Returns a reason code when the user cannot watch this ad right now. */
function eligibility(ad: AdRow, membership: { package_id: string; reward_eligible: number } | null, now: string): string | null {
  if (ad.status !== "active") return "ad_inactive";
  if (!inWindow(now, ad.start_at, ad.end_at)) return "ad_outside_schedule";
  if (ad.c_status !== "active") return "campaign_inactive";
  if (!inWindow(now, ad.c_start, ad.c_end)) return "campaign_outside_schedule";
  if (ad.reward_amount <= 0) return "no_reward";
  if (ad.budget_funded - ad.budget_spent < ad.reward_amount) return "budget_exhausted";
  if (!membership) return "no_active_membership";
  if (!membership.reward_eligible) return "package_not_eligible";
  const eligible = jsonParse<string[]>(ad.eligible_package_ids, []);
  if (eligible.length && !eligible.includes(membership.package_id)) return "package_not_eligible";
  return null;
}

export async function listAdsForUser(env: Env, userId: string) {
  const db = env.DB;
  const now = nowIso();
  const today = dhakaDate();
  const [membership, ads, usage, perAd, adStats] = await Promise.all([
    currentMembership(db, userId),
    db.prepare(`${AD_SELECT} WHERE a.status = 'active' AND a.deleted_at IS NULL AND c.status = 'active' ORDER BY a.reward_amount DESC, a.created_at`).all<AdRow>(),
    db.prepare("SELECT completed, reward_total FROM user_daily_ad_usage WHERE user_id = ? AND view_date = ?").bind(userId, today).first<{ completed: number; reward_total: number }>(),
    db.prepare("SELECT ad_id, completed FROM user_ad_daily WHERE user_id = ? AND view_date = ?").bind(userId, today).all<{ ad_id: string; completed: number }>(),
    db.prepare("SELECT ad_id, completed FROM ad_daily_stats WHERE view_date = ?").bind(today).all<{ ad_id: string; completed: number }>(),
  ]);
  const perAdMap = new Map(perAd.results.map((r) => [r.ad_id, r.completed]));
  const statMap = new Map(adStats.results.map((r) => [r.ad_id, r.completed]));
  const dailyLimit = membership?.daily_ad_limit ?? 0;
  const completedToday = usage?.completed ?? 0;
  const items = ads.results.map((ad) => {
    let reason = eligibility(ad, membership, now);
    const mine = perAdMap.get(ad.id) ?? 0;
    if (!reason && mine >= ad.per_user_daily_limit) reason = "already_completed_today";
    if (!reason && (statMap.get(ad.id) ?? 0) >= ad.daily_view_limit) reason = "ad_daily_limit_reached";
    if (!reason && completedToday >= dailyLimit) reason = "daily_limit_reached";
    return {
      id: ad.id, title: ad.title, title_bn: ad.title_bn, description: ad.description, image_url: ad.image_url,
      ad_type: ad.ad_type, duration_seconds: ad.duration_seconds, reward_amount: ad.reward_amount,
      completed_today: mine, per_user_daily_limit: ad.per_user_daily_limit, available: !reason, reason,
    };
  }).filter((a) => a.reason !== "package_not_eligible" && a.reason !== "budget_exhausted" && a.reason !== "ad_outside_schedule" && a.reason !== "campaign_outside_schedule");
  return {
    membership: membership ? { package_name: membership.package_name, daily_ad_limit: membership.daily_ad_limit, expires_at: membership.expires_at } : null,
    today: { date: today, completed: completedToday, limit: dailyLimit, reward_total: usage?.reward_total ?? 0 },
    ads: items,
  };
}

export async function startAdSession(env: Env, userId: string, adId: string, ip: string, ua: string) {
  const db = env.DB;
  const now = new Date();
  const nowS = now.toISOString();
  const today = dhakaDate(now);
  const rewards = await getSetting(db, "rewards");
  if (rewards.require_verified_contact) {
    const u = await db.prepare("SELECT email_verified_at, phone_verified_at FROM users WHERE id = ?").bind(userId).first<{ email_verified_at: string | null; phone_verified_at: string | null }>();
    if (!u?.email_verified_at && !u?.phone_verified_at) throw new HttpError(403, "verification_required", "Verify your email or phone before watching ads");
  }
  const [ad, membership] = await Promise.all([
    db.prepare(`${AD_SELECT} WHERE a.id = ? AND a.deleted_at IS NULL`).bind(adId).first<AdRow>(),
    currentMembership(db, userId),
  ]);
  if (!ad) throw new HttpError(404, "ad_not_found", "Advertisement not found");
  const reason = eligibility(ad, membership, nowS);
  if (reason) throw new HttpError(409, reason, reasonMessage(reason));

  const [usage, mine, stat] = await Promise.all([
    db.prepare("SELECT completed FROM user_daily_ad_usage WHERE user_id = ? AND view_date = ?").bind(userId, today).first<{ completed: number }>(),
    db.prepare("SELECT completed FROM user_ad_daily WHERE user_id = ? AND ad_id = ? AND view_date = ?").bind(userId, adId, today).first<{ completed: number }>(),
    db.prepare("SELECT completed FROM ad_daily_stats WHERE ad_id = ? AND view_date = ?").bind(adId, today).first<{ completed: number }>(),
  ]);
  if ((usage?.completed ?? 0) >= membership!.daily_ad_limit) throw new HttpError(409, "daily_limit_reached", reasonMessage("daily_limit_reached"));
  if ((mine?.completed ?? 0) >= ad.per_user_daily_limit) throw new HttpError(409, "already_completed_today", reasonMessage("already_completed_today"));
  if ((stat?.completed ?? 0) >= ad.daily_view_limit) throw new HttpError(409, "ad_daily_limit_reached", reasonMessage("ad_daily_limit_reached"));

  const token = randomToken(32);
  const id = newId("avs");
  const expires = addSeconds(now, ad.duration_seconds + rewards.session_grace_seconds);
  await db.batch([
    // only one open viewing session per user at a time
    db.prepare("UPDATE ad_view_sessions SET status = 'expired' WHERE user_id = ? AND status = 'started'").bind(userId),
    db.prepare(
      `INSERT INTO ad_view_sessions (id, token_hash, user_id, ad_id, campaign_id, membership_id, view_date, reward_amount, required_seconds, started_at, expires_at, ip, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, await sha256(token), userId, ad.id, ad.campaign_id, membership!.id, today, ad.reward_amount, ad.duration_seconds, nowS, expires.toISOString(), ip, ua.slice(0, 300)),
  ]);
  return {
    session_id: id,
    token,
    required_seconds: ad.duration_seconds,
    heartbeat_interval_seconds: rewards.heartbeat_interval_seconds,
    expires_at: expires.toISOString(),
    ad: { id: ad.id, title: ad.title, title_bn: ad.title_bn, description: ad.description, image_url: ad.image_url, video_url: ad.video_url, target_url: ad.target_url, ad_type: ad.ad_type, network_provider: ad.network_provider },
  };
}

type SessionRow = {
  id: string; token_hash: string; user_id: string; ad_id: string; campaign_id: string; membership_id: string; view_date: string; status: string;
  reward_amount: number; required_seconds: number; heartbeats: number; last_heartbeat_at: string | null; started_at: string; expires_at: string; ip: string | null;
};

async function loadOwnedSession(db: D1Database, sessionId: string, userId: string, token: string) {
  const s = await db.prepare("SELECT * FROM ad_view_sessions WHERE id = ?").bind(sessionId).first<SessionRow>();
  if (!s || s.user_id !== userId || s.token_hash !== (await sha256(token))) throw new HttpError(404, "session_not_found", "Viewing session not found");
  if (s.status !== "started") throw new HttpError(409, "session_closed", "This viewing session is no longer active");
  if (s.expires_at <= nowIso()) {
    await db.prepare("UPDATE ad_view_sessions SET status = 'expired' WHERE id = ? AND status = 'started'").bind(s.id).run();
    throw new HttpError(409, "session_expired", "The viewing session expired. Please start again.");
  }
  return s;
}

/** Server-recorded presence signal. Heartbeats that arrive faster than allowed are ignored (not counted). */
export async function heartbeat(env: Env, userId: string, sessionId: string, token: string) {
  const s = await loadOwnedSession(env.DB, sessionId, userId, token);
  const rewards = await getSetting(env.DB, "rewards");
  const last = Date.parse(s.last_heartbeat_at ?? s.started_at);
  if (Date.now() - last < rewards.min_heartbeat_gap_seconds * 1000) return { counted: false, heartbeats: s.heartbeats };
  await env.DB.prepare("UPDATE ad_view_sessions SET heartbeats = heartbeats + 1, last_heartbeat_at = ? WHERE id = ? AND status = 'started'")
    .bind(nowIso(), s.id).run();
  return { counted: true, heartbeats: s.heartbeats + 1 };
}

export function requiredHeartbeats(requiredSeconds: number, intervalSeconds: number) {
  return Math.max(1, Math.floor(requiredSeconds / intervalSeconds) - 1);
}

/**
 * Validates a completed view and records a PENDING reward funded from the campaign budget — all in one atomic batch.
 * Limits (per-user daily, per-ad daily, per-user-per-ad, max daily reward) and the budget are enforced by
 * database CHECK constraints so concurrent requests can't overshoot them.
 */
export async function completeAdSession(
  env: Env,
  opts: { userId: string; sessionId: string; token?: string; method: "server_session" | "network_callback"; externalRef?: string; ip: string },
) {
  const db = env.DB;
  const rewards = await getSetting(db, "rewards");
  let s: SessionRow;
  if (opts.method === "server_session") {
    s = await loadOwnedSession(db, opts.sessionId, opts.userId, opts.token ?? "");
    const elapsed = (Date.now() - Date.parse(s.started_at)) / 1000;
    if (elapsed < s.required_seconds) throw new HttpError(409, "too_early", "Please watch the full advertisement");
    const needed = requiredHeartbeats(s.required_seconds, rewards.heartbeat_interval_seconds);
    if (s.heartbeats < needed) {
      await db.batch([
        db.prepare("UPDATE ad_view_sessions SET status = 'rejected', reject_reason = 'insufficient_presence' WHERE id = ? AND status = 'started'").bind(s.id),
        fraudStmt(db, { userId: opts.userId, type: "ad_presence_check_failed", severity: "low", details: { session: s.id, heartbeats: s.heartbeats, needed }, ip: opts.ip }),
      ]);
      throw new HttpError(409, "presence_not_verified", "We couldn't verify that the ad was watched. Please try again and keep this page open.");
    }
  } else {
    const row = await db.prepare("SELECT * FROM ad_view_sessions WHERE id = ?").bind(opts.sessionId).first<SessionRow>();
    if (!row || row.status !== "started") throw new HttpError(409, "session_closed");
    s = row;
  }

  // Re-check membership is still valid at completion time.
  const membership = await currentMembership(db, s.user_id);
  if (!membership || membership.id !== s.membership_id) throw new HttpError(409, "no_active_membership", reasonMessage("no_active_membership"));
  const ad = await db.prepare("SELECT daily_view_limit, per_user_daily_limit FROM advertisements WHERE id = ?").bind(s.ad_id).first<{ daily_view_limit: number; per_user_daily_limit: number }>();

  const signals = await rewardRiskSignals(db, s.user_id, opts.ip, s.view_date, rewards.max_completions_per_ip_per_day);
  if (s.ip && s.ip !== opts.ip) signals.push("ip_changed");

  const completionId = newId("cmp");
  const rewardId = newId("rwd");
  const amt = s.reward_amount;
  const pendingTxn = txnStmts(db, {
    userId: s.user_id, type: "ad_reward_pending", amount: amt, referenceType: "reward", referenceId: rewardId,
    description: "Ad reward (pending review)", idempotencyKey: `reward_pending:${s.id}`, createdBy: "system",
    entries: [{ account: acct.campaignBudget(s.campaign_id), debit: amt }, { account: acct.userPending(s.user_id), credit: amt }],
    wallet: { userId: s.user_id, pending: amt },
  });
  try {
    await db.batch([
      db.prepare("UPDATE ad_view_sessions SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'started'").bind(nowIso(), s.id),
      guardStmt(db),
      db.prepare("INSERT INTO ad_completions (id, session_id, user_id, ad_id, view_date, verification_method, external_ref) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(completionId, s.id, s.user_id, s.ad_id, s.view_date, opts.method, opts.externalRef ?? null),
      db.prepare(
        `INSERT INTO user_daily_ad_usage (user_id, view_date, completed, ad_limit, reward_total, reward_cap) VALUES (?, ?, 1, ?, ?, ?)
         ON CONFLICT(user_id, view_date) DO UPDATE SET completed = completed + 1, reward_total = reward_total + excluded.reward_total,
           ad_limit = excluded.ad_limit, reward_cap = excluded.reward_cap`,
      ).bind(s.user_id, s.view_date, membership.daily_ad_limit, amt, rewards.max_daily_reward),
      db.prepare(
        `INSERT INTO user_ad_daily (user_id, ad_id, view_date, completed, max_views) VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(user_id, ad_id, view_date) DO UPDATE SET completed = completed + 1, max_views = excluded.max_views`,
      ).bind(s.user_id, s.ad_id, s.view_date, ad?.per_user_daily_limit ?? 1),
      db.prepare(
        `INSERT INTO ad_daily_stats (ad_id, view_date, completed, view_limit) VALUES (?, ?, 1, ?)
         ON CONFLICT(ad_id, view_date) DO UPDATE SET completed = completed + 1, view_limit = excluded.view_limit`,
      ).bind(s.ad_id, s.view_date, ad?.daily_view_limit ?? 1),
      // Draw from the advertiser-funded budget. CHECK(budget_spent <= budget_funded) aborts if exhausted.
      db.prepare("UPDATE advertiser_campaigns SET budget_spent = budget_spent + ?, updated_at = ? WHERE id = ? AND status = 'active'")
        .bind(amt, nowIso(), s.campaign_id),
      guardStmt(db),
      db.prepare("INSERT INTO reward_transactions (id, completion_id, user_id, ad_id, campaign_id, amount, status, review_note) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)")
        .bind(rewardId, completionId, s.user_id, s.ad_id, s.campaign_id, amt, signals.length ? `risk: ${signals.join(",")}` : null),
      ...pendingTxn.stmts,
      ...(signals.length ? [fraudStmt(db, { userId: s.user_id, type: "reward_risk_signals", severity: signals.includes("open_fraud_events") ? "medium" : "low", details: { reward: rewardId, signals }, ip: opts.ip })] : []),
    ]);
  } catch (e) {
    const k = constraintName(e) ?? "";
    let code = "", msg = "";
    if (k.includes("completed <= ad_limit")) { code = "daily_limit_reached"; }
    else if (k.includes("reward_total <= reward_cap")) { code = "daily_reward_cap_reached"; }
    else if (k.includes("completed <= max_views")) { code = "already_completed_today"; }
    else if (k.includes("completed <= view_limit")) { code = "ad_daily_limit_reached"; }
    else if (k.includes("budget_spent <= budget_funded")) { code = "budget_exhausted"; await markExhausted(db, s.campaign_id); }
    else if (k === "guard") { code = "session_closed"; }
    else if (k.startsWith("unique")) { code = "duplicate_completion"; }
    if (!code) throw e;
    msg = reasonMessage(code);
    await db.prepare("UPDATE ad_view_sessions SET status = 'rejected', reject_reason = ? WHERE id = ? AND status = 'started'").bind(code, s.id).run();
    throw new HttpError(409, code, msg);
  }

  await maybeExhaust(db, s.campaign_id);

  let status: "pending" | "credited" = "pending";
  if (rewards.approval_mode === "auto" && signals.length === 0) {
    await approveAndCredit(db, rewardId, "system", null);
    status = "credited";
  }
  return { reward_id: rewardId, amount: amt, status, review_reasons: signals.length ? ["manual_review"] : [] };
}

async function markExhausted(db: D1Database, campaignId: string) {
  await db.batch([
    db.prepare("UPDATE advertiser_campaigns SET status = 'exhausted', updated_at = ? WHERE id = ? AND status = 'active'").bind(nowIso(), campaignId),
    auditStmt(db, { actorType: "system", action: "campaign.exhausted", targetType: "campaign", targetId: campaignId }),
  ]);
}

/** Stop the campaign once its remaining budget can't pay the smallest active reward. */
export async function maybeExhaust(db: D1Database, campaignId: string) {
  const r = await db.prepare(
    `SELECT c.budget_funded - c.budget_spent AS remaining,
            (SELECT MIN(reward_amount) FROM advertisements WHERE campaign_id = c.id AND status = 'active' AND deleted_at IS NULL AND reward_amount > 0) AS min_reward
     FROM advertiser_campaigns c WHERE c.id = ? AND c.status = 'active'`,
  ).bind(campaignId).first<{ remaining: number; min_reward: number | null }>();
  if (r && r.min_reward !== null && r.remaining < r.min_reward) await markExhausted(db, campaignId);
}

/** pending → approved → credited, moving money from the user's pending bucket to available. */
export async function approveAndCredit(db: D1Database, rewardId: string, actorId: string, note: string | null, ip?: string) {
  const r = await db.prepare("SELECT * FROM reward_transactions WHERE id = ?").bind(rewardId).first<{ id: string; user_id: string; amount: number; status: string }>();
  if (!r) throw new HttpError(404, "reward_not_found");
  if (r.status !== "pending") throw new HttpError(409, "reward_not_pending", `Reward is already ${r.status}`);
  const txn = txnStmts(db, {
    userId: r.user_id, type: "ad_reward_credit", amount: r.amount, referenceType: "reward", referenceId: r.id,
    description: "Ad reward credited", idempotencyKey: `reward_credit:${r.id}`, createdBy: actorId,
    entries: [{ account: acct.userPending(r.user_id), debit: r.amount }, { account: acct.userAvailable(r.user_id), credit: r.amount }],
    wallet: { userId: r.user_id, pending: -r.amount, available: r.amount, earned: r.amount },
  });
  try {
    await db.batch([
      db.prepare("UPDATE reward_transactions SET status = 'approved', reviewed_by = ?, reviewed_at = ?, review_note = COALESCE(?, review_note), updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(actorId, nowIso(), note, nowIso(), r.id),
      guardStmt(db),
      ...txn.stmts,
      db.prepare("UPDATE reward_transactions SET status = 'credited', credited_txn_id = ?, updated_at = ? WHERE id = ? AND status = 'approved'").bind(txn.id, nowIso(), r.id),
      guardStmt(db),
      ...(actorId === "system" ? [] : [auditStmt(db, { actorType: "admin", actorId, action: "reward.approve", targetType: "reward", targetId: r.id, reason: note, metadata: { amount: r.amount }, ip })]),
    ]);
  } catch (e) {
    const k = constraintName(e);
    if (k === "guard" || k?.startsWith("unique") || k === "transition") throw new HttpError(409, "reward_not_pending", "Reward was already processed");
    throw e;
  }
}

/** pending → rejected. The reserved amount goes back to the campaign budget. */
export async function rejectReward(db: D1Database, rewardId: string, actorId: string, reason: string, ip?: string) {
  const r = await db.prepare("SELECT * FROM reward_transactions WHERE id = ?").bind(rewardId).first<{ id: string; user_id: string; amount: number; status: string; campaign_id: string }>();
  if (!r) throw new HttpError(404, "reward_not_found");
  if (r.status !== "pending") throw new HttpError(409, "reward_not_pending", `Reward is already ${r.status}`);
  const txn = txnStmts(db, {
    userId: r.user_id, type: "ad_reward_reversal", amount: r.amount, referenceType: "reward", referenceId: r.id,
    description: "Ad reward rejected", idempotencyKey: `reward_reject:${r.id}`, createdBy: actorId,
    entries: [{ account: acct.userPending(r.user_id), debit: r.amount }, { account: acct.campaignBudget(r.campaign_id), credit: r.amount }],
    wallet: { userId: r.user_id, pending: -r.amount },
  });
  try {
    await db.batch([
      db.prepare("UPDATE reward_transactions SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(actorId, nowIso(), reason, nowIso(), r.id),
      guardStmt(db),
      ...txn.stmts,
      db.prepare("UPDATE advertiser_campaigns SET budget_spent = budget_spent - ?, updated_at = ? WHERE id = ?").bind(r.amount, nowIso(), r.campaign_id),
      notifyUserStmt(db, r.user_id, "Reward not approved", `A reward was not approved: ${reason}`, "warning", "/dashboard/wallet"),
      auditStmt(db, { actorType: "admin", actorId, action: "reward.reject", targetType: "reward", targetId: r.id, reason, metadata: { amount: r.amount }, ip }),
    ]);
  } catch (e) {
    const k = constraintName(e);
    if (k === "guard" || k?.startsWith("unique") || k === "transition") throw new HttpError(409, "reward_not_pending", "Reward was already processed");
    throw e;
  }
}

export function reasonMessage(code: string): string {
  return ({
    ad_inactive: "This advertisement is not active",
    ad_outside_schedule: "This advertisement is not running right now",
    campaign_inactive: "This campaign is not active",
    campaign_outside_schedule: "This campaign is not running right now",
    no_reward: "This advertisement has no reward",
    budget_exhausted: "This campaign's budget has been used up",
    no_active_membership: "You need an active membership to earn rewards",
    package_not_eligible: "Your membership is not eligible for this advertisement",
    already_completed_today: "You've already completed this advertisement today",
    ad_daily_limit_reached: "This advertisement has reached its daily view limit",
    daily_limit_reached: "You've reached your daily advertisement limit",
    daily_reward_cap_reached: "You've reached the maximum daily reward",
    session_closed: "This viewing session is no longer active",
    duplicate_completion: "This view was already recorded",
  } as Record<string, string>)[code] ?? code;
}
