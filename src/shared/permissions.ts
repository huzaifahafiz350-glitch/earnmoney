export const PERMISSIONS = [
  "dashboard.view",
  "users.view",
  "users.manage",
  "users.notes",
  "packages.manage",
  "ads.manage",
  "campaigns.manage",
  "campaigns.fund",
  "rewards.review",
  "ad_history.view",
  "wallet.view",
  "wallet.adjust",
  "withdrawals.view",
  "withdrawals.process",
  "withdrawals.pay",
  "payments.view",
  "payments.verify",
  "payments.refund",
  "transactions.view",
  "reports.view",
  "expenses.manage",
  "notifications.send",
  "support.manage",
  "content.manage",
  "settings.manage",
  "referrals.manage",
  "gateway.manage",
  "security.manage",
  "admins.manage",
  "fraud.review",
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function hasPermission(granted: readonly string[], needed: Permission): boolean {
  return granted.includes("*") || granted.includes(needed);
}
