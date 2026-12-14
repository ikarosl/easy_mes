import type { PurchaseSourceOrderType } from '@mes/contracts/inventory';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

export const confirmedInboundFrom = `FROM inbound_detail d
  JOIN inbound_order io ON io.id = d.inbound_id AND io.status = 'completed'
  WHERE d.is_removed = 0`;
export const purchaseInboundCondition =
  "io.source_type = 'purchase' AND d.purchase_order_line_id IS NOT NULL";

export const unsignedPlaceholders = (values: readonly string[]): string =>
  values.map(() => 'CAST(? AS UNSIGNED)').join(', ');

export async function readReceiptInboundOrders(
  db: PoolConnection,
  ids: readonly string[],
  sources: readonly PurchaseSourceOrderType[],
) {
  const orders = new Map<string, { count: number; singleOrderNo?: string }>();
  if (!ids.length || !sources.length) return orders;
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT CAST(d.procurement_receipt_line_id AS CHAR) AS receiptLineId,
       COUNT(DISTINCT io.id) AS orderCount, MIN(io.inbound_no) AS orderNo
     FROM inbound_detail d JOIN inbound_order io ON io.id = d.inbound_id
     WHERE d.is_removed = 0 AND io.source_type IN (${sources.map(() => '?').join(', ')}) AND io.item_kind = 'material'
       AND d.procurement_receipt_line_id IN (${unsignedPlaceholders(ids)})
     GROUP BY d.procurement_receipt_line_id`,
    [...sources, ...ids],
  );
  for (const row of rows) {
    const count = Number(row.orderCount);
    orders.set(row.receiptLineId, { count, singleOrderNo: count === 1 ? row.orderNo : undefined });
  }
  return orders;
}

const purchaseInboundGroupColumns = {
  purchaseOrderLineId: 'd.purchase_order_line_id',
  receiptLineId: 'd.procurement_receipt_line_id',
} as const;

export async function hasConfirmedInboundForPurchaseLines(
  db: PoolConnection,
  ids: readonly string[],
) {
  if (!ids.length) return false;
  const [[row]] = await db.execute<RowDataPacket[]>(
    `SELECT d.id ${confirmedInboundFrom} AND ${purchaseInboundCondition}
     AND d.purchase_order_line_id IN (${unsignedPlaceholders(ids)}) LIMIT 1 FOR SHARE`,
    [...ids],
  );
  return Boolean(row);
}

export async function readPurchaseInboundQuantities(
  db: PoolConnection,
  ids: readonly string[],
  group: keyof typeof purchaseInboundGroupColumns = 'purchaseOrderLineId',
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const column = purchaseInboundGroupColumns[group];
  const [rows] = await db.execute<(RowDataPacket & { id: string; quantity: string })[]>(
    `SELECT CAST(${column} AS CHAR) AS id, CAST(SUM(d.effective_quantity) AS CHAR) AS quantity
     ${confirmedInboundFrom} AND ${purchaseInboundCondition}
       AND ${column} IN (${unsignedPlaceholders(ids)})
     GROUP BY ${column}`,
    [...ids],
  );
  return new Map(rows.map(({ id, quantity }) => [id, quantity]));
}
