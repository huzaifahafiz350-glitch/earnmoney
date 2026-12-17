export interface Env {
  DB: D1Database;
  UPLOADS?: R2Bucket;
  ASSETS?: Fetcher;
  ENVIRONMENT: "development" | "test" | "production";
  APP_URL: string;
  TURNSTILE_SITE_KEY?: string;
  // ── secrets (wrangler secret put / .dev.vars) ──
  TURNSTILE_SECRET_KEY?: string;
  ADMIN_SETUP_TOKEN?: string;
  UDDOKTAPAY_API_KEY?: string;
  AD_NETWORK_CALLBACK_SECRET?: string;
  EMAIL_API_KEY?: string;      // Resend-compatible API key
  EMAIL_FROM?: string;
  SMS_API_URL?: string;        // BD SMS gateway endpoint
  SMS_API_KEY?: string;
  SMS_SENDER_ID?: string;
}

export type UserCtx = {
  id: string;
  user_code: string;
  full_name: string;
  email: string;
  phone: string;
  status: string;
  sessionId: string;
};

export type AdminCtx = {
  id: string;
  email: string;
  full_name: string;
  role_id: string;
  permissions: string[];
  sessionId: string;
};

export type AppEnv = {
  Bindings: Env;
  Variables: { user?: UserCtx; admin?: AdminCtx; ip: string };
};
