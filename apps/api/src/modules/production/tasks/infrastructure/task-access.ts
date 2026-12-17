import { getPool } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { taskErrorCodes } from '../domain/production-task.js';

export async function readTaskAccess(id: string) {
  const [[row]] = await getPool().execute<
    (RowDataPacket & { ownerId: string | null; releasedAt: string | null })[]
  >(
    'SELECT owner_id ownerId, released_at releasedAt FROM production_task WHERE id=CAST(? AS UNSIGNED)',
    [id],
  );
  if (!row)
    throw new BusinessRuleError('not-found', taskErrorCodes.notFound, '生产任务不存在或无权查看');
  return row;
}
