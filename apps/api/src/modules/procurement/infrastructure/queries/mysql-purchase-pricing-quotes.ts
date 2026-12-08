import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import type { PurchasePricingQuote } from '../../application/purchase-pricing-quote.js';
import type { PurchasePage } from '../../application/ports/purchase-order.repository.js';

const quoteColumns = `CAST(l.id AS CHAR) AS purchaseOrderLineId,
  CAST(o.id AS CHAR) AS purchaseOrderId, o.purchase_no AS purchaseNo, s.supplier_name AS supplierName,
  CAST(l.material_variant_id AS CHAR) AS materialVariantId, l.variant_code_snapshot AS variantCode,
  l.unit_snapshot AS unit, l.tax_exclusive_amount AS taxExclusiveAmount,
  CAST(l.tax_rate_percent AS CHAR) AS taxRatePercent, CAST(l.gift_quantity AS CHAR) AS giftQuantity,
  l.pricing_status AS pricingStatus`;
const quoteTables = `FROM procurement_order_line l JOIN procurement_order o ON o.id = l.purchase_order_id
  JOIN procurement_supplier s ON s.id = o.supplier_id`;
const eligible = `o.status IN ('ordered', 'completed') AND l.status IN ('open', 'closed')`;

export function readPurchasePricingQuote(
  id: string,
  eligibleOnly = false,
): Promise<PurchasePricingQuote | null> {
  return withTransaction(async (db) => {
    const [[quote]] = await db.execute<(RowDataPacket & PurchasePricingQuote)[]>(
      `SELECT ${quoteColumns} ${quoteTables}
       WHERE l.id = CAST(? AS UNSIGNED) ${eligibleOnly ? `AND ${eligible}` : ''}`,
      [id],
    );
    return quote ?? null;
  });
}

/** 验证新关联时按采购写入顺序锁住主单、采购行。 */
export function lockEligiblePurchasePricingReference(
  id: string,
): Promise<Pick<PurchasePricingQuote, 'materialVariantId' | 'unit'> | null> {
  return withTransaction(async (db) => {
    const [[line]] = await db.execute<(RowDataPacket & { orderId: string })[]>(
      `SELECT CAST(purchase_order_id AS CHAR) AS orderId
       FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED)`,
      [id],
    );
    if (!line) return null;
    const [[order]] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM procurement_order
       WHERE id = CAST(? AS UNSIGNED) AND status IN ('ordered', 'completed') FOR SHARE`,
      [line.orderId],
    );
    if (!order) return null;
    const [[reference]] = await db.execute<
      (RowDataPacket & Pick<PurchasePricingQuote, 'materialVariantId' | 'unit'>)[]
    >(
      `SELECT CAST(material_variant_id AS CHAR) AS materialVariantId, unit_snapshot AS unit
       FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED)
         AND purchase_order_id = CAST(? AS UNSIGNED) AND status IN ('open', 'closed') FOR SHARE`,
      [id, line.orderId],
    );
    return reference ?? null;
  });
}

export function listPurchasePricingQuotes(query: {
  materialVariantId: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}): Promise<PurchasePage<PurchasePricingQuote>> {
  const { materialVariantId, keyword, page = 1, pageSize = 10 } = query;
  const parameters: (string | number)[] = [materialVariantId];
  let where = `WHERE l.material_variant_id = CAST(? AS UNSIGNED) AND ${eligible}`;
  if (keyword) {
    const term = `%${keyword.replace(/[!%_]/g, '!$&')}%`;
    where += " AND (o.purchase_no LIKE ? ESCAPE '!' OR s.supplier_name LIKE ? ESCAPE '!')";
    parameters.push(term, term);
  }
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${quoteTables} ${where}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.execute<(RowDataPacket & PurchasePricingQuote)[]>(
      `SELECT ${quoteColumns} ${quoteTables} ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}
