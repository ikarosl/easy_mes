import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

const businessNumberPrefix = {
  purchase_order: 'CG',
  purchase_receipt: 'DH',
  // 检验报告前缀中，J 表示检验，W 表示物料，C 表示成品。
  incoming_inspection_report: 'JW',
  finished_product_inspection_report: 'JC',
  inbound_order: 'RK',
  outbound_order: 'CK',
  inventory_batch: 'KC',
  work_order: 'GD',
  production_batch: 'SC',
} as const;

type BusinessNumberKind = keyof typeof businessNumberPrefix;

/** 由建单事务调用，计数和业务记录一起提交。 */
export async function allocateBusinessNumber(
  connection: Pick<PoolConnection, 'query' | 'execute'>,
  kind: BusinessNumberKind,
): Promise<string> {
  const [[clock]] = await connection.query<(RowDataPacket & { number_date: string })[]>(
    "SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS number_date",
  );
  if (!clock) throw new Error('无法读取业务编号日期。');

  await connection.execute(
    `INSERT INTO business_number_daily_sequence (number_kind, number_date, last_sequence)
     VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE last_sequence = last_sequence + 1`,
    [kind, clock.number_date],
  );
  // upsert 持有排他锁直到事务结束。按字符串读取以保留 BIGINT 精度。
  const [[row]] = await connection.query<(RowDataPacket & { sequence_value: string })[]>(
    `SELECT CAST(last_sequence AS CHAR) AS sequence_value
     FROM business_number_daily_sequence
     WHERE number_kind = ? AND number_date = ? FOR UPDATE`,
    [kind, clock.number_date],
  );
  if (!row) throw new Error('业务编号计数未生成。');
  return `${businessNumberPrefix[kind]}${clock.number_date.replaceAll('-', '')}-${row.sequence_value}`;
}
