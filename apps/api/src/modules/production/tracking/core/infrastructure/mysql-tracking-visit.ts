import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import type { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import { releaseTrayForCard } from '../../trays/infrastructure/mysql-baking-trays.js';
import type {
  AssignTrackingOperatorInput,
  CorrectTrackingReportInput,
  TrackingVisitCommandInput,
} from '../application/tracking.repository.js';
import {
  requireExecutingTrackingTask,
  trackingCardVersionConflict,
  trackingStateConflict,
  trackingVisitAuditActions,
  trackingVisitNotFound,
  type CorrectTrackingReportResult,
  type TrackingCardDetail,
  type TrackingCompletionKind,
} from '../domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTaskForVisit,
  type LockedTrackingCard,
  type LockedTrackingTask,
} from './mysql-tracking-locks.js';
import { readTrackingCard } from './mysql-tracking-query.js';
import { correctConfirmedReport } from './mysql-tracking-report-correction.js';
import { completeTrackingWork } from './mysql-work-report.js';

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
  await db.execute(
    'UPDATE production_work_report SET operator_id=?, operator_code=?, operator_name=? WHERE visit_id=CAST(? AS UNSIGNED) AND completed_at IS NULL',
    [operator.id, operator.code, operator.name, visitId],
  );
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
  await completeTrackingWork(db, visitId, card.quantity, leader, actorId);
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
  const reported = await readTrackingCard(db, card.id);
  if (reported.requiredStepsCompleted) {
    await releaseTrayForCard(db, card.id, 'required_steps_completed', actorId);
  }
  return reported;
}

export async function correctTrackingReport(
  db: PoolConnection,
  personnel: TrackingPersonnelDirectory,
  visitId: string,
  input: CorrectTrackingReportInput,
  actorId: string,
): Promise<CorrectTrackingReportResult> {
  const { card } = await lockVisitCard(db, visitId, input.version);
  const report = await correctConfirmedReport(db, personnel, card.id, visitId, input, actorId);
  await bumpCardVersion(db, card);
  return { ...report, cardVersion: card.version + 1 };
}

async function lockVisitCard(db: PoolConnection, visitId: string, version: number) {
  const task = await lockTrackingTaskForVisit(db, visitId);
  const card = await lockTrackingCard(db, task.card_id, task.id);
  if (card.version !== version) throw trackingCardVersionConflict();
  return { task, card };
}

async function lockVisitCommand(db: PoolConnection, visitId: string, version: number) {
  const { task, card } = await lockVisitCard(db, visitId, version);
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
    throw trackingStateConflict('本工序已结束，请从报工历史更正报工');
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
