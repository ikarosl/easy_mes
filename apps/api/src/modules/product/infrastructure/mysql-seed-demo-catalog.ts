import { getPool } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';

export type ReadDemoActorId = (connection: PoolConnection) => Promise<string | null>;
export class CatalogDemoSeedError extends Error {}

export async function withCatalogDemoTransaction<T>(
  lockPrefix: string,
  work: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await getPool().getConnection();
  try {
    const [[{ acquired }]] = await connection.execute<
      (RowDataPacket & { acquired: number | string | null })[]
    >('SELECT GET_LOCK(SHA2(CONCAT(?, LOWER(DATABASE())), 256), 30) AS acquired', [lockPrefix]);
    if (Number(acquired) !== 1)
      throw new CatalogDemoSeedError('无法取得演示资料初始化锁，请稍后重试。');
    await connection.beginTransaction();
    try {
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    }
  } finally {
    // 会话锁持续到事务提交或回滚后，随连接一起释放。
    connection.destroy();
  }
}

export async function insertDemoRecord(
  connection: PoolConnection,
  action: string,
  code: string,
  sql: string,
  parameters: (string | number)[],
): Promise<string> {
  try {
    await connection.execute(sql, parameters);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ER_DUP_ENTRY'
    ) {
      throw new CatalogDemoSeedError(`演示编码“${code}”已被使用，请核对现有资料和操作日志。`);
    }
    throw error;
  }
  const [[{ id }]] = await connection.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  await writeTransactionalAudit(connection, {
    actorId: '0',
    action,
    targetId: id,
    before: null,
    after: { id, code },
  });
  return id;
}
