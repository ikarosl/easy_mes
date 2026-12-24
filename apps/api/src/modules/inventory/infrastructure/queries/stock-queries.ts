import {
  inventoryExpiryWarningDays,
  isProductionStockSource,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { businessNumberPrefix } from '../../../../common/numbering/mysql-business-number.js';
import { outstandingMaterialTotalsQuery } from '../../../production/public.js';
import { receiptLineIdsByNumberQuery } from '../../../procurement/receipts/public.js';
import { readPurchasePricingQuote, readPurchaseSourceLines } from '../../../procurement/public.js';
import {
  materialReservationsQuery,
  materialReservedByBatchQuery,
} from '../../allocation/infrastructure/mysql-material-allocation-facts.js';
import type {
  BatchPurchaseSource,
  InventoryBalance,
  InventoryBatch,
  InventoryDirection,
  InventoryItemOption,
  InventoryKind,
  InventoryLine,
  InventoryLineCorrection,
  InventoryOrder,
  InventoryOrderDetail,
  InventoryOrderSearch,
  InventoryPage,
  InventoryTransaction,
  ProductionStockLineSource,
  StockSearch,
} from '../../application/stock-queries.js';
import { readPurchaseInboundSources } from './purchase-inbound-sources.js';
import { readPostedBatchPurchases } from './posted-batch-purchases.js';
import { readReturnSources } from '../../production-stock/infrastructure/queries/production-stock-queries.js';
import { readOutputSources } from '../../output-inbound/infrastructure/queries/output-candidates.js';
import { readShipmentOutbounds } from '../../shipment-outbound/infrastructure/queries/shipment-outbounds.js';
import { readShipmentAvailability } from '../../shipment-outbound/infrastructure/shipment-availability.js';
import { numberFilter, searchText } from '../../../../common/persistence/mysql-search.js';
import { pageOf, readStockPage } from './stock-page.js';

const isAvailable = "q.stock_status = 'available' AND q.batch_status = 'available'";

export async function readAvailableMaterialQuantities(
  materialIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(materialIds)];
  if (ids.length === 0) return new Map();
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  return withActiveConnection(getPool(), async (connection) => {
    const [rows] = await connection.execute<
      (RowDataPacket & Pick<InventoryBalance, 'materialId' | 'availableQuantity'>)[]
    >(
      `SELECT CAST(q.material_id AS CHAR) AS materialId,
         CAST(q.current_quantity AS CHAR) AS availableQuantity
       FROM inventory_material_balance AS q
       WHERE q.material_id IN (${placeholders}) AND ${isAvailable}`,
      ids,
    );
    return new Map(
      rows.map(({ materialId, availableQuantity }) => [materialId, availableQuantity]),
    );
  });
}

const enabledMaterial = "m.status = 1 AND c.status = 1 AND c.item_kind = 'material'";

