import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';

export interface OutstandingMaterialDemand {
  taskId: string | null;
  taskNo: string | null;
  workOrderId: string | null;
  workOrderNo: string | null;
  outstandingQuantity: string;
}

interface OutstandingMaterialDemandFilter {
  page?: number;
  pageSize?: number;
  workOrderId?: string;
}

// 领料出库接通后，在这里按需求行扣除已领数量，两个查询共用同一口径。
const demandFrom = `FROM production_material_demand d
  JOIN production_material_request r ON r.id = d.request_id
  JOIN production_task t ON t.id = r.task_id`;
const activeDemand = "d.status = 'open' AND t.status NOT IN ('completed', 'cancelled')";
const materialCondition = 'd.material_variant_id = CAST(? AS UNSIGNED)';
const sumRemaining = 'SUM(d.requested_quantity)';

/** 每个精确版本一行，供仓库在数据库内合并余额再分页。 */
export function outstandingMaterialTotalsQuery(variantId?: string): {
  sql: string;
  values: string[];
} {
  return {
    sql: `SELECT d.material_variant_id, ${sumRemaining} AS outstanding_quantity
          ${demandFrom}
          WHERE ${activeDemand}${variantId ? ` AND ${materialCondition}` : ''}
          GROUP BY d.material_variant_id`,
    values: variantId ? [variantId] : [],
  };
}

export function listOutstandingMaterialDemands(
  variantId: string,
  { page = 1, pageSize = 10, workOrderId }: OutstandingMaterialDemandFilter,
): Promise<{ total: number; items: OutstandingMaterialDemand[]; page: number; pageSize: number }> {
  const scope = workOrderId ? ' AND t.work_order_id = CAST(? AS UNSIGNED)' : '';
  const values = workOrderId ? [variantId, workOrderId] : [variantId];
  const taskGroup = workOrderId ? 't.id' : 'IF(t.work_order_id IS NULL, t.id, NULL)';
  const showTask = workOrderId ? 'TRUE' : 't.work_order_id IS NULL';
  const sql = `SELECT CAST(t.work_order_id AS CHAR) AS workOrderId, w.work_order_no AS workOrderNo,
      IF(${showTask}, CAST(MIN(t.id) AS CHAR), NULL) AS taskId,
      IF(${showTask}, MIN(t.task_no), NULL) AS taskNo,
      CAST(${sumRemaining} AS CHAR) AS outstandingQuantity
    ${demandFrom} LEFT JOIN production_work_order w ON w.id = t.work_order_id
    WHERE ${activeDemand} AND ${materialCondition}${scope}
    GROUP BY t.work_order_id, w.work_order_no, ${taskGroup}`;

  return withTransaction(async (db) => {
    const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
      `SELECT COUNT(*) AS total FROM (${sql}) demand_groups`,
      values,
    );
    const total = Number(count.total);
    if (page > Math.ceil(total / pageSize)) return { total, items: [], page, pageSize };
    const [items] = await db.execute<(OutstandingMaterialDemand & RowDataPacket)[]>(
      `${sql} ORDER BY t.work_order_id IS NULL, t.work_order_id, MIN(t.id)
       LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    return { total, items, page, pageSize };
  });
}
