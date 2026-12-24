import type { MaterialAllocationStatus } from '@mes/contracts/inventory';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';

interface AllocationAttributes {
  id: string;
  demandId: string;
  batchId: string;
  batchCode: string;
  allocatedQuantity: number;
  status: MaterialAllocationStatus;
  version: number;
}

interface AllocationRow extends RowDataPacket, AllocationAttributes {}

export interface MaterialAllocationForIssue extends AllocationAttributes {
  issuedQuantity: number;
  reservedQuantity: number;
  pendingOrderId: string | null;
  pendingOrderNo: string | null;
}

interface StockIssueRow extends RowDataPacket {
  allocationId: string;
  issuedQuantity: number | null;
  orderId: string;
  orderNo: string;
  orderStatus: 'completed' | 'pending_picking';
}

const pendingOutbound = "'pending_picking'";
const currentRead = 'FOR SHARE NOWAIT';
const allocationColumns = `CAST(a.id AS CHAR) AS id, CAST(a.demand_id AS CHAR) AS demandId,
  CAST(a.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode,
  a.allocated_quantity AS allocatedQuantity, a.status, a.version`;

function sqlIds(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}

const issueFrom = 'FROM outbound_detail d JOIN outbound_order h ON h.id = d.outbound_id';
const issueCondition = "d.is_removed = 0 AND h.source_type = 'production_issue'";

/** 已领取生效数量，并从对应的有效领料单查单据来源。 */
function allocationIssueFactsQuery(allocationIds?: readonly string[]): string {
  return `SELECT d.material_allocation_id AS allocation_id,
      SUM(CASE WHEN h.status = 'completed' THEN CAST(d.effective_quantity AS SIGNED) ELSE 0 END) AS issued_quantity,
      MAX(CASE WHEN h.status = 'completed' THEN h.id END) AS issued_order_id,
      MAX(CASE WHEN h.status = 'completed' THEN h.outbound_no END) AS issued_order_no,
      MAX(CASE WHEN h.status = ${pendingOutbound} THEN h.id END) AS pending_order_id,
      MAX(CASE WHEN h.status = ${pendingOutbound} THEN h.outbound_no END) AS pending_order_no
    ${issueFrom}
    WHERE ${issueCondition} AND d.material_allocation_id IS NOT NULL
      ${allocationIds ? `AND d.material_allocation_id IN (${sqlIds(allocationIds)})` : ''}
      AND h.status IN ('completed', ${pendingOutbound})
    GROUP BY d.material_allocation_id`;
}

export interface AllocationIssueFacts {
  allocationId: string;
  issuedQuantity: string;
  pendingOrderId: string | null;
  pendingOrderNo: string | null;
  issuedOrderId: string | null;
  issuedOrderNo: string | null;
}

export async function readAllocationIssueFacts(db: PoolConnection, ids: string[]) {
  if (!ids.length) return new Map<string, AllocationIssueFacts>();
  const [rows] = await db.execute<(RowDataPacket & AllocationIssueFacts)[]>(
    `SELECT CAST(allocation_id AS CHAR) AS allocationId, issued_quantity AS issuedQuantity,
       CAST(pending_order_id AS CHAR) AS pendingOrderId, pending_order_no AS pendingOrderNo,
       CAST(issued_order_id AS CHAR) AS issuedOrderId, issued_order_no AS issuedOrderNo
       FROM (${allocationIssueFactsQuery(ids)}) issues`,
    ids,
  );
  return new Map<string, AllocationIssueFacts>(rows.map((row) => [row.allocationId, row]));
}

export function materialDemandIssuedTotalsQuery(demandIds?: readonly string[]): string {
  return `SELECT a.demand_id, SUM(CAST(d.effective_quantity AS SIGNED)) AS issued_quantity
    ${issueFrom}
    JOIN inventory_material_allocation a ON a.id = d.material_allocation_id
    WHERE ${issueCondition} AND h.status = 'completed'
    ${demandIds ? `AND a.demand_id IN (${sqlIds(demandIds) || 'NULL'})` : ''}
    GROUP BY a.demand_id`;
}

/** 列表在当前事务快照中只查本页需求的已领量，办理用料时仍须锁定记录复核。 */
export async function readMaterialDemandIssuedTotals(
  db: PoolConnection,
  demandIds: readonly string[],
): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  const batchSize = 500;
  for (let start = 0; start < demandIds.length; start += batchSize) {
    const ids = demandIds.slice(start, start + batchSize);
    const [rows] = await db.execute<
      (RowDataPacket & { demand_id: string; issued_quantity: string })[]
    >(materialDemandIssuedTotalsQuery(ids), ids);
    for (const row of rows) totals.set(String(row.demand_id), Number(row.issued_quantity));
  }
  return totals;
}

