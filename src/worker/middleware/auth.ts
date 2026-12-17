import type { MiddlewareHandler } from "hono";
import { hasPermission, type Permission } from "../../shared/permissions";
import type { AppEnv } from "../env";
import { loadSession } from "../lib/session";
import { HttpError, jsonParse } from "../lib/util";

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = await loadSession(c, "user");
  if (!s) throw new HttpError(401, "unauthenticated", "Please log in");
  const u = await c.env.DB.prepare("SELECT id, user_code, full_name, email, phone, status FROM users WHERE id = ?")
    .bind(s.subject_id)
    .first<{ id: string; user_code: string; full_name: string; email: string; phone: string; status: string }>();
  if (!u) throw new HttpError(401, "unauthenticated", "Please log in");
  if (u.status !== "active") throw new HttpError(403, "account_suspended", "Your account is suspended. Contact support.");
  c.set("user", { ...u, sessionId: s.id });
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = await loadSession(c, "admin");
  if (!s) throw new HttpError(401, "unauthenticated", "Admin login required");
  const a = await c.env.DB.prepare(
    `SELECT a.id, a.email, a.full_name, a.role_id, a.status, r.permissions
     FROM admin_users a JOIN admin_roles r ON r.id = a.role_id WHERE a.id = ?`,
  )
    .bind(s.subject_id)
    .first<{ id: string; email: string; full_name: string; role_id: string; status: string; permissions: string }>();
  if (!a || a.status !== "active") throw new HttpError(401, "unauthenticated", "Admin login required");
  c.set("admin", { id: a.id, email: a.email, full_name: a.full_name, role_id: a.role_id, permissions: jsonParse<string[]>(a.permissions, []), sessionId: s.id });
  await next();
};

export const can = (perm: Permission): MiddlewareHandler<AppEnv> => async (c, next) => {
  const a = c.get("admin");
  if (!a || !hasPermission(a.permissions, perm)) throw new HttpError(403, "forbidden", `Missing permission: ${perm}`);
  await next();
};
