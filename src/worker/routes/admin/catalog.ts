import { Hono } from "hono";
import { adSchema, campaignSchema, campaignStatusSchema, fundingSchema, packageSchema } from "../../../shared/schemas";
import { splitBps } from "../../../shared/money";
import type { AppEnv } from "../../env";
import { auditStmt } from "../../lib/audit";
import { acct, accountBalance, txnStmts } from "../../lib/ledger";
import { HttpError, constraintName, newId, nowIso, pageParams, parseJson } from "../../lib/util";
import { can } from "../../middleware/auth";

export const adminCatalogRoutes = new Hono<AppEnv>();

// ───────── Packages ─────────
adminCatalogRoutes.get("/packages", can("packages.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, (SELECT COUNT(*) FROM memberships m WHERE m.package_id = p.id AND m.status = 'active') AS active_members
     FROM packages p WHERE p.deleted_at IS NULL ORDER BY p.display_order, p.price`,
  ).all();
  return c.json({ packages: results });
});

adminCatalogRoutes.post("/packages", can("packages.manage"), async (c) => {
  const b = await parseJson(c, packageSchema);
  const id = newId("pkg");
  const a = c.get("admin")!;
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO packages (id, name, name_bn, description, description_bn, price, duration_days, daily_ad_limit, reward_eligible, is_active, display_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, b.name, b.name_bn, b.description, b.description_bn, b.price, b.duration_days, b.daily_ad_limit, b.reward_eligible ? 1 : 0, b.is_active ? 1 : 0, b.display_order),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "package.create", targetType: "package", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true, id }, 201);
});

adminCatalogRoutes.put("/packages/:id", can("packages.manage"), async (c) => {
  const b = await parseJson(c, packageSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  // Existing memberships keep the terms they were sold with (snapshotted on purchase).
  const r = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE packages SET name = ?, name_bn = ?, description = ?, description_bn = ?, price = ?, duration_days = ?, daily_ad_limit = ?,
         reward_eligible = ?, is_active = ?, display_order = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
    ).bind(b.name, b.name_bn, b.description, b.description_bn, b.price, b.duration_days, b.daily_ad_limit, b.reward_eligible ? 1 : 0, b.is_active ? 1 : 0, b.display_order, nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "package.update", targetType: "package", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  if (!r[0].meta.changes) throw new HttpError(404, "not_found");
  return c.json({ ok: true });
});

adminCatalogRoutes.delete("/packages/:id", can("packages.manage"), async (c) => {
  const a = c.get("admin")!;
  const id = c.req.param("id");
  // Soft delete: memberships and payments keep referencing it.
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE packages SET deleted_at = ?, is_active = 0, updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "package.delete", targetType: "package", targetId: id, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

// ───────── Campaigns ─────────
adminCatalogRoutes.get("/campaigns", can("campaigns.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.*, c.budget_funded - c.budget_spent AS budget_remaining,
       (SELECT COALESCE(SUM(gross_amount),0) FROM campaign_fundings f WHERE f.campaign_id = c.id) AS gross_funded,
       (SELECT COALESCE(SUM(platform_fee),0) FROM campaign_fundings f WHERE f.campaign_id = c.id) AS platform_revenue,
       (SELECT COUNT(*) FROM advertisements a WHERE a.campaign_id = c.id AND a.deleted_at IS NULL) AS ad_count,
       (SELECT COUNT(*) FROM reward_transactions r WHERE r.campaign_id = c.id AND r.status = 'credited') AS rewarded_views
     FROM advertiser_campaigns c ORDER BY c.created_at DESC`,
  ).all();
  return c.json({ campaigns: results });
});

adminCatalogRoutes.get("/campaigns/:id", can("campaigns.manage"), async (c) => {
  const id = c.req.param("id");
  const campaign = await c.env.DB.prepare("SELECT *, budget_funded - budget_spent AS budget_remaining FROM advertiser_campaigns WHERE id = ?").bind(id).first();
  if (!campaign) throw new HttpError(404, "not_found");
  const [fundings, ads, ledgerBalance] = await Promise.all([
    c.env.DB.prepare("SELECT f.*, a.full_name AS verified_by_name FROM campaign_fundings f JOIN admin_users a ON a.id = f.verified_by WHERE f.campaign_id = ? ORDER BY f.created_at DESC").bind(id).all(),
    c.env.DB.prepare("SELECT * FROM advertisements WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY created_at DESC").bind(id).all(),
    accountBalance(c.env.DB, acct.campaignBudget(id)),
  ]);
  return c.json({ campaign, fundings: fundings.results, ads: ads.results, ledger_budget_balance: ledgerBalance });
});

