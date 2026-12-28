import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type {
  WorkOrderPage,
  WorkOrderPagination,
} from '../../../application/ports/work-order.repository.js';
import { resolvePagination } from '../../../application/work-order.service.js';
import type {
  DashboardFilter,
  DashboardScheduleItem,
  DashboardRange,
} from '../../application/dashboard-queries.js';

export type Binding = string | number;
export async function readRows<T>(
  db: PoolConnection,
  sql: string,
  values: Binding[] = [],
): Promise<T[]> {
  const [rows] = await db.query<(RowDataPacket & T)[]>(sql, values);
  return rows;
}
export async function paged<T>(
  db: PoolConnection,
  query: Partial<WorkOrderPagination>,
  sql: string,
  values: Binding[],
  order: string,
  countFrom = `FROM (${sql}) matches_found`,
): Promise<WorkOrderPage<T>> {
  const { page, pageSize } = resolvePagination(query);
  const [count] = await readRows<{ total: string }>(
    db,
    `SELECT COUNT(*) total ${countFrom}`,
    values,
  );
  const total = Number(count?.total ?? 0);
  const offset = (page - 1) * pageSize;
  const items =
    offset >= total
      ? []
      : await readRows<T>(db, `${sql} ORDER BY ${order} LIMIT ? OFFSET ?`, [
          ...values,
          pageSize,
          offset,
        ]);
  return { page, pageSize, items, total };
}

// 任务自己的产品和计划优先。未关联工单的任务也保留一行。
const tasks = `SELECT w.id workOrderId,w.work_order_no workOrderNo,
  w.plan_start_date workOrderPlanStartDate,w.plan_end_date workOrderPlanEndDate,
  t.id taskId,t.task_no taskNo,t.status,t.route_code routeCode,
  t.product_id productId,COALESCE(t.product_name,CONCAT('型号：',t.product_model),IF(t.status='draft','待关联','—')) productName,t.product_code productCode,COALESCE(t.unit,'') unit,
  t.owner_id ownerId,t.released_at releasedAt,t.product_model productModel,
  t.planned_quantity plannedQuantity,t.plan_start_date planStartDate,t.plan_end_date planEndDate,
  t.started_at startedAt,COALESCE(t.completed_at,t.cancelled_at) endedAt
  FROM production_task t LEFT JOIN production_work_order w ON w.id=t.work_order_id`;
export const taskSource = `(${tasks}) d`;
export const scheduleSource = `(${tasks} UNION ALL
  SELECT w.id,w.work_order_no,w.plan_start_date,w.plan_end_date,
    NULL,NULL,NULL,NULL,w.product_id,w.product_name,w.product_code,w.unit,NULL,NULL,NULL,
    w.planned_quantity,w.plan_start_date,w.plan_end_date,NULL,NULL
  FROM production_work_order w WHERE NOT EXISTS
    (SELECT 1 FROM production_task t WHERE t.work_order_id=w.id)) d`;
export const scheduleColumns = `d.workOrderId,d.workOrderNo,d.workOrderPlanStartDate,d.workOrderPlanEndDate,
 d.taskId,d.taskNo,d.status,d.productName,d.unit,d.plannedQuantity,d.planStartDate,d.planEndDate,d.startedAt,d.endedAt`;

export function scheduleItem(row: DashboardScheduleItem): DashboardScheduleItem {
  return {
    ...row,
    startedAt: row.startedAt && beijingWallDateTimeToISOString(row.startedAt),
    endedAt: row.endedAt && beijingWallDateTimeToISOString(row.endedAt),
  };
}

export function scopeFor(query: DashboardFilter, range?: DashboardRange, byOutput = false) {
  const where = ['1=1'];
  const values: Binding[] = [];
  const match = (condition: string, ...params: Binding[]) => {
    where.push(condition);
    values.push(...params);
  };
  const product = byOutput ? 'o.product_id' : 'd.productId';
  if (query.visibility?.scope === 'assigned')
    match('d.ownerId=CAST(? AS UNSIGNED)', query.visibility.userId);
  if (query.visibility?.scope === 'released')
    match('(d.taskId IS NULL OR d.releasedAt IS NOT NULL)');
  if (query.taskId) match('d.taskId=CAST(? AS UNSIGNED)', query.taskId);
  if (query.workOrderId) match('d.workOrderId=CAST(? AS UNSIGNED)', query.workOrderId);
  if (query.productId) match(`${product}=CAST(? AS UNSIGNED)`, query.productId);
  if (query.status) match('d.status=?', query.status);
  const search = (keyword?: string) => {
    if (!keyword) return;
    const fields = [
      'd.workOrderNo',
      'd.taskNo',
      'd.productModel',
      ...(byOutput ? ['o.product_name', 'o.product_code'] : ['d.productName', 'd.productCode']),
    ];
    match(
      '(' + fields.map((field) => `INSTR(${field},?)>0`).join(' OR ') + ')',
      ...fields.map(() => keyword),
    );
  };
  search(query.keyword);
  if (range)
    match(
      `(d.planStartDate IS NULL OR d.planEndDate IS NULL
   OR (d.planStartDate<=? AND d.planEndDate>=?)
   OR (d.startedAt<DATE_ADD(?, INTERVAL 1 DAY) AND COALESCE(d.endedAt,NOW())>=?))`,
      range.endDate,
      range.startDate,
      range.endDate,
      range.startDate,
    );
  return {
    get sql() {
      return where.join(' AND ');
    },
    values,
    match,
    search,
  };
}

export const confirmedTaskOutput = `o.task_id=d.taskId AND o.status='confirmed' AND o.product_id=d.productId AND o.unit=d.unit`;
export function inRange(column: string) {
  return `(${column}>=? AND ${column}<DATE_ADD(?, INTERVAL 1 DAY))`;
}
