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

interface PurchaseLineReceiptFacts {
  quantity: string;
  receiptCount: number;
  singleReceiptNo: string | null;
}

/** 同一到货单内采购行唯一。作废单计入历史张数，有效数量只累计未作废单据。 */
export async function listPurchaseLineReceiptFacts(
  db: PoolConnection,
  purchaseOrderId: string,
): Promise<Map<string, PurchaseLineReceiptFacts>> {
  const [rows] = await db.execute<
    (RowDataPacket & {
      id: string;
      quantity: string;
      receiptCount: string;
      singleReceiptNo: string | null;
    })[]
  >(
    `SELECT CAST(l.purchase_order_line_id AS CHAR) AS id,
            CAST(SUM(CASE WHEN r.is_voided = 0 THEN l.received_quantity ELSE 0 END) AS CHAR) AS quantity,
            COUNT(*) AS receiptCount,
            CASE WHEN COUNT(*) = 1 THEN MAX(r.receipt_no) END AS singleReceiptNo
     FROM procurement_receipt r JOIN procurement_receipt_line l ON l.receipt_id = r.id
     WHERE r.purchase_order_id = CAST(? AS UNSIGNED)
     GROUP BY l.purchase_order_line_id`,
    [purchaseOrderId],
  );
  return new Map(
    rows.map(({ id, quantity, receiptCount, singleReceiptNo }) => [
      id,
      { quantity, receiptCount: Number(receiptCount), singleReceiptNo },
    ]),
  );
}