export function listBalances(query: StockSearch): Promise<InventoryPage<InventoryBalance>> {
  const outstanding = outstandingMaterialTotalsQuery(query.materialId);
  const filters: string[] = [];
  let where = ' WHERE 1 = 1';
  if (query.materialId) {
    where += ' AND m.id = CAST(? AS UNSIGNED)';
    filters.push(query.materialId);
  }
  where += searchText(['m.material_code', 'm.material_name'], query.keyword, filters);
  const demandJoin = `LEFT JOIN (${outstanding.sql}) d ON d.material_id = m.id`;
  // 各状态余额非负。普通列表保留有任一账面余额或仍有需求的物料，按 ID 定位时也能查零余额。
  if (!query.materialId) {
    where += ` AND (EXISTS (SELECT 1 FROM inventory_material_balance b
        WHERE b.material_id = m.id AND b.current_quantity > 0) OR d.outstanding_quantity > 0)`;
  }
  const countSql = `SELECT COUNT(*) AS total FROM materials m
    ${query.materialId ? '' : demandJoin} ${where}`;
  const available = 'COALESCE(q.current_quantity, 0)';
  const issuable = `CASE WHEN ${enabledMaterial} THEN ${available} ELSE 0 END`;
  const allocatable = `CASE WHEN ${enabledMaterial}
    THEN GREATEST(${available} - COALESCE(reserved.available_batch_quantity, 0), 0) ELSE 0 END`;
  const sql = `WITH stock_page AS (
      SELECT m.id,m.material_code,m.material_name,m.unit,m.status,m.category_id,
        COALESCE(d.outstanding_quantity, 0) AS outstanding_quantity
      FROM materials m ${demandJoin} ${where}
      ORDER BY m.material_code, m.id LIMIT ? OFFSET ?
    ), reserved AS (
      SELECT b.material_id, SUM(a.allocated_quantity) AS quantity,
        SUM(CASE WHEN b.batch_status = 'available' THEN a.allocated_quantity ELSE 0 END) AS available_batch_quantity
      FROM stock_page p JOIN item_batch b ON b.material_id = p.id
      JOIN (${materialReservationsQuery()}) a ON a.batch_id = b.id
      GROUP BY b.material_id
    )
    SELECT CAST(m.id AS CHAR) AS materialId, m.material_code AS code,
    m.material_name AS name, m.unit,
    CAST(${available} AS CHAR) AS availableQuantity,
    CASE WHEN ${enabledMaterial} THEN 1 ELSE 0 END AS issuable,
    CAST(${issuable} AS CHAR) AS issuableQuantity,
    CAST(COALESCE(reserved.quantity, 0) AS CHAR) AS reservedQuantity,
    CAST(${allocatable} AS CHAR) AS availableToAllocateQuantity,
    CAST(m.outstanding_quantity AS CHAR) AS outstandingQuantity,
    CAST(GREATEST(m.outstanding_quantity - ${issuable}, 0) AS CHAR) AS shortageQuantity
    FROM stock_page m
    LEFT JOIN item_categories c ON c.id = m.category_id
    LEFT JOIN inventory_material_balance q ON q.material_id = m.id AND ${isAvailable}
    LEFT JOIN reserved ON reserved.material_id = m.id
    ORDER BY m.material_code, m.id`;
  return withTransaction(async (db) => {
    const result = await readStockPage<
      Omit<InventoryBalance, 'issuable'> & { issuable: number | string }
    >(
      db,
      { countSql, countValues: filters, sql, values: [...outstanding.values, ...filters] },
      query,
    );
    return {
      ...result,
      items: result.items.map((row) => ({ ...row, issuable: Number(row.issuable) === 1 })),
    };
  });
}