/** 领料候选只需排除已被待确认领料单占用的分配。 */
export function unclaimedAllocationsQuery(): string {
  return `SELECT a.id, a.demand_id, a.batch_id, a.allocated_quantity
    FROM inventory_material_allocation a
    WHERE a.status = 'allocated' AND NOT EXISTS (
      SELECT 1 ${issueFrom}
      WHERE ${issueCondition} AND h.status = ${pendingOutbound} AND d.material_allocation_id = a.id
    )`;
}

export function materialReservationsQuery(): string {
  return "SELECT batch_id, allocated_quantity FROM inventory_material_allocation WHERE status = 'allocated'";
}

export function materialReservedByBatchQuery(): string {
  return `SELECT batch_id, SUM(allocated_quantity) AS reserved_quantity
    FROM (${materialReservationsQuery()}) allocations GROUP BY batch_id`;
}

async function readCurrentAllocations(
  db: PoolConnection,
  scope: 'id' | 'demand_id',
  ids: readonly string[],
): Promise<Map<string, MaterialAllocationForIssue>> {
  if (!ids.length) return new Map();
  // 命令持有任务锁。使用锁定读越过较早的事务快照，遇到反向锁先让当前办理重试。
  const [rows] = await db.execute<AllocationRow[]>(
    `SELECT ${allocationColumns}
     FROM inventory_material_allocation a JOIN item_batch b ON b.id = a.batch_id
     WHERE a.${scope} IN (${sqlIds(ids)}) ORDER BY a.id FOR SHARE OF a NOWAIT`,
    [...ids],
  );
  const allocations = new Map<string, MaterialAllocationForIssue>(
    rows.map((row) => [
      row.id,
      {
        ...row,
        issuedQuantity: 0,
        reservedQuantity: row.status === 'allocated' ? row.allocatedQuantity : 0,
        pendingOrderId: null,
        pendingOrderNo: null,
      },
    ]),
  );
  if (!rows.length) return allocations;

  const allocationIds = [...allocations.keys()];
  const [issues] = await db.execute<StockIssueRow[]>(
    `SELECT CAST(d.material_allocation_id AS CHAR) AS allocationId,
      CASE WHEN h.status = 'completed' THEN d.effective_quantity END AS issuedQuantity,
      CAST(h.id AS CHAR) AS orderId, h.outbound_no AS orderNo, h.status AS orderStatus
    ${issueFrom}
    WHERE d.material_allocation_id IN (${sqlIds(allocationIds)})
      AND ${issueCondition} AND h.status IN ('completed', ${pendingOutbound})
    ORDER BY d.id ${currentRead}`,
    allocationIds,
  );
  for (const issue of issues) {
    const allocation = allocations.get(issue.allocationId)!;
    if (issue.orderStatus === 'pending_picking') {
      allocation.pendingOrderId = issue.orderId;
      allocation.pendingOrderNo = issue.orderNo;
    } else {
      allocation.issuedQuantity += Number(issue.issuedQuantity);
    }
  }
  return allocations;
}

/** 在仓库事务内，先取得生产任务、所选批次，再锁定读取分配和单据事实。 */
export function readMaterialAllocationsForIssue(
  db: PoolConnection,
  allocationIds: readonly string[],
): Promise<Map<string, MaterialAllocationForIssue>> {
  return readCurrentAllocations(db, 'id', allocationIds);
}

export function readMaterialDemandAllocations(db: PoolConnection, demandIds: readonly string[]) {
  return readCurrentAllocations(db, 'demand_id', demandIds);
}

export async function readCurrentMaterialDemandIssuedTotals(
  db: PoolConnection,
  demandIds: readonly string[],
): Promise<Map<string, number>> {
  const allocations = await readMaterialDemandAllocations(db, demandIds);
  const issued = new Map<string, number>();
  for (const row of allocations.values()) {
    issued.set(row.demandId, (issued.get(row.demandId) ?? 0) + row.issuedQuantity);
  }
  return issued;
}

/** 普通负向过账先持有 item_batch 行锁。数量为本次同批次合计扣减的正整数。 */
export async function assertUnreservedStock(db: PoolConnection, batchId: string, quantity: number) {
  const reserved = await readCurrentBatchReservedQuantity(db, batchId);
  if (reserved === 0n) return;
  const available = BigInt(await readCurrentAvailableStock(db, batchId));
  if (available - reserved < BigInt(quantity)) {
    throw new BusinessRuleError(
      'conflict',
      'INSUFFICIENT_UNRESERVED_STOCK',
      '本次扣减会占用已为生产预留的库存，请减少数量或先释放预留。',
    );
  }
}

