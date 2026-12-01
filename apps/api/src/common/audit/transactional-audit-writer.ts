import type { PoolConnection } from 'mysql2/promise';

interface AuditEntry {
  actorId: string;
  action: string;
  targetId: string;
  before: object | null;
  after: object;
}

export async function writeTransactionalAudit(
  connection: PoolConnection,
  entry: AuditEntry,
): Promise<void> {
  await connection.execute(
    `INSERT INTO operation_log (actor_id, action, target_id, before_data, after_data)
     VALUES (?, ?, ?, ?, ?)`,
    [
      entry.actorId,
      entry.action,
      entry.targetId,
      entry.before === null ? null : JSON.stringify(entry.before),
      JSON.stringify(entry.after),
    ],
  );
}
