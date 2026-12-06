import type { InventorySourceType } from '@mes/contracts/inventory';
import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { outstandingMaterialTotalsQuery } from '../../../production/public.js';
import type {
  InventoryBalance,
  InventoryBatch,
  InventoryDirection,
  InventoryItemOption,
  InventoryKind,
  InventoryLine,
  InventoryOrder,
  InventoryOrderDetail,
  InventoryPage,
  InventoryTransaction,
  StockSearch,
} from '../../application/stock-queries.js';
import { readPurchaseInboundSources } from './purchase-inbound-sources.js';

function like(value: string) {
  return '%' + value.replace(/[!%_]/g, '!$&') + '%';
}

function searchText(columns: string[], term: string | undefined, values: (string | number)[]) {
  if (!term) return '';
  values.push(...columns.map(() => like(term)));
  return ' AND (' + columns.map((column) => column + " LIKE ? ESCAPE '!'").join(' OR ') + ')';
}

async function pageOf<T>(
  db: PoolConnection,
  sql: string,
  values: (string | number)[],
  order: string,
  query: StockSearch,
): Promise<InventoryPage<T>> {
  const { page = 1, pageSize = 10 } = query;
  const [[count]] = await db.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM (${sql}) matching_rows`,
    values,
  );
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.query<(RowDataPacket & T)[]>(
    `${sql} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { items, page, pageSize, total };
}

const isAvailable = "q.stock_status = 'available' AND q.batch_status = 'available'";

export async function readAvailableMaterialVariantQuantities(
  materialVariantIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(materialVariantIds)];
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  return withActiveConnection(getPool(), async (connection) => {
    const [rows] = await connection.execute<
      (RowDataPacket & Pick<InventoryBalance, 'materialVariantId' | 'availableQuantity'>)[]
    >(
      `SELECT CAST(q.material_variant_id AS CHAR) AS materialVariantId,
         CAST(q.current_quantity AS CHAR) AS availableQuantity
       FROM inventory_material_variant_balance AS q
       WHERE q.material_variant_id IN (${placeholders}) AND ${isAvailable}`,
      ids,
    );
    return new Map(
      rows.map(({ materialVariantId, availableQuantity }) => [materialVariantId, availableQuantity]),
    );
  });
}

const enabledMaterialVariant =
  "m.status = 1 AND v.status = 1 AND c.status = 1 AND c.item_kind = 'material'";

export function listBalances(query: StockSearch): Promise<InventoryPage<InventoryBalance>> {
  const outstanding = outstandingMaterialTotalsQuery(query.materialVariantId);
  const values = [...outstanding.values];
  let where = ' WHERE 1 = 1';
  if (query.materialVariantId) {
    where += ' AND v.id = CAST(? AS UNSIGNED)';
    values.push(query.materialVariantId);
  }
  where += searchText(
    ['v.variant_code', 'm.material_code', 'm.material_name'],
    query.keyword,
    values,
  );
  const available = `COALESCE(SUM(CASE WHEN ${isAvailable} THEN q.current_quantity ELSE 0 END), 0)`;
  const issuable = `CASE WHEN ${enabledMaterialVariant} THEN ${available} ELSE 0 END`;
  const demand = 'COALESCE(d.outstanding_quantity, 0)';
  const sql = `SELECT CAST(v.id AS CHAR) AS materialVariantId, v.variant_code AS code,
    m.material_name AS name, m.unit,
    CAST(${available} AS CHAR) AS availableQuantity,
    CAST(COALESCE(SUM(CASE WHEN ${isAvailable} THEN 0 ELSE q.current_quantity END), 0) AS CHAR) AS otherQuantity,
    CASE WHEN ${enabledMaterialVariant} THEN 1 ELSE 0 END AS issuable,
    CAST(${issuable} AS CHAR) AS issuableQuantity,
    CAST(${demand} AS CHAR) AS outstandingQuantity,
    CAST(GREATEST(${demand} - ${issuable}, 0) AS CHAR) AS shortageQuantity
    FROM material_variants v JOIN materials m ON m.id = v.material_id
    LEFT JOIN item_categories c ON c.id = m.category_id
    LEFT JOIN inventory_material_variant_balance q ON q.material_variant_id = v.id
    LEFT JOIN (${outstanding.sql}) d ON d.material_variant_id = v.id
    ${where} GROUP BY v.id, v.variant_code, m.material_name, m.unit, m.status, v.status,
      c.status, c.item_kind, d.outstanding_quantity
    ${query.materialVariantId ? '' : `HAVING SUM(q.current_quantity) > 0 OR ${demand} > 0`}`;
  return withTransaction(async (db) => {
    const result = await pageOf<Omit<InventoryBalance, 'issuable'> & { issuable: number | string }>(
      db,
      sql,
      values,
      'v.variant_code, v.id',
      query,
    );
    return {
      ...result,
      items: result.items.map((row) => ({ ...row, issuable: Number(row.issuable) === 1 })),
    };
  });
}

