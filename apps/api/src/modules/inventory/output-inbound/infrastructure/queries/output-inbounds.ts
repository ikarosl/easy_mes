import { getPool, withActiveConnection } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { unsignedPlaceholders } from '../../../infrastructure/queries/inbound-quantities.js';

export interface OutputInbound {
  outputId: string;
  orderId: string;
  orderNo: string;
  batchId: string;
  batchCode: string;
  quantity: number;
  confirmedAt: string;
}

// 调用方先锁定产出。撤销和入库都要看到前一笔事务刚刚提交的入库记录。
export async function findReceivedOutputId(ids: readonly string[]): Promise<string | null> {
  if (!ids.length) return null;
  return withActiveConnection(getPool(), async (db) => {
    const [[row]] = await db.execute<(RowDataPacket & { outputId: string })[]>(
      `SELECT CAST(production_output_id AS CHAR) AS outputId FROM inbound_detail
       WHERE production_output_id IN (${unsignedPlaceholders(ids)}) LIMIT 1 FOR SHARE`,
      [...ids],
    );
    return row?.outputId ?? null;
  });
}

export async function hasProductionOutputInbound(outputId: string): Promise<boolean> {
  return (await findReceivedOutputId([outputId])) !== null;
}

export async function readOutputInbounds(
  outputIds: readonly string[],
): Promise<Map<string, OutputInbound>> {
  if (!outputIds.length) return new Map();
  return withActiveConnection(getPool(), async (db) => {
    const [rows] = await db.execute<(RowDataPacket & OutputInbound)[]>(
      `SELECT CAST(d.production_output_id AS CHAR) AS outputId,
         CAST(h.id AS CHAR) AS orderId, h.inbound_no AS orderNo, h.confirmed_at AS confirmedAt,
         CAST(b.id AS CHAR) AS batchId, b.batch_code AS batchCode, d.effective_quantity AS quantity
       FROM inbound_detail d
       JOIN inbound_order h ON h.id = d.inbound_id
       JOIN item_batch b ON b.id = d.batch_id
       WHERE d.production_output_id IN (${unsignedPlaceholders(outputIds)})`,
      [...outputIds],
    );
    return new Map(
      rows.map((row) => [
        row.outputId,
        { ...row, confirmedAt: beijingWallDateTimeToISOString(row.confirmedAt) },
      ]),
    );
  });
}
