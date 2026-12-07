import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

export const confirmedInboundFrom = `FROM inbound_detail d
  JOIN inbound_order io ON io.id = d.inbound_id AND io.status = 'completed'
  WHERE d.is_removed = 0`;
export const purchaseInboundCondition =
  "io.source_type = 'purchase' AND d.purchase_order_line_id IS NOT NULL";

export const unsignedPlaceholders = (values: readonly string[]): string =>
  values.map(() => 'CAST(? AS UNSIGNED)').join(', ');

const purchaseInboundGroupColumns = {
  purchaseOrderLineId: 'd.purchase_order_line_id',
  receiptLineId: 'd.procurement_receipt_line_id',
} as const;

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
