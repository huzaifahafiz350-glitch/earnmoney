import { z } from "zod";

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Bangladesh mobile numbers: accepts 01XXXXXXXXX, 8801XXXXXXXXX, +8801XXXXXXXXX. Normalises to 01XXXXXXXXX. */
export const bdPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .transform((v) => v.replace(/^\+?88(?=01)/, ""))
  .refine((v) => /^01[3-9]\d{8}$/.test(v), { message: "Enter a valid Bangladeshi mobile number (01XXXXXXXXX)" });

export const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), { message: "Use letters and numbers" });

export const registerSchema = z
  .object({
    full_name: trimmed(2, 80),
    phone: bdPhone,
    email: z.string().trim().toLowerCase().email().max(120),
    password,
    confirm_password: z.string(),
    referral_code: z.string().trim().max(20).optional().or(z.literal("")),
    accept_terms: z.literal(true, { message: "You must accept the terms" }),
    turnstile_token: z.string().optional(),
  })
  .refine((d) => d.password === d.confirm_password, { message: "Passwords do not match", path: ["confirm_password"] });

export const loginSchema = z.object({
  identifier: trimmed(3, 120),
  password: z.string().min(1).max(128),
  remember: z.boolean().optional().default(false),
  turnstile_token: z.string().optional(),
});

export const forgotSchema = z.object({ identifier: trimmed(3, 120), turnstile_token: z.string().optional() });
export const resetSchema = z
  .object({
    identifier: trimmed(3, 120),
    code: z.string().regex(/^\d{6}$/),
    password,
    confirm_password: z.string(),
  })
  .refine((d) => d.password === d.confirm_password, { message: "Passwords do not match", path: ["confirm_password"] });

export const changePasswordSchema = z
  .object({ current_password: z.string().min(1), password, confirm_password: z.string() })
  .refine((d) => d.password === d.confirm_password, { message: "Passwords do not match", path: ["confirm_password"] });

export const verifyCodeSchema = z.object({ channel: z.enum(["email", "phone"]), code: z.string().regex(/^\d{6}$/) });

export const profileSchema = z.object({ full_name: trimmed(2, 80), language: z.enum(["bn", "en"]) });

export const packageSchema = z.object({
  name: trimmed(2, 60),
  name_bn: z.string().trim().max(60).optional().default(""),
  description: z.string().trim().max(1000).default(""),
  description_bn: z.string().trim().max(1000).default(""),
  price: z.number().int().min(0).max(100_000_00),
  duration_days: z.number().int().min(1).max(3650),
  daily_ad_limit: z.number().int().min(0).max(500),
  reward_eligible: z.boolean(),
  is_active: z.boolean(),
  display_order: z.number().int().min(0).max(1000),
});

export const purchaseSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("uddoktapay"), package_id: z.string().min(1) }),
  z.object({
    provider: z.literal("manual"),
    package_id: z.string().min(1),
    method: z.enum(["bkash", "nagad", "rocket"]),
    sender_number: bdPhone,
    transaction_id: z.string().trim().regex(/^[A-Za-z0-9]{6,30}$/, "Enter the transaction ID exactly as shown"),
  }),
]);

const isoDate = z.string().datetime({ offset: true }).nullable().optional();

export const campaignSchema = z.object({
  advertiser_name: trimmed(2, 120),
  advertiser_email: z.string().trim().email().max(120).nullable().optional().or(z.literal("")),
  advertiser_phone: z.string().trim().max(30).nullable().optional(),
  title: trimmed(2, 120),
  description: z.string().trim().max(2000).default(""),
  platform_fee_bps: z.number().int().min(0).max(10000),
  start_at: isoDate,
  end_at: isoDate,
});

export const campaignStatusSchema = z.object({ status: z.enum(["draft", "active", "paused", "ended"]) });

export const fundingSchema = z.object({
  source: z.enum(["advertiser", "business_funds"]),
  gross_amount: z.number().int().min(100).max(1_000_000_000),
  payment_method: trimmed(2, 40),
  payment_reference: trimmed(3, 80),
  note: z.string().trim().max(500).optional(),
  confirm_verified: z.literal(true, { message: "Confirm that the payment has been received and verified" }),
});

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^https:\/\//i.test(v) || v.startsWith("/api/public/files/"), { message: "Must be an https URL" });

export const adSchema = z.object({
  campaign_id: z.string().min(1),
  ad_type: z.enum(["admin", "sponsored", "network"]),
  network_provider: z.string().trim().max(40).nullable().optional(),
  title: trimmed(2, 120),
  title_bn: z.string().trim().max(120).optional().default(""),
  description: z.string().trim().max(1000).default(""),
  image_url: httpsUrl.optional().default(""),
  target_url: httpsUrl.optional().default(""),
  video_url: httpsUrl.optional().default(""),
  duration_seconds: z.number().int().min(5).max(600),
  reward_amount: z.number().int().min(0).max(100_000),
  daily_view_limit: z.number().int().min(1).max(1_000_000),
  per_user_daily_limit: z.number().int().min(1).max(10),
  eligible_package_ids: z.array(z.string()).max(50),
  start_at: isoDate,
  end_at: isoDate,
  status: z.enum(["active", "inactive"]),
});

export const withdrawalSchema = z.object({
  method: z.enum(["bkash", "nagad", "rocket"]),
  account_name: trimmed(2, 80),
  account_number: bdPhone,
  amount: z.number().int().positive(),
  confirm: z.literal(true),
  turnstile_token: z.string().optional(),
});

