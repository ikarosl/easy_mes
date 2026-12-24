import { withTransaction } from '@mes/database';
import type { RowDataPacket } from 'mysql2/promise';
import { materialDemandIssuedTotalsQuery } from '../../../inventory/allocation/public.js';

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

const demandSource = `FROM production_material_demand d
    JOIN production_material_request r ON r.id = d.request_id
    JOIN production_task t ON t.id = r.task_id`;
const workOrderJoin = 'LEFT JOIN production_work_order w ON w.id = t.work_order_id';

function demandFrom(): string {
  return `${demandSource}
    LEFT JOIN (${materialDemandIssuedTotalsQuery()}) issued ON issued.demand_id = d.id`;
}

/** 分配记录按原需求查任务和物料，包含历史需求，无需合计整行需求的领料量。 */
export function materialAllocationSourcesQuery({ includeWorkOrder = true } = {}): string {
  return `SELECT d.id AS demand_id, d.material_id, d.material_code, d.unit,
      t.id AS task_id, t.task_no, t.work_order_id${includeWorkOrder ? ', w.work_order_no' : ''}
    ${demandSource} ${includeWorkOrder ? workOrderJoin : ''}`;
}

const activeDemand =
  "d.status = 'open' AND t.status IN ('pending', 'doing') AND r.product_id = t.product_id";
const materialCondition = 'd.material_id = CAST(? AS UNSIGNED)';
const remaining =
  'GREATEST(CAST(d.requested_quantity AS SIGNED) - COALESCE(issued.issued_quantity, 0), 0)';
const sumRemaining = `SUM(${remaining})`;

/** 仓库按当前任务归属查询正式需求，查分配记录时可包含历史需求。采购只按任务查，无需关联工单。 */
export function stockMaterialDemandsQuery({
  includeClosed = false,
  includeWorkOrder = true,
} = {}): string {
  return `SELECT d.id AS demand_id, r.request_kind, d.version, d.material_id, d.material_code, d.unit,
      d.requested_quantity, COALESCE(issued.issued_quantity, 0) AS issued_quantity,
      ${remaining} AS outstanding_quantity, (${activeDemand}) AS is_active,
      t.id AS task_id, t.task_no, t.occupied_task_no, t.work_order_id,${includeWorkOrder ? ' w.work_order_no,' : ''}
      t.product_id, t.product_model, t.product_code, t.product_name
    ${demandFrom()} ${includeWorkOrder ? workOrderJoin : ''}
    ${includeClosed ? '' : `WHERE ${activeDemand} AND ${remaining} > 0`}`;
}

/** 每种物料一行，供仓库在数据库内合并余额再分页。 */
export function outstandingMaterialTotalsQuery(materialId?: string): {
  sql: string;
  values: string[];
} {
  return {
    sql: `SELECT d.material_id, ${sumRemaining} AS outstanding_quantity
          ${demandFrom()}
          WHERE ${activeDemand}${materialId ? ` AND ${materialCondition}` : ''}
          GROUP BY d.material_id`,
    values: materialId ? [materialId] : [],
  };
}

export function listOutstandingMaterialDemands(
  materialId: string,
  { page = 1, pageSize = 10, workOrderId }: OutstandingMaterialDemandFilter,
): Promise<{ total: number; items: OutstandingMaterialDemand[]; page: number; pageSize: number }> {
  const scope = workOrderId ? ' AND t.work_order_id = CAST(? AS UNSIGNED)' : '';
  const values = workOrderId ? [materialId, workOrderId] : [materialId];
  const taskGroup = workOrderId ? 't.id' : 'IF(t.work_order_id IS NULL, t.id, NULL)';
  const showTask = workOrderId ? 'TRUE' : 't.work_order_id IS NULL';
  const sql = `SELECT CAST(t.work_order_id AS CHAR) AS workOrderId, w.work_order_no AS workOrderNo,
      IF(${showTask}, CAST(MIN(t.id) AS CHAR), NULL) AS taskId,
      IF(${showTask}, MIN(t.task_no), NULL) AS taskNo,
      CAST(${sumRemaining} AS CHAR) AS outstandingQuantity
    ${demandFrom()} LEFT JOIN production_work_order w ON w.id = t.work_order_id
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
