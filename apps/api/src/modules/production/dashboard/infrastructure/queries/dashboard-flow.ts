import { beijingWallDateTimeToISOString, toBeijingISOString } from '@mes/utils';
import type { PoolConnection } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import { cardReadyForOutputSql } from '../../../tracking/core/infrastructure/mysql-tracking-output-condition.js';
import type {
  CardQuery,
  DashboardCard,
  DashboardFlow,
  DashboardRange,
  DashboardStep,
  DashboardStepReport,
  StepDetailsQuery,
} from '../../application/dashboard-queries.js';
import { describeAbnormalities, type AbnormalityRow } from './dashboard-abnormalities.js';
import { confirmedTaskOutput, inRange, paged, readRows } from './dashboard-scope.js';

async function taskOverview(db: PoolConnection, id: string) {
  type Overview = DashboardFlow['task'] & {
    routeCode: string | null;
    outputQuantity: string;
    unusedQuantity: string;
  };
  const [row] = await readRows<Overview>(
    db,
    `SELECT d.taskNo,d.plannedQuantity,d.unit,d.routeCode,
      (SELECT COALESCE(SUM(o.quantity),0) FROM production_output o WHERE ${confirmedTaskOutput}) outputQuantity,
      (SELECT COALESCE(SUM(c.quantity),0) FROM production_tracking_card c
       WHERE c.task_id=d.taskId AND c.status='unused') unusedQuantity
     FROM (SELECT id taskId,task_no taskNo,planned_quantity plannedQuantity,COALESCE(unit,'') unit,
                  product_id productId,route_code routeCode FROM production_task) d
     WHERE d.taskId=CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!row)
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TASK_NOT_FOUND',
      '找不到生产任务，请刷新看板后重新选择。',
    );
  const { routeCode, outputQuantity, unusedQuantity, ...task } = row;
  return {
    task,
    routeCode,
    outputQuantity: Number(outputQuantity),
    unusedQuantity: Number(unusedQuantity),
    asOf: toBeijingISOString(Date.now()),
  };
}

const currentCards = `FROM production_tracking_card c JOIN production_tracking_visit v
  ON v.card_id=c.id AND v.task_step_id=c.current_task_step_id
  WHERE c.task_id=CAST(? AS UNSIGNED) AND c.status='in_progress'`;
const pending = 'v.completed_at IS NULL';
// 顺序和随卡设置可变。是否待产出与工作台一致，不能根据最后一道工序推断。
const cardStage = `CASE WHEN ${pending} THEN 'pending'
  WHEN ${cardReadyForOutputSql} THEN 'output' ELSE 'transfer' END`;
const reportStep = 'COALESCE(v.task_step_id,r.auxiliary_task_step_id)';
const reportSource =
  'FROM production_work_report r LEFT JOIN production_tracking_visit v ON v.id=r.visit_id';
const reportFilter = `WHERE r.task_id=CAST(? AS UNSIGNED) AND ${inRange('r.completed_at')}`;
const abnormalitySource =
  'FROM production_tracking_abnormality a JOIN production_tracking_card c ON c.id=a.card_id';
const abnormalityFilter = `WHERE c.task_id=CAST(? AS UNSIGNED) AND a.quantity>0 AND ${inRange('a.created_at')}`;

export async function flow(
  db: PoolConnection,
  taskId: string,
  query: DashboardRange,
): Promise<DashboardFlow> {
  const overview = await taskOverview(db, taskId);
  const period = [taskId, query.startDate, query.endDate];
  // 分别汇总后再按任务工序关联，避免同一盘的多笔报工和异常重复计数。
  const rows = await readRows<Omit<DashboardStep, 'transferCount'>>(
    db,
    `SELECT s.id,s.step_name name,s.enabled required,s.step_order AS \`order\`,
       w.cardCount,w.quantity,w.pendingCount,w.outputCount,rp.reportedQuantity,ab.abnormalityCount
     FROM production_task_step s
     LEFT JOIN (
       SELECT c.current_task_step_id stepId,COUNT(*) cardCount,SUM(c.quantity) quantity,
              SUM(${pending}) pendingCount,SUM(${cardReadyForOutputSql}) outputCount
       ${currentCards}
       GROUP BY c.current_task_step_id
     ) w ON w.stepId=s.id
     LEFT JOIN (
       SELECT ${reportStep} stepId,SUM(r.reported_quantity) reportedQuantity
       ${reportSource} ${reportFilter}
       GROUP BY ${reportStep}
     ) rp ON rp.stepId=s.id
     LEFT JOIN (
       SELECT a.task_step_id stepId,COUNT(*) abnormalityCount
       ${abnormalitySource} ${abnormalityFilter}
       GROUP BY a.task_step_id
     ) ab ON ab.stepId=s.id
     WHERE s.task_id=CAST(? AS UNSIGNED) ORDER BY s.step_order,s.id`,
    [taskId, ...period, ...period, taskId],
  );
  const steps = rows.map((row) => {
    const cardCount = Number(row.cardCount);
    const pendingCount = Number(row.pendingCount);
    const outputCount = Number(row.outputCount);
    return {
      ...row,
      required: Boolean(row.required),
      quantity: Number(row.quantity),
      cardCount,
      pendingCount,
      outputCount,
      transferCount: cardCount - pendingCount - outputCount,
      reportedQuantity: Number(row.reportedQuantity),
      abnormalityCount: Number(row.abnormalityCount),
    };
  });
  return {
    ...overview,
    steps,
    inProgressQuantity: steps.reduce((sum, s) => sum + s.quantity, 0),
  };
}

