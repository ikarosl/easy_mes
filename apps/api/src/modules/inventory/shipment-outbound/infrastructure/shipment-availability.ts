import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { invalidStockDraft, sortedStockIds } from '../../infrastructure/stock-write-shared.js';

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

// 草稿不预留库存。保存和确认时都要核对本单有效明细的批次和可用库存。
export async function requireShipmentAvailability(
  db: PoolConnection,
  lines: readonly { batchId: string | null; quantity: number }[],
  action: 'save' | 'confirm',
) {
  const quantities = new Map<string, number>();
  let duplicateId: string | undefined;
  for (const { batchId, quantity } of lines) {
    if (!batchId) throw new Error('发货出库明细缺少库存批次');
    if (quantities.has(batchId)) {
      duplicateId = batchId;
      break;
    }
    quantities.set(batchId, quantity);
  }
  const batches = await readShipmentAvailability(db, quantities.keys(), true);
  if (duplicateId) {
    const batch = batches.get(duplicateId);
    if (!batch) throw new Error('未取得已锁定的发货出库批次');
    const hint = action === 'save' ? '请' : '请编辑草稿，';
    invalidStockDraft(
      `批次 ${batch.batchCode} 在本单中重复。${hint}将同批数量合并为一行并核对备注，或改选其他批次。`,
    );
  }
  for (const [id, quantity] of quantities) {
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
        `批次 ${batch.batchCode} 出库量 ${quantity} ${batch.unit}，${action === 'save' ? '保存' : '确认'}时可用库存 ${batch.availableQuantity} ${batch.unit}。${hint}`,
      );
    }
  }
}
