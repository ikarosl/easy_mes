import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { purchaseMaterialNames } from '../../../product/public.js';
import type {
  PurchaseListQuery,
  PurchaseOriginQuery,
  PurchasePage,
  PurchasePageQuery,
  PurchaseSupplierOption,
} from '../../application/ports/purchase-order.repository.js';
import {
  mayCancelPurchase,
  purchaseBilling,
  purchaseOrderNotFound,
  type PurchaseLineDetails,
  type PurchaseOrderDetails,
  type PurchaseOrderSummary,
  type PurchaseOriginOption,
} from '../../domain/purchase-order.js';
import {
  mapPurchaseOrder,
  purchaseLineColumns,
  purchaseOrderColumns,
  purchaseOrderFrom,
} from '../mysql-purchase-order-locks.js';
import {
  hasPurchaseReceiptHistory,
  listReceivedQuantities,
} from '../mysql-purchase-receipt-facts.js';

const contains = (keyword: string): string => `%${keyword.replace(/[!%_]/g, '!$&')}%`;

function selectPage<T extends object>(
  { page, pageSize }: PurchasePageQuery,
  columns: string,
  source: string,
  order: string,
  parameters: string[],
): Promise<PurchasePage<T>> {
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${source}`,
      parameters,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
    const [items] = await db.execute<(RowDataPacket & T)[]>(
      `SELECT ${columns} ${source} ORDER BY ${order} LIMIT ? OFFSET ?`,
      [...parameters, pageSize, (page - 1) * pageSize],
    );
    return { items, total, page, pageSize };
  });
}

export async function listPurchaseOrders(
  query: PurchaseListQuery,
): Promise<PurchasePage<PurchaseOrderSummary>> {
  const conditions = [];
  const parameters: string[] = [];
  if (query.keyword) {
    conditions.push("(o.purchase_no LIKE ? ESCAPE '!' OR s.supplier_name LIKE ? ESCAPE '!')");
    parameters.push(contains(query.keyword), contains(query.keyword));
  }
  if (query.status) {
    conditions.push('o.status = ?');
    parameters.push(query.status);
  }
  if (query.supplierId) {
    conditions.push('o.supplier_id = CAST(? AS UNSIGNED)');
    parameters.push(query.supplierId);
  }
  const where = conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
  const result = await selectPage<PurchaseOrderSummary>(
    query,
    purchaseOrderColumns,
    purchaseOrderFrom + where,
    'o.created_at DESC, o.id DESC',
    parameters,
  );
  return { ...result, items: result.items.map(mapPurchaseOrder) };
}

export function listPurchaseSuppliers(
  query: PurchasePageQuery,
): Promise<PurchasePage<PurchaseSupplierOption>> {
  const filter = query.keyword ? " WHERE supplier_name LIKE ? ESCAPE '!'" : '';
  return selectPage(
    query,
    'CAST(s.id AS CHAR) AS id, s.supplier_name AS supplierName',
    'FROM procurement_supplier s' + filter,
    's.supplier_name, s.id',
    query.keyword ? [contains(query.keyword)] : [],
  );
}

type PurchaseDetailLineRow = Omit<
  PurchaseLineDetails,
  'receivedQuantity' | 'billableQuantity' | 'billableAmount' | 'billingStatus'
>;

export function getPurchaseOrder(id: string): Promise<PurchaseOrderDetails> {
  return withTransaction(async (db) => {
    const [[row]] = await db.execute<(RowDataPacket & PurchaseOrderSummary)[]>(
      `SELECT ${purchaseOrderColumns} ${purchaseOrderFrom} WHERE o.id = CAST(? AS UNSIGNED)`,
      [id],
    );
    const order = mapPurchaseOrder(row ?? purchaseOrderNotFound());
    const [lines] = await db.execute<(RowDataPacket & PurchaseDetailLineRow)[]>(
      `SELECT ${purchaseLineColumns}, CAST(origin.purchase_order_id AS CHAR) AS originOrderId,
          original.purchase_no AS originPurchaseNo
       FROM procurement_order_line l
       LEFT JOIN procurement_order_line origin ON origin.id = l.origin_order_line_id
       LEFT JOIN procurement_order original ON original.id = origin.purchase_order_id
       WHERE l.purchase_order_id = CAST(? AS UNSIGNED) ORDER BY l.line_no, l.id`,
      [id],
    );
    const received = await listReceivedQuantities(db, id);
    const canCancel = mayCancelPurchase(order.status) && !(await hasPurchaseReceiptHistory(db, id));
    const names = await purchaseMaterialNames(lines.map((line) => line.materialVariantId));
    return {
      ...order,
      canCancel,
      lines: lines.map((line) => ({
        ...line,
        materialName: names.get(line.materialVariantId) ?? null,
        ...purchaseBilling(line, received.get(line.id) ?? '0'),
      })),
    };
  });
}

export async function listPurchaseOrigins(
  query: PurchaseOriginQuery,
): Promise<PurchasePage<PurchaseOriginOption>> {
  const conditions = ["l.status = 'closed'"];
  const parameters: string[] = [];
  if (query.materialVariantId) {
    conditions.push('l.material_variant_id = CAST(? AS UNSIGNED)');
    parameters.push(query.materialVariantId);
  }
  if (query.keyword) {
    conditions.push(`(o.purchase_no LIKE ? ESCAPE '!' OR s.supplier_name LIKE ? ESCAPE '!'
      OR l.variant_code_snapshot LIKE ? ESCAPE '!')`);
    const keyword = contains(query.keyword);
    parameters.push(keyword, keyword, keyword);
  }
  const result = await selectPage<PurchaseOriginOption>(
    query,
    `CAST(l.id AS CHAR) AS id, l.line_no AS lineNo, CAST(o.id AS CHAR) AS orderId,
    o.purchase_no AS purchaseNo, s.supplier_name AS supplierName,
    CAST(l.material_variant_id AS CHAR) AS materialVariantId, l.material_code_snapshot AS materialCode,
    NULL AS materialName, l.variant_code_snapshot AS variantCode, l.unit_snapshot AS unit,
    l.planned_quantity AS plannedQuantity`,
    `${purchaseOrderFrom} JOIN procurement_order_line l ON l.purchase_order_id = o.id
     WHERE ${conditions.join(' AND ')}`,
    'o.created_at DESC, o.id DESC, l.line_no, l.id',
    parameters,
  );
  const names = await purchaseMaterialNames(result.items.map((line) => line.materialVariantId));
  return {
    ...result,
    items: result.items.map((line) => ({
      ...line,
      materialName: names.get(line.materialVariantId) ?? null,
    })),
  };
}
