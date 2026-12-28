import { beijingWallDateTimeToISOString } from '@mes/utils';
import type {
  InventoryDirection,
  InventoryItemKind,
  InventoryOrderStatus,
  InventorySourceType,
  InventoryTargetMode,
} from '@mes/contracts/inventory';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { BatchDetails, ShipmentOutboundInfo } from '../application/stock-queries.js';
import { readShipmentOutbounds } from '../shipment-outbound/infrastructure/queries/shipment-outbounds.js';

export const stockTables = {
  inbound: {
    order: 'inbound_order',
    number: 'inbound_no',
    detail: 'inbound_detail',
    parent: 'inbound_id',
    pending: 'pending',
  },
  outbound: {
    order: 'outbound_order',
    number: 'outbound_no',
    detail: 'outbound_detail',
    parent: 'outbound_id',
    pending: 'pending_picking',
  },
} as const;

interface StockOrderRow extends RowDataPacket {
  id: string;
  orderNo: string;
  kind: InventoryItemKind;
  sourceType: InventorySourceType;
  shipmentOutbound?: ShipmentOutboundInfo;
  status: InventoryOrderStatus;
  version: number;
  reason: string | null;
  remark: string | null;
  createdBy: string;
  createdAt: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface StockLineRow extends RowDataPacket, BatchDetails {
  receivedAt: string | null;
  id: string;
  lineNo: number;
  materialId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  effectiveQuantity: number | null;
  remark: string | null;
  batchId: string | null;
  targetMode: InventoryTargetMode | null;
  newBatchKey: string | null;
  isRemoved: number;
  purchaseOrderLineId: string | null;
  procurementReceiptLineId: string | null;
  materialAllocationId: string | null;
  productionTaskId: string | null;
  productionWorkOrderId: string | null;
  productionProductId: string | null;
  productionOutputId: string | null;
  originalIssueDetailId: string | null;
}

export interface StockOrderSnapshot {
  order: StockOrderRow;
  lines: StockLineRow[];
}

export function invalidStockDraft(message: string): never {
  throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);
}

export function requireStockVersion(actual: number, expected: number): void {
  if (actual !== expected) {
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '库存单据已变化，请刷新后核对再办理',
    );
  }
}

export function sortedStockIds(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort(
    (left, right) => left.length - right.length || left.localeCompare(right),
  );
}

export async function lastStockInsertId(db: PoolConnection): Promise<string> {
  const [[row]] = await db.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  if (!row || !isDatabaseId(row.id)) throw new Error('未取得新建的库存记录 ID');
  return row.id;
}

export async function readStockOrder(
  db: PoolConnection,
  direction: InventoryDirection,
  id: string,
  sourceType: InventorySourceType,
  unchangedLines?: StockLineRow[],
): Promise<StockOrderSnapshot> {
  const order = await readStockHeader(db, direction, id, sourceType, false);
  const lines = unchangedLines ?? (await readStockLines(db, direction, id, false));
  return { order, lines };
}

export async function lockStockDraft(
  db: PoolConnection,
  direction: InventoryDirection,
  id: string,
  version: number,
  sourceType: InventorySourceType,
): Promise<StockOrderSnapshot> {
  const order = await lockStockOrderAtVersion(db, direction, id, version, sourceType);
  if (order.status !== stockTables[direction].pending) {
    throw new BusinessRuleError(
      'conflict',
      'INVALID_STOCK_ORDER_STATE',
      '只有待确认库存单据可以保存、确认或取消',
    );
  }
  return { order, lines: await readStockLines(db, direction, id, true) };
}

export async function lockCompletedStockLine(
  db: PoolConnection,
  direction: InventoryDirection,
  orderId: string,
  lineId: string,
  version: number,
  sourceType: InventorySourceType,
): Promise<{ order: StockOrderRow; line: StockLineRow }> {
  const order = await lockStockOrderAtVersion(db, direction, orderId, version, sourceType);
  if (order.status !== 'completed') {
    throw new BusinessRuleError(
      'conflict',
      'INVALID_STOCK_ORDER_STATE',
      '只有已确认库存单据可以更正数量',
    );
  }
  const [line] = await readStockLines(db, direction, orderId, true, lineId);
  if (!line || line.isRemoved !== 0) {
    throw new BusinessRuleError('not-found', 'STOCK_LINE_NOT_FOUND', '库存单据明细不存在');
  }
  return { order, line };
}

