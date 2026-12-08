import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { TrackingPage, TrackingPagination } from '../../application/tracking.repository.js';
import {
  trackingVisitAuditActions,
  trackingVisitNotFound,
  type TrackingOperatorCorrection,
} from '../../domain/tracking.js';
import { readTrackingPage } from '../mysql-tracking-query.js';

export async function listTrackingOperatorCorrections(
  db: PoolConnection,
  visitId: string,
  pagination: TrackingPagination,
): Promise<TrackingPage<TrackingOperatorCorrection>> {
  const [[visit]] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM production_tracking_visit WHERE id = CAST(? AS UNSIGNED)',
    [visitId],
  );
  if (!visit) throw trackingVisitNotFound();

  const page = await readTrackingPage<RowDataPacket & TrackingOperatorCorrection>(
    db,
    pagination,
    `l.id, l.target_id AS visitId, l.actor_id AS createdBy, l.created_at AS createdAt,
      l.before_data->>'$.operatorId' AS previousOperatorId,
      l.before_data->>'$.operatorCode' AS previousOperatorCode,
      l.before_data->>'$.operatorName' AS previousOperatorName,
      l.after_data->>'$.operatorId' AS operatorId,
      l.after_data->>'$.operatorCode' AS operatorCode,
      l.after_data->>'$.operatorName' AS operatorName,
      l.after_data->>'$.personnelId' AS personnelId,
      l.after_data->>'$.personnelCode' AS personnelCode,
      l.after_data->>'$.personnelName' AS personnelName,
      l.after_data->>'$.reason' AS reason`,
    'operation_log l',
    ['l.target_id = CAST(? AS UNSIGNED)', 'l.action = ?'],
    [visitId, trackingVisitAuditActions.correctOperator],
    'l.created_at DESC, l.id DESC',
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      createdAt: beijingWallDateTimeToISOString(row.createdAt),
    })),
  };
}
