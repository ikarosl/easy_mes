import {
  maxProductionSequence,
  parseProductionNumber,
  productionNumberPrefixes,
  type ProductionNumberKind,
} from '@mes/contracts/production';
import { DatabaseError, getPool, withActiveConnection } from '@mes/database';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../business-rule-error.js';

export const businessNumberPrefix = {
  purchase_order: 'CG',
  purchase_receipt: 'DH',
  // 检验报告前缀中，J 表示检验，W 表示物料，C 表示成品。
  incoming_inspection_report: 'JW',
  finished_product_inspection_report: 'JC',
  inbound_order: 'RK',
  outbound_order: 'CK',
  inventory_batch: 'KC',
  shipment: 'FH',
  ...productionNumberPrefixes,
} as const;

type BusinessNumberKind = keyof typeof businessNumberPrefix;

export async function suggestProductionNumber(kind: ProductionNumberKind): Promise<string> {
  return withActiveConnection(getPool(), async (db) => {
    const [[row]] = await db.execute<(RowDataPacket & { day: string; last: string })[]>(
      `SELECT DATE_FORMAT(CURRENT_DATE(), '%Y%m%d') AS day,
        COALESCE((SELECT CAST(last_sequence AS CHAR) FROM business_number_daily_sequence
          WHERE number_kind = ? AND number_date = CURRENT_DATE()), '0') AS last`,
      [kind],
    );
    const next = BigInt(row.last) + 1n;
    if (next > maxProductionSequence) {
      throw new BusinessRuleError(
        'conflict',
        'NUMBER_EXHAUSTED',
        '当日序号已用完，请手填可用单号。',
      );
    }
    return productionNumberPrefixes[kind] + row.day + '-' + next;
  });
}

/** 建单事务只登记用户提交的号码。补录较小序号时保留原最大值。 */
export async function registerProductionNumber(
  db: PoolConnection,
  kind: ProductionNumberKind,
  value: string,
): Promise<void> {
  const [[clock]] = await db.query<(RowDataPacket & { today: string })[]>(
    "SELECT DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS today",
  );
  const parsed = parseProductionNumber(kind, value, clock.today);
  if (parsed.error !== undefined)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', parsed.error);
  await db.execute(
    `INSERT INTO business_number_daily_sequence (number_kind, number_date, last_sequence)
     VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_sequence = GREATEST(last_sequence, CAST(? AS UNSIGNED))`,
    [kind, parsed.date, parsed.sequence, parsed.sequence],
  );
}

export function handleNumberConflict(error: unknown): never {
  if (error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY') {
    throw new BusinessRuleError(
      'conflict',
      'NUMBER_ALREADY_USED',
      '该单号已被使用，请重新生成或修改单号。',
    );
  }
  throw error;
}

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