export function listBatches(query: StockSearch & { kind: InventoryKind }) {
  const values: string[] = [];
  let where =
    query.kind === 'material'
      ? ' WHERE b.material_variant_id IS NOT NULL'
      : ' WHERE b.product_id IS NOT NULL';
  for (const [column, value] of [
    ['b.material_variant_id', query.materialVariantId],
    ['b.product_id', query.productId],
    ['b.id', query.batchId],
    ['b.batch_status', query.batchStatus],
  ]) {
    if (value) {
      where += ` AND ${column} = ?`;
      values.push(value);
    }
  }
  where += searchText(
    ['b.batch_code', 'b.item_code_snapshot', 'm.material_name', 'p.product_name'],
    query.keyword,
    values,
  );
  const usable = "b.batch_status = 'available' AND q.stock_status = 'available'";
  const availableQuantity = `COALESCE(SUM(CASE WHEN ${usable} THEN q.current_quantity ELSE 0 END),0)`;
  const sql = `SELECT CAST(b.id AS CHAR) AS id, b.batch_code AS batchCode, '${query.kind}' AS kind,
    CAST(b.material_variant_id AS CHAR) AS materialVariantId, CAST(b.product_id AS CHAR) AS productId,
    b.item_code_snapshot AS code, COALESCE(m.material_name,p.product_name,b.item_code_snapshot) AS name,
    b.unit_snapshot AS unit, b.batch_status AS batchStatus,
    CAST(${availableQuantity} AS CHAR) AS availableQuantity,
    CAST(COALESCE(SUM(CASE WHEN ${usable} THEN 0 ELSE q.current_quantity END),0) AS CHAR) AS otherQuantity
    FROM item_batch b LEFT JOIN inventory_batch_balance q ON q.batch_id = b.id
    LEFT JOIN material_variants v ON v.id = b.material_variant_id LEFT JOIN materials m ON m.id = v.material_id
    LEFT JOIN products p ON p.id = b.product_id ${where} GROUP BY b.id,m.material_name,p.product_name
    ${query.positiveAvailableOnly ? `HAVING ${availableQuantity} > 0` : ''}`;
  return withTransaction((db) => pageOf<InventoryBatch>(db, sql, values, 'b.id DESC', query));
}

export function listItemOptions(query: StockSearch & { kind: InventoryKind }) {
  const values: string[] = [];
  const sql =
    query.kind === 'material'
      ? `SELECT CAST(v.id AS CHAR) AS id, v.variant_code AS code, m.material_name AS name, m.unit
       FROM material_variants v JOIN materials m ON m.id = v.material_id JOIN item_categories c ON c.id = m.category_id
       WHERE ${enabledMaterialVariant}` +
        searchText(['v.variant_code', 'm.material_code', 'm.material_name'], query.keyword, values)
      : `SELECT CAST(p.id AS CHAR) AS id, p.item_code AS code, p.product_name AS name, p.unit FROM products p
       JOIN item_categories c ON c.id = p.category_id WHERE p.status = 1 AND c.status = 1 AND c.item_kind = 'finished_product'` +
        searchText(['p.item_code', 'p.product_name'], query.keyword, values);
  return withTransaction((db) => pageOf<InventoryItemOption>(db, sql, values, 'code, id', query));
}