adminCatalogRoutes.post("/campaigns", can("campaigns.manage"), async (c) => {
  const b = await parseJson(c, campaignSchema);
  const a = c.get("admin")!;
  const id = newId("cmp");
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO advertiser_campaigns (id, advertiser_name, advertiser_email, advertiser_phone, title, description, platform_fee_bps, start_at, end_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, b.advertiser_name, b.advertiser_email || null, b.advertiser_phone || null, b.title, b.description, b.platform_fee_bps, b.start_at ?? null, b.end_at ?? null, a.id),
    c.env.DB.prepare("INSERT INTO ledger_accounts (id, account_type, name, campaign_id) VALUES (?, 'liability', ?, ?)").bind(acct.campaignBudget(id), `Reward budget: ${b.title}`, id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "campaign.create", targetType: "campaign", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true, id }, 201);
});

adminCatalogRoutes.put("/campaigns/:id", can("campaigns.manage"), async (c) => {
  const b = await parseJson(c, campaignSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE advertiser_campaigns SET advertiser_name = ?, advertiser_email = ?, advertiser_phone = ?, title = ?, description = ?, platform_fee_bps = ?,
         start_at = ?, end_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(b.advertiser_name, b.advertiser_email || null, b.advertiser_phone || null, b.title, b.description, b.platform_fee_bps, b.start_at ?? null, b.end_at ?? null, nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "campaign.update", targetType: "campaign", targetId: id, metadata: b, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminCatalogRoutes.post("/campaigns/:id/status", can("campaigns.manage"), async (c) => {
  const { status } = await parseJson(c, campaignStatusSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const camp = await c.env.DB.prepare("SELECT budget_funded - budget_spent AS remaining FROM advertiser_campaigns WHERE id = ?").bind(id).first<{ remaining: number }>();
  if (!camp) throw new HttpError(404, "not_found");
  if (status === "active" && camp.remaining <= 0) throw new HttpError(409, "unfunded", "Add verified funding before activating this campaign");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE advertiser_campaigns SET status = ?, updated_at = ? WHERE id = ?").bind(status, nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: `campaign.${status}`, targetType: "campaign", targetId: id, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

/**
 * Records a VERIFIED advertiser payment. Only this increases a reward budget.
 * gross = platform fee (booked as ad revenue) + reward budget (liability owed to members as rewards).
 */
adminCatalogRoutes.post("/campaigns/:id/fund", can("campaigns.fund"), async (c) => {
  const b = await parseJson(c, fundingSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const camp = await c.env.DB.prepare("SELECT id, platform_fee_bps, status FROM advertiser_campaigns WHERE id = ?").bind(id).first<{ id: string; platform_fee_bps: number; status: string }>();
  if (!camp) throw new HttpError(404, "not_found");
  if (camp.status === "ended") throw new HttpError(409, "campaign_ended", "This campaign has ended");
  const { share: fee, rest: budget } = splitBps(b.gross_amount, camp.platform_fee_bps);
  const fundingId = newId("fnd");
  const entries = [{ account: acct.cash, debit: b.gross_amount }, ...(budget > 0 ? [{ account: acct.campaignBudget(id), credit: budget }] : []), ...(fee > 0 ? [{ account: acct.adRevenue, credit: fee }] : [])];
  const txn = txnStmts(c.env.DB, {
    userId: null, type: "campaign_funding", amount: b.gross_amount, referenceType: "campaign_funding", referenceId: fundingId,
    description: `${b.source === "advertiser" ? "Advertiser" : "Business"} funding via ${b.payment_method} (${b.payment_reference})`,
    idempotencyKey: `funding:${b.payment_method}:${b.payment_reference}`, createdBy: a.id, entries,
  });
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO campaign_fundings (id, campaign_id, source, gross_amount, platform_fee, reward_budget, payment_method, payment_reference, verified_by, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(fundingId, id, b.source, b.gross_amount, fee, budget, b.payment_method, b.payment_reference, a.id, b.note ?? null),
      ...txn.stmts,
      c.env.DB.prepare(
        `UPDATE advertiser_campaigns SET budget_funded = budget_funded + ?, status = CASE WHEN status = 'exhausted' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?`,
      ).bind(budget, nowIso(), id),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "campaign.fund", targetType: "campaign", targetId: id, reason: b.note ?? null, metadata: { gross: b.gross_amount, fee, budget, source: b.source, ref: b.payment_reference }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (constraintName(e)?.startsWith("unique")) throw new HttpError(409, "duplicate_reference", "This payment reference was already recorded", { payment_reference: "Already used" });
    throw e;
  }
  return c.json({ ok: true, funding_id: fundingId, platform_fee: fee, reward_budget: budget }, 201);
});

// ───────── Advertisements ─────────
adminCatalogRoutes.get("/ads", can("ads.manage"), async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT a.*, c.title AS campaign_title, c.status AS campaign_status, c.budget_funded - c.budget_spent AS budget_remaining,
       (SELECT COUNT(*) FROM ad_completions cp WHERE cp.ad_id = a.id) AS completions
     FROM advertisements a JOIN advertiser_campaigns c ON c.id = a.campaign_id WHERE a.deleted_at IS NULL ORDER BY a.created_at DESC`,
  ).all();
  return c.json({ ads: results });
});

function adBinds(b: ReturnType<typeof adSchema.parse>) {
  if (b.ad_type === "network" && !b.network_provider) throw new HttpError(422, "validation_failed", "Network provider required", { network_provider: "Required for network ads" });
  if (!b.image_url && !b.video_url && b.ad_type !== "network") throw new HttpError(422, "validation_failed", "Add an image or video", { image_url: "Image or video required" });
  return [b.campaign_id, b.ad_type, b.ad_type === "network" ? b.network_provider : null, b.title, b.title_bn, b.description, b.image_url || null, b.target_url || null,
    b.video_url || null, b.duration_seconds, b.reward_amount, b.daily_view_limit, b.per_user_daily_limit, JSON.stringify(b.eligible_package_ids), b.start_at ?? null, b.end_at ?? null, b.status];
}

adminCatalogRoutes.post("/ads", can("ads.manage"), async (c) => {
  const b = await parseJson(c, adSchema);
  const a = c.get("admin")!;
  const id = newId("ad");
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO advertisements (campaign_id, ad_type, network_provider, title, title_bn, description, image_url, target_url, video_url, duration_seconds,
           reward_amount, daily_view_limit, per_user_daily_limit, eligible_package_ids, start_at, end_at, status, id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(...adBinds(b), id),
      auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "ad.create", targetType: "ad", targetId: id, metadata: { title: b.title, reward: b.reward_amount }, ip: c.get("ip") }),
    ]);
  } catch (e) {
    if (String(e).includes("FOREIGN KEY")) throw new HttpError(422, "validation_failed", "Campaign not found", { campaign_id: "Not found" });
    throw e;
  }
  return c.json({ ok: true, id }, 201);
});

adminCatalogRoutes.put("/ads/:id", can("ads.manage"), async (c) => {
  const b = await parseJson(c, adSchema);
  const a = c.get("admin")!;
  const id = c.req.param("id");
  const r = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE advertisements SET campaign_id = ?, ad_type = ?, network_provider = ?, title = ?, title_bn = ?, description = ?, image_url = ?, target_url = ?,
         video_url = ?, duration_seconds = ?, reward_amount = ?, daily_view_limit = ?, per_user_daily_limit = ?, eligible_package_ids = ?, start_at = ?,
         end_at = ?, status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND deleted_at IS NULL`,
    ).bind(...adBinds(b), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "ad.update", targetType: "ad", targetId: id, metadata: { title: b.title, reward: b.reward_amount, status: b.status }, ip: c.get("ip") }),
  ]);
  if (!r[0].meta.changes) throw new HttpError(404, "not_found");
  return c.json({ ok: true });
});

adminCatalogRoutes.post("/ads/:id/toggle", can("ads.manage"), async (c) => {
  const a = c.get("admin")!;
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE advertisements SET status = CASE status WHEN 'active' THEN 'inactive' ELSE 'active' END, updated_at = ? WHERE id = ? AND deleted_at IS NULL").bind(nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "ad.toggle", targetType: "ad", targetId: id, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminCatalogRoutes.delete("/ads/:id", can("ads.manage"), async (c) => {
  const a = c.get("admin")!;
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE advertisements SET deleted_at = ?, status = 'inactive', updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), id),
    auditStmt(c.env.DB, { actorType: "admin", actorId: a.id, action: "ad.delete", targetType: "ad", targetId: id, ip: c.get("ip") }),
  ]);
  return c.json({ ok: true });
});

