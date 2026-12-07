import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import type {
  BatchPricePageQuery,
  BatchPricingSettings,
  ReconciliationBatch,
} from '../../application/inventory-pricing.repository.js';
import {
  confirmedInboundFrom,
  purchaseInboundCondition,
  unsignedPlaceholders,
} from '../../../infrastructure/queries/inbound-quantities.js';

type BatchPricingRow = Pick<ReconciliationBatch, 'batchCode' | 'batchStatus' | 'unit'> &
  Omit<BatchPricingSettings, 'physicalPurchaseOrderLineId'>;

interface BatchInboundQuantities {
  batchId: string;
  physicalPurchaseOrderLineId: string | null;
  batchInboundQuantity: string;
  purchaseInboundQuantity: string;
  otherInboundQuantity: string;
}

const pricingColumns = `CAST(b.id AS CHAR) AS batchId, b.batch_code AS batchCode, b.version,
  CAST(b.material_variant_id AS CHAR) AS materialVariantId, b.batch_status AS batchStatus,
  b.unit_snapshot AS unit, CAST(b.price_purchase_order_line_id AS CHAR) AS purchaseOrderLineId,
  b.manual_unit_price AS manualUnitPrice, b.price_source AS priceSource`;
const batchInboundFrom = `${confirmedInboundFrom} AND io.source_type IN ('purchase', 'other')`;

export async function readPricingBatch(
  db: PoolConnection,
  batchId: string,
  lock = false,
): Promise<BatchPricingRow> {
  const [[batch]] = await db.execute<(RowDataPacket & BatchPricingRow)[]>(
    `SELECT ${pricingColumns} FROM item_batch b
     WHERE b.id = CAST(? AS UNSIGNED) AND b.material_variant_id IS NOT NULL
     ${lock ? 'FOR UPDATE' : ''}`,
    [batchId],
  );
  if (!batch)
    throw new BusinessRuleError('not-found', 'MATERIAL_BATCH_NOT_FOUND', '物料批次不存在');
  return batch;
}

export async function readBatchPhysicalPurchaseLineId(
  db: PoolConnection,
  batchId: string,
): Promise<string | null> {
  const [[row]] = await db.execute<(RowDataPacket & { purchaseOrderLineId: string })[]>(
    `SELECT CAST(d.purchase_order_line_id AS CHAR) AS purchaseOrderLineId
     ${confirmedInboundFrom} AND ${purchaseInboundCondition} AND d.batch_id = CAST(? AS UNSIGNED)
     LIMIT 1`,
    [batchId],
  );
  return row?.purchaseOrderLineId ?? null;
}

export async function readBatchInboundQuantities(
  db: PoolConnection,
  batchIds: readonly string[],
): Promise<Map<string, BatchInboundQuantities>> {
  if (batchIds.length === 0) return new Map();
  const [rows] = await db.execute<(RowDataPacket & BatchInboundQuantities)[]>(
    `SELECT CAST(d.batch_id AS CHAR) AS batchId,
       CAST(MIN(CASE WHEN ${purchaseInboundCondition} THEN d.purchase_order_line_id END) AS CHAR) AS physicalPurchaseOrderLineId,
       CAST(SUM(d.effective_quantity) AS CHAR) AS batchInboundQuantity,
       CAST(SUM(CASE WHEN io.source_type = 'purchase' THEN d.effective_quantity ELSE 0 END) AS CHAR) AS purchaseInboundQuantity,
       CAST(SUM(CASE WHEN io.source_type = 'other' THEN d.effective_quantity ELSE 0 END) AS CHAR) AS otherInboundQuantity
     ${batchInboundFrom} AND d.batch_id IN (${unsignedPlaceholders(batchIds)})
     GROUP BY d.batch_id`,
    [...batchIds],
  );
  return new Map(rows.map((row) => [row.batchId, row]));
}

export async function readLinkedBatchInboundQuantity(
  db: PoolConnection,
  purchaseOrderLineId: string,
): Promise<string> {
  const [[row]] = await db.execute<(RowDataPacket & { quantity: string })[]>(
    `SELECT CAST(COALESCE(SUM(d.effective_quantity), 0) AS CHAR) AS quantity
     ${batchInboundFrom} AND d.batch_id IN (
       SELECT id FROM item_batch WHERE price_purchase_order_line_id = CAST(? AS UNSIGNED)
     )`,
    [purchaseOrderLineId],
  );
  return row.quantity;
}

type BatchFilter = { purchaseOrderLineId: string } | { materialVariantId: string; unit: string };

export async function listPricingBatches(
  db: PoolConnection,
  filter: BatchFilter,
  { page = 1, pageSize = 10, keyword }: BatchPricePageQuery,
): Promise<InventoryPage<BatchPricingRow>> {
  let where: string;
  const parameters: (string | number)[] = [];
  if ('purchaseOrderLineId' in filter) {
    where = 'b.price_purchase_order_line_id = CAST(? AS UNSIGNED)';
    parameters.push(filter.purchaseOrderLineId);
  } else {
    where = `b.material_variant_id = CAST(? AS UNSIGNED) AND b.unit_snapshot = ?
      AND b.price_purchase_order_line_id IS NULL
      AND NOT EXISTS (SELECT 1 ${confirmedInboundFrom} AND ${purchaseInboundCondition}
        AND d.batch_id = b.id)`;
    parameters.push(filter.materialVariantId, filter.unit);
  }
  if (keyword) {
    where += " AND b.batch_code LIKE ? ESCAPE '!'";
    parameters.push(`%${keyword.replace(/[!%_]/g, '!$&')}%`);
  }
  const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
    `SELECT COUNT(*) AS total FROM item_batch b WHERE ${where}`,
    parameters,
  );
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.execute<(RowDataPacket & BatchPricingRow)[]>(
    `SELECT ${pricingColumns} FROM item_batch b WHERE ${where} ORDER BY b.id DESC LIMIT ? OFFSET ?`,
    [...parameters, pageSize, (page - 1) * pageSize],
  );
  return { items, total, page, pageSize };
}
