import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

// 写入方先锁定批次，再加锁读取最新的已记账采购来源。
export async function readPostedBatchPurchases(
  db: PoolConnection,
  batchIds: string[],
  lock: boolean,
) {
  const owners = new Map<string, Set<string>>();
  if (batchIds.length) {
    const [rows] = await db.execute<RowDataPacket[]>(
      // 从已记账的流水查来源，避免锁住另一张正在确认的草稿明细。
      `SELECT CAST(t.batch_id AS CHAR) AS batchId, CAST(d.purchase_order_line_id AS CHAR) AS purchaseLineId
       FROM inventory_transaction t FORCE INDEX (idx_inventory_transaction_batch)
       STRAIGHT_JOIN inbound_detail d ON d.id = t.detail_id
       STRAIGHT_JOIN inbound_order io ON io.id = d.inbound_id AND io.source_type = 'purchase'
       WHERE t.batch_id IN (${batchIds.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
         AND t.detail_type = 'inbound_detail' AND d.purchase_order_line_id IS NOT NULL ${lock ? 'FOR SHARE OF t' : ''}`,
      batchIds,
    );
    for (const row of rows) {
      const ids = owners.get(row.batchId) ?? new Set<string>();
      ids.add(row.purchaseLineId);
      owners.set(row.batchId, ids);
    }
  }
  return owners;
}
