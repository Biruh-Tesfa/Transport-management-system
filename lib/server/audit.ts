import "server-only";
import type { PoolClient } from "pg";

type AuditParams = {
  client: PoolClient;
  terminalId: string;
  actorLabel: string;
  action: string;
  entity: string;
  entityId?: string;
  routeId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
};

/** Writes one audit_logs row inside an existing transaction. */
export async function writeAudit({
  client,
  terminalId,
  actorLabel,
  action,
  entity,
  entityId,
  routeId,
  before,
  after,
  reason,
}: AuditParams): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs
       (terminal_id, actor_label, action, entity, entity_id, route_id, before_value, after_value, reason)
     VALUES
       ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      terminalId,
      actorLabel,
      action,
      entity,
      entityId ?? null,
      routeId ?? null,
      before !== undefined ? JSON.stringify(before) : null,
      after  !== undefined ? JSON.stringify(after)  : null,
      reason ?? null,
    ]
  );
}
