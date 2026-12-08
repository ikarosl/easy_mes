import type { TaskStatus, TrackingCardStatus, WorkOrderType } from '@mes/contracts/production';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  trackingCardNotFound,
  trackingTaskNotFound,
  trackingVisitNotFound,
} from '../domain/tracking.js';

export interface LockedTrackingTask extends RowDataPacket {
  id: string;
  task_no: string;
  task_type: WorkOrderType;
  status: TaskStatus;
  unit: string;
}

export interface LockedTrackingCard extends RowDataPacket {
  id: string;
  task_id: string;
  card_no: string;
  quantity: number;
  status: TrackingCardStatus;
  current_task_step_id: string | null;
  version: number;
}

const taskColumns = 't.id, t.task_no, t.task_type, t.status, t.unit';

export async function lockTrackingTask(
  db: PoolConnection,
  taskId: string,
): Promise<LockedTrackingTask> {
  const [[task]] = await db.execute<LockedTrackingTask[]>(
    `SELECT ${taskColumns} FROM production_task t WHERE t.id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [taskId],
  );
  if (!task) throw trackingTaskNotFound();
  return task;
}

export async function lockTrackingTaskForCard(
  db: PoolConnection,
  cardId: string,
): Promise<LockedTrackingTask> {
  const [[task]] = await db.execute<LockedTrackingTask[]>(
    `SELECT ${taskColumns}
     FROM production_tracking_card c JOIN production_task t ON t.id = c.task_id
     WHERE c.id = CAST(? AS UNSIGNED) FOR UPDATE OF t`,
    [cardId],
  );
  if (!task) throw trackingCardNotFound();
  return task;
}

export async function lockTrackingTaskForVisit(
  db: PoolConnection,
  visitId: string,
): Promise<LockedTrackingTask & { card_id: string }> {
  const [[task]] = await db.execute<(LockedTrackingTask & { card_id: string })[]>(
    `SELECT ${taskColumns}, c.id AS card_id
     FROM production_tracking_visit v JOIN production_tracking_card c ON c.id = v.card_id
     JOIN production_task t ON t.id = c.task_id
     WHERE v.id = CAST(? AS UNSIGNED) FOR UPDATE OF t`,
    [visitId],
  );
  if (!task) throw trackingVisitNotFound();
  return task;
}

/** 调用方先锁定任务，再锁定该任务的追踪卡。 */
export async function lockTrackingCard(
  db: PoolConnection,
  cardId: string,
  taskId: string,
): Promise<LockedTrackingCard> {
  const [[membership]] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM production_tracking_card
     WHERE id = CAST(? AS UNSIGNED) AND task_id = CAST(? AS UNSIGNED)`,
    [cardId, taskId],
  );
  if (!membership) throw trackingCardNotFound();

  const [[card]] = await db.execute<LockedTrackingCard[]>(
    `SELECT id, task_id, card_no, quantity, status, current_task_step_id, version
     FROM production_tracking_card WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [cardId],
  );
  if (!card) throw trackingCardNotFound();
  return card;
}
