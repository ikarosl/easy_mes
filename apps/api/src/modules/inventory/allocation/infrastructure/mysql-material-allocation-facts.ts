import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  readCurrentStockMaterialDemandStates,
  stockMaterialDemandStateQuery,
} from '../../../production/material-demand/public.js';

interface AllocationAttributes {
  id: string;
  demandId: string;
  batchId: string;
  batchCode: string;
  allocatedQuantity: number;
  releasedQuantity: number;
  version: number;
  createdBy: string;
  createdAt: string;
  releasedBy: string | null;
  releasedAt: string | null;
}

interface AllocationRow extends RowDataPacket, AllocationAttributes {}

export interface MaterialAllocationForIssue extends AllocationAttributes {
  demandStatus: string;
  issuedQuantity: number;
  pendingQuantity: number;
  reservedQuantity: number;
  pendingOrderNo: string | null;
}

interface StockIssueRow extends RowDataPacket {
  allocationId: string;
  issuedQuantity: number;
  pendingQuantity: number;
  orderNo: string;
}

const pendingOutbound = "'pending_picking'";
const currentRead = 'FOR SHARE NOWAIT';
const allocationColumns = `CAST(a.id AS CHAR) AS id, CAST(a.demand_id AS CHAR) AS demandId,
  CAST(a.batch_id AS CHAR) AS batchId, b.batch_code AS batchCode,
  a.allocated_quantity AS allocatedQuantity, a.released_quantity AS releasedQuantity, a.version,
  CAST(a.created_by AS CHAR) AS createdBy, a.created_at AS createdAt,
  CAST(a.released_by AS CHAR) AS releasedBy, a.released_at AS releasedAt`;

function sqlIds(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}

const issueFrom = 'FROM outbound_detail d JOIN outbound_order h ON h.id = d.outbound_id';
const issueCondition = "d.is_removed = 0 AND h.source_type = 'production_issue'";

/** 需求履约取已确认领料行的生效数量。 */
function allocationIssuesQuery(): string {
  return `SELECT d.material_allocation_id AS allocation_id,
      SUM(CAST(d.effective_quantity AS SIGNED)) AS issued_quantity
    ${issueFrom}
    WHERE ${issueCondition} AND d.material_allocation_id IS NOT NULL AND h.status = 'completed'
    GROUP BY d.material_allocation_id`;
}

export function materialDemandIssuedTotalsQuery(): string {
  return `SELECT a.demand_id, SUM(i.issued_quantity) AS issued_quantity
    FROM inventory_material_allocation a JOIN (${allocationIssuesQuery()}) i ON i.allocation_id = a.id
    GROUP BY a.demand_id`;
}

export function materialAllocationsQuery(): string {
  return `SELECT a.id, a.demand_id, a.batch_id, a.allocated_quantity, a.released_quantity,
    a.created_by, a.created_at, a.released_by, a.released_at, a.version,
    COALESCE(i.issued_quantity, 0) AS issued_quantity,
    CASE WHEN d.status = 'closed' THEN 0 ELSE
      GREATEST(CAST(a.allocated_quantity AS SIGNED) - a.released_quantity - COALESCE(i.issued_quantity, 0), 0)
      END AS reserved_quantity
    FROM inventory_material_allocation a
    JOIN (${stockMaterialDemandStateQuery()}) d ON d.demand_id = a.demand_id
    LEFT JOIN (${allocationIssuesQuery()}) i ON i.allocation_id = a.id`;
}

export function materialReservedByBatchQuery(): string {
  return `SELECT batch_id, SUM(reserved_quantity) AS reserved_quantity
    FROM (${materialAllocationsQuery()}) allocations GROUP BY batch_id`;
}

export function materialAllocationPendingQuantitySql(allocationAlias: 'a'): string {
  return `COALESCE((SELECT SUM(d.quantity)
    ${issueFrom}
    WHERE d.material_allocation_id = ${allocationAlias}.id
      AND ${issueCondition} AND h.status = ${pendingOutbound}), 0)`;
}

async function readCurrentAllocations(
  db: PoolConnection,
  scope: 'id' | 'demand_id' | 'batch_id',
  ids: readonly string[],
): Promise<Map<string, MaterialAllocationForIssue>> {
  if (!ids.length) return new Map();
  // 命令持有任务或批次锁。使用锁定读越过较早的事务快照，遇到反向锁先让当前办理重试。
  const [rows] = await db.execute<AllocationRow[]>(
    `SELECT ${allocationColumns}
     FROM inventory_material_allocation a JOIN item_batch b ON b.id = a.batch_id
     WHERE a.${scope} IN (${sqlIds(ids)}) ORDER BY a.id FOR SHARE OF a NOWAIT`,
    [...ids],
  );
  const states = await readCurrentStockMaterialDemandStates(rows.map(({ demandId }) => demandId));
  const allocations = new Map<string, MaterialAllocationForIssue>(
    rows.map((row) => [
      row.id,
      {
        ...row,
        demandStatus: states.get(row.demandId) ?? 'closed',
        issuedQuantity: 0,
        pendingQuantity: 0,
        reservedQuantity: 0,
        pendingOrderNo: null,
      },
    ]),
  );
  if (!rows.length) return allocations;

  const allocationIds = [...allocations.keys()];
  const [issues] = await db.execute<StockIssueRow[]>(
    `SELECT CAST(d.material_allocation_id AS CHAR) AS allocationId,
      CASE WHEN h.status = 'completed' THEN d.effective_quantity ELSE 0 END AS issuedQuantity,
      CASE WHEN h.status = ${pendingOutbound} THEN d.quantity ELSE 0 END AS pendingQuantity,
      h.outbound_no AS orderNo
    ${issueFrom}
    WHERE d.material_allocation_id IN (${sqlIds(allocationIds)})
      AND ${issueCondition} AND h.status IN ('completed', ${pendingOutbound})
    ORDER BY d.id ${currentRead}`,
    allocationIds,
  );
  for (const issue of issues) {
    const allocation = allocations.get(issue.allocationId)!;
    allocation.issuedQuantity += Number(issue.issuedQuantity);
    const pendingQuantity = Number(issue.pendingQuantity);
    allocation.pendingQuantity += pendingQuantity;
    if (pendingQuantity > 0) allocation.pendingOrderNo ??= issue.orderNo;
  }
  for (const row of allocations.values()) {
    if (row.demandStatus === 'closed') continue;
    row.reservedQuantity = Math.max(
      row.allocatedQuantity - row.releasedQuantity - row.issuedQuantity,
      0,
    );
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
  const allocations = await readCurrentAllocations(db, 'batch_id', [batchId]);
  let reserved = 0n;
  for (const row of allocations.values()) reserved += BigInt(row.reservedQuantity);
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
        `批次 ${row.batchCode} 的单据 ${row.pendingOrderNo} 仍待确认，请先确认或取消。`,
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
      `领料单 ${outbound.orderNo} 仍待确认，请先确认或取消。`,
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
      LIMIT 1 FOR SHARE OF d, h NOWAIT`,
    workOrderId === null ? [taskId] : [taskId, workOrderId],
  );
  if (issue) {
    const message =
      issue.status === 'completed'
        ? `领料单 ${issue.orderNo} 已确认并归属原工单，任务须保留原工单归属。`
        : `领料单 ${issue.orderNo} 仍待确认，请先确认或取消，再调整任务归属。`;
    throw new BusinessRuleError('conflict', 'TASK_MATERIAL_WORK_ORDER_IN_USE', message);
  }
}
