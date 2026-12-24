import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { businessNumberPrefix } from '../../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../../common/persistence/mysql-search.js';
import { readPurchaseInboundQuantities } from '../../../inventory/public.js';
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
  listPurchaseLineReceiptFacts,
} from '../mysql-purchase-receipt-facts.js';

import { readOriginalDemandSources } from './mysql-purchase-demands.js';
const contains = (keyword: string): string => `%${keyword.replace(/[!%_]/g, '!$&')}%`;

function selectPage<T extends object>(
  { page, pageSize }: PurchasePageQuery,
  columns: string,
  source: string,
  order: string,
  parameters: string[],
  countSource = source,
): Promise<PurchasePage<T>> {
  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total ${countSource}`,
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
  const parameters: string[] = [];
  let where = ' WHERE 1 = 1';
  where += numberFilter(
    'o.purchase_no',
    businessNumberPrefix.purchase_order,
    query.purchaseNo,
    parameters,
  );
  where += searchText(['s.supplier_name'], query.supplierName, parameters);
  where += numberFilter(
    'o.task_no_snapshot',
    businessNumberPrefix.production_batch,
    query.taskNo,
    parameters,
  );
  if (query.status) {
    where += ' AND o.status = ?';
    parameters.push(query.status);
  }
  if (query.supplierId) {
    where += ' AND o.supplier_id = CAST(? AS UNSIGNED)';
    parameters.push(query.supplierId);
  }
  if (query.source) {
    where += query.source === 'demand' ? ' AND o.task_id IS NOT NULL' : ' AND o.task_id IS NULL';
  }
  if (query.taskId) {
    where += ' AND o.task_id = CAST(? AS UNSIGNED)';
    parameters.push(query.taskId);
  }
  if (query.demandId) {
    where += ` AND EXISTS (SELECT 1 FROM procurement_order_demand d
      WHERE d.purchase_order_id = o.id AND d.demand_id = CAST(? AS UNSIGNED))`;
    parameters.push(query.demandId);
  }
  const result = await selectPage<PurchaseOrderSummary>(
    query,
    purchaseOrderColumns,
    purchaseOrderFrom + where,
    'o.created_at DESC, o.id DESC',
    parameters,
    query.supplierName ? undefined : 'FROM procurement_order o' + where,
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

export function getPurchaseOrder(
  id: string,
  includeReceiptHistory = false,
  includeDemandSources = false,
): Promise<PurchaseOrderDetails> {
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
    const inbound = await readPurchaseInboundQuantities(
      db,
      lines.map((line) => line.id),
    );
    const receipts = await listPurchaseLineReceiptFacts(db, id);
    const canCancel =
      mayCancelPurchase(order.status) &&
      !inbound.size &&
      !(await hasPurchaseReceiptHistory(db, id));
    const sources =
      includeDemandSources && order.taskId ? await readOriginalDemandSources(db, id) : undefined;
    const names = await purchaseMaterialNames(lines.map((line) => line.materialId));
    return {
      ...order,
      canCancel,
      lines: lines.map((row) => {
        const line = mapPurchaseLine(row);
        const facts = receipts.get(line.id);
        return {
          ...line,
          demandSources: sources?.get(line.materialId),
          materialName: names.get(line.materialId) ?? null,
          ...purchaseBilling(line, facts?.quantity ?? '0', inbound.get(line.id) ?? '0'),
          ...(includeReceiptHistory && (line.status === 'open' || line.status === 'closed')
            ? {
                receiptCount: facts?.receiptCount ?? 0,
                singleReceiptNo: facts?.singleReceiptNo ?? undefined,
              }
            : {}),
        };
      }),
    };
  });
}
