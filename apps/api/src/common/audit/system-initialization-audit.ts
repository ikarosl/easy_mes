import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

/** 最多读取两条记录，以识别初始化日志重复的情况。 */
export async function readSystemInitializationTargets(
  connection: PoolConnection,
  action: string,
): Promise<string[]> {
  const [rows] = await connection.execute<(RowDataPacket & { target_id: string })[]>(
    `SELECT CAST(target_id AS CHAR) AS target_id FROM operation_log
     WHERE actor_id = 0 AND action = ? LIMIT 2`,
    [action],
  );
  return rows.map((row) => row.target_id);
}