export async function readCurrentBatchReservedQuantity(
  db: PoolConnection,
  batchId: string,
): Promise<bigint> {
  const [allocations] = await db.execute<(RowDataPacket & { allocatedQuantity: number })[]>(
    `SELECT allocated_quantity AS allocatedQuantity FROM inventory_material_allocation
     WHERE batch_id = CAST(? AS UNSIGNED) AND status = 'allocated' ORDER BY id ${currentRead}`,
    [batchId],
  );
  let reserved = 0n;
  for (const row of allocations) reserved += BigInt(row.allocatedQuantity);
  return reserved;
}

export async function readCurrentAvailableStock(
  db: PoolConnection,
  batchId: string,
): Promise<string> {
  const [[balance]] = await db.execute<(RowDataPacket & { quantity: string })[]>(
    `SELECT CAST(current_quantity AS CHAR) AS quantity FROM inventory_batch_balance
      WHERE batch_id = CAST(? AS UNSIGNED) AND stock_status = 'available' ${currentRead}`,
    [batchId],
  );
  return balance?.quantity ?? '0';
}

export async function assertMaterialDemandCanClose(
  db: PoolConnection,
  demandId: string,
): Promise<number> {
  const rows = await readMaterialDemandAllocations(db, [demandId]);
  let issuedQuantity = 0;
  for (const row of rows.values()) {
    issuedQuantity += row.issuedQuantity;
    if (row.pendingOrderNo) {
      throw new BusinessRuleError(
        'conflict',
        'TASK_MATERIAL_ISSUE_PENDING',
        `批次 ${row.batchCode} 的领料单 ${row.pendingOrderNo} 待确认，暂不能关闭剩余需求。请仓管员核对发料情况。已按单发料的，确认领料出库。整单未发料且不再领用的，先取消该单，再释放这笔预留。`,
      );
    }
    if (row.reservedQuantity > 0) {
      throw new BusinessRuleError(
        'conflict',
        'TASK_MATERIAL_RESERVED',
        `批次 ${row.batchCode} 仍预留 ${row.reservedQuantity}，请先释放预留。`,
      );
    }
  }
  return issuedQuantity;
}

export async function assertNoPendingProductionMaterialDocuments(
  db: PoolConnection,
  taskId: string,
) {
  const [[outbound]] = await db.execute<(RowDataPacket & { orderNo: string })[]>(
    `SELECT h.outbound_no AS orderNo ${issueFrom}
      WHERE d.production_task_id = CAST(? AS UNSIGNED)
        AND ${issueCondition} AND h.status = ${pendingOutbound}
      LIMIT 1 FOR SHARE OF d, h NOWAIT`,
    [taskId],
  );
  if (outbound)
    throw new BusinessRuleError(
      'conflict',
      'TASK_MATERIAL_ISSUE_PENDING',
      `领料单 ${outbound.orderNo} 待确认，暂不能结束任务、取消任务或更正产品。请仓管员逐单核对。已按单发料的，确认领料出库。整单未发料且不再领用的，取消该单并释放预留。`,
    );
}

export async function assertNoProductionIssueForWorkOrder(
  db: PoolConnection,
  taskId: string,
  workOrderId: string | null,
) {
  const orderScope =
    workOrderId === null
      ? `d.production_work_order_id IS NULL AND h.status = ${pendingOutbound}`
      : `d.production_work_order_id = CAST(? AS UNSIGNED) AND h.status IN ('completed', ${pendingOutbound})`;
  const [[issue]] = await db.execute<(RowDataPacket & { orderNo: string; status: string })[]>(
    `SELECT h.outbound_no AS orderNo, h.status ${issueFrom}
      WHERE d.production_task_id = CAST(? AS UNSIGNED) AND ${orderScope}
        AND ${issueCondition}
      ORDER BY (h.status = 'completed') DESC, h.id
      LIMIT 1 FOR SHARE OF d, h NOWAIT`,
    workOrderId === null ? [taskId] : [taskId, workOrderId],
  );
  if (issue) {
    const message =
      issue.status === 'completed'
        ? `领料单 ${issue.orderNo} 已按原工单确认出库，任务不能改挂或解绑。`
        : workOrderId === null
          ? `领料单 ${issue.orderNo} 待确认，暂不能关联工单。请仓管员逐单核对。已按单发料的，确认领料出库。整单未发料且开错单的，取消该单。全部处理完再关联工单。`
          : `领料单 ${issue.orderNo} 待确认。按原工单确认出库后，任务就不能改挂或解绑。若整单未发料且开错了单，请仓管员取消该单。`;
    throw new BusinessRuleError('conflict', 'TASK_MATERIAL_WORK_ORDER_IN_USE', message);
  }
}