export async function listBatches(query: StockSearch & { kind: InventoryKind }) {
  const values: string[] = [];
  let where =
    query.kind === 'material'
      ? ' WHERE b.material_id IS NOT NULL'
      : ' WHERE b.product_id IS NOT NULL';
  for (const [column, value] of [
    ['b.material_id', query.materialId],
    ['b.product_id', query.productId],
    ['b.id', query.batchId],
    ['b.batch_status', query.batchStatus],
  ]) {
    if (value) {
      where += ` AND ${column} = ?`;
      values.push(value);
    }
  }
  const purchaseOrigins = `FROM inbound_detail d JOIN inbound_order io ON io.id=d.inbound_id
    WHERE d.batch_id=b.id AND io.status='completed' AND d.is_removed=0 AND io.source_type='purchase'`;
  if (query.forOtherInbound) where += ` AND NOT EXISTS (SELECT 1 ${purchaseOrigins})`;
  if (query.purchaseOrderLineId) {
    const source = await readPurchasePricingQuote(query.purchaseOrderLineId, true);
    if (!source)
      return { items: [], total: 0, page: query.page ?? 1, pageSize: query.pageSize ?? 10 };
    where += ` AND b.material_id=CAST(? AS UNSIGNED) AND b.unit_snapshot=? AND b.supplier_id=CAST(? AS UNSIGNED)
      AND EXISTS (SELECT 1 ${purchaseOrigins} AND d.purchase_order_line_id=CAST(? AS UNSIGNED))`;
    values.push(source.materialId, source.unit, source.supplierId, query.purchaseOrderLineId);
  }
  const material = query.kind === 'material';
  if (!material && query.supplierName)
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '只有物料库存支持按供应商查询。',
    );
  const name = material ? 'm.material_name' : 'p.product_name';
  where += numberFilter(
    'b.batch_code',
    businessNumberPrefix.inventory_batch,
    query.scopedBatchCode,
    values,
  );
  where += numberFilter(
    'b.batch_code',
    businessNumberPrefix.inventory_batch,
    query.batchCode,
    values,
  );
  where += searchText(['b.item_code_snapshot', name], query.itemKeyword, values);
  where += searchText(['s.supplier_name'], query.supplierName, values);

  const itemJoin = material
    ? ' LEFT JOIN materials m ON m.id = b.material_id'
    : ' LEFT JOIN products p ON p.id = b.product_id';
  const supplierJoin = material ? ' LEFT JOIN procurement_supplier s ON s.id = b.supplier_id' : '';
  const allocationJoins = material
    ? ` LEFT JOIN item_categories c ON c.id = m.category_id
        LEFT JOIN (${materialReservedByBatchQuery()}) a ON a.batch_id = b.id`
    : '';
  const balanceJoin = ' LEFT JOIN inventory_batch_balance q ON q.batch_id = b.id';
  const availableQuantity = `COALESCE(SUM(CASE WHEN b.batch_status = 'available' AND q.stock_status = 'available'
    THEN q.current_quantity ELSE 0 END),0)`;
  const allocatable = material
    ? `CASE WHEN ${enabledMaterial}
        THEN GREATEST(${availableQuantity} - COALESCE(a.reserved_quantity, 0), 0) ELSE 0 END`
    : '0';
  const allocationGroup = material ? ', m.status, c.status, c.item_kind, a.reserved_quantity' : '';
  const quantityFilter = query.positiveAvailableToAllocateOnly
    ? 'availableToAllocateQuantity'
    : query.positiveAvailableOnly
      ? 'availableQuantity'
      : '';
  const having = quantityFilter ? ` HAVING ${quantityFilter} > 0` : '';

  // 只有按数量筛选才需要为总数汇总余额；临期排序和展示字段只参与数据页查询。
  const countFrom =
    ' FROM item_batch b' +
    (query.itemKeyword || query.positiveAvailableToAllocateOnly ? itemJoin : '') +
    (query.supplierName ? supplierJoin : '') +
    (query.positiveAvailableToAllocateOnly ? allocationJoins : '');
  const countSql = quantityFilter
    ? `SELECT COUNT(*) AS total FROM (SELECT ${query.positiveAvailableToAllocateOnly ? allocatable : availableQuantity} AS ${quantityFilter}
         ${countFrom}${balanceJoin}${where}
         GROUP BY b.id${query.positiveAvailableToAllocateOnly ? allocationGroup : ''}${having}) matching_batches`
    : `SELECT COUNT(*) AS total ${countFrom}${where}`;
  const sql = `SELECT CAST(b.id AS CHAR) AS id, b.batch_code AS batchCode, '${query.kind}' AS kind,
    b.version, CAST(b.supplier_id AS CHAR) AS supplierId, ${material ? 's.supplier_name' : 'NULL'} AS supplierName,
    CAST(b.material_id AS CHAR) AS materialId, CAST(b.product_id AS CHAR) AS productId,
    b.item_code_snapshot AS code, COALESCE(${name},b.item_code_snapshot) AS name,
    b.unit_snapshot AS unit, b.batch_status AS batchStatus,
    b.storage_location AS storageLocation, b.expires_on AS expiresOn, b.batch_parameter AS batchParameter,
    b.batch_remark AS batchRemark,
    CASE WHEN SUM(q.current_quantity) > 0 THEN DATEDIFF(b.expires_on, CURRENT_DATE) END AS expiryDays,
    CAST(${availableQuantity} AS CHAR) AS availableQuantity,
    CAST(${allocatable} AS CHAR) AS availableToAllocateQuantity
    FROM item_batch b${balanceJoin}${itemJoin}${supplierJoin}${allocationJoins}${where}
    GROUP BY b.id, ${name}${material ? ', s.supplier_name' : ''}${allocationGroup}${having}`;
  return withTransaction(async (db) => {
    const order = `CASE WHEN expiryDays BETWEEN 0 AND ${inventoryExpiryWarningDays} THEN 0
                        WHEN expiryDays < 0 THEN 1 ELSE 2 END,
                   CASE WHEN expiryDays BETWEEN 0 AND ${inventoryExpiryWarningDays} THEN expiresOn END, CAST(id AS UNSIGNED) DESC`;
    const page = await pageOf<InventoryBatch>(
      db,
      `SELECT * FROM (${sql}) batches`,
      values,
      order,
      query,
      countSql,
    );
    for (const batch of page.items) {
      if (batch.expiryDays !== null) batch.expiryDays = Number(batch.expiryDays);
    }
    if (query.purchaseOrderLineId) {
      const sources = await readBatchPurchaseSources(
        db,
        page.items.map((batch) => batch.id),
      );
      for (const batch of page.items) batch.batchPurchaseSource = sources.get(batch.id) ?? null;
    }
    if (query.kind === 'material' && query.batchId && page.items[0]) {
      const owners = await readPostedBatchPurchases(db, [query.batchId], false);
      page.items[0].hasPurchaseSource = owners.has(query.batchId);
    }
    return page;
  });
}