export async function cards(db: PoolConnection, id: string, query: CardQuery) {
  const from = `${currentCards} AND c.current_task_step_id=CAST(? AS UNSIGNED)
    ${query.stage ? `AND ${cardStage}=?` : ''}`;
  const page = await paged<DashboardCard>(
    db,
    query,
    `SELECT c.id,c.card_no cardNo,c.quantity,v.arrived_at arrivedAt,v.completed_at completedAt,
       v.personnel_name personnelName,${query.stage ? 'NULL' : cardStage} stage,
       (SELECT COUNT(*) FROM production_tracking_abnormality a WHERE a.card_id=c.id AND a.quantity>0) abnormalityCount
     ${from}`,
    query.stage ? [id, query.stepId, query.stage] : [id, query.stepId],
    'v.arrived_at,c.id',
    from,
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      stage: query.stage ?? row.stage,
      arrivedAt: beijingWallDateTimeToISOString(row.arrivedAt),
      completedAt: row.completedAt && beijingWallDateTimeToISOString(row.completedAt),
      abnormalityCount: Number(row.abnormalityCount),
    })),
  };
}

export async function stepReports(db: PoolConnection, id: string, query: StepDetailsQuery) {
  const where = `${reportFilter} AND ${reportStep}=CAST(? AS UNSIGNED)`;
  const page = await paged<DashboardStepReport>(
    db,
    query,
    `SELECT r.id,v.card_id cardId,c.card_no cardNo,r.report_type reportType,r.operator_name operatorName,
       r.input_quantity inputQuantity,r.scrap_quantity scrapQuantity,r.reported_quantity reportedQuantity,
       r.completed_at completedAt
     ${reportSource} LEFT JOIN production_tracking_card c ON c.id=v.card_id ${where}`,
    [id, query.startDate, query.endDate, query.stepId],
    'r.completed_at DESC,r.id DESC',
    `${reportSource} ${where}`,
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      completedAt: beijingWallDateTimeToISOString(row.completedAt),
    })),
  };
}

export async function stepAbnormalities(db: PoolConnection, id: string, query: StepDetailsQuery) {
  const where = `${abnormalityFilter} AND a.task_step_id=CAST(? AS UNSIGNED)`;
  const page = await paged<AbnormalityRow>(
    db,
    query,
    `SELECT a.id,c.id cardId,c.card_no cardNo,a.created_at createdAt,a.resolution,a.quantity,COALESCE(t.unit,'') unit
     ${abnormalitySource} JOIN production_task t ON t.id=c.task_id ${where}`,
    [id, query.startDate, query.endDate, query.stepId],
    'a.created_at DESC,a.id DESC',
    `${abnormalitySource} ${where}`,
  );
  return describeAbnormalities(db, page);
}