function orderSelect(direction: InventoryDirection) {
  return `SELECT CAST(h.id AS CHAR) AS id, h.${direction}_no AS orderNo, h.item_kind AS kind,
    '${direction}' AS direction, h.source_type AS sourceType, h.status,h.version,h.reason,h.remark,
    h.created_at AS createdAt, CAST(h.created_by AS CHAR) AS createdBy, h.confirmed_at AS confirmedAt,
    CAST(h.confirmed_by AS CHAR) AS confirmedBy, h.cancelled_at AS cancelledAt, CAST(h.cancelled_by AS CHAR) AS cancelledBy,
    h.cancel_reason AS cancelReason, (SELECT COUNT(*) FROM ${direction}_detail n
      WHERE n.${direction}_id = h.id AND n.is_removed = 0) AS lineCount
    FROM ${direction}_order h`;
}

function orderDates(row: InventoryOrder): InventoryOrder {
  return {
    ...row,
    lineCount: Number(row.lineCount),
    createdAt: beijingWallDateTimeToISOString(row.createdAt),
    confirmedAt: row.confirmedAt && beijingWallDateTimeToISOString(row.confirmedAt),
    cancelledAt: row.cancelledAt && beijingWallDateTimeToISOString(row.cancelledAt),
  };
}

export function listOrders(
  direction: InventoryDirection,
  query: StockSearch & { kind: InventoryKind },
  sourceTypes: readonly InventorySourceType[],
) {
  const values: string[] = [query.kind, ...sourceTypes];
  let where = ` WHERE h.item_kind = ? AND ${stockSourceFilter(sourceTypes)}`;
  if (query.status) {
    where += ' AND h.status = ?';
    values.push(query.status);
  }
  if (query.procurementReceiptLineId) {
    if (direction === 'inbound') {
      where += ` AND EXISTS (SELECT 1 FROM inbound_detail d
        WHERE d.procurement_receipt_line_id = CAST(? AS UNSIGNED)
          AND d.inbound_id = h.id AND d.is_removed = 0)`;
      values.push(query.procurementReceiptLineId);
    } else {
      where += ' AND 1 = 0';
    }
  }
  if (query.keyword) {
    where += ` AND (h.${direction}_no LIKE ? ESCAPE '!' OR EXISTS(SELECT 1 FROM ${direction}_detail d
      LEFT JOIN item_batch b ON b.id = d.batch_id WHERE d.${direction}_id = h.id AND d.is_removed = 0 AND
      (d.item_code_snapshot LIKE ? ESCAPE '!' OR d.item_name_snapshot LIKE ? ESCAPE '!' OR b.batch_code LIKE ? ESCAPE '!')))`;
    const term = like(query.keyword);
    values.push(term, term, term, term);
  }
  return withTransaction(async (db) => {
    const page = await pageOf<InventoryOrder>(
      db,
      orderSelect(direction) + where,
      values,
      'h.id DESC',
      query,
    );
    return { ...page, items: page.items.map(orderDates) };
  });
}

function stockSourceFilter(sourceTypes: readonly InventorySourceType[]): string {
  return sourceTypes.length
    ? `h.source_type IN (${sourceTypes.map(() => '?').join(', ')})`
    : '1 = 0';
}

