import type { TaskStatus, TrackingCardStatus, WorkOrderType } from '@mes/contracts/production';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  getTrackingCardVoidBlockedReason,
  trackingCardAuditActions,
} from '../../domain/tracking.js';

type MysqlFlag = 0 | 1 | '0' | '1';

interface TrackingCardVoidRow extends RowDataPacket {
  id: string;
  task_type: WorkOrderType;
  task_status: TaskStatus;
  status: TrackingCardStatus;
  quantity: number;
  current_task_step_id: string | null;
  visit_count: string;
  has_automatic_first_arrival: MysqlFlag;
  has_completed_visit: MysqlFlag;
  has_abnormality: MysqlFlag;
  has_quantity_adjustment: MysqlFlag;
}

export async function readTrackingCardVoidReasons(
  db: PoolConnection,
  cardIds: readonly string[],
): Promise<ReadonlyMap<string, string | null>> {
  const ids = cardIds.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  const [rows] = await db.execute<TrackingCardVoidRow[]>(
    `SELECT c.id, c.status, c.quantity, c.current_task_step_id, t.task_type, t.status AS task_status,
       (SELECT COUNT(*) FROM production_tracking_visit v WHERE v.card_id = c.id) AS visit_count,
       EXISTS (SELECT 1 FROM production_tracking_visit v
         WHERE v.card_id = c.id AND v.completed_at IS NOT NULL) AS has_completed_visit,
       EXISTS (SELECT 1 FROM production_tracking_abnormality a
         WHERE a.card_id = c.id) AS has_abnormality,
       EXISTS (SELECT 1 FROM production_tracking_quantity_change q
         WHERE q.card_id = c.id AND q.scenario = 'quantity_adjustment') AS has_quantity_adjustment,
       EXISTS (SELECT 1 FROM operation_log l
         JOIN production_tracking_visit v ON v.card_id = l.target_id
         WHERE l.target_id = c.id AND l.action = ?
           AND v.task_step_id = c.current_task_step_id
           AND l.after_data->>'$.firstStepId' = CAST(v.task_step_id AS CHAR)) AS has_automatic_first_arrival
     FROM production_tracking_card c
     JOIN production_task t ON t.id = c.task_id
     WHERE c.id IN (${ids})`,
    [trackingCardAuditActions.create, ...cardIds],
  );

  return new Map(
    rows.map((row) => [
      row.id,
      getTrackingCardVoidBlockedReason({
        taskType: row.task_type,
        taskStatus: row.task_status,
        status: row.status,
        quantity: row.quantity,
        currentStepId: row.current_task_step_id,
        visitCount: Number(row.visit_count),
        hasAutomaticFirstArrival: Number(row.has_automatic_first_arrival) === 1,
        hasCompletedVisit: Number(row.has_completed_visit) === 1,
        hasAbnormality: Number(row.has_abnormality) === 1,
        hasQuantityAdjustment: Number(row.has_quantity_adjustment) === 1,
      }),
    ]),
  );
}