export const ticketSchema = z.object({
  category: z.enum(["account", "payment", "membership", "ads", "withdrawal", "technical", "other"]),
  subject: trimmed(3, 150),
  message: trimmed(5, 5000),
});
export const ticketReplySchema = z.object({ message: trimmed(1, 5000) });

export const contactSchema = z.object({
  name: trimmed(2, 80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(20).optional(),
  topic: z.enum(["general", "advertising", "support", "partnership"]).default("general"),
  message: trimmed(10, 3000),
  turnstile_token: z.string().optional(),
});

export const adjustmentSchema = z.object({
  direction: z.enum(["credit", "debit"]),
  amount: z.number().int().positive().max(10_000_000),
  reason: trimmed(10, 500),
});

export const reasonSchema = z.object({ reason: trimmed(5, 500) });

export const expenseSchema = z.object({
  category: z.enum(["hosting", "salaries", "marketing", "payment_fees", "office", "legal", "other"]),
  amount: z.number().int().positive(),
  incurred_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: trimmed(3, 500),
});

export const notificationSchema = z.object({
  user_id: z.string().nullable().optional(),
  title: trimmed(2, 120),
  body: trimmed(2, 2000),
  kind: z.enum(["info", "success", "warning", "alert"]).default("info"),
  link: z.string().trim().max(300).nullable().optional(),
});

export const contentPageSchema = z.object({
  title_en: trimmed(1, 150),
  title_bn: trimmed(1, 150),
  body_en: z.string().max(50_000),
  body_bn: z.string().max(50_000),
});

export const faqSchema = z.object({
  question_en: trimmed(2, 300),
  question_bn: trimmed(2, 300),
  answer_en: trimmed(2, 3000),
  answer_bn: trimmed(2, 3000),
  display_order: z.number().int().min(0).max(1000),
  is_active: z.boolean(),
});

export const adminCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  full_name: trimmed(2, 80),
  password,
  role_id: z.string().min(1),
});

export const roleSchema = z.object({
  name: trimmed(2, 60),
  description: z.string().trim().max(300).optional().default(""),
  permissions: z.array(z.string()).max(100),
});

/** Validation for every dynamic setting key. Unknown keys are rejected. */
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const text = (max = 500) => z.string().max(max);
export const settingSchemas = {
  site: z.object({
    name: trimmed(1, 60), name_bn: text(60), tagline_en: text(), tagline_bn: text(),
    description_en: text(), description_bn: text(), logo_url: text(), favicon_url: text(),
    primary_color: color, accent_color: color, default_language: z.enum(["bn", "en"]),
    currency: z.literal("BDT"), currency_symbol: text(4),
  }),
  contact: z.object({
    email: text(120), phone: text(40), address: text(300), support_hours_en: text(100), support_hours_bn: text(100),
    facebook: text(300), whatsapp: text(40),
  }),
  homepage: z.object({
    hero_title_en: text(200), hero_title_bn: text(200), hero_subtitle_en: text(600), hero_subtitle_bn: text(600),
    cta_primary_en: text(40), cta_primary_bn: text(40), cta_secondary_en: text(40), cta_secondary_bn: text(40),
    show_plans: z.boolean(), show_advertisers: z.boolean(), show_faq: z.boolean(),
    disclaimer_en: text(600), disclaimer_bn: text(600),
  }),
  registration: z.object({
    enabled: z.boolean(), require_email_verification: z.boolean(), require_phone_verification: z.boolean(),
  }),
  login: z.object({
    max_failed_attempts: z.number().int().min(3).max(20), lockout_minutes: z.number().int().min(1).max(1440),
    session_hours: z.number().int().min(1).max(72), remember_days: z.number().int().min(1).max(90),
    admin_session_hours: z.number().int().min(1).max(24),
  }),
  referral: z.object({ enabled: z.boolean(), note_en: text(), note_bn: text() }),
  rewards: z.object({
    approval_mode: z.enum(["manual", "auto"]),
    max_daily_reward: z.number().int().min(0).max(10_000_000),
    heartbeat_interval_seconds: z.number().int().min(2).max(30),
    min_heartbeat_gap_seconds: z.number().int().min(1).max(30),
    session_grace_seconds: z.number().int().min(60).max(3600),
    max_completions_per_ip_per_day: z.number().int().min(1).max(10000),
    require_verified_contact: z.boolean(),
  }),
  withdrawal: z.object({
    enabled: z.boolean(),
    min_amount: z.number().int().min(100),
    max_amount: z.number().int().min(100),
    max_open_requests: z.number().int().min(1).max(10),
    daily_request_limit: z.number().int().min(1).max(20),
    methods: z.array(z.enum(["bkash", "nagad", "rocket"])).min(1),
    require_dual_control: z.boolean(),
    require_active_membership: z.boolean(),
  }).refine((v) => v.max_amount >= v.min_amount, { message: "max_amount must be ≥ min_amount" }),
  maintenance: z.object({ enabled: z.boolean(), message_en: text(), message_bn: text() }),
  security: z.object({
    turnstile_enabled: z.boolean(),
    rate_limit_auth_per_minute: z.number().int().min(3).max(100),
    rate_limit_api_per_minute: z.number().int().min(30).max(2000),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type Settings = { [K in SettingKey]: z.infer<(typeof settingSchemas)[K]> };

export const PERMISSION_FOR_SETTING: Record<SettingKey, "settings.manage" | "content.manage" | "security.manage" | "referrals.manage"> = {
  site: "settings.manage", contact: "content.manage", homepage: "content.manage", registration: "settings.manage",
  login: "security.manage", referral: "referrals.manage", rewards: "settings.manage", withdrawal: "settings.manage",
  maintenance: "settings.manage", security: "security.manage",
};
