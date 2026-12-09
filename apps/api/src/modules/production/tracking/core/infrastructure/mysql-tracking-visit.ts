import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import type { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import type {
  AssignTrackingOperatorInput,
  CorrectTrackingOperatorInput,
  TrackingVisitCommandInput,
} from '../application/tracking.repository.js';
import {
  requireExecutingTrackingTask,
  trackingCardVersionConflict,
  trackingOperatorCorrectionHours,
  trackingStateConflict,
  trackingVisitAuditActions,
  trackingVisitNotFound,
  type TrackingCardDetail,
  type TrackingCompletionKind,
} from '../domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTaskForVisit,
  type LockedTrackingCard,
  type LockedTrackingTask,
} from './mysql-tracking-locks.js';
import { readTrackingCard, trackingOperatorCorrectionSql } from './mysql-tracking-query.js';

interface LockedVisit extends RowDataPacket {
  task_step_id: string;
  operator_id: string | null;
  operator_code: string | null;
  operator_name: string | null;
  completed_at: string | null;
  completion_kind: TrackingCompletionKind | null;
}

export async function assignTrackingOperator(
  db: PoolConnection,
  personnel: TrackingPersonnelDirectory,
  visitId: string,
  input: AssignTrackingOperatorInput,
  actorId: string,
): Promise<TrackingCardDetail> {
  const { task, card, visit } = await lockVisitCommand(db, visitId, input.version);
  requirePendingVisit(task, card, visit);
  const leader = await personnel.requireActive(input.personnelId, db, 'leader');
  const operator = await personnel.requireActive(input.operatorId, db);
  if (visit.operator_id === operator.id) return readTrackingCard(db, card.id);

  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_tracking_visit SET operator_id = CAST(? AS UNSIGNED), operator_code = ?, operator_name = ?
     WHERE id = CAST(? AS UNSIGNED) AND completed_at IS NULL`,
    [operator.id, operator.code, operator.name, visitId],
  );
  if (updated.affectedRows !== 1) throw trackingCardVersionConflict();
  await bumpCardVersion(db, card);
  await writeTransactionalAudit(db, {
    actorId,
    action: trackingVisitAuditActions.assignOperator,
    targetId: visitId,
    before: visitOperator(visit),
    after: {
      cardId: card.id,
      operatorId: operator.id,
      operatorCode: operator.code,
      operatorName: operator.name,
      personnelId: leader.id,
      personnelCode: leader.code,
      personnelName: leader.name,
    },
  });
  return readTrackingCard(db, card.id);
}

export async function completeTrackingVisit(
  db: PoolConnection,
  personnel: TrackingPersonnelDirectory,
  visitId: string,
  input: TrackingVisitCommandInput,
  actorId: string,
): Promise<TrackingCardDetail> {
  const { task, card, visit } = await lockVisitCommand(db, visitId, input.version);
  const leader = await personnel.requireActive(input.personnelId, db, 'leader');
  if (visit.completion_kind === 'reported') return readTrackingCard(db, card.id);
  requirePendingVisit(task, card, visit);
  if (visit.operator_id === null) throw trackingStateConflict('请先选择本工序操作员');

  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_tracking_visit SET completed_at = NOW(3), completion_kind = 'reported'
     WHERE id = CAST(? AS UNSIGNED) AND completed_at IS NULL`,
    [visitId],
  );
  if (updated.affectedRows !== 1) throw trackingCardVersionConflict();
  await recordTrackingReport(db, visitId, card.quantity, leader, actorId);
  await bumpCardVersion(db, card);
  await writeTransactionalAudit(db, {
    actorId,
    action: trackingVisitAuditActions.complete,
    targetId: visitId,
    before: null,
    after: {
      cardId: card.id,
      ...visitOperator(visit),
      completionKind: 'reported',
      reportedQuantity: card.quantity,
      reportLeaderId: leader.id,
      reportLeaderCode: leader.code,
      reportLeaderName: leader.name,
    },
  });
  return readTrackingCard(db, card.id);
}