export function readOrder(
  direction: InventoryDirection,
  id: string,
  sourceTypes: readonly InventorySourceType[],
): Promise<InventoryOrderDetail> {
  return withTransaction(async (db) => {
    const [[header]] = await db.query<(RowDataPacket & InventoryOrder)[]>(
      orderSelect(direction) +
        ` WHERE h.id = CAST(? AS UNSIGNED) AND ${stockSourceFilter(sourceTypes)}`,
      [id, ...sourceTypes],
    );
    if (!header)
      throw new BusinessRuleError('not-found', 'INVENTORY_ORDER_NOT_FOUND', '出入库单不存在');
    const inbound = direction === 'inbound';
    const hasPurchaseSource = header.sourceType === 'purchase';
    const sourceColumn = (column: string) => {
      if (!hasPurchaseSource) return 'NULL';
      if (!inbound) return `CAST(original.${column} AS CHAR)`;
      return `CAST(COALESCE(d.${column}, original.${column}) AS CHAR)`;
    };
    const sourceJoin = hasPurchaseSource
      ? `LEFT JOIN inventory_transaction original_transaction ON original_transaction.id = d.corrects_transaction_id
         LEFT JOIN inbound_detail original ON original_transaction.detail_type = 'inbound_detail'
           AND original.id = original_transaction.detail_id`
      : '';
    const [lines] = await db.query<(RowDataPacket & Omit<InventoryLine, 'source'>)[]>(
      `SELECT CAST(d.id AS CHAR) AS id, d.line_no AS lineNo, CAST(d.material_variant_id AS CHAR) AS materialVariantId,
       CAST(d.product_id AS CHAR) AS productId, d.item_code_snapshot AS code, d.item_name_snapshot AS name, d.unit_snapshot AS unit,
       CAST(d.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode, d.quantity,d.remark,
       ${inbound ? 'd.target_mode' : "'existing'"} AS targetMode, ${inbound ? 'd.new_batch_key' : 'NULL'} AS newBatchKey,
       CAST(t.id AS CHAR) AS transactionId, CAST(d.corrects_transaction_id AS CHAR) AS correctsTransactionId,
       ${sourceColumn('purchase_order_line_id')} AS purchaseOrderLineId,
       ${sourceColumn('procurement_receipt_line_id')} AS procurementReceiptLineId
       FROM ${direction}_detail d LEFT JOIN item_batch b ON b.id = d.batch_id
       LEFT JOIN inventory_transaction t ON t.detail_type = ? AND t.detail_id = d.id
       ${sourceJoin}
       WHERE d.${direction}_id = CAST(? AS UNSIGNED) AND d.is_removed = 0 ORDER BY d.line_no`,
      [direction + '_detail', id],
    );
    const sources = await readPurchaseInboundSources(
      db,
      lines.flatMap(({ procurementReceiptLineId }) =>
        procurementReceiptLineId === null ? [] : [procurementReceiptLineId],
      ),
    );
    return {
      ...orderDates(header),
      lines: lines.map((line) => ({
        ...line,
        source: sources.get(line.procurementReceiptLineId ?? '') ?? null,
      })),
    };
  });
}

export function listTransactions(query: StockSearch & { batchId: string }) {
  const values = [query.batchId];
  let sql = `SELECT CAST(t.id AS CHAR) AS id, CAST(t.batch_id AS CHAR) AS batchId,b.batch_code AS batchCode,
    CAST(COALESCE(hi.id,ho.id) AS CHAR) AS orderId,COALESCE(hi.inbound_no,ho.outbound_no) AS orderNo,
    CAST(t.detail_id AS CHAR) AS lineId,COALESCE(i.line_no,o.line_no) AS lineNo,
    CASE WHEN t.detail_type = 'inbound_detail' THEN 'inbound' ELSE 'outbound' END AS direction,
    COALESCE(hi.source_type,ho.source_type) AS sourceType,
    t.quantity_change AS quantityChange,t.stock_status AS stockStatus,t.posted_at AS postedAt,
    CAST(COALESCE(i.corrects_transaction_id,o.corrects_transaction_id) AS CHAR) AS correctsTransactionId
    FROM inventory_transaction t JOIN item_batch b ON t.batch_id = b.id
    LEFT JOIN inbound_detail i ON t.detail_type = 'inbound_detail' AND i.id = t.detail_id
    LEFT JOIN inbound_order hi ON hi.id = i.inbound_id
    LEFT JOIN outbound_detail o ON t.detail_type = 'outbound_detail' AND o.id = t.detail_id
    LEFT JOIN outbound_order ho ON ho.id = o.outbound_id WHERE t.batch_id = ?`;
  if (query.transactionId) {
    sql += ' AND t.id = ?';
    values.push(query.transactionId);
  }
  if (query.correctsTransactionId) {
    sql += ' AND COALESCE(i.corrects_transaction_id,o.corrects_transaction_id) = ?';
    values.push(query.correctsTransactionId);
  }
  return withTransaction(async (db) => {
    const page = await pageOf<InventoryTransaction>(db, sql, values, 't.id DESC', query);
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        postedAt: beijingWallDateTimeToISOString(row.postedAt),
      })),
    };
  });
}
