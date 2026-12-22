import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { sortedStockIds } from '../../infrastructure/stock-write-shared.js';

interface BatchAvailability extends RowDataPacket {
  id: string;
  batchCode: string;
  unit: string;
  availableQuantity: string;
}

export async function readShipmentAvailability(
  db: PoolConnection,
  batchIds: Iterable<string>,
  lock = false,
) {
  const ids = sortedStockIds(batchIds);
  const batches = new Map<string, BatchAvailability>();
  if (!ids.length) return batches;
  const [rows] = await db.execute<BatchAvailability[]>(
    `SELECT CAST(b.id AS CHAR) AS id, b.batch_code AS batchCode, b.unit_snapshot AS unit,
       CAST(CASE WHEN b.batch_status = 'available' THEN COALESCE(q.current_quantity, 0) ELSE 0 END AS CHAR) AS availableQuantity
     FROM item_batch b
     LEFT JOIN inventory_batch_balance q ON q.batch_id = b.id AND q.stock_status = 'available'
     WHERE b.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
     ORDER BY b.id${lock ? ' FOR UPDATE' : ''}`,
    ids,
  );
  for (const batch of rows) batches.set(batch.id, batch);
  return batches;
}

// 草稿不预留库存。保存和确认时均按本单同一批次所有有效明细的合计核对。
export async function requireShipmentAvailability(
  db: PoolConnection,
  lines: readonly { batchId: string | null; quantity: number }[],
  action: 'save' | 'confirm',
) {
  const totals = new Map<string, number>();
  for (const { batchId, quantity } of lines) {
    if (!batchId) throw new Error('发货出库明细缺少库存批次');
    totals.set(batchId, (totals.get(batchId) ?? 0) + quantity);
  }
  const batches = await readShipmentAvailability(db, totals.keys(), true);
  for (const [id, quantity] of totals) {
    const batch = batches.get(id);
    if (!batch) throw new Error('未取得已锁定的发货出库批次');
    if (BigInt(quantity) > BigInt(batch.availableQuantity)) {
      const hint =
        action === 'save'
          ? '本次未保存，请重新搜索该批号，核对库存后调整数量或更换批次。'
          : '本次未扣库存，请核对出库明细。';
      throw new BusinessRuleError(
        'conflict',
        'INSUFFICIENT_AVAILABLE_STOCK',
        `批次 ${batch.batchCode} 合计出库量 ${quantity} ${batch.unit}，${action === 'save' ? '保存' : '确认'}时可用库存 ${batch.availableQuantity} ${batch.unit}。${hint}`,
      );
    }
  }
}
