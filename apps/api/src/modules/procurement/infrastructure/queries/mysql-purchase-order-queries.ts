import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { purchaseMaterialNames } from '../../../product/public.js';
import type {
  PurchaseListQuery,
  PurchasePage,
  PurchasePageQuery,
  PurchaseSupplierOption,
} from '../../application/ports/purchase-order.repository.js';
import {
  mayCancelPurchase,
  purchaseBilling,
  purchaseOrderNotFound,
  type PurchaseOrderDetails,
  type PurchaseOrderSummary,
} from '../../domain/purchase-order.js';
import {
  mapPurchaseLine,
  mapPurchaseOrder,
  purchaseLineColumns,
  purchaseOrderColumns,
  purchaseOrderFrom,
  type PurchaseLineRow,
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

export function getPurchaseOrder(id: string): Promise<PurchaseOrderDetails> {
  return withTransaction(async (db) => {
    const [[row]] = await db.execute<(RowDataPacket & PurchaseOrderSummary)[]>(
      `SELECT ${purchaseOrderColumns} ${purchaseOrderFrom} WHERE o.id = CAST(? AS UNSIGNED)`,
      [id],
    );
    const order = mapPurchaseOrder(row ?? purchaseOrderNotFound());
    const [lines] = await db.execute<(RowDataPacket & PurchaseLineRow)[]>(
      `SELECT ${purchaseLineColumns} FROM procurement_order_line l
       WHERE l.purchase_order_id = CAST(? AS UNSIGNED) ORDER BY l.line_no, l.id`,
      [id],
    );
    const received = await listReceivedQuantities(db, id);
    const canCancel = mayCancelPurchase(order.status) && !(await hasPurchaseReceiptHistory(db, id));
    const names = await purchaseMaterialNames(lines.map((line) => line.materialVariantId));
    return {
      ...order,
      canCancel,
      lines: lines.map((row) => {
        const line = mapPurchaseLine(row);
        return {
          ...line,
          materialName: names.get(line.materialVariantId) ?? null,
          ...purchaseBilling(line, received.get(line.id) ?? '0'),
        };
      }),
    };
  });
}
