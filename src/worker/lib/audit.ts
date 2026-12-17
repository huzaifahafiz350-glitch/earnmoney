export type AuditInput = {
  actorType: "user" | "admin" | "system" | "gateway";
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

export function auditStmt(db: D1Database, a: AuditInput): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, reason, metadata, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(a.actorType, a.actorId ?? null, a.action, a.targetType ?? null, a.targetId ?? null, a.reason ?? null,
      JSON.stringify(a.metadata ?? {}), a.ip ?? null);
}

export async function audit(db: D1Database, a: AuditInput) {
  await auditStmt(db, a).run();
}