export async function recordTrackingReport(
  db: PoolConnection,
  visitId: string,
  quantity: number,
  leader: { id: string; code: string; name: string },
  actorId: string,
): Promise<void> {
  const [inserted] = await db.execute<ResultSetHeader>(
    `INSERT INTO production_work_report (
       report_type, task_id, visit_id, process_step_id, step_code, step_name,
       operator_id, operator_code, operator_name, report_leader_id, report_leader_code, report_leader_name,
       reported_quantity, completed_by, completed_at
     )
     SELECT 'tracking', s.task_id, v.id, s.process_step_id, s.step_code, s.step_name,
            v.operator_id, v.operator_code, v.operator_name, ?, ?, ?, ?, ?, v.completed_at
     FROM production_tracking_visit v JOIN production_task_step s ON s.id = v.task_step_id
     WHERE v.id = CAST(? AS UNSIGNED) AND v.completed_at IS NOT NULL`,
    [leader.id, leader.code, leader.name, quantity, actorId, visitId],
  );
  if (inserted.affectedRows !== 1) throw trackingStateConflict('找不到已完成的工序作业');
}

export async function correctTrackingOperator(
  db: PoolConnection,
  personnel: TrackingPersonnelDirectory,
  visitId: string,
  input: CorrectTrackingOperatorInput,
  actorId: string,
): Promise<TrackingCardDetail> {
  const { card, visit } = await lockVisitCommand(db, visitId, input.version);
  if (visit.completed_at === null || visit.completion_kind === null) {
    throw trackingStateConflict('只有已完工的工序作业可以更正操作员');
  }
  if (visit.operator_id === input.operatorId) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请选择不同的操作员');
  }
  const leader = await personnel.requireActive(input.personnelId, db, 'leader');
  const operator = await personnel.requireActive(input.operatorId, db);

  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_tracking_visit v JOIN production_work_report r ON r.visit_id = v.id
     SET v.operator_id = CAST(? AS UNSIGNED), v.operator_code = ?, v.operator_name = ?,
         r.operator_id = CAST(? AS UNSIGNED), r.operator_code = ?, r.operator_name = ?
     WHERE v.id = CAST(? AS UNSIGNED) AND ${trackingOperatorCorrectionSql}`,
    [operator.id, operator.code, operator.name, operator.id, operator.code, operator.name, visitId],
  );
  if (updated.affectedRows !== 2) {
    throw trackingStateConflict(
      `该工序已完工满 ${trackingOperatorCorrectionHours} 小时，只能查看记录`,
    );
  }
  await bumpCardVersion(db, card);
  await writeTransactionalAudit(db, {
    actorId,
    action: trackingVisitAuditActions.correctOperator,
    targetId: visitId,
    before: visit.operator_id === null ? null : visitOperator(visit),
    after: {
      cardId: card.id,
      operatorId: operator.id,
      operatorCode: operator.code,
      operatorName: operator.name,
      personnelId: leader.id,
      personnelCode: leader.code,
      personnelName: leader.name,
      reason: input.reason,
    },
  });
  return readTrackingCard(db, card.id);
}

async function lockVisitCommand(db: PoolConnection, visitId: string, version: number) {
  const task = await lockTrackingTaskForVisit(db, visitId);
  const card = await lockTrackingCard(db, task.card_id, task.id);
  if (card.version !== version) throw trackingCardVersionConflict();

  const [[visit]] = await db.execute<LockedVisit[]>(
    `SELECT task_step_id, operator_id, operator_code, operator_name, completed_at, completion_kind
     FROM production_tracking_visit
     WHERE id = CAST(? AS UNSIGNED) AND card_id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [visitId, card.id],
  );
  if (!visit) throw trackingVisitNotFound();
  return { task, card, visit };
}

function requirePendingVisit(
  task: LockedTrackingTask,
  card: LockedTrackingCard,
  visit: LockedVisit,
): void {
  requireExecutingTrackingTask(task.task_type, task.status);
  if (visit.completed_at !== null) {
    throw trackingStateConflict('本工序已结束，请从报工记录更正操作员');
  }
  if (
    card.status !== 'in_progress' ||
    card.quantity < 1 ||
    card.current_task_step_id !== visit.task_step_id
  ) {
    throw trackingStateConflict('只能办理追踪卡当前到站的工序，请刷新后核对');
  }
}

function visitOperator(visit: LockedVisit) {
  return {
    operatorId: visit.operator_id,
    operatorCode: visit.operator_code,
    operatorName: visit.operator_name,
  };
}

async function bumpCardVersion(db: PoolConnection, card: LockedTrackingCard): Promise<void> {
  const [updated] = await db.execute<ResultSetHeader>(
    'UPDATE production_tracking_card SET version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?',
    [card.id, card.version],
  );
  if (updated.affectedRows !== 1) throw trackingCardVersionConflict();
}
