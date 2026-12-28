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
  readRows,
  scopeFor,
  taskSource,
  scheduleSource,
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
    `SELECT ${scheduleColumns} FROM ${scheduleSource} WHERE ${scope.sql}`,
    scope.values,
    "CASE WHEN d.workOrderId IS NOT NULL THEN 1 WHEN d.status='doing' THEN 0 ELSE 2 END, COALESCE(d.workOrderId,d.taskId) DESC,d.taskId",
  );
  // 只汇总已通过权限和排期筛选的这一页。累计数量不受产出确认日期限制。
  const ids = page.items.flatMap((row) =>
    row.taskId && row.status !== 'cancelled' ? [row.taskId] : [],
  );
  const totals = ids.length
    ? await readRows<{ taskId: string; quantity: string }>(
        db,
        `SELECT d.taskId, COALESCE(SUM(o.quantity), 0) quantity
         FROM (SELECT id taskId, product_id productId, unit FROM production_task) d
         LEFT JOIN production_output o ON ${confirmedTaskOutput}
         WHERE d.taskId IN (${ids.map(() => 'CAST(? AS UNSIGNED)').join(',')}) AND d.productId IS NOT NULL
         GROUP BY d.taskId`,
        ids,
      )
    : [];
  const quantities = new Map(totals.map((row) => [row.taskId, Number(row.quantity)]));
  return {
    ...page,
    items: page.items.map((row) => ({
      ...scheduleItem(row),
      outputQuantity: row.taskId ? (quantities.get(row.taskId) ?? null) : null,
    })),
  };
}

export function options(db: PoolConnection, kind: OptionKind, query: OptionQuery) {
  const scope = scopeFor(query);
  scope.search(query.search);
  if (query.onlyInProgress)
    scope.match(`EXISTS(SELECT 1 FROM production_tracking_card c
 JOIN production_task_step s ON s.id=c.current_task_step_id AND s.task_id=c.task_id
 WHERE c.task_id=d.taskId AND c.status='in_progress')`);
  const [id, label] = {
    'work-orders': ['d.workOrderId', "CONCAT_WS(' / ',d.workOrderNo,d.productName)"],
    tasks: ['d.taskId', "CONCAT_WS(' / ',d.taskNo,d.productName,d.workOrderNo)"],
    products: ['d.productId', "CONCAT_WS(' / ',d.productCode,d.productName)"],
  }[kind];
  const source = kind === 'tasks' ? taskSource : scheduleSource;
  return paged<DashboardOption>(
    db,
    query,
    `SELECT ${id} id,MAX(${label}) label FROM ${source}
   WHERE ${scope.sql} AND ${id} IS NOT NULL GROUP BY ${id}`,
    scope.values,
    kind === 'tasks' ? "MAX(d.status='doing') DESC, d.taskId DESC" : `${id} DESC`,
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
  const sql = byDay
    ? `SELECT CONCAT(DATE(MIN(o.confirmed_at)),':',o.product_id,':',o.unit) \`key\`,
    DATE(o.confirmed_at) label,MAX(o.product_code) productCode,MAX(o.product_name) productName,o.unit,NULL plannedQuantity,
    SUM(o.quantity) outputQuantity FROM production_output o JOIN ${taskSource} ON d.taskId=o.task_id
    WHERE ${scope.sql} GROUP BY DATE(o.confirmed_at),o.product_id,o.unit`
    : `SELECT CAST(d.taskId AS CHAR) \`key\`,d.taskNo label,d.productCode,d.productName,d.unit,d.plannedQuantity,
    (SELECT COALESCE(SUM(o.quantity),0) FROM production_output o WHERE ${confirmedTaskOutput}) outputQuantity
    FROM ${taskSource} WHERE ${scope.sql} AND d.productId IS NOT NULL AND d.status<>'cancelled'`;
  const page = await paged<DashboardOutputItem>(db, query, sql, scope.values, 'label, `key`');
  return {
    ...page,
    items: page.items.map((item) => ({ ...item, outputQuantity: Number(item.outputQuantity) })),
  };
}