async function lockStockOrderAtVersion(
  db: PoolConnection,
  direction: InventoryDirection,
  id: string,
  version: number,
  sourceType: InventorySourceType,
): Promise<StockOrderRow> {
  if (!isDatabaseId(id)) invalidStockDraft('库存单据 ID 无效');
  if (!Number.isInteger(version) || version < 1 || version > 4_294_967_295) {
    invalidStockDraft('库存单据版本无效');
  }
  const order = await readStockHeader(db, direction, id, sourceType, true);
  requireStockVersion(order.version, version);
  if (order.version === 4_294_967_295) {
    throw new BusinessRuleError('conflict', 'STOCK_ORDER_VERSION_LIMIT', '库存单据版本已达上限');
  }
  return order;
}

async function readStockHeader(
  db: PoolConnection,
  direction: InventoryDirection,
  id: string,
  sourceType: InventorySourceType,
  lock: boolean,
): Promise<StockOrderRow> {
  const tables = stockTables[direction];
  const [[order]] = await db.execute<StockOrderRow[]>(
    `SELECT CAST(id AS CHAR) AS id, ${tables.number} AS orderNo, item_kind AS kind,
       source_type AS sourceType, status, version, reason, remark,
       CAST(created_by AS CHAR) AS createdBy, created_at AS createdAt,
       CAST(confirmed_by AS CHAR) AS confirmedBy, confirmed_at AS confirmedAt,
       CAST(cancelled_by AS CHAR) AS cancelledBy, cancelled_at AS cancelledAt, cancel_reason AS cancelReason
     FROM ${tables.order} WHERE id = CAST(? AS UNSIGNED) AND source_type = ?
     ${lock ? 'FOR UPDATE' : ''}`,
    [id, sourceType],
  );
  if (!order) throw new BusinessRuleError('not-found', 'STOCK_ORDER_NOT_FOUND', '库存单据不存在');
  if (sourceType === 'shipment') {
    if (direction !== 'outbound' || order.kind !== 'finished_product') {
      invalidStockDraft('发货出库只允许使用成品库存');
    }
    order.shipmentOutbound = (await readShipmentOutbounds(db, [id])).get(id);
  }
  return order;
}

async function readStockLines(
  db: PoolConnection,
  direction: InventoryDirection,
  id: string,
  lock: boolean,
  lineId?: string,
): Promise<StockLineRow[]> {
  const tables = stockTables[direction];
  const targetColumns =
    direction === 'inbound'
      ? `target_mode AS targetMode, new_batch_key AS newBatchKey,
         received_at AS receivedAt, draft_storage_location AS storageLocation,
         draft_expires_on AS expiresOn, draft_batch_parameter AS batchParameter, draft_batch_remark AS batchRemark,
         CAST(purchase_order_line_id AS CHAR) AS purchaseOrderLineId,
         CAST(procurement_receipt_line_id AS CHAR) AS procurementReceiptLineId,
         CAST(original_issue_detail_id AS CHAR) AS originalIssueDetailId,
         CAST(production_output_id AS CHAR) AS productionOutputId,
         NULL AS materialAllocationId, NULL AS productionTaskId, NULL AS productionWorkOrderId, NULL AS productionProductId`
      : `'existing' AS targetMode, NULL AS newBatchKey, NULL AS purchaseOrderLineId, NULL AS procurementReceiptLineId,
         NULL AS receivedAt, NULL AS storageLocation, NULL AS expiresOn, NULL AS batchParameter, NULL AS batchRemark,
         NULL AS productionOutputId, NULL AS originalIssueDetailId, CAST(material_allocation_id AS CHAR) AS materialAllocationId,
         CAST(production_task_id AS CHAR) AS productionTaskId, CAST(production_work_order_id AS CHAR) AS productionWorkOrderId,
         CAST(production_product_id AS CHAR) AS productionProductId`;
  const [lines] = await db.execute<StockLineRow[]>(
    `SELECT CAST(id AS CHAR) AS id, line_no AS lineNo, ${targetColumns}, CAST(batch_id AS CHAR) AS batchId,
       CAST(material_id AS CHAR) AS materialId, CAST(product_id AS CHAR) AS productId,
       quantity, effective_quantity AS effectiveQuantity, item_code_snapshot AS code,
       item_name_snapshot AS name, unit_snapshot AS unit, remark, is_removed AS isRemoved
     FROM ${tables.detail} WHERE ${tables.parent} = CAST(? AS UNSIGNED)
     ${lineId ? 'AND id = CAST(? AS UNSIGNED)' : ''}
     ORDER BY line_no ${lock ? 'FOR UPDATE' : ''}`,
    lineId ? [id, lineId] : [id],
  );
  for (const line of lines) {
    if (line.receivedAt) line.receivedAt = beijingWallDateTimeToISOString(line.receivedAt);
  }
  return lines;
}
