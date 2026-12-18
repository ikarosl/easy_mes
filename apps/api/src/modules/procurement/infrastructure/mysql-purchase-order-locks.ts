import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  normalizePurchaseAmounts,
  purchaseLineNotFound,
  purchaseOrderNotFound,
  type PurchaseOrderLine,
  type PurchaseOrderSummary,
} from '../domain/purchase-order.js';

export type PurchaseConnection = Pick<PoolConnection, 'execute'>;
export type PurchaseLineRow = Omit<PurchaseOrderLine, 'totalAmount'>;

export const purchaseOrderFrom =
  'FROM procurement_order o JOIN procurement_supplier s ON s.id = o.supplier_id';
export const purchaseOrderColumns = `CAST(o.id AS CHAR) AS id, o.purchase_no AS purchaseNo,
  CAST(o.task_id AS CHAR) AS taskId, o.task_no_snapshot AS taskNo,
  CAST(o.supplier_id AS CHAR) AS supplierId, s.supplier_name AS supplierName, o.status, o.remark,
  o.created_at AS createdAt, o.ordered_at AS orderedAt, o.version,
  (SELECT COUNT(*) FROM procurement_order_line lc WHERE lc.purchase_order_id = o.id) AS lineCount`;

export const purchaseLineColumns = `CAST(l.id AS CHAR) AS id, CAST(l.purchase_order_id AS CHAR) AS orderId,
  l.line_no AS lineNo, CAST(l.material_id AS CHAR) AS materialId,
  l.material_code_snapshot AS materialCode, NULL AS materialName,
  l.unit_snapshot AS unit, l.planned_quantity AS plannedQuantity, CAST(l.gift_quantity AS CHAR) AS giftQuantity,
  l.pricing_note AS pricingNote,
  l.tax_exclusive_amount AS taxExclusiveAmount, CAST(l.tax_rate_percent AS CHAR) AS taxRatePercent,
  l.status, l.version`;

export function mapPurchaseLine(row: PurchaseLineRow): PurchaseOrderLine {
  return { ...row, totalAmount: normalizePurchaseAmounts(row).totalAmount };
}

export function mapPurchaseOrder(row: PurchaseOrderSummary): PurchaseOrderSummary {
  return {
    ...row,
    createdAt: beijingWallDateTimeToISOString(row.createdAt),
    orderedAt: row.orderedAt ? beijingWallDateTimeToISOString(row.orderedAt) : null,
    lineCount: Number(row.lineCount),
  };
}

export async function requirePurchaseSupplier(db: PurchaseConnection, id: string): Promise<void> {
  const [[supplier]] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM procurement_supplier WHERE id = CAST(? AS UNSIGNED) FOR SHARE',
    [id],
  );
  if (!supplier)
    throw new BusinessRuleError(
      'invalid-input',
      'INVALID_PURCHASE_SUPPLIER',
      '供应商不存在，请重新选择',
    );
}

export async function findPurchaseOrderId(db: PurchaseConnection, id: string): Promise<string> {
  const [[line]] = await db.execute<(RowDataPacket & { orderId: string })[]>(
    'SELECT CAST(purchase_order_id AS CHAR) AS orderId FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED)',
    [id],
  );
  return line?.orderId ?? purchaseLineNotFound();
}

/** 采购单写入先锁主单，再按行号锁行。到货登记使用同一顺序。 */
export async function lockPurchaseOrder(
  db: PurchaseConnection,
  id: string,
): Promise<PurchaseOrderSummary> {
  const [[order]] = await db.execute<(RowDataPacket & PurchaseOrderSummary)[]>(
    `SELECT ${purchaseOrderColumns} ${purchaseOrderFrom}
     WHERE o.id = CAST(? AS UNSIGNED) FOR UPDATE OF o`,
    [id],
  );
  return mapPurchaseOrder(order ?? purchaseOrderNotFound());
}

export async function lockPurchaseOrderLines(
  db: PurchaseConnection,
  orderId: string,
): Promise<PurchaseOrderLine[]> {
  const [lines] = await db.execute<(RowDataPacket & PurchaseLineRow)[]>(
    `SELECT ${purchaseLineColumns} FROM procurement_order_line l
     WHERE l.purchase_order_id = CAST(? AS UNSIGNED) ORDER BY l.line_no, l.id FOR UPDATE`,
    [orderId],
  );
  return lines.map(mapPurchaseLine);
}
