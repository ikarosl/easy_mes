import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { sortedStockIds } from '../../../infrastructure/stock-write-shared.js';

interface IssueAllocationReference {
  allocationId: string;
  demandId: string;
  batchId: string;
  allocatedQuantity: number;
}

export async function readIssueAllocationReferences(db: PoolConnection, ids: readonly string[]) {
  const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [rows] = await db.execute<(RowDataPacket & IssueAllocationReference)[]>(
    `SELECT CAST(id AS CHAR) AS allocationId, CAST(demand_id AS CHAR) AS demandId,
            CAST(batch_id AS CHAR) AS batchId, allocated_quantity AS allocatedQuantity
       FROM inventory_material_allocation WHERE id IN (${placeholders})`,
    [...ids],
  );
  return new Map(rows.map((row) => [row.allocationId, row]));
}

export async function lockProductionStockBatches(db: PoolConnection, ids: readonly string[]) {
  for (const id of sortedStockIds(ids)) {
    await db.execute('SELECT id FROM item_batch WHERE id = CAST(? AS UNSIGNED) FOR UPDATE', [id]);
  }
}

export async function readPendingIssueTaskId(db: PoolConnection, orderId: string) {
  const [[row]] = await db.execute<(RowDataPacket & { taskId: string })[]>(
    `SELECT CAST(production_task_id AS CHAR) AS taskId FROM outbound_detail
      WHERE outbound_id = CAST(? AS UNSIGNED) AND is_removed = 0
        AND production_task_id IS NOT NULL ORDER BY line_no LIMIT 1`,
    [orderId],
  );
  return row?.taskId;
}
