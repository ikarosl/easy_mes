import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { trackingStateConflict } from '../domain/tracking.js';

export interface ReportStep {
  stepId: string | null;
  stepOrder: number | null;
  processStepId: string;
  stepCode: string;
  stepName: string;
}

export async function requireTaskReportStep(
  db: PoolConnection,
  taskId: string,
  stepId: string,
): Promise<ReportStep> {
  const [[step]] = await db.execute<(RowDataPacket & ReportStep)[]>(
    `SELECT id AS stepId, step_order AS stepOrder, process_step_id AS processStepId,
            step_code AS stepCode, step_name AS stepName
     FROM production_task_step WHERE task_id = CAST(? AS UNSIGNED) AND id = CAST(? AS UNSIGNED)`,
    [taskId, stepId],
  );
  if (!step) throw trackingStateConflict('请选择本任务工艺路线中的工序');
  return step;
}

interface ReportPerson {
  id: string;
  code: string;
  name: string;
}

export async function openTrackingWork(
  db: PoolConnection,
  cardId: string,
  stepId: string,
): Promise<void> {
  const [inserted] = await db.execute<ResultSetHeader>(
    `INSERT INTO production_work_report
      (report_type, task_id, visit_id, process_step_id, step_code, step_name, input_quantity)
     SELECT 'tracking', c.task_id, v.id, s.process_step_id, s.step_code, s.step_name, c.quantity
     FROM production_tracking_visit v
     JOIN production_tracking_card c ON c.id=v.card_id
     JOIN production_task_step s ON s.id=v.task_step_id
     WHERE v.card_id=CAST(? AS UNSIGNED) AND v.task_step_id=CAST(? AS UNSIGNED)`,
    [cardId, stepId],
  );
  if (inserted.affectedRows !== 1) throw trackingStateConflict('找不到本次到站记录，请重新扫码。');
}

export async function completeTrackingWork(
  db: PoolConnection,
  visitId: string,
  quantity: number,
  leader: ReportPerson,
  actorId: string,
): Promise<void> {
  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_work_report r JOIN production_tracking_visit v ON v.id=r.visit_id
     SET r.completed_at=v.completed_at,r.completed_by=?,r.report_leader_id=?,r.report_leader_code=?,r.report_leader_name=?,
         r.operator_id=v.operator_id,r.operator_code=v.operator_code,r.operator_name=v.operator_name
     WHERE v.id=CAST(? AS UNSIGNED) AND v.completed_at IS NOT NULL AND r.completed_at IS NULL
       AND r.reported_quantity=?`,
    [actorId, leader.id, leader.code, leader.name, visitId, quantity],
  );
  if (updated.affectedRows !== 1)
    throw trackingStateConflict('预计报工量与剩余盘量不一致，请刷新后核对。');
}

export async function recordAuxiliaryWork(
  db: PoolConnection,
  taskId: string,
  step: ReportStep,
  operator: ReportPerson,
  quantities: { inputQuantity: number; scrapQuantity: number },
  leader: ReportPerson,
  actorId: string,
): Promise<void> {
  await db.execute(
    `INSERT INTO production_work_report (
       report_leader_id, report_leader_code, report_leader_name, input_quantity, scrap_quantity, completed_by,
       report_type, task_id, auxiliary_task_step_id, process_step_id, step_code, step_name,
       operator_id, operator_code, operator_name, completed_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'auxiliary', ?, ?, ?, ?, ?, ?, ?, ?, NOW(3))`,
    [
      leader.id,
      leader.code,
      leader.name,
      quantities.inputQuantity,
      quantities.scrapQuantity,
      actorId,
      taskId,
      step.stepId,
      step.processStepId,
      step.stepCode,
      step.stepName,
      operator.id,
      operator.code,
      operator.name,
    ],
  );
}
