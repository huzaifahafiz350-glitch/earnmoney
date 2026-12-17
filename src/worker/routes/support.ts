import { Hono } from "hono";
import { ticketReplySchema, ticketSchema } from "../../shared/schemas";
import type { AppEnv } from "../env";
import { rateLimit } from "../lib/ratelimit";
import { HttpError, newId, nowIso, parseJson } from "../lib/util";
import { requireUser } from "../middleware/auth";

export const supportRoutes = new Hono<AppEnv>();
supportRoutes.use("*", requireUser);

supportRoutes.get("/tickets", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, ticket_no, category, subject, status, priority, created_at, updated_at FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC",
  ).bind(c.get("user")!.id).all();
  return c.json({ tickets: results });
});

supportRoutes.post("/tickets", async (c) => {
  const u = c.get("user")!;
  if (c.env.ENVIRONMENT !== "test") await rateLimit(c.env.DB, `ticket:${u.id}`, 5, 3600);
  const body = await parseJson(c, ticketSchema);
  const id = newId("tkt");
  const db = c.env.DB;
  await db.batch([
    db.prepare(
      `INSERT INTO support_tickets (id, ticket_no, user_id, category, subject)
       VALUES (?, (SELECT COALESCE(MAX(ticket_no), 10000) + 1 FROM support_tickets), ?, ?, ?)`,
    ).bind(id, u.id, body.category, body.subject),
    db.prepare("INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (?, ?, 'user', ?, ?)").bind(newId("msg"), id, u.id, body.message),
  ]);
  return c.json({ ok: true, id }, 201);
});

supportRoutes.get("/tickets/:id", async (c) => {
  const u = c.get("user")!;
  const t = await c.env.DB.prepare("SELECT * FROM support_tickets WHERE id = ? AND user_id = ?").bind(c.req.param("id"), u.id).first();
  if (!t) throw new HttpError(404, "not_found");
  const { results } = await c.env.DB.prepare(
    "SELECT id, sender_type, body, created_at FROM support_messages WHERE ticket_id = ? ORDER BY created_at",
  ).bind(t.id).all();
  return c.json({ ticket: t, messages: results });
});

supportRoutes.post("/tickets/:id/reply", async (c) => {
  const u = c.get("user")!;
  const body = await parseJson(c, ticketReplySchema);
  const t = await c.env.DB.prepare("SELECT id, status FROM support_tickets WHERE id = ? AND user_id = ?").bind(c.req.param("id"), u.id).first<{ id: string; status: string }>();
  if (!t) throw new HttpError(404, "not_found");
  if (t.status === "closed") throw new HttpError(409, "ticket_closed", "This ticket is closed. Please open a new one.");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (?, ?, 'user', ?, ?)").bind(newId("msg"), t.id, u.id, body.message),
    c.env.DB.prepare("UPDATE support_tickets SET status = 'open', updated_at = ? WHERE id = ?").bind(nowIso(), t.id),
  ]);
  return c.json({ ok: true });
});

supportRoutes.post("/tickets/:id/close", async (c) => {
  await c.env.DB.prepare("UPDATE support_tickets SET status = 'closed', updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(nowIso(), c.req.param("id"), c.get("user")!.id).run();
  return c.json({ ok: true });
});
