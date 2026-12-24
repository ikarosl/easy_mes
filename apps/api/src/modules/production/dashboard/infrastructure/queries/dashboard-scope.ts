import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { businessNumberPrefix } from '../../../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../../../common/persistence/mysql-search.js';
import type {
  WorkOrderPage,
  WorkOrderPagination,
} from '../../../application/ports/work-order.repository.js';
import { resolvePagination } from '../../../application/work-order.service.js';
import type {
  DashboardFilter,
  DashboardScheduleItem,
  DashboardRange,
  OptionQuery,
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
  countSql = `SELECT COUNT(*) total FROM (${sql}) matches_found`,
): Promise<WorkOrderPage<T>> {
  const { page, pageSize } = resolvePagination(query);
  const [count] = await readRows<{ total: string }>(db, countSql, values);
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

// 排期和工单、产品候选还要列出未建任务的工单。指定任务条件后，这些工单不会命中。
const emptyOrders = `UNION ALL
  SELECT w.id,w.work_order_no,w.plan_start_date,w.plan_end_date,
    NULL,NULL,NULL,NULL,w.product_id,w.product_name,w.product_code,w.unit,NULL,NULL,NULL,
    w.planned_quantity,w.plan_start_date,w.plan_end_date,NULL,NULL
  FROM production_work_order w WHERE NOT EXISTS
    (SELECT 1 FROM production_task t WHERE t.work_order_id=w.id)`;

export function dashboardSource(
  query: OptionQuery,
  { includeEmptyOrders = false, showOrder = false } = {},
) {
  const needOrder = showOrder || query.workOrderNo;
  const needsTask =
    query.taskId ||
    query.taskNo ||
    query.productModel ||
    query.status ||
    query.onlyInProgress ||
    query.visibility?.scope === 'assigned';
  // 仅查看已下达任务时，任务号可用占号索引。其他范围还可能看到已释放号码的草稿。
  const taskNo = query.visibility?.scope === 'released' ? 't.occupied_task_no' : 't.task_no';
  return `(SELECT t.work_order_id workOrderId,
    ${needOrder ? 'w.work_order_no' : 'NULL'} workOrderNo,
    ${needOrder ? 'w.plan_start_date' : 'NULL'} workOrderPlanStartDate,
    ${needOrder ? 'w.plan_end_date' : 'NULL'} workOrderPlanEndDate,
    t.id taskId,${taskNo} taskNo,t.status,t.route_code routeCode,
    t.product_id productId,t.product_name productName,t.product_code productCode,COALESCE(t.unit,'') unit,
    t.owner_id ownerId,t.released_at releasedAt,t.product_model productModel,
    t.planned_quantity plannedQuantity,t.plan_start_date planStartDate,t.plan_end_date planEndDate,
    t.started_at startedAt,COALESCE(t.completed_at,t.cancelled_at) endedAt
    FROM production_task t ${needOrder ? 'LEFT JOIN production_work_order w ON w.id=t.work_order_id' : ''}
    ${includeEmptyOrders && !needsTask ? emptyOrders : ''}) d`;
}

export const taskSource = dashboardSource({}, { showOrder: true });
// 未关联产品时显示型号，按产品筛选仍只查真实的编码和名称。
export const productLabel = `COALESCE(d.productName,CONCAT('型号：',d.productModel),IF(d.status='draft','待关联','—'))`;
export const scheduleColumns = `d.workOrderId,d.workOrderNo,d.workOrderPlanStartDate,d.workOrderPlanEndDate,
 d.taskId,d.taskNo,d.status,${productLabel} productName,d.unit,d.plannedQuantity,d.planStartDate,d.planEndDate,d.startedAt,d.endedAt`;

export function scheduleItem(row: DashboardScheduleItem): DashboardScheduleItem {
  return {
    ...row,
    startedAt: row.startedAt && beijingWallDateTimeToISOString(row.startedAt),
    endedAt: row.endedAt && beijingWallDateTimeToISOString(row.endedAt),
  };
}

export function scopeFor(query: DashboardFilter, range?: DashboardRange, byOutput = false) {
  let where = '1=1';
  const values: Binding[] = [];
  const match = (condition: string, ...params: Binding[]) => {
    where += ' AND ' + condition;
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
  const search = ({ taskNo, workOrderNo, productKeyword, productModel }: DashboardFilter) => {
    where += numberFilter('d.taskNo', businessNumberPrefix.production_batch, taskNo, values);
    where += numberFilter('d.workOrderNo', businessNumberPrefix.work_order, workOrderNo, values);
    where += searchText(['d.productModel'], productModel, values);
    where += searchText(
      byOutput ? ['o.product_name', 'o.product_code'] : ['d.productName', 'd.productCode'],
      productKeyword,
      values,
    );
  };
  search(query);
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
      return where;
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
