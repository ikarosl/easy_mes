import { beijingWallDateTimeToISOString, toBeijingISOString } from '@mes/utils';
import type { PoolConnection } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import type {
  DashboardCard,
  DashboardScheduleItem,
  DashboardStep,
  DashboardPeriodStep,
  DashboardPeriodVisit,
  DashboardRange,
  CardQuery,
  VisitQuery,
} from '../../application/dashboard-queries.js';
import {
  paged,
  readRows,
  taskSource,
  scheduleColumns,
  scheduleItem,
  inRange,
  confirmedTaskOutput,
} from './dashboard-scope.js';

async function taskOverview(db: PoolConnection, id: string, range?: DashboardRange) {
  const [row] = await readRows<
    DashboardScheduleItem & { routeCode: string | null; outputQuantity: string }
  >(
    db,
    `SELECT ${scheduleColumns},d.routeCode,
 (SELECT COALESCE(SUM(o.quantity),0) FROM production_output o WHERE ${confirmedTaskOutput}
 ${range ? 'AND ' + inRange('o.confirmed_at') : ''}) outputQuantity FROM ${taskSource} WHERE d.taskId=CAST(? AS UNSIGNED)`,
    range ? [range.startDate, range.endDate, id] : [id],
  );
  if (!row)
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TASK_NOT_FOUND',
      '找不到生产任务，请刷新看板后重新选择。',
    );
  const { routeCode, outputQuantity, ...task } = row;
  return {
    task: scheduleItem(task),
    routeCode,
    outputQuantity: Number(outputQuantity),
    asOf: toBeijingISOString(Date.now()),
  };
}

// 每道工序分别统计追踪卡和辅助报工，避免一张卡上的多笔异常放大报工量。
async function reports(db: PoolConnection, taskId: string, range?: DashboardRange) {
  const rows = await readRows<{ id: string; reportedQuantity: string; auxiliaryQuantity: string }>(
    db,
    `SELECT COALESCE(v.task_step_id,r.auxiliary_task_step_id) id,
 SUM(IF(r.report_type='tracking',r.reported_quantity,0)) reportedQuantity,
 SUM(IF(r.report_type='auxiliary',r.reported_quantity,0)) auxiliaryQuantity
 FROM production_work_report r LEFT JOIN production_tracking_visit v ON v.id=r.visit_id
 WHERE r.task_id=CAST(? AS UNSIGNED) AND r.completed_at IS NOT NULL
 ${range ? 'AND ' + inRange('r.completed_at') : ''} GROUP BY COALESCE(v.task_step_id,r.auxiliary_task_step_id)`,
    range ? [taskId, range.startDate, range.endDate] : [taskId],
  );
  const byStep = new Map(rows.map((row) => [row.id, row]));
  return (id: string) => {
    const row = byStep.get(id);
    return {
      reportedQuantity: Number(row?.reportedQuantity ?? 0),
      auxiliaryQuantity: Number(row?.auxiliaryQuantity ?? 0),
    };
  };
}

export async function flow(db: PoolConnection, taskId: string) {
  const overview = await taskOverview(db, taskId);
  const quantities = await reports(db, taskId);
  const rows = await readRows<DashboardStep>(
    db,
    `SELECT s.id,s.step_name name,s.enabled required,s.step_order AS \`order\`,COUNT(c.id) cardCount,COALESCE(SUM(c.quantity),0) quantity,MIN(v.arrived_at) oldestArrival
 FROM production_task_step s LEFT JOIN production_tracking_card c
 ON c.current_task_step_id=s.id AND c.task_id=s.task_id AND c.status='in_progress'
 LEFT JOIN production_tracking_visit v ON v.card_id=c.id AND v.task_step_id=s.id
 WHERE s.task_id=CAST(? AS UNSIGNED) GROUP BY s.id ORDER BY s.step_order,s.id`,
    [taskId],
  );
  const steps = rows.map((row) => ({
    ...row,
    required: Boolean(row.required),
    ...quantities(row.id),
    cardCount: Number(row.cardCount),
    quantity: Number(row.quantity),
    oldestArrival: row.oldestArrival && beijingWallDateTimeToISOString(row.oldestArrival),
  }));
  const [unused] = await readRows<{ quantity: string }>(
    db,
    "SELECT COALESCE(SUM(quantity),0) quantity FROM production_tracking_card WHERE task_id=CAST(? AS UNSIGNED) AND status='unused'",
    [taskId],
  );
  return {
    ...overview,
    steps,
    unusedQuantity: Number(unused?.quantity ?? 0),
    inProgressQuantity: steps.reduce((sum, s) => sum + s.quantity, 0),
  };
}

