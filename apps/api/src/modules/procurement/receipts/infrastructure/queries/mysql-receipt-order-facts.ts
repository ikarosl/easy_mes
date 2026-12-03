import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

/** 在已锁采购单的事务内检查，作废的到货也计入历史。 */
export async function hasPurchaseReceiptHistory(
  db: PoolConnection,
  purchaseOrderId: string,
): Promise<boolean> {
  const [[receipt]] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM procurement_receipt WHERE purchase_order_id = CAST(? AS UNSIGNED)
     ORDER BY id LIMIT 1 FOR SHARE`,
    [purchaseOrderId],
  );
  return Boolean(receipt);
}

export async function listReceivedQuantities(
  db: PoolConnection,
  purchaseOrderId: string,
): Promise<Map<string, string>> {
  const [rows] = await db.execute<(RowDataPacket & { id: string; quantity: string })[]>(
    `SELECT CAST(l.purchase_order_line_id AS CHAR) AS id,
            CAST(SUM(l.received_quantity) AS CHAR) AS quantity
     FROM procurement_receipt r JOIN procurement_receipt_line l ON l.receipt_id = r.id
     WHERE r.purchase_order_id = CAST(? AS UNSIGNED) AND r.is_voided = 0
     GROUP BY l.purchase_order_line_id`,
    [purchaseOrderId],
  );
  return new Map(rows.map(({ id, quantity }) => [id, quantity]));
}
