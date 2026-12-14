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

type WorkReportSource =
  | { visitId: string }
  | { taskId: string; step: ReportStep; operator: ReportPerson };

export async function recordWorkReport(
  db: PoolConnection,
  source: WorkReportSource,
  quantity: number,
  leader: ReportPerson,
  actorId: string,
): Promise<void> {
  const values: (string | number | null)[] = [
    leader.id,
    leader.code,
    leader.name,
    quantity,
    actorId,
  ];
  let sourceSql: string;
  if ('visitId' in source) {
    sourceSql = `'tracking', s.task_id, v.id, NULL, s.process_step_id, s.step_code, s.step_name,
                 v.operator_id, v.operator_code, v.operator_name, v.completed_at
      FROM production_tracking_visit v JOIN production_task_step s ON s.id = v.task_step_id
      WHERE v.id = CAST(? AS UNSIGNED) AND v.completed_at IS NOT NULL`;
    values.push(source.visitId);
  } else {
    const { taskId, step, operator } = source;
    sourceSql = "'auxiliary', ?, NULL, ?, ?, ?, ?, ?, ?, ?, NOW(3)";
    values.push(
      taskId,
      step.stepId,
      step.processStepId,
      step.stepCode,
      step.stepName,
      operator.id,
      operator.code,
      operator.name,
    );
  }
  const [inserted] = await db.execute<ResultSetHeader>(
    `INSERT INTO production_work_report (
       report_leader_id, report_leader_code, report_leader_name, reported_quantity, completed_by,
       report_type, task_id, visit_id, auxiliary_task_step_id, process_step_id, step_code, step_name,
       operator_id, operator_code, operator_name, completed_at
     ) SELECT ?, ?, ?, ?, ?, ${sourceSql}`,
    values,
  );
  if (inserted.affectedRows !== 1) throw trackingStateConflict('找不到已完成的工序作业');
}