export async function cards(db: PoolConnection, id: string, query: CardQuery) {
  const page = await paged<DashboardCard>(
    db,
    query,
    `SELECT c.id,c.card_no cardNo,c.quantity,v.arrived_at arrivedAt,v.completed_at completedAt,v.personnel_name personnelName,
 (SELECT COUNT(*) FROM production_tracking_abnormality a WHERE a.card_id=c.id AND a.quantity>0) abnormalityCount
 FROM production_tracking_card c JOIN production_tracking_visit v ON v.card_id=c.id AND v.task_step_id=c.current_task_step_id
 WHERE c.task_id=CAST(? AS UNSIGNED) AND c.status='in_progress'
 ${query.stepId ? 'AND v.task_step_id=CAST(? AS UNSIGNED)' : ''}`,
    query.stepId ? [id, query.stepId] : [id],
    'v.arrived_at,c.id',
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      arrivedAt: beijingWallDateTimeToISOString(row.arrivedAt),
      completedAt: row.completedAt && beijingWallDateTimeToISOString(row.completedAt),
      abnormalityCount: Number(row.abnormalityCount),
    })),
  };
}

export async function periodFlow(db: PoolConnection, taskId: string, query: DashboardRange) {
  const overview = await taskOverview(db, taskId, query);
  const quantities = await reports(db, taskId, query);
  const range = [query.startDate, query.endDate];
  const anomalies = await readRows<{ stepId: string | null; count: string }>(
    db,
    `SELECT a.task_step_id stepId,COUNT(*) count FROM production_tracking_abnormality a
 JOIN production_tracking_card c ON c.id=a.card_id WHERE c.task_id=CAST(? AS UNSIGNED)
 AND a.quantity>0 AND ${inRange('a.created_at')} GROUP BY a.task_step_id`,
    [taskId, ...range],
  );
  const counts = new Map(anomalies.map((row) => [row.stepId, Number(row.count)]));
  const steps = await readRows<DashboardPeriodStep>(
    db,
    `SELECT s.id,s.step_name name,s.enabled required,s.step_order AS \`order\`,
 SUM(IF(${inRange('v.arrived_at')},1,0)) arrivedCardCount,
 SUM(IF(${inRange('v.completed_at')},1,0)) completedCardCount
 FROM production_task_step s LEFT JOIN production_tracking_visit v ON v.task_step_id=s.id
 WHERE s.task_id=CAST(? AS UNSIGNED) GROUP BY s.id ORDER BY s.step_order,s.id`,
    [...range, ...range, taskId],
  );
  return {
    ...overview,
    abnormalityCount: anomalies.reduce((sum, r) => sum + Number(r.count), 0),
    steps: steps.map((row) => ({
      ...row,
      required: Boolean(row.required),
      ...quantities(row.id),
      arrivedCardCount: Number(row.arrivedCardCount),
      completedCardCount: Number(row.completedCardCount),
      abnormalityCount: counts.get(row.id) ?? 0,
    })),
  };
}

export async function periodVisits(db: PoolConnection, id: string, query: VisitQuery) {
  const range = [query.startDate, query.endDate];
  const page = await paged<DashboardPeriodVisit>(
    db,
    query,
    `SELECT v.id,c.id cardId,c.card_no cardNo,s.step_name stepName,
 v.arrived_at arrivedAt,v.completed_at completedAt,v.personnel_name personnelName,r.reported_quantity reportedQuantity,
 ${inRange('v.arrived_at')} arrivedInPeriod,${inRange('v.completed_at')} completedInPeriod
 FROM production_tracking_visit v JOIN production_tracking_card c ON c.id=v.card_id
 JOIN production_task_step s ON s.id=v.task_step_id AND s.task_id=c.task_id
 JOIN production_work_report r ON r.visit_id=v.id
 WHERE c.task_id=CAST(? AS UNSIGNED) AND (${inRange('v.arrived_at')} OR ${inRange('v.completed_at')})
 ${query.stepId ? 'AND v.task_step_id=CAST(? AS UNSIGNED)' : ''}`,
    [...range, ...range, id, ...range, ...range, ...(query.stepId ? [query.stepId] : [])],
    'v.arrived_at DESC,v.id DESC',
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      arrivedInPeriod: Boolean(row.arrivedInPeriod),
      completedInPeriod: Boolean(row.completedInPeriod),
      arrivedAt: beijingWallDateTimeToISOString(row.arrivedAt),
      completedAt: row.completedAt && beijingWallDateTimeToISOString(row.completedAt),
      reportedQuantity: row.completedInPeriod ? row.reportedQuantity : null,
    })),
  };
}
