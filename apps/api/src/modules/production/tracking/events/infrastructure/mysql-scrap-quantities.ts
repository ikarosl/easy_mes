import { workOrderQuantityMax } from '@mes/contracts/production';
import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { trackingStateConflict } from '../../core/domain/tracking.js';
import type { LockedTrackingCard } from '../../core/infrastructure/mysql-tracking-locks.js';
import {
  completeTrackingWork,
  trackingInputQuantity,
} from '../../core/infrastructure/mysql-work-report.js';
import { invalidInput } from '../domain/tracking-events.js';
import type { TrackingPersonnelSnapshot } from './mysql-tracking-event-sql.js';

// 按实际到站记录判断。任务重新排序后，原工序在列表中的位置可能已经变化。
export const quantityBlockSql = `CASE
  WHEN a.resolution <> 'scrap' THEN NULL
  WHEN EXISTS (SELECT 1 FROM production_tracking_visit later
    WHERE later.card_id = a.card_id AND later.id > COALESCE(a.visit_id,0) AND later.completed_at IS NOT NULL)
    THEN '下一道工序已报工，不能更改原报废量。'
  WHEN EXISTS (SELECT 1 FROM production_tracking_quantity_change initial_change
    JOIN production_tracking_quantity_change recount ON recount.card_id = initial_change.card_id
      AND recount.id > initial_change.id AND recount.scenario='quantity_adjustment'
    WHERE initial_change.abnormality_id=a.id AND initial_change.scenario='scrap')
    THEN '登记后已人工复点，不能更改原报废量。'
  ELSE NULL END`;

export async function finishScrappedWork(
  db: PoolConnection,
  visitId: string,
  leader: TrackingPersonnelSnapshot,
  actorId: string,
) {
  const [finished] = await db.execute<ResultSetHeader>(
    "UPDATE production_tracking_visit SET completed_at=NOW(3),completion_kind='scrapped' WHERE id=CAST(? AS UNSIGNED) AND completed_at IS NULL",
    [visitId],
  );
  if (finished.affectedRows !== 1)
    throw trackingStateConflict('本站报工情况已变化，请刷新后核对。');
  await completeTrackingWork(db, visitId, 0, leader, actorId);
}

interface WorkRow extends RowDataPacket {
  id: string;
  visit_id: string;
  scrap_quantity: number;
  adjustment_quantity: number;
  reported_quantity: number | null;
  completion_kind: 'reported' | 'scrapped' | null;
}

export async function correctWorkQuantities(
  db: PoolConnection,
  card: LockedTrackingCard,
  workId: string | null,
  delta: number,
  leader: TrackingPersonnelSnapshot,
  actorId: string,
) {
  const [jobs] = await db.execute<WorkRow[]>(
    `SELECT r.id,r.visit_id,r.scrap_quantity,r.adjustment_quantity,r.reported_quantity,v.completion_kind
      FROM production_tracking_visit v JOIN production_work_report r ON r.visit_id=v.id
      WHERE v.card_id=CAST(? AS UNSIGNED) AND (r.id=CAST(? AS UNSIGNED) OR v.completed_at IS NULL)
      FOR UPDATE`,
    [card.id, workId],
  );
  const source = jobs.find((job) => job.id === workId);
  const pending = jobs.find((job) => job.completion_kind === null);
  if (workId && !source) throw trackingStateConflict('找不到原工序作业，请刷新后核对。');
  if (source) {
    if (
      source.reported_quantity !== null &&
      (source.reported_quantity + delta < 0 ||
        source.reported_quantity + delta > workOrderQuantityMax)
    )
      invalidInput('更正后原工序的报工量超出范围，请核对报废量。');
    await db.execute(
      'UPDATE production_work_report SET scrap_quantity=CAST(scrap_quantity AS SIGNED)-? WHERE id=CAST(? AS UNSIGNED)',
      [delta, source.id],
    );
    if (source.completion_kind === 'scrapped' && card.quantity + delta > 0) {
      // 自动结束的一盘恢复余量后，仍须由组长确认实际报工量。
      await db.execute(
        `UPDATE production_tracking_visit v JOIN production_work_report r ON r.visit_id=v.id
        SET v.completed_at=NULL,v.completion_kind=NULL,r.completed_at=NULL,r.completed_by=NULL,r.input_quantity=NULL,
            r.report_leader_id=NULL,r.report_leader_code=NULL,r.report_leader_name=NULL
        WHERE r.id=CAST(? AS UNSIGNED)`,
        [source.id],
      );
    }
  }
  const nextInput =
    pending && pending.id !== workId ? trackingInputQuantity(card.quantity + delta, pending) : null;
  if (nextInput !== null) {
    if (nextInput < 1 || nextInput > workOrderQuantityMax || card.quantity + delta === 0)
      invalidInput('更正后下一道工序将没有可报工的余量或投入量超限，请核对两道工序的报废量。');
  }
  if (pending && pending.id === workId && card.quantity + delta === 0) {
    await finishScrappedWork(db, pending.visit_id, leader, actorId);
  }
  return {
    workReportId: workId,
    previousReportedQuantity: source?.reported_quantity ?? null,
    reportedQuantity: source?.reported_quantity != null ? source.reported_quantity + delta : null,
    nextWorkReportId: pending && pending.id !== workId ? pending.id : null,
    nextInputQuantity: nextInput,
    reopened: source?.completion_kind === 'scrapped' && card.quantity + delta > 0,
  };
}
