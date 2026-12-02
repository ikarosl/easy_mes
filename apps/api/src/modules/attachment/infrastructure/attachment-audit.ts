import type { PoolConnection } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';

export function writeAttachmentAudit(
  connection: PoolConnection,
  actorId: string,
  action: string,
  targetId: string,
  before: object | null,
  after: object,
): Promise<void> {
  return writeTransactionalAudit(connection, { actorId, action, targetId, before, after });
}