adminCatalogRoutes.get("/ad-views", can("ad_history.view"), async (c) => {
  const { limit, offset, page } = pageParams(c);
  const status = c.req.query("status");
  const { results } = await c.env.DB.prepare(
    `SELECT s.id, s.status, s.view_date, s.started_at, s.completed_at, s.heartbeats, s.required_seconds, s.reject_reason, s.ip,
            u.user_code, u.full_name, a.title, cp.verification_method
     FROM ad_view_sessions s JOIN users u ON u.id = s.user_id JOIN advertisements a ON a.id = s.ad_id LEFT JOIN ad_completions cp ON cp.session_id = s.id
     ${status ? "WHERE s.status = ?" : ""} ORDER BY s.started_at DESC LIMIT ? OFFSET ?`,
  ).bind(...(status ? [status] : []), limit, offset).all();
  return c.json({ views: results, page, limit });
});

// ───────── Uploads (R2) ─────────
const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
adminCatalogRoutes.post("/uploads", can("content.manage"), async (c) => {
  if (!c.env.UPLOADS) throw new HttpError(503, "uploads_unconfigured", "File storage is not configured");
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(422, "validation_failed", "No file uploaded");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new HttpError(415, "unsupported_type", "Only PNG, JPEG, WebP or GIF images are allowed");
  if (file.size > 2 * 1024 * 1024) throw new HttpError(413, "too_large", "Max 2 MB");
  const key = `uploads/${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
  await c.env.UPLOADS.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return c.json({ ok: true, url: `/api/public/files/${key}` }, 201);
});
