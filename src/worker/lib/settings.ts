import { settingSchemas, type SettingKey, type Settings } from "../../shared/schemas";
import { jsonParse } from "./util";

/** Safe defaults used if a key is somehow missing from the database. */
export const SETTING_DEFAULTS: Settings = {
  site: {
    name: "AdReward BD", name_bn: "", tagline_en: "", tagline_bn: "", description_en: "", description_bn: "",
    logo_url: "", favicon_url: "", primary_color: "#10b981", accent_color: "#6366f1", default_language: "bn",
    currency: "BDT", currency_symbol: "৳",
  },
  contact: { email: "", phone: "", address: "", support_hours_en: "", support_hours_bn: "", facebook: "", whatsapp: "" },
  homepage: {
    hero_title_en: "", hero_title_bn: "", hero_subtitle_en: "", hero_subtitle_bn: "", cta_primary_en: "", cta_primary_bn: "",
    cta_secondary_en: "", cta_secondary_bn: "", show_plans: true, show_advertisers: true, show_faq: true,
    disclaimer_en: "", disclaimer_bn: "",
  },
  registration: { enabled: true, require_email_verification: false, require_phone_verification: false },
  login: { max_failed_attempts: 5, lockout_minutes: 15, session_hours: 12, remember_days: 30, admin_session_hours: 8 },
  referral: { enabled: false, note_en: "", note_bn: "" },
  rewards: {
    approval_mode: "manual", max_daily_reward: 10000, heartbeat_interval_seconds: 5, min_heartbeat_gap_seconds: 3,
    session_grace_seconds: 300, max_completions_per_ip_per_day: 60, require_verified_contact: false,
  },
  withdrawal: {
    enabled: true, min_amount: 10000, max_amount: 500000, max_open_requests: 1, daily_request_limit: 1,
    methods: ["bkash", "nagad", "rocket"], require_dual_control: false, require_active_membership: false,
  },
  maintenance: { enabled: false, message_en: "", message_bn: "" },
  security: { turnstile_enabled: true, rate_limit_auth_per_minute: 10, rate_limit_api_per_minute: 120 },
};

export async function getSetting<K extends SettingKey>(db: D1Database, key: K): Promise<Settings[K]> {
  const row = await db.prepare("SELECT value FROM website_settings WHERE key = ?").bind(key).first<{ value: string }>();
  const parsed = settingSchemas[key].safeParse({ ...SETTING_DEFAULTS[key], ...jsonParse(row?.value, {}) });
  return (parsed.success ? parsed.data : SETTING_DEFAULTS[key]) as Settings[K];
}

export async function getSettings(db: D1Database, publicOnly: boolean) {
  const { results } = await db
    .prepare(`SELECT key, value FROM website_settings ${publicOnly ? "WHERE is_public = 1" : ""}`)
    .all<{ key: string; value: string }>();
  const out: Record<string, unknown> = {};
  for (const r of results) {
    if (!(r.key in settingSchemas)) continue;
    const k = r.key as SettingKey;
    out[k] = { ...SETTING_DEFAULTS[k], ...jsonParse(r.value, {}) };
  }
  return out;
}