async function readBatchPurchaseSources(db: PoolConnection, batchIds: string[]) {
  const owners = await readPostedBatchPurchases(db, [...new Set(batchIds)], false);
  const purchaseIds = new Set<string>();
  for (const ids of owners.values()) for (const id of ids) purchaseIds.add(id);
  const purchases = await readPurchaseSourceLines([...purchaseIds]);
  const sources = new Map<string, BatchPurchaseSource>();
  for (const [batchId, ids] of owners) {
    for (const id of ids) {
      const purchase = purchases.get(id);
      if (purchase)
        sources.set(batchId, { purchaseNo: purchase.purchaseNo, purchaseOrderLineId: id });
    }
  }
  return sources;
}

export function listItemOptions(query: StockSearch & { kind: InventoryKind }) {
  const values: string[] = [];
  const sql =
    query.kind === 'material'
      ? `SELECT CAST(m.id AS CHAR) AS id, m.material_code AS code, m.material_name AS name, m.unit
       FROM materials m JOIN item_categories c ON c.id = m.category_id
       WHERE ${enabledMaterial}` +
        searchText(['m.material_code', 'm.material_name'], query.keyword, values)
      : `SELECT CAST(p.id AS CHAR) AS id, p.item_code AS code, p.product_name AS name, p.unit FROM products p
       JOIN item_categories c ON c.id = p.category_id WHERE p.status = 1 AND c.status = 1 AND c.item_kind = 'finished_product'` +
        searchText(['p.item_code', 'p.product_name'], query.keyword, values);
  return withTransaction((db) => pageOf<InventoryItemOption>(db, sql, values, 'code, id', query));
}

