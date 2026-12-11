import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  listPurchasePricingQuotes,
  readPurchasePricingQuote,
  readPurchaseSourceLines,
} from '../../../procurement/public.js';
import type {
  InventoryPage,
  PurchaseSourceOption,
  StockSearch,
  UnlinkedInboundLine,
} from '../../application/stock-queries.js';
import { readPurchaseInboundQuantities } from './inbound-quantities.js';

export async function listUnlinkedInboundLines(
  purchaseLineId: string,
  { page = 1, pageSize = 10, keyword }: StockSearch,
): Promise<InventoryPage<UnlinkedInboundLine>> {
  return withTransaction(async (db) => {
    const target = await readPurchasePricingQuote(purchaseLineId, true);
    if (!target)
      throw new BusinessRuleError(
        'not-found',
        'PURCHASE_ORDER_LINE_NOT_FOUND',
        '请选择进行中或已结束的采购行',
      );
    let from = `FROM inbound_detail d JOIN inbound_order o ON o.id = d.inbound_id
      JOIN item_batch b ON b.id = d.batch_id
      WHERE o.item_kind = 'material' AND o.status = 'completed' AND o.source_type = 'other'
        AND d.is_removed = 0 AND d.purchase_order_line_id IS NULL AND d.procurement_receipt_line_id IS NULL
        AND d.material_variant_id = CAST(? AS UNSIGNED) AND d.unit_snapshot = ?
        AND NOT EXISTS (SELECT 1 FROM inbound_detail x JOIN inbound_order h ON h.id = x.inbound_id
          WHERE x.batch_id = b.id AND h.status = 'completed' AND x.is_removed = 0
          AND x.purchase_order_line_id <> CAST(? AS UNSIGNED))`;
    const values: (string | number)[] = [target.materialVariantId, target.unit, purchaseLineId];
    if (keyword) {
      const term = '%' + keyword.replace(/[!%_]/g, '!$&') + '%';
      from +=
        " AND (o.inbound_no LIKE ? ESCAPE '!' OR b.batch_code LIKE ? ESCAPE '!' OR CAST(d.id AS CHAR) = ?)";
      values.push(term, term, keyword);
    }
    const [[count]] = await db.execute<RowDataPacket[]>(`SELECT COUNT(*) AS total ${from}`, values);
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.query<(RowDataPacket & UnlinkedInboundLine)[]>(
      `SELECT CAST(d.id AS CHAR) AS id, CAST(o.id AS CHAR) AS orderId, o.inbound_no AS orderNo,
        o.version, b.batch_code AS batchCode, d.effective_quantity AS quantity, d.unit_snapshot AS unit
       ${from} ORDER BY o.confirmed_at DESC,d.id DESC LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}

export async function listPurchaseSourceOptions(
  orderId: string,
  lineId: string,
  query: StockSearch,
): Promise<InventoryPage<PurchaseSourceOption>> {
  return withTransaction(async (db) => {
    const [[line]] = await db.execute<RowDataPacket[]>(
      `SELECT CAST(d.material_variant_id AS CHAR) AS variantId, d.unit_snapshot AS unit,
        CAST(d.purchase_order_line_id AS CHAR) AS purchaseLineId
       FROM inbound_detail d JOIN inbound_order o ON o.id=d.inbound_id
       WHERE d.id=CAST(? AS UNSIGNED) AND o.id=CAST(? AS UNSIGNED) AND d.is_removed=0
       AND o.status='completed' AND o.item_kind='material' AND o.source_type IN ('purchase','other')`,
      [lineId, orderId],
    );
    if (!line)
      throw new BusinessRuleError(
        'not-found',
        'INVENTORY_LINE_NOT_FOUND',
        '找不到可以维护采购来源的入库行',
      );
    const original = line.purchaseLineId
      ? (await readPurchaseSourceLines([line.purchaseLineId])).get(line.purchaseLineId)
      : undefined;
    const page = await listPurchasePricingQuotes({
      ...query,
      materialVariantId: line.variantId,
      unit: line.unit,
      supplierId: original?.supplierId,
    });
    const totals = await readPurchaseInboundQuantities(
      db,
      page.items.map((row) => row.purchaseOrderLineId),
    );
    return {
      ...page,
      items: page.items.map(
        ({
          purchaseOrderLineId,
          purchaseOrderId,
          purchaseNo,
          supplierId,
          supplierName,
          materialVariantId,
          variantCode,
          unit,
        }) => ({
          purchaseOrderLineId,
          purchaseOrderId,
          purchaseNo,
          supplierId,
          supplierName,
          materialVariantId,
          variantCode,
          unit,
          cumulativeInboundQuantity: totals.get(purchaseOrderLineId) ?? '0',
        }),
      ),
    };
  });
}
