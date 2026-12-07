import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { stockTables } from '../stock-write-shared.js';

export const originalInboundFrom = `FROM inventory_transaction t
  JOIN inbound_detail d ON t.detail_type = 'inbound_detail' AND t.detail_id = d.id AND t.batch_id = d.batch_id
  JOIN inbound_order io ON io.id = d.inbound_id AND io.status = 'completed'`;
export const originalInboundCondition =
  "d.is_removed = 0 AND d.corrects_transaction_id IS NULL AND t.quantity_change > 0 AND io.source_type IN ('purchase', 'other')";
export const purchaseInboundCondition =
  "io.source_type = 'purchase' AND d.purchase_order_line_id IS NOT NULL";

export const unsignedPlaceholders = (values: readonly string[]): string =>
  values.map(() => 'CAST(? AS UNSIGNED)').join(', ');

const correctionEntries = Object.values(stockTables).map(
  ({ detail, order, parent }) => `
    SELECT original.purchaseOrderLineId, original.receiptLineId, original.batchId,
      movement.quantity_change AS quantity
    FROM original_inbounds original
    JOIN ${detail} correction ON correction.corrects_transaction_id = original.transactionId
    JOIN ${order} header ON header.id = correction.${parent} AND header.status = 'completed'
    JOIN inventory_transaction movement ON movement.detail_type = '${detail}'
      AND movement.detail_id = correction.id AND movement.batch_id = original.batchId
    WHERE correction.is_removed = 0`,
);

export function effectiveInboundEntries(condition: string): string {
  return `WITH original_inbounds AS (
    SELECT t.id AS transactionId, t.batch_id AS batchId,
      CASE WHEN ${purchaseInboundCondition} THEN d.purchase_order_line_id END AS purchaseOrderLineId,
      CASE WHEN ${purchaseInboundCondition} THEN d.procurement_receipt_line_id END AS receiptLineId,
      t.quantity_change AS quantity
    ${originalInboundFrom}
    WHERE ${originalInboundCondition} AND (${condition})
  ), inbound_changes AS (
    SELECT purchaseOrderLineId, receiptLineId, batchId, quantity FROM original_inbounds
    UNION ALL ${correctionEntries.join(' UNION ALL ')}
  )`;
}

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
    `${effectiveInboundEntries(
      `${purchaseInboundCondition} AND ${column} IN (${unsignedPlaceholders(ids)})`,
    )}
     SELECT CAST(${group} AS CHAR) AS id, CAST(SUM(quantity) AS CHAR) AS quantity
     FROM inbound_changes GROUP BY ${group}`,
    [...ids],
  );
  return new Map(rows.map(({ id, quantity }) => [id, quantity]));
}
