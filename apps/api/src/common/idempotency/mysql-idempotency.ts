import { DatabaseError, getPool, withActiveConnection, withTransaction } from '@mes/database';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../business-rule-error.js';
import { requestFingerprint } from './canonical-request-fingerprint.js';
import { IdempotencyStorageError } from './idempotency-storage-error.js';

interface IdempotentCommand<TResult> {
  scope: string;
  key: string;
  actorId: string;
  requestId: string;
  input: unknown;
  decodeResult: (value: unknown) => TResult;
}

interface IdempotencyRow extends RowDataPacket {
  actor_id: string;
  request_fingerprint: string;
  status: 'processing' | 'completed';
  result_json: unknown;
}

const transientMysqlCodes = new Set([
  'ER_LOCK_NOWAIT',
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'PROTOCOL_CONNECTION_LOST',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'POOL_CLOSED',
]);

/** 开启业务事务。业务写入通过同一连接池复用事务。 */
export async function executeIdempotently<TResult>(
  command: IdempotentCommand<TResult>,
  work: () => Promise<TResult>,
): Promise<TResult> {
  const { scope, actorId, input } = command;
  const fingerprint = requestFingerprint({ scope, actorId, input });
  const pool = getPool();
  try {
    return await withTransaction(pool, () =>
      withActiveConnection(pool, async (connection) => {
        try {
          await connection.execute(
            `INSERT INTO http_idempotency_records
             (scope, idempotency_key, request_fingerprint, actor_id, initial_request_id, status)
           VALUES (?, ?, ?, CAST(? AS UNSIGNED), ?, 'processing')`,
            [scope, command.key, fingerprint, actorId, command.requestId],
          );
        } catch (error) {
          if (error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY') {
            return replayResult(connection, command, fingerprint);
          }
          throw error;
        }

        const snapshot = JSON.stringify(await work());
        if (snapshot === undefined) throw new Error('幂等结果必须可序列化为 JSON。');
        // 首次和重试都读取相同的 JSON 结果。无效快照会使业务事务回滚。
        const result = command.decodeResult(JSON.parse(snapshot));
        const [saved] = await connection.execute<ResultSetHeader>(
          `UPDATE http_idempotency_records
         SET status = 'completed', result_json = ?, completed_at = NOW(),
             expires_at = DATE_ADD(NOW(), INTERVAL 12 HOUR)
         WHERE scope = ? AND idempotency_key = ? AND status = 'processing'`,
          [snapshot, scope, command.key],
        );
        if (saved.affectedRows !== 1) throw new IdempotencyStorageError('retryable');
        return result;
      }),
    );
  } catch (error) {
    if (error instanceof DatabaseError && isTransientMysqlError(error)) {
      throw new IdempotencyStorageError('retryable');
    }
    throw error;
  }
}

async function replayResult<TResult>(
  connection: Pick<PoolConnection, 'execute'>,
  command: IdempotentCommand<TResult>,
  fingerprint: string,
): Promise<TResult> {
  // 唯一键竞争结束后读取已提交记录，持有共享锁直到本次重放结束。
  const [[row]] = await connection.execute<IdempotencyRow[]>(
    `SELECT CAST(actor_id AS CHAR) AS actor_id, request_fingerprint, status, result_json
     FROM http_idempotency_records WHERE scope = ? AND idempotency_key = ? FOR SHARE`,
    [command.scope, command.key],
  );
  if (!row) throw new IdempotencyStorageError('retryable');
  if (row.actor_id !== command.actorId || row.request_fingerprint !== fingerprint) {
    throw new BusinessRuleError(
      'conflict',
      'IDEMPOTENCY_CONFLICT',
      '此请求标识已用于另一笔提交，请先核对原操作结果。',
    );
  }
  if (row.status !== 'completed') throw new IdempotencyStorageError('retryable');
  try {
    return command.decodeResult(row.result_json);
  } catch {
    throw new IdempotencyStorageError('corrupt');
  }
}

function isTransientMysqlError(error: DatabaseError): boolean {
  return (
    (typeof error.code === 'string' && transientMysqlCodes.has(error.code)) ||
    (error.cause instanceof Error && error.cause.message === 'Pool is closed.')
  );
}
