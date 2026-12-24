import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { businessNumberPrefix } from '../../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../../common/persistence/mysql-search.js';
import type {
  PurchasePricingQuote,
  PurchaseSourceQuery,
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
const orderTables =
  'FROM procurement_order_line l JOIN procurement_order o ON o.id = l.purchase_order_id';
const supplierJoin = ' JOIN procurement_supplier s ON s.id = o.supplier_id';
const quoteTables = orderTables + supplierJoin;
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

type PurchaseSourceOption = PurchaseSourceLine & { materialName: string | null };

export function listOpenPurchaseSourceLines(
  query: PurchaseSourceQuery,
): Promise<PurchasePage<PurchaseSourceOption>> {
  const { purchaseOrderLineId, page = 1, pageSize = 10 } = query;
  const parameters: (string | number)[] = [];
  let where = "WHERE o.status = 'ordered' AND l.status = 'open'";
  if (purchaseOrderLineId) {
    where += ' AND l.id = CAST(? AS UNSIGNED)';
    parameters.push(purchaseOrderLineId);
  }
  where += numberFilter(
    'o.purchase_no',
    businessNumberPrefix.purchase_order,
    query.purchaseNo,
    parameters,
  );
  where += searchText(['s.supplier_name'], query.supplierName, parameters);
  where += searchText(
    ['l.material_code_snapshot', 'm.material_name'],
    query.itemKeyword,
    parameters,
  );

  const materialJoin = ' LEFT JOIN materials m ON m.id = l.material_id';
  const countTables =
    orderTables +
    (query.supplierName ? supplierJoin : '') +
    (query.itemKeyword ? materialJoin : '');
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${countTables} ${where}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.execute<(RowDataPacket & PurchaseSourceOption)[]>(
      `SELECT ${sourceColumns}, m.material_name AS materialName
       ${quoteTables}${materialJoin} ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}
