import { trackingCardBatchLimit } from '@mes/contracts/production';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { trackingCardNumberMaxLength, trackingStateConflict } from '../domain/tracking.js';

const maxSequence = 18_446_744_073_709_551_615n;

/** 调用方持有任务锁，序号与所有新卡共用同一事务。 */
export async function allocateTrackingCardNumbers(
  db: PoolConnection,
  taskId: string,
  taskNo: string,
  count: number,
): Promise<string[]> {
  if (!Number.isInteger(count) || count < 1 || count > trackingCardBatchLimit) {
    throw new Error('追踪卡取号张数超出允许范围');
  }
  await db.execute(
    `INSERT INTO production_tracking_card_sequence (task_id, last_sequence)
     VALUES (CAST(? AS UNSIGNED), 0) ON DUPLICATE KEY UPDATE last_sequence = last_sequence`,
    [taskId],
  );
  const [[row]] = await db.execute<(RowDataPacket & { last_sequence: string })[]>(
    `SELECT CAST(last_sequence AS CHAR) AS last_sequence
     FROM production_tracking_card_sequence WHERE task_id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [taskId],
  );
  const first = BigInt(row.last_sequence) + 1n;
  const last = first + BigInt(count) - 1n;
  if (last > maxSequence) throw trackingStateConflict('该任务的追踪卡序号已用尽，请联系管理员');
  if (Array.from(`${taskNo}-k-${last}`).length > trackingCardNumberMaxLength) {
    throw trackingStateConflict('追踪卡号超过允许长度，请联系管理员');
  }
  await db.execute(
    `UPDATE production_tracking_card_sequence SET last_sequence = CAST(? AS UNSIGNED)
     WHERE task_id = CAST(? AS UNSIGNED)`,
    [last.toString(), taskId],
  );
  return Array.from({ length: count }, (_, index) => `${taskNo}-k-${first + BigInt(index)}`);
}
