import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import type {
  PurchasePricingQuote,
  PurchaseSourceLine,
} from '../../application/purchase-pricing-quote.js';
import type { PurchasePage } from '../../application/ports/purchase-order.repository.js';

const sourceColumns = `CAST(l.id AS CHAR) AS purchaseOrderLineId,
  CAST(o.id AS CHAR) AS purchaseOrderId, o.purchase_no AS purchaseNo, s.supplier_name AS supplierName,
  CAST(o.supplier_id AS CHAR) AS supplierId,
  CAST(l.material_id AS CHAR) AS materialId, l.material_code_snapshot AS materialCode,
  l.unit_snapshot AS unit`;
const quoteColumns = `${sourceColumns}, l.tax_exclusive_amount AS taxExclusiveAmount,
  CAST(l.tax_rate_percent AS CHAR) AS taxRatePercent, CAST(l.gift_quantity AS CHAR) AS giftQuantity`;
const quoteTables = `FROM procurement_order_line l JOIN procurement_order o ON o.id = l.purchase_order_id
  JOIN procurement_supplier s ON s.id = o.supplier_id`;
const eligible = `o.status IN ('ordered', 'completed') AND l.status IN ('open', 'closed')`;

export async function readPurchaseSourceLines(
  ids: readonly string[],
  { requirePlacedOrder = false }: { requirePlacedOrder?: boolean } = {},
): Promise<Map<string, PurchaseSourceLine>> {
  if (!ids.length) return new Map();
  return withTransaction(async (db) => {
    const [rows] = await db.execute<(RowDataPacket & PurchaseSourceLine)[]>(
      `SELECT ${sourceColumns} ${quoteTables}
       WHERE l.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
       ${requirePlacedOrder ? 'AND o.ordered_at IS NOT NULL' : ''}`,
      [...ids],
    );
    return new Map(rows.map((row) => [row.purchaseOrderLineId, row]));
  });
}

export async function readPurchasePricingQuote(
  id: string,
  eligibleOnly = false,
): Promise<PurchasePricingQuote | null> {
  return (await readPurchasePricingQuotes([id], eligibleOnly)).get(id) ?? null;
}

export async function readPurchasePricingQuotes(
  ids: readonly string[],
  eligibleOnly = false,
): Promise<Map<string, PurchasePricingQuote>> {
  if (!ids.length) return new Map();
  return withTransaction(async (db) => {
    const [quotes] = await db.execute<(RowDataPacket & PurchasePricingQuote)[]>(
      `SELECT ${quoteColumns} ${quoteTables}
       WHERE l.id IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(', ')})
       ${eligibleOnly ? `AND ${eligible}` : ''}`,
      [...ids],
    );
    return new Map(quotes.map((quote) => [quote.purchaseOrderLineId, quote]));
  });
}

type InboundPurchaseLine = Pick<PurchaseSourceLine, 'materialId' | 'unit'> & {
  lineStatus: 'open' | 'closed';
};

/** 确认入库时按采购写入顺序锁住主单、采购行。 */
export function lockEligiblePurchasePricingReference(
  id: string,
): Promise<(InboundPurchaseLine & { supplierId: string }) | null> {
  return withTransaction(async (db) => {
    const [[line]] = await db.execute<(RowDataPacket & { orderId: string })[]>(
      `SELECT CAST(purchase_order_id AS CHAR) AS orderId
       FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED)`,
      [id],
    );
    if (!line) return null;
    const [[order]] = await db.execute<(RowDataPacket & { supplierId: string })[]>(
      `SELECT CAST(supplier_id AS CHAR) AS supplierId FROM procurement_order
       WHERE id = CAST(? AS UNSIGNED) AND status IN ('ordered', 'completed') FOR SHARE`,
      [line.orderId],
    );
    if (!order) return null;
    const [[reference]] = await db.execute<(RowDataPacket & InboundPurchaseLine)[]>(
      `SELECT CAST(material_id AS CHAR) AS materialId, unit_snapshot AS unit, status AS lineStatus
       FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED)
         AND purchase_order_id = CAST(? AS UNSIGNED) AND status IN ('open', 'closed') FOR SHARE`,
      [id, line.orderId],
    );
    return reference ? { ...reference, supplierId: order.supplierId } : null;
  });
}

export function listOpenPurchaseSourceLines(query: {
  materialId?: string;
  supplierId?: string;
  unit?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}): Promise<PurchasePage<PurchaseSourceLine>> {
  const { materialId, keyword, page = 1, pageSize = 10 } = query;
  const parameters: (string | number)[] = [];
  let where = "WHERE o.status = 'ordered' AND l.status = 'open'";
  if (materialId) {
    where += ' AND l.material_id = CAST(? AS UNSIGNED)';
    parameters.push(materialId);
  }
  if (query.supplierId) {
    where += ' AND o.supplier_id = CAST(? AS UNSIGNED)';
    parameters.push(query.supplierId);
  }
  if (query.unit) {
    where += ' AND l.unit_snapshot = ?';
    parameters.push(query.unit);
  }
  if (keyword) {
    const term = `%${keyword.replace(/[!%_]/g, '!$&')}%`;
    where +=
      " AND (o.purchase_no LIKE ? ESCAPE '!' OR s.supplier_name LIKE ? ESCAPE '!' OR l.material_code_snapshot LIKE ? ESCAPE '!' OR CAST(l.id AS CHAR) = ?)";
    parameters.push(term, term, term, keyword);
  }
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${quoteTables} ${where}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.execute<(RowDataPacket & PurchaseSourceLine)[]>(
      `SELECT ${sourceColumns} ${quoteTables} ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}
