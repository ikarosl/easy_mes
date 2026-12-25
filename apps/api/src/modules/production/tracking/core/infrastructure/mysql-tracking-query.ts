import {
  trackingReportCorrectionHours,
  type TaskStatus,
  type TrackingCardStatus,
  type WorkOrderType,
} from '@mes/contracts/production';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { isCanonicalTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { parseTaskStepSopIds } from '../../../tasks/infrastructure/mysql-production-task-query.js';
import { cardReadyForOutputSql } from './mysql-tracking-output-condition.js';
import { trackingInputQuantity } from './mysql-work-report.js';
import type {
  ReportSummaryFilter,
  TrackingCardFilter,
  TrackingPage,
  TrackingPagination,
  TrackingReportFilter,
  TrackingTaskFilter,
} from '../application/tracking.repository.js';
import {
  trackingCardNotFound,
  auxiliaryCorrectionAction,
  trackingTaskNotFound,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingCompletionKind,
  type TrackingReport,
  type ProductionReport,
  type StepReportSummary,
  type AuxiliaryReport,
  type TrackingTask,
  type TrackingVisit,
  type TrackingWorkbench,
} from '../domain/tracking.js';
import { readTrackingCardVoidReasons } from './queries/mysql-tracking-card-void-query.js';

interface TrackingCardRow extends RowDataPacket {
  id: string;
  card_no: string;
  task_id: string;
  task_no: string;
  task_status: TaskStatus;
  work_order_id: string | null;
  work_order_no: string | null;
  product_id: string;
  product_code: string;
  product_name: string;
  unit: string;
  quantity: number;
  status: TrackingCardStatus;
  current_step_id: string | null;
  current_step_name: string | null;
  current_step_completed: 0 | 1 | '0' | '1';
  required_steps_completed: 0 | 1 | '0' | '1';
  abnormality_count: string;
  active_item_mark_count: string;
  scrapped_item_mark_count: string;
  cancelled_item_mark_count: string;
  personnel_id: string;
  personnel_code: string;
  personnel_name: string;
  remark: string | null;
  created_by: string;
  created_at: string;
  void_reason: string | null;
  voided_at: string | null;
  voided_by: string | null;
  version: number;
}

interface TrackingTaskRow extends RowDataPacket {
  id: string;
  task_no: string;
  task_type: WorkOrderType;
  work_order_id: string | null;
  work_order_no: string | null;
  product_id: string;
  product_code: string;
  product_name: string;
  unit: string;
  status: TaskStatus;
  planned_quantity: number;
}

interface TrackingStepRow extends RowDataPacket {
  enabled: number;
  id: string;
  step_order: number;
  step_code: string;
  step_name: string;
}

interface TrackingVisitRow extends RowDataPacket {
  id: string;
  card_id: string;
  card_no: string;
  task_id: string;
  task_no: string;
  step_id: string;
  step_order: number;
  step_code: string;
  step_name: string;
  product_id: string;
  product_code: string;
  product_name: string;
  personnel_id: string;
  personnel_code: string;
  personnel_name: string;
  operator_id: string | null;
  operator_code: string | null;
  operator_name: string | null;
  report_leader_id: string | null;
  report_leader_code: string | null;
  report_leader_name: string | null;
  arrived_at: string;
  arrived_by: string;
  completed_at: string | null;
  completed_by: string | null;
  completion_kind: TrackingCompletionKind | null;
  input_quantity: number | null;
  card_quantity: number;
  scrap_quantity: number;
  reported_quantity: number | null;
}

interface AuxiliaryReportRow extends RowDataPacket {
  product_name: string;
  latest_correction_id: string | null;
  can_correct: number;
  report_type: 'auxiliary';
  step_id: string | null;
  step_order: number | null;
  id: string;
  process_step_id: string;
  task_id: string;
  task_no: string;
  step_code: string;
  step_name: string;
  operator_id: string;
  operator_code: string;
  operator_name: string;
  report_leader_id: string;
  report_leader_code: string;
  report_leader_name: string;
  completed_at: string;
  completed_by: string;
  input_quantity: number;
  scrap_quantity: number;
  reported_quantity: number;
}

interface TrackingReportRow extends TrackingVisitRow {
  report_type: 'tracking';
  visit_id: string;
  process_step_id: string;
  card_version: number;
  can_correct: number;
}

interface TrackingSummaryRow extends RowDataPacket {
  total_count: string;
  unused_count: string;
  in_progress_count: string;
  completed_count: string;
  scrapped_count: string;
  voided_count: string;
  abnormality_count: string;
  output_quantity: string;
}

interface TrackingStepCountRow extends RowDataPacket {
  step_id: string;
  card_count: string;
}

interface TrackingReportedQuantityRow extends TrackingStepCountRow {
  quantity: string;
}

const taskColumns = `t.id, t.task_no, t.task_type, t.work_order_id, w.work_order_no,
  t.product_id, t.product_code, t.product_name, t.unit, t.status, t.planned_quantity`;
const taskFrom = 'production_task t LEFT JOIN production_work_order w ON w.id = t.work_order_id';
const reportableTask = "t.status IN ('pending','doing') AND t.task_type = 'mass_production'";
const taskKeywordFilter = `(t.task_no LIKE ? ESCAPE '!' OR w.work_order_no LIKE ? ESCAPE '!'
  OR t.product_code LIKE ? ESCAPE '!' OR t.product_name LIKE ? ESCAPE '!')`;
const cardColumns = `c.id, c.card_no, c.task_id, t.task_no, t.status AS task_status, t.work_order_id, w.work_order_no,
  COALESCE(o.product_id, t.product_id) AS product_id, COALESCE(o.product_code, t.product_code) AS product_code,
  COALESCE(o.product_name, t.product_name) AS product_name, COALESCE(o.unit, t.unit) AS unit,
  c.quantity, c.status,
  s.id AS current_step_id, s.step_name AS current_step_name,
  EXISTS (SELECT 1 FROM production_tracking_visit v WHERE v.card_id = c.id
    AND v.task_step_id = s.id AND v.completed_at IS NOT NULL) AS current_step_completed,
  (c.status = 'completed' OR (${cardReadyForOutputSql})) AS required_steps_completed,
  (SELECT COUNT(*) FROM production_tracking_abnormality a WHERE a.card_id = c.id AND a.quantity > 0) AS abnormality_count,
  (SELECT COUNT(*) FROM production_tracking_item_mark m WHERE m.card_id = c.id
    AND m.active_code IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM production_tracking_scrap_item_mark scrap WHERE scrap.item_mark_id = m.id
    )) AS active_item_mark_count,
  (SELECT COUNT(*) FROM production_tracking_item_mark m
    JOIN production_tracking_scrap_item_mark scrap ON scrap.item_mark_id = m.id
    WHERE m.card_id = c.id) AS scrapped_item_mark_count,
  (SELECT COUNT(*) FROM production_tracking_item_mark m WHERE m.card_id = c.id
    AND m.active_code IS NULL) AS cancelled_item_mark_count,
  c.personnel_id, c.personnel_code, c.personnel_name, c.remark, c.created_by, c.created_at,
  c.void_reason, c.voided_at, c.voided_by, c.version`;
const cardFrom = `production_tracking_card c
  JOIN production_task t ON t.id = c.task_id
  LEFT JOIN production_output o ON o.active_card_id = c.id
  LEFT JOIN production_work_order w ON w.id = t.work_order_id
  LEFT JOIN production_task_step s ON s.id = c.current_task_step_id AND s.task_id = c.task_id`;
const visitColumns = `v.id, v.card_id, c.card_no, c.quantity AS card_quantity, c.task_id, t.task_no, v.task_step_id AS step_id,
  s.step_order, s.step_code, s.step_name, t.product_id, t.product_code, t.product_name,
  v.personnel_id, v.personnel_code, v.personnel_name, v.operator_id, v.operator_code, v.operator_name,
  r.report_leader_id, r.report_leader_code, r.report_leader_name, v.arrived_at, v.arrived_by,
  v.completed_at, r.completed_by, v.completion_kind, r.input_quantity, r.scrap_quantity, IF(v.completed_at IS NULL,NULL,r.reported_quantity) AS reported_quantity`;
const visitFrom = `production_tracking_visit v
  JOIN production_tracking_card c ON c.id = v.card_id
  JOIN production_task t ON t.id = c.task_id
  JOIN production_task_step s ON s.id = v.task_step_id AND s.task_id = c.task_id
  JOIN production_work_report r ON r.visit_id = v.id`;
export const trackingReportCorrectionSql = `v.completion_kind IN ('reported', 'scrapped')
  AND v.completed_at > DATE_SUB(NOW(3), INTERVAL ${trackingReportCorrectionHours} HOUR)`;

export async function listTrackingCards(
  db: PoolConnection,
  filter: TrackingCardFilter,
): Promise<TrackingPage<TrackingCard>> {
  const conditions: string[] = [];
  const values: string[] = [];
  applyFilter(conditions, values, 'c.task_id = CAST(? AS UNSIGNED)', filter.taskId);
  applyFilter(conditions, values, 'c.current_task_step_id = CAST(? AS UNSIGNED)', filter.stepId);
  applyFilter(conditions, values, 'c.status = ?', filter.status);
  applyFilter(
    conditions,
    values,
    `EXISTS (SELECT 1 FROM production_tracking_abnormality a
             WHERE a.card_id = c.id AND a.quantity > 0 AND a.resolution = ?)`,
    filter.abnormalityResolution,
  );
  if (filter.keyword) {
    if (isCanonicalTrackingCardNo(filter.keyword)) {
      conditions.push('c.card_no = ?');
      values.push(filter.keyword);
    } else {
      const keyword = searchPattern(filter.keyword);
      conditions.push(`(c.card_no LIKE ? ESCAPE '!' OR t.task_no LIKE ? ESCAPE '!'
        OR w.work_order_no LIKE ? ESCAPE '!' OR COALESCE(o.product_code, t.product_code) LIKE ? ESCAPE '!'
        OR COALESCE(o.product_name, t.product_name) LIKE ? ESCAPE '!')`);
      values.push(keyword, keyword, keyword, keyword, keyword);
    }
  }
  const page = await readTrackingPage<TrackingCardRow>(
    db,
    filter,
    cardColumns,
    cardFrom,
    conditions,
    values,
    'c.created_at DESC, c.id DESC',
  );
  const labels = await readAbnormalityLabels(
    db,
    page.items.map((card) => card.id),
  );
  return { ...page, items: page.items.map((row) => mapCard(row, labels)) };
}

export async function listTrackingTaskOptions(
  db: PoolConnection,
  filter: TrackingTaskFilter,
): Promise<TrackingPage<TrackingTask>> {
  const conditions: string[] = [];
  const values: string[] = [];
  conditions.push('t.released_at IS NOT NULL');
  if (filter.scope === 'auxiliary') conditions.push(reportableTask);
  if (filter.scope === 'active')
    conditions.push("t.status = 'doing' AND t.task_type = 'mass_production'");
  if (filter.keyword) {
    const keyword = searchPattern(filter.keyword);
    conditions.push(taskKeywordFilter);
    values.push(keyword, keyword, keyword, keyword);
  }
  const page = await readTrackingPage<TrackingTaskRow>(
    db,
    filter,
    taskColumns,
    taskFrom,
    conditions,
    values,
    't.created_at DESC, t.id DESC',
  );
  return { ...page, items: page.items.map(mapTask) };
}

interface ReportSummaryRow extends RowDataPacket {
  report_date: string;
  task_id: string;
  task_no: string;
  product_name: string;
  step_id: string | null;
  step_order: number | null;
  process_step_id: string;
  step_code: string;
  step_name: string;
  operator_id: string | null;
  operator_code: string | null;
  operator_name: string | null;
  input_quantity: string;
  scrap_quantity: string;
  tracking_count: string;
  tracking_quantity: string;
  auxiliary_count: string;
  auxiliary_quantity: string;
}

export async function readReportSummary(
  db: PoolConnection,
  filter: ReportSummaryFilter,
): Promise<StepReportSummary[]> {
  const { conditions, values } = reportConditions(filter);
  const [rows] = await db.execute<ReportSummaryRow[]>(
    `SELECT DATE_FORMAT(d.completed_at, '%Y-%m-%d') AS report_date,
            d.task_id, t.task_no, t.product_name, d.step_id, s.step_order,
            d.process_step_id, d.step_code, d.step_name,
            d.operator_id, d.operator_code, d.operator_name,
            d.input_quantity, d.scrap_quantity, d.tracking_count, d.tracking_quantity, d.auxiliary_count, d.auxiliary_quantity
     FROM (
       SELECT r.id, r.completed_at, r.task_id, COALESCE(v.task_step_id, r.auxiliary_task_step_id) AS step_id,
              r.process_step_id, r.step_code, r.step_name, r.operator_id, r.operator_code, r.operator_name,
              SUM(r.input_quantity) OVER reports AS input_quantity,
              SUM(r.scrap_quantity) OVER reports AS scrap_quantity,
              ROW_NUMBER() OVER (reports ORDER BY r.completed_at DESC, r.id DESC) AS report_rank,
              SUM(r.report_type = 'tracking') OVER reports AS tracking_count,
              SUM(IF(r.report_type = 'tracking', r.reported_quantity, 0)) OVER reports AS tracking_quantity,
              SUM(r.report_type = 'auxiliary') OVER reports AS auxiliary_count,
              SUM(IF(r.report_type = 'auxiliary', r.reported_quantity, 0)) OVER reports AS auxiliary_quantity
       FROM production_work_report r
       LEFT JOIN production_tracking_visit v ON v.id = r.visit_id
       WHERE ${conditions.join(' AND ')}
       WINDOW reports AS (PARTITION BY DATE(r.completed_at), r.task_id, COALESCE(v.task_step_id, r.auxiliary_task_step_id),
                                       r.process_step_id, r.operator_id)
     ) d
     JOIN production_task t ON t.id = d.task_id
     LEFT JOIN production_task_step s ON s.id = d.step_id
     WHERE d.report_rank = 1
     ORDER BY d.completed_at DESC, d.id DESC`,
    values,
  );
  return rows.map((row) => ({
    reportDate: row.report_date,
    taskId: row.task_id,
    taskNo: row.task_no,
    productName: row.product_name,
    stepId: row.step_id,
    stepOrder: row.step_order,
    processStepId: row.process_step_id,
    stepCode: row.step_code,
    stepName: row.step_name,
    operatorId: row.operator_id,
    operatorCode: row.operator_code,
    operatorName: row.operator_name,
    inputQuantity: Number(row.input_quantity),
    scrapQuantity: Number(row.scrap_quantity),
    trackingCount: Number(row.tracking_count),
    trackingQuantity: Number(row.tracking_quantity),
    auxiliaryCount: Number(row.auxiliary_count),
    auxiliaryQuantity: Number(row.auxiliary_quantity),
  }));
}

export const auxiliaryCorrectionWindowSql = `r.completed_at > DATE_SUB(NOW(3), INTERVAL ${trackingReportCorrectionHours} HOUR)`;
export const latestAuxiliaryCorrectionSql = `SELECT MAX(l.id) FROM operation_log l
  WHERE l.target_id = r.id AND l.action = '${auxiliaryCorrectionAction}'`;

const reportColumns = `r.id, r.report_type, r.visit_id, r.task_id, t.task_no,
  r.process_step_id, r.step_code, r.step_name, r.operator_id, r.operator_code, r.operator_name,
  r.report_leader_id, r.report_leader_code, r.report_leader_name,
  r.completed_at, r.completed_by, r.input_quantity, r.scrap_quantity, r.reported_quantity,
  t.product_id, t.product_code, t.product_name, v.card_id, c.card_no, c.quantity AS card_quantity, c.version AS card_version,
  s.id AS step_id, s.step_order, v.personnel_id, v.personnel_code, v.personnel_name,
  IF(r.report_type = 'tracking', (${trackingReportCorrectionSql}), (${auxiliaryCorrectionWindowSql})) AS can_correct,
  IF(r.report_type = 'auxiliary', (${latestAuxiliaryCorrectionSql}), NULL) AS latest_correction_id,
  v.arrived_at, v.arrived_by, v.completion_kind`;
const reportFrom = `production_work_report r
  JOIN production_task t ON t.id = r.task_id
  LEFT JOIN production_tracking_visit v ON v.id = r.visit_id
  LEFT JOIN production_tracking_card c ON c.id = v.card_id
  LEFT JOIN production_task_step s ON s.id = COALESCE(v.task_step_id, r.auxiliary_task_step_id)`;

function reportConditions(filter: ReportSummaryFilter) {
  const conditions = ['r.completed_at IS NOT NULL'];
  const values: string[] = [];
  if (filter.hasScrap !== undefined)
    conditions.push(filter.hasScrap ? 'r.scrap_quantity > 0' : 'r.scrap_quantity = 0');
  applyFilter(conditions, values, 'r.report_type = ?', filter.reportType);
  applyFilter(conditions, values, 'r.task_id = CAST(? AS UNSIGNED)', filter.taskId);
  applyFilter(conditions, values, 'r.completed_at >= ?', filter.startDate);
  applyFilter(conditions, values, "r.completed_at <= CONCAT(?, ' 23:59:59.999')", filter.endDate);
  return { conditions, values };
}

export async function listTrackingReports(
  db: PoolConnection,
  filter: TrackingReportFilter,
): Promise<TrackingPage<ProductionReport>> {
  const { conditions, values } = reportConditions(filter);
  applyFilter(conditions, values, 'r.operator_id = CAST(? AS UNSIGNED)', filter.operatorId);
  if (filter.unassignedOperator !== undefined)
    conditions.push(
      filter.unassignedOperator ? 'r.operator_id IS NULL' : 'r.operator_id IS NOT NULL',
    );
  applyFilter(conditions, values, 'r.process_step_id = CAST(? AS UNSIGNED)', filter.processStepId);
  if (filter.standaloneStep !== undefined)
    conditions.push(filter.standaloneStep ? 's.id IS NULL' : 's.id IS NOT NULL');
  applyFilter(conditions, values, 's.id = CAST(? AS UNSIGNED)', filter.stepId);
  applyFilter(conditions, values, 'v.personnel_id = CAST(? AS UNSIGNED)', filter.personnelId);
  for (const [prefix, keyword] of [
    ['step', filter.stepKeyword],
    ['operator', filter.operatorKeyword],
    ['report_leader', filter.leaderKeyword],
  ] as const) {
    if (!keyword) continue;
    conditions.push(`(r.${prefix}_code LIKE ? ESCAPE '!' OR r.${prefix}_name LIKE ? ESCAPE '!')`);
    const pattern = searchPattern(keyword);
    values.push(pattern, pattern);
  }
  const page = await readTrackingPage<TrackingReportRow | AuxiliaryReportRow>(
    db,
    filter,
    reportColumns,
    reportFrom,
    conditions,
    values,
    'r.completed_at DESC, r.id DESC',
  );
  return {
    ...page,
    items: page.items.map((row) =>
      row.report_type === 'tracking' ? mapReport(row) : mapAuxiliaryReport(row),
    ),
  };
}

function mapAuxiliaryReport(row: AuxiliaryReportRow): AuxiliaryReport {
  return {
    reportType: 'auxiliary',
    stepId: row.step_id,
    stepOrder: row.step_order,
    latestCorrectionId: row.latest_correction_id,
    canCorrect: Number(row.can_correct) === 1,
    id: row.id,
    taskId: row.task_id,
    taskNo: row.task_no,
    productName: row.product_name,
    processStepId: row.process_step_id,
    stepCode: row.step_code,
    stepName: row.step_name,
    operatorId: row.operator_id,
    operatorCode: row.operator_code,
    operatorName: row.operator_name,
    reportLeaderId: row.report_leader_id,
    reportLeaderCode: row.report_leader_code,
    reportLeaderName: row.report_leader_name,
    inputQuantity: row.input_quantity,
    scrapQuantity: row.scrap_quantity,
    reportedQuantity: row.reported_quantity,
    completedBy: row.completed_by,
    completedAt: beijingWallDateTimeToISOString(row.completed_at),
  };
}

export async function readTrackingCard(
  db: PoolConnection,
  cardId: string,
): Promise<TrackingCardDetail> {
  const [card] = await readTrackingCards(db, [cardId]);
  if (!card) throw trackingCardNotFound();
  return card;
}

export async function readTrackingCards(
  db: PoolConnection,
  cardIds: readonly string[],
): Promise<TrackingCardDetail[]> {
  if (cardIds.length === 0) return [];
  const [cards] = await db.execute<TrackingCardRow[]>(
    `SELECT ${cardColumns} FROM ${cardFrom} WHERE c.id IN (${idPlaceholders(cardIds)})`,
    [...cardIds],
  );
  const [visits] = await db.execute<TrackingVisitRow[]>(
    `SELECT ${visitColumns} FROM ${visitFrom} WHERE v.card_id IN (${idPlaceholders(cardIds)})
     ORDER BY v.card_id, v.arrived_at, v.id`,
    [...cardIds],
  );
  const labels = await readAbnormalityLabels(db, cardIds);
  const voidBlockedReasons = await readTrackingCardVoidReasons(db, cardIds);
  const history = groupBy(visits.map(mapVisit), (visit) => visit.cardId);
  const cardsById = new Map(cards.map((row) => [row.id, mapCard(row, labels)]));

  return cardIds.map((id) => {
    const card = cardsById.get(id);
    const voidBlockedReason = voidBlockedReasons.get(id);
    if (!card || voidBlockedReason === undefined) throw trackingCardNotFound();
    return { ...card, voidBlockedReason, visits: history.get(id) ?? [] };
  });
}

export async function readWorkbenchSopIds(
  db: PoolConnection,
  taskId: string,
  stepId?: string,
): Promise<Map<string, string[]>> {
  interface SopRow extends RowDataPacket {
    id: string;
    sop_file_ids: unknown;
  }
  const [rows] = await db.execute<SopRow[]>(
    `SELECT s.id, s.sop_file_ids FROM production_task_step s
     JOIN production_task t ON t.id = s.task_id
     WHERE t.id = CAST(? AS UNSIGNED) AND t.released_at IS NOT NULL AND ${reportableTask}
       AND s.sop_file_ids IS NOT NULL ${stepId ? 'AND s.id = CAST(? AS UNSIGNED)' : ''}`,
    stepId ? [taskId, stepId] : [taskId],
  );
  return new Map(rows.map((row) => [row.id, parseTaskStepSopIds(row.sop_file_ids)]));
}

export async function readTrackingSteps(
  db: PoolConnection,
  taskId: string,
): Promise<TrackingStepRow[]> {
  const [steps] = await db.execute<TrackingStepRow[]>(
    `SELECT id, enabled, step_order, step_code, step_name
     FROM production_task_step WHERE task_id = CAST(? AS UNSIGNED) ORDER BY step_order, id`,
    [taskId],
  );
  return steps;
}

export async function readTrackingWorkbench(
  db: PoolConnection,
  taskId: string,
  includeSummary = true,
): Promise<TrackingWorkbench> {
  const [[taskRow]] = await db.execute<TrackingTaskRow[]>(
    `SELECT ${taskColumns} FROM ${taskFrom} WHERE t.id = CAST(? AS UNSIGNED) AND t.released_at IS NOT NULL`,
    [taskId],
  );
  if (!taskRow) throw trackingTaskNotFound();
  const task = mapTask(taskRow);
  const steps = await readTrackingSteps(db, taskId);
  const [current] = await db.execute<TrackingStepCountRow[]>(
    `SELECT v.task_step_id AS step_id, COUNT(*) AS card_count
     FROM production_tracking_card c JOIN production_tracking_visit v
       ON v.card_id = c.id AND v.task_step_id = c.current_task_step_id
     WHERE c.task_id = CAST(? AS UNSIGNED) AND c.status = 'in_progress' AND v.completed_at IS NULL
     GROUP BY v.task_step_id`,
    [taskId],
  );
  const [completed] = await db.execute<TrackingReportedQuantityRow[]>(
    `SELECT v.task_step_id AS step_id, COUNT(*) AS card_count, SUM(r.reported_quantity) AS quantity
     FROM production_work_report r JOIN production_tracking_visit v ON v.id = r.visit_id
     WHERE r.task_id = CAST(? AS UNSIGNED) AND r.report_type = 'tracking' AND r.completed_at IS NOT NULL
     GROUP BY v.task_step_id`,
    [taskId],
  );
  const currentCounts = new Map(current.map((row) => [row.step_id, Number(row.card_count)]));
  const completedByStep = new Map(completed.map((row) => [row.step_id, row]));
  const workbench: TrackingWorkbench = {
    task,
    steps: steps.map((step) => {
      const totals = completedByStep.get(step.id);
      return {
        id: step.id,
        enabled: step.enabled === 1,
        stepOrder: step.step_order,
        stepCode: step.step_code,
        stepName: step.step_name,
        currentCardCount: currentCounts.get(step.id) ?? 0,
        completedCardCount: Number(totals?.card_count ?? 0),
        reportedQuantity: Number(totals?.quantity ?? 0),
      };
    }),
  };
  if (!includeSummary) return workbench;

  const [[summary]] = await db.execute<TrackingSummaryRow[]>(
    `SELECT COUNT(*) AS total_count, COALESCE(SUM(status = 'unused'), 0) AS unused_count,
       COALESCE(SUM(status = 'in_progress'), 0) AS in_progress_count,
       COALESCE(SUM(status = 'completed'), 0) AS completed_count,
       COALESCE(SUM(status = 'scrapped'), 0) AS scrapped_count,
       COALESCE(SUM(status = 'voided'), 0) AS voided_count,
       (SELECT COALESCE(SUM(o.quantity), 0) FROM production_output o
        WHERE o.task_id = CAST(? AS UNSIGNED) AND o.product_id = CAST(? AS UNSIGNED)
          AND o.unit = ? AND o.status = 'confirmed') AS output_quantity,
       (SELECT COUNT(*) FROM production_tracking_abnormality a
        JOIN production_tracking_card ac ON ac.id = a.card_id
        WHERE ac.task_id = CAST(? AS UNSIGNED) AND a.quantity > 0) AS abnormality_count
     FROM production_tracking_card WHERE task_id = CAST(? AS UNSIGNED)`,
    [taskId, task.productId, task.unit, taskId, taskId],
  );
  return {
    ...workbench,
    summary: {
      totalCardCount: Number(summary.total_count),
      unusedCardCount: Number(summary.unused_count),
      inProgressCardCount: Number(summary.in_progress_count),
      completedCardCount: Number(summary.completed_count),
      scrappedCardCount: Number(summary.scrapped_count),
      voidedCardCount: Number(summary.voided_count),
      abnormalityCount: Number(summary.abnormality_count),
      availableQuantity: Number(summary.output_quantity),
    },
  };
}

async function readAbnormalityLabels(
  db: PoolConnection,
  cardIds: readonly string[],
): Promise<Map<string, Set<string>>> {
  if (cardIds.length === 0) return new Map();
  interface LabelRow extends RowDataPacket {
    card_id: string;
    label: string;
  }
  const [rows] = await db.execute<LabelRow[]>(
    `SELECT a.card_id, l.label FROM production_tracking_abnormality a
     JOIN production_tracking_abnormality_label_assignment al ON al.abnormality_id = a.id
     JOIN production_tracking_abnormality_label l ON l.id = al.label_id
     WHERE a.quantity > 0 AND a.card_id IN (${idPlaceholders(cardIds)}) ORDER BY a.id, al.label_order`,
    [...cardIds],
  );
  const labels = groupBy(rows, (row) => row.card_id);
  return new Map(
    [...labels].map(([cardId, values]) => [cardId, new Set(values.map(({ label }) => label))]),
  );
}

function mapCard(
  row: TrackingCardRow,
  labels: ReadonlyMap<string, ReadonlySet<string>>,
): TrackingCard {
  return {
    id: row.id,
    cardNo: row.card_no,
    taskId: row.task_id,
    taskNo: row.task_no,
    taskStatus: row.task_status,
    workOrderId: row.work_order_id,
    workOrderNo: row.work_order_no,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    unit: row.unit,
    quantity: row.quantity,
    status: row.status,
    currentStepId: row.current_step_id,
    currentStepName: row.current_step_name,
    currentStepCompleted: Number(row.current_step_completed) === 1,
    requiredStepsCompleted: Number(row.required_steps_completed) === 1,
    abnormalityCount: Number(row.abnormality_count),
    abnormalityLabels: [...(labels.get(row.id) ?? [])],
    activeItemMarkCount: Number(row.active_item_mark_count),
    scrappedItemMarkCount: Number(row.scrapped_item_mark_count),
    cancelledItemMarkCount: Number(row.cancelled_item_mark_count),
    personnelId: row.personnel_id,
    personnelCode: row.personnel_code,
    personnelName: row.personnel_name,
    remark: row.remark,
    createdBy: row.created_by,
    createdAt: beijingWallDateTimeToISOString(row.created_at),
    voidReason: row.void_reason,
    voidedAt: row.voided_at === null ? null : beijingWallDateTimeToISOString(row.voided_at),
    voidedBy: row.voided_by,
    version: row.version,
  };
}

function mapVisit(row: TrackingVisitRow): TrackingVisit {
  return {
    id: row.id,
    cardId: row.card_id,
    cardNo: row.card_no,
    taskId: row.task_id,
    taskNo: row.task_no,
    stepId: row.step_id,
    stepOrder: row.step_order,
    stepCode: row.step_code,
    stepName: row.step_name,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    personnelId: row.personnel_id,
    personnelCode: row.personnel_code,
    personnelName: row.personnel_name,
    operatorId: row.operator_id,
    operatorCode: row.operator_code,
    operatorName: row.operator_name,
    reportLeaderId: row.report_leader_id,
    reportLeaderCode: row.report_leader_code,
    reportLeaderName: row.report_leader_name,
    arrivedAt: beijingWallDateTimeToISOString(row.arrived_at),
    arrivedBy: row.arrived_by,
    completedAt:
      row.completed_at === null ? null : beijingWallDateTimeToISOString(row.completed_at),
    completedBy: row.completed_by,
    completionKind: row.completion_kind,
    inputQuantity: row.input_quantity ?? trackingInputQuantity(row.card_quantity, row),
    scrapQuantity: row.scrap_quantity,
    reportedQuantity: row.reported_quantity,
  };
}

function mapReport(row: TrackingReportRow): TrackingReport {
  const visit = mapVisit(row);
  const { completedAt, completedBy, reportedQuantity } = visit;
  if (completedAt === null || completedBy === null || reportedQuantity === null) {
    throw new Error('已完成的工序报工记录缺少事实快照');
  }
  return {
    ...visit,
    reportType: 'tracking',
    visitId: row.visit_id,
    processStepId: row.process_step_id,
    completedAt,
    completedBy,
    reportedQuantity,
    cardVersion: row.card_version,
    canCorrect: Number(row.can_correct) === 1,
  };
}

function mapTask(row: TrackingTaskRow): TrackingTask {
  return {
    id: row.id,
    taskNo: row.task_no,
    taskType: row.task_type,
    workOrderId: row.work_order_id,
    workOrderNo: row.work_order_no,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    unit: row.unit,
    status: row.status,
    plannedQuantity: row.planned_quantity,
  };
}

function applyFilter(
  conditions: string[],
  values: string[],
  condition: string,
  value?: string,
): void {
  if (value !== undefined) {
    conditions.push(condition);
    values.push(value);
  }
}

function searchPattern(keyword: string): string {
  return `%${keyword.replace(/[!%_]/g, '!$&')}%`;
}

function idPlaceholders(ids: readonly string[]): string {
  return ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

export async function readTrackingPage<Row extends RowDataPacket>(
  db: PoolConnection,
  { page, pageSize }: TrackingPagination,
  columns: string,
  from: string,
  conditions: readonly string[],
  values: readonly string[],
  orderBy: string,
): Promise<TrackingPage<Row>> {
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const [[count]] = await db.execute<(RowDataPacket & { total: string })[]>(
    `SELECT COUNT(*) AS total FROM ${from} ${where}`,
    [...values],
  );
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.execute<Row[]>(
    `SELECT ${columns} FROM ${from} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { items, total, page, pageSize };
}
