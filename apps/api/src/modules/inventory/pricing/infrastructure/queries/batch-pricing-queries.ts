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
import { readPostedBatchPurchases } from '../../../infrastructure/queries/posted-batch-purchases.js';

type BatchPricingRow = Pick<ReconciliationBatch, 'batchCode' | 'batchStatus' | 'unit'> & {
  supplierId: string | null;
} & Omit<BatchPricingSettings, 'purchaseOrderLineId'>;

interface BatchInboundQuantities {
  batchId: string;
  batchInboundQuantity: string;
  purchaseInboundQuantity: string;
  otherInboundQuantity: string;
}

const pricingColumns = `CAST(b.id AS CHAR) AS batchId, b.batch_code AS batchCode, b.version,
  CAST(b.supplier_id AS CHAR) AS supplierId,
  CAST(b.material_variant_id AS CHAR) AS materialVariantId, b.batch_status AS batchStatus,
  b.unit_snapshot AS unit,
  b.manual_unit_price AS manualUnitPrice, b.price_source AS priceSource`;
const batchInboundFrom = `${confirmedInboundFrom} AND io.source_type IN ('purchase', 'other')`;
const linkedBatchIds = `SELECT d.batch_id ${confirmedInboundFrom}
  AND ${purchaseInboundCondition} AND d.purchase_order_line_id = CAST(? AS UNSIGNED)`;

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

export async function readResolvedPricingBatch(db: PoolConnection, batchId: string, lock = false) {
  const batch = await readPricingBatch(db, batchId, lock);
  const owners = await readPostedBatchPurchases(db, [batchId], lock);
  return { ...batch, purchaseOrderLineId: owners.get(batchId)?.values().next().value ?? null };
}

export async function readBatchInboundQuantities(
  db: PoolConnection,
  batchIds: readonly string[],
): Promise<Map<string, BatchInboundQuantities>> {
  if (batchIds.length === 0) return new Map();
  const [rows] = await db.execute<(RowDataPacket & BatchInboundQuantities)[]>(
    `SELECT CAST(d.batch_id AS CHAR) AS batchId,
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
     ${batchInboundFrom} AND d.batch_id IN (${linkedBatchIds})`,
    [purchaseOrderLineId],
  );
  return row.quantity;
}

export async function listPricingBatches(
  db: PoolConnection,
  purchaseOrderLineId: string,
  { page = 1, pageSize = 10, keyword }: BatchPricePageQuery,
): Promise<InventoryPage<BatchPricingRow>> {
  let where = `b.id IN (${linkedBatchIds})`;
  const parameters: (string | number)[] = [purchaseOrderLineId];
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
