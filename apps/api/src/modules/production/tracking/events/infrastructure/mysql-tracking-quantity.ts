import { workOrderQuantityMax } from '@mes/contracts/production';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { trackingStateConflict } from '../../core/domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTaskForCard,
  type LockedTrackingCard,
  type LockedTrackingTask,
} from '../../core/infrastructure/mysql-tracking-locks.js';
import type {
  AdjustTrackingQuantityInput,
  TrackingCardEventResult,
} from '../application/tracking-events.repository.js';
import {
  invalidInput,
  isEditableTrackingCard,
  requireTrackingCardVersion,
} from '../domain/tracking-events.js';
import { insertedTrackingId, type TrackingPersonnelSnapshot } from './mysql-tracking-event-sql.js';
import { readOccupiedTrackingMarks } from './mysql-tracking-item-marks.js';

export async function lockCardForTrackingEvent(
  connection: PoolConnection,
  cardId: string,
  version: number,
): Promise<{ card: LockedTrackingCard; task: LockedTrackingTask }> {
  const task = await lockTrackingTaskForCard(connection, cardId);
  const card = await lockTrackingCard(connection, cardId, task.id);
  requireTrackingCardVersion(card.version, version);
  if (
    task.task_type !== 'mass_production' ||
    !isEditableTrackingCard(task.status, card.status) ||
    card.quantity < 1
  ) {
    throw trackingStateConflict('只有执行中批量任务的未使用或流转中追踪卡可以办理');
  }
  return { card, task };
}

export async function adjustTrackingQuantity(
  connection: PoolConnection,
  cardId: string,
  input: AdjustTrackingQuantityInput,
  actorId: string,
  requirePersonnel: () => Promise<TrackingPersonnelSnapshot>,
): Promise<TrackingCardEventResult> {
  const { card } = await lockCardForTrackingEvent(connection, cardId, input.version);
  if (input.quantity === card.quantity) invalidInput('请填写与当前盘量不同的数量');
  const normalCount = (await readOccupiedTrackingMarks(connection, cardId)).filter(
    (mark) => mark.scrapAbnormalityId === null,
  ).length;
  if (input.quantity < normalCount) invalidInput('更正后的盘量不能少于本卡正常绑定数');
  const personnel = await requirePersonnel();
  const [[pending]] = await connection.execute<
    (RowDataPacket & { id: string; adjustment: number })[]
  >(
    `SELECT r.id, r.adjustment_quantity AS adjustment
       FROM production_work_report r JOIN production_tracking_visit v ON v.id=r.visit_id
      WHERE v.card_id=CAST(? AS UNSIGNED) AND r.completed_at IS NULL FOR UPDATE`,
    [cardId],
  );
  if (pending) {
    const adjustment = pending.adjustment + input.quantity - card.quantity;
    if (Math.abs(adjustment) > workOrderQuantityMax)
      invalidInput('本站复点增减须在 −99,999,999 至 99,999,999 之间，请核对盘量。');
    await connection.execute(
      'UPDATE production_work_report SET adjustment_quantity=? WHERE id=CAST(? AS UNSIGNED)',
      [adjustment, pending.id],
    );
  }
  const id = await recordTrackingQuantityChange(connection, card, {
    abnormalityId: null,
    scenario: 'quantity_adjustment',
    quantity: input.quantity,
    reason: input.reason,
    personnel,
    actorId,
  });
  return { id, cardId, cardVersion: card.version + 1, currentQuantity: input.quantity };
}

export async function recordTrackingQuantityChange(
  connection: PoolConnection,
  card: LockedTrackingCard,
  change: (
    | { scenario: 'scrap'; abnormalityId: string; reason: null }
    | { scenario: 'scrap_correction'; abnormalityId: string; reason: string }
    | { scenario: 'quantity_adjustment'; abnormalityId: null; reason: string }
  ) & { quantity: number; personnel: TrackingPersonnelSnapshot; actorId: string },
): Promise<string> {
  const { abnormalityId, scenario, quantity, reason, personnel, actorId } = change;
  await connection.execute(
    `INSERT INTO production_tracking_quantity_change
       (card_id, abnormality_id, scenario, previous_quantity, quantity, reason,
        personnel_id, personnel_code, personnel_name, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      card.id,
      abnormalityId,
      scenario,
      card.quantity,
      quantity,
      reason,
      personnel.id,
      personnel.code,
      personnel.name,
      actorId,
    ],
  );
  const id = await insertedTrackingId(connection);
  const status =
    quantity === 0
      ? 'scrapped'
      : card.status === 'scrapped'
        ? card.current_task_step_id
          ? 'in_progress'
          : 'unused'
        : card.status;
  await updateTrackingCardForEvent(connection, card, quantity, status);
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'production.tracking.quantity.change',
    targetId: id,
    before: { cardId: card.id, quantity: card.quantity, status: card.status },
    after: {
      cardId: card.id,
      abnormalityId,
      scenario,
      quantity,
      status,
      reason,
      personnelId: personnel.id,
    },
  });
  return id;
}

export async function updateTrackingCardForEvent(
  connection: PoolConnection,
  card: LockedTrackingCard,
  quantity = card.quantity,
  status = card.status,
): Promise<void> {
  const [updated] = await connection.execute<ResultSetHeader>(
    `UPDATE production_tracking_card
     SET quantity = ?, status = ?, version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [quantity, status, card.id, card.version],
  );
  if (updated.affectedRows !== 1) throw new Error('追踪卡版本更新失败');
}