function orderSelect(direction: InventoryDirection, matchReceiptLine = false) {
  return `SELECT CAST(h.id AS CHAR) AS id, h.${direction}_no AS orderNo, h.item_kind AS kind,
    '${direction}' AS direction, h.source_type AS sourceType, h.status,h.version,h.reason,h.remark,
    h.created_at AS createdAt, CAST(h.created_by AS CHAR) AS createdBy, h.confirmed_at AS confirmedAt,
    CAST(h.confirmed_by AS CHAR) AS confirmedBy, h.cancelled_at AS cancelledAt, CAST(h.cancelled_by AS CHAR) AS cancelledBy,
    h.cancel_reason AS cancelReason,
    ${matchReceiptLine ? 'CAST(matched.quantity AS CHAR) AS matchedReceiptQuantity,' : ''}
    (SELECT COUNT(*) FROM ${direction}_detail n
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

function matchingOrderLines(
  direction: InventoryDirection,
  query: InventoryOrderSearch,
  values: string[],
) {
  let sql = ` FROM ${direction}_detail d`;
  if (query.batchCode) sql += ' JOIN item_batch b ON b.id = d.batch_id';
  sql += ' WHERE d.is_removed = 0';
  if (direction === 'inbound') {
    if (query.purchaseOrderLineId) {
      sql += ' AND d.purchase_order_line_id = CAST(? AS UNSIGNED)';
      values.push(query.purchaseOrderLineId);
    }
    if (query.procurementReceiptLineId) {
      sql += ' AND d.procurement_receipt_line_id = CAST(? AS UNSIGNED)';
      values.push(query.procurementReceiptLineId);
    }
    if (query.receiptNo) {
      sql += ` AND d.procurement_receipt_line_id IN (${receiptLineIdsByNumberQuery()})`;
      values.push(query.receiptNo);
    }
  }
  sql += searchText(['d.item_code_snapshot', 'd.item_name_snapshot'], query.itemKeyword, values);
  sql += numberFilter(
    'b.batch_code',
    businessNumberPrefix.inventory_batch,
    query.batchCode,
    values,
  );
  return sql;
}

export function listOrders(
  direction: InventoryDirection,
  query: InventoryOrderSearch,
  sourceTypes: readonly InventorySourceType[],
) {
  const bySource = query.purchaseOrderLineId || query.procurementReceiptLineId || query.receiptNo;
  const matchReceiptLine = direction === 'inbound' && !!query.procurementReceiptLineId;
  const values: string[] = [query.kind, ...sourceTypes];
  let where = ` WHERE h.item_kind = ? AND ${stockSourceFilter(sourceTypes)}`;
  if (bySource) where += direction === 'inbound' ? " AND h.source_type = 'purchase'" : ' AND 1 = 0';
  where += numberFilter(
    `h.${direction}_no`,
    businessNumberPrefix[`${direction}_order`],
    query.orderNo,
    values,
  );
  if (query.status) {
    where += ' AND h.status = ?';
    values.push(query.status);
  }
  if (query.shipmentLinkStatus) {
    if (
      direction !== 'outbound' ||
      query.kind !== 'finished_product' ||
      !sourceTypes.includes('shipment')
    ) {
      where += ' AND 1 = 0';
    } else {
      where += ` AND h.source_type = 'shipment' AND h.status <> 'cancelled'
        AND EXISTS (SELECT 1 FROM shipment_outbound so WHERE so.outbound_id = h.id
          AND so.shipment_id IS ${query.shipmentLinkStatus === 'linked' ? 'NOT NULL' : 'NULL'})`;
    }
  }
  let join = '';
  if (bySource || query.itemKeyword || query.batchCode) {
    // 来源、物料和批号必须由同一条有效明细匹配。
    const lineValues: string[] = [];
    const lines = matchingOrderLines(direction, query, lineValues);
    if (matchReceiptLine) {
      join = ` JOIN (SELECT d.inbound_id, SUM(COALESCE(d.effective_quantity, d.quantity)) AS quantity
        ${lines} GROUP BY d.inbound_id) matched ON matched.inbound_id = h.id`;
      values.unshift(...lineValues);
    } else {
      where += ` AND EXISTS (SELECT 1 ${lines} AND d.${direction}_id = h.id)`;
      values.push(...lineValues);
    }
  }
  return withTransaction(async (db) => {
    const page = await pageOf<InventoryOrder>(
      db,
      orderSelect(direction, matchReceiptLine) + join + where,
      values,
      'h.id DESC',
      query,
      `SELECT COUNT(*) AS total FROM ${direction}_order h${join}${where}`,
    );
    const shipments = await readShipmentOutbounds(
      db,
      page.items.filter((order) => order.sourceType === 'shipment').map((order) => order.id),
    );
    for (const order of page.items) {
      if (order.sourceType === 'shipment') order.shipmentOutbound = shipments.get(order.id);
    }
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
    if (header.sourceType === 'shipment') {
      header.shipmentOutbound = (await readShipmentOutbounds(db, [id])).get(id);
    }
    const inbound = direction === 'inbound';
    const [lines] = await db.query<
      (RowDataPacket &
        Omit<InventoryLine, 'source' | 'purchaseSource' | 'productionSource' | 'outputSource'>)[]
    >(
      `SELECT CAST(d.id AS CHAR) AS id, d.line_no AS lineNo, CAST(d.material_id AS CHAR) AS materialId,
       CAST(d.product_id AS CHAR) AS productId, d.item_code_snapshot AS code, d.item_name_snapshot AS name, d.unit_snapshot AS unit,
       CAST(d.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode, s.supplier_name AS batchSupplierName,
       ${inbound ? 'd.received_at' : 'NULL'} AS receivedAt,
       ${inbound ? 'COALESCE(b.storage_location, d.draft_storage_location)' : 'b.storage_location'} AS storageLocation,
       ${inbound ? 'COALESCE(b.expires_on, d.draft_expires_on)' : 'b.expires_on'} AS expiresOn,
       ${inbound ? 'COALESCE(b.batch_parameter, d.draft_batch_parameter)' : 'b.batch_parameter'} AS batchParameter,
       ${inbound ? 'COALESCE(b.batch_remark, d.draft_batch_remark)' : 'b.batch_remark'} AS batchRemark,
       d.quantity, d.effective_quantity AS effectiveQuantity, d.remark,
       ${inbound ? 'd.target_mode' : "'existing'"} AS targetMode, ${inbound ? 'd.new_batch_key' : 'NULL'} AS newBatchKey,
       CAST(t.id AS CHAR) AS transactionId,
       ${inbound ? 'CAST(d.purchase_order_line_id AS CHAR)' : 'NULL'} AS purchaseOrderLineId,
       ${inbound ? 'CAST(d.procurement_receipt_line_id AS CHAR)' : 'NULL'} AS procurementReceiptLineId
       FROM ${direction}_detail d LEFT JOIN item_batch b ON b.id = d.batch_id
       LEFT JOIN procurement_supplier s ON s.id=b.supplier_id
       LEFT JOIN inventory_transaction t ON t.detail_type = ? AND t.detail_id = d.id
       WHERE d.${direction}_id = CAST(? AS UNSIGNED) AND d.is_removed = 0 ORDER BY d.line_no`,
      [direction + '_detail', id],
    );
    if (header.sourceType === 'shipment' && header.status === 'pending_picking') {
      const batches = await readShipmentAvailability(
        db,
        lines.flatMap((line) => (line.batchId ? [line.batchId] : [])),
      );
      for (const line of lines) {
        line.availableQuantity = batches.get(line.batchId ?? '')?.availableQuantity ?? '0';
      }
    }
    const sources = await readPurchaseInboundSources(
      db,
      lines.flatMap(({ procurementReceiptLineId }) =>
        procurementReceiptLineId === null ? [] : [procurementReceiptLineId],
      ),
    );
    const productionSources = isProductionStockSource(header.sourceType)
      ? await readProductionSources(db, direction, id, header.sourceType)
      : new Map<string, ProductionStockLineSource>();
    const outputSources =
      header.sourceType === 'production_output' ? await readOutputSources(db, id) : undefined;
    const purchases = await readPurchaseSourceLines(
      lines.flatMap((line) => (line.purchaseOrderLineId ? [line.purchaseOrderLineId] : [])),
    );
    const batchSources =
      inbound && header.sourceType === 'purchase' && header.status === 'pending'
        ? await readBatchPurchaseSources(
            db,
            lines.flatMap((line) => (line.batchId ? [line.batchId] : [])),
          )
        : undefined;
    return {
      ...orderDates(header),
      lines: lines.map((line) => ({
        ...line,
        receivedAt: line.receivedAt && beijingWallDateTimeToISOString(line.receivedAt),
        ...(batchSources && { batchPurchaseSource: batchSources.get(line.batchId ?? '') ?? null }),
        source: sources.get(line.procurementReceiptLineId ?? '') ?? null,
        purchaseSource: purchases.get(line.purchaseOrderLineId ?? '') ?? null,
        productionSource: productionSources.get(line.id) ?? null,
        outputSource: outputSources?.get(line.id) ?? null,
      })),
    };
  });
}

async function readProductionSources(
  db: PoolConnection,
  direction: InventoryDirection,
  orderId: string,
  sourceType: 'production_issue' | 'production_return',
) {
  const isReturn = sourceType === 'production_return';
  const issueId = isReturn ? 'd.original_issue_detail_id' : 'd.id';
  const [rows] = await db.execute<
    (RowDataPacket & ProductionStockLineSource & { lineId: string })[]
  >(
    `SELECT CAST(d.id AS CHAR) AS lineId, CAST(issued.production_task_id AS CHAR) AS taskId,
       task.task_no AS taskNo, CAST(issued.production_work_order_id AS CHAR) AS workOrderId,
       wo.work_order_no AS workOrderNo, CAST(issued.production_product_id AS CHAR) AS productId,
       CAST(issued.material_allocation_id AS CHAR) AS allocationId, CAST(issued.id AS CHAR) AS issueDetailId,
       CAST(h.id AS CHAR) AS issueOrderId, h.outbound_no AS issueOrderNo, issued.line_no AS issueLineNo
     FROM ${direction}_detail d
     JOIN outbound_detail issued ON issued.id = ${issueId}
     JOIN outbound_order h ON h.id = issued.outbound_id AND h.source_type = 'production_issue'
     JOIN production_task task ON task.id = issued.production_task_id
     LEFT JOIN production_work_order wo ON wo.id = issued.production_work_order_id
     WHERE d.${direction}_id = CAST(? AS UNSIGNED) AND d.is_removed = 0`,
    [orderId],
  );
  const quantities = await readReturnSources(db, [
    ...new Set(rows.map((row) => row.issueDetailId)),
  ]);
  return new Map(
    rows.map(({ lineId, ...source }) => {
      const issued = quantities.get(source.issueDetailId);
      return [
        lineId,
        {
          ...source,
          issuedQuantity: issued?.issuedQuantity ?? null,
          returnedQuantity: issued?.returnedQuantity ?? null,
          netIssuedQuantity: issued
            ? String(BigInt(issued.issuedQuantity) - BigInt(issued.returnedQuantity))
            : null,
        },
      ];
    }),
  );
}

export function listLineCorrections(
  direction: InventoryDirection,
  orderId: string,
  lineId: string,
  query: StockSearch,
  sourceTypes: readonly InventorySourceType[],
) {
  return withTransaction(async (db) => {
    const [[line]] = await db.query<RowDataPacket[]>(
      `SELECT d.id FROM ${direction}_detail d
       JOIN ${direction}_order h ON h.id = d.${direction}_id
       WHERE d.id = CAST(? AS UNSIGNED) AND h.id = CAST(? AS UNSIGNED) AND d.is_removed = 0 AND h.status = 'completed'
         AND ${stockSourceFilter(sourceTypes)}`,
      [lineId, orderId, ...sourceTypes],
    );
    if (!line)
      throw new BusinessRuleError(
        'not-found',
        'INVENTORY_LINE_NOT_FOUND',
        '找不到已确认的单据明细',
      );
    let history = `SELECT CAST(c.id AS CHAR) AS id, c.from_quantity AS beforeQuantity, c.to_quantity AS afterQuantity,
      NULL AS beforeSource, NULL AS afterSource, c.reason, CAST(c.corrected_by AS CHAR) AS createdBy,
      c.corrected_at AS createdAt, c.id AS sortId
      FROM inventory_quantity_correction c WHERE c.original_detail_type = ? AND c.original_detail_id = CAST(? AS UNSIGNED)`;
    const args = [direction + '_detail', lineId];
    if (direction === 'inbound') {
      history += ` UNION ALL SELECT CONCAT('source-',a.id), CAST(a.after_data->>'$.quantity' AS UNSIGNED),
        CAST(a.after_data->>'$.quantity' AS UNSIGNED), a.before_data->>'$.label', a.after_data->>'$.label',
        a.after_data->>'$.reason', CAST(a.actor_id AS CHAR), a.created_at, a.id
        FROM operation_log a WHERE a.action='inventory.inbound.purchase_source' AND a.target_id=CAST(? AS UNSIGNED)`;
      args.push(lineId);
    }
    const page = await pageOf<InventoryLineCorrection>(
      db,
      `SELECT id,beforeQuantity,afterQuantity,beforeSource,afterSource,reason,createdBy,createdAt FROM (${history}) log`,
      args,
      'createdAt DESC, sortId DESC, id DESC',
      query,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        createdAt: beijingWallDateTimeToISOString(row.createdAt),
      })),
    };
  });
}

export function listTransactions(
  query: StockSearch & { batchId: string },
  canViewMaterials: boolean,
) {
  const values = [query.batchId];
  let source = `FROM inventory_transaction t JOIN item_batch b ON t.batch_id = b.id
    WHERE t.batch_id = CAST(? AS UNSIGNED)`;
  if (!canViewMaterials) source += ' AND b.product_id IS NOT NULL';
  if (query.transactionId) {
    source += ' AND t.id = CAST(? AS UNSIGNED)';
    values.push(query.transactionId);
  }
  const countSql = `SELECT COUNT(*) AS total ${source}`;
  const sql = `SELECT CAST(t.id AS CHAR) AS id, CAST(t.batch_id AS CHAR) AS batchId,t.batch_code AS batchCode,
    CAST(COALESCE(hi.id,ho.id) AS CHAR) AS orderId,COALESCE(hi.inbound_no,ho.outbound_no) AS orderNo,
    CAST(COALESCE(i.id,o.id) AS CHAR) AS lineId,COALESCE(i.line_no,o.line_no) AS lineNo,
    CASE WHEN i.id IS NOT NULL THEN 'inbound' ELSE 'outbound' END AS direction,
    COALESCE(hi.source_type,ho.source_type) AS sourceType,
    t.quantity_change AS quantityChange,t.stock_status AS stockStatus,t.posted_at AS postedAt,
    CAST(c.id AS CHAR) AS correctionId
    FROM (SELECT t.id,t.batch_id,b.batch_code,t.detail_type,t.detail_id,
                 t.quantity_change,t.stock_status,t.posted_at
          ${source} ORDER BY t.id DESC LIMIT ? OFFSET ?) t
    LEFT JOIN inventory_quantity_correction c ON t.detail_type = 'quantity_correction' AND c.id = t.detail_id
    LEFT JOIN inbound_detail i ON COALESCE(c.original_detail_type, t.detail_type) = 'inbound_detail'
      AND i.id = COALESCE(c.original_detail_id, t.detail_id)
    LEFT JOIN inbound_order hi ON hi.id = i.inbound_id
    LEFT JOIN outbound_detail o ON COALESCE(c.original_detail_type, t.detail_type) = 'outbound_detail'
      AND o.id = COALESCE(c.original_detail_id, t.detail_id)
    LEFT JOIN outbound_order ho ON ho.id = o.outbound_id
    ORDER BY t.id DESC`;
  return withTransaction(async (db) => {
    const page = await readStockPage<InventoryTransaction>(db, { countSql, sql, values }, query);
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        postedAt: beijingWallDateTimeToISOString(row.postedAt),
      })),
    };
  });
}
