import type { PoolConnection } from 'mysql2/promise';
import type {
  DashboardOption,
  DashboardScheduleItem,
  DashboardOutputItem,
  OptionKind,
  OptionQuery,
  ScheduleQuery,
  OutputQuery,
} from '../../application/dashboard-queries.js';
import {
  paged,
  scopeFor,
  dashboardSource,
  productLabel,
  scheduleColumns,
  scheduleItem,
  inRange,
  confirmedTaskOutput,
} from './dashboard-scope.js';

export async function schedule(db: PoolConnection, query: ScheduleQuery) {
  const scope = scopeFor(query, query);
  const page = await paged<DashboardScheduleItem>(
    db,
    query,
    `SELECT ${scheduleColumns} FROM ${dashboardSource(query, { includeEmptyOrders: true, showOrder: true })} WHERE ${scope.sql}`,
    scope.values,
    "CASE WHEN d.workOrderId IS NOT NULL THEN 1 WHEN d.status='doing' THEN 0 ELSE 2 END, COALESCE(d.workOrderId,d.taskId) DESC,d.taskId",
    `SELECT COUNT(*) total FROM ${dashboardSource(query, { includeEmptyOrders: true })} WHERE ${scope.sql}`,
  );
  return { ...page, items: page.items.map(scheduleItem) };
}

export function options(db: PoolConnection, kind: OptionKind, query: OptionQuery) {
  const scope = scopeFor(query);
  scope.search(
    {
      tasks: { taskNo: query.search },
      'work-orders': { workOrderNo: query.search },
      products: { productKeyword: query.search },
    }[kind],
  );
  if (query.onlyInProgress)
    scope.match(`EXISTS(SELECT 1 FROM production_tracking_card c
 JOIN production_task_step s ON s.id=c.current_task_step_id AND s.task_id=c.task_id
 WHERE c.task_id=d.taskId AND c.status='in_progress')`);
  if (kind === 'tasks') {
    return paged<DashboardOption>(
      db,
      query,
      `SELECT d.taskId id, d.taskNo code, CONCAT_WS(' / ',d.taskNo,${productLabel},d.workOrderNo,IF(d.status='cancelled','已取消',NULL)) label
       FROM ${dashboardSource(query, { showOrder: true })} WHERE ${scope.sql}`,
      scope.values,
      "(d.status='doing') DESC, d.taskId DESC",
      `SELECT COUNT(*) total FROM ${dashboardSource(query)} WHERE ${scope.sql}`,
    );
  }
  const orders = kind === 'work-orders';
  const id = orders ? 'd.workOrderId' : 'd.productId';
  const code = orders ? 'd.workOrderNo' : 'd.productCode';
  const where = `WHERE ${scope.sql} AND ${id} IS NOT NULL`;
  const source = (showOrder: boolean) =>
    dashboardSource(query, { includeEmptyOrders: true, showOrder });
  return paged<DashboardOption>(
    db,
    query,
    `SELECT ${id} id, MAX(${code}) code, MAX(CONCAT_WS(' / ',${code},${productLabel})) label
     FROM ${source(orders)} ${where} GROUP BY ${id}`,
    scope.values,
    `${id} DESC`,
    `SELECT COUNT(DISTINCT ${id}) total FROM ${source(orders && !!query.search)} ${where}`,
  );
}

export async function output(db: PoolConnection, query: OutputQuery) {
  const byDay = query.groupBy === 'day';
  const scope = scopeFor(query, byDay ? undefined : query, byDay);
  // 按任务与任务详情一致，按日使用登记时的产品和单位。
  if (byDay)
    scope.match(
      `o.status='confirmed' AND ${inRange('o.confirmed_at')}`,
      query.startDate,
      query.endDate,
    );
  const source = dashboardSource(query);
  const from = byDay
    ? `FROM production_output o JOIN ${source} ON d.taskId=o.task_id
      WHERE ${scope.sql} GROUP BY DATE(o.confirmed_at),o.product_id,o.unit`
    : `FROM ${source} WHERE ${scope.sql} AND d.productId IS NOT NULL AND d.status<>'cancelled'`;
  const columns = byDay
    ? `CONCAT(DATE(MIN(o.confirmed_at)),':',o.product_id,':',o.unit) \`key\`,
    DATE(o.confirmed_at) label,MAX(o.product_code) productCode,MAX(o.product_name) productName,o.unit,NULL plannedQuantity,
    SUM(o.quantity) outputQuantity`
    : `CAST(d.taskId AS CHAR) \`key\`,d.taskNo label,d.productCode,d.productName,d.unit,d.plannedQuantity,
    (SELECT COALESCE(SUM(o.quantity),0) FROM production_output o WHERE ${confirmedTaskOutput}) outputQuantity`;
  const page = await paged<DashboardOutputItem>(
    db,
    query,
    `SELECT ${columns} ${from}`,
    scope.values,
    'label, `key`',
    byDay
      ? `SELECT COUNT(*) total FROM (SELECT 1 ${from}) daily_totals`
      : `SELECT COUNT(*) total ${from}`,
  );
  return {
    ...page,
    items: page.items.map((item) => ({ ...item, outputQuantity: Number(item.outputQuantity) })),
  };
}
