import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { TrackingPage, TrackingPagination } from '../../application/tracking.repository.js';
import {
  trackingVisitAuditActions,
  trackingVisitNotFound,
  type TrackingReportCorrection,
} from '../../domain/tracking.js';
import { readTrackingPage } from '../mysql-tracking-query.js';

export async function listTrackingReportCorrections(
  db: PoolConnection,
  visitId: string,
  pagination: TrackingPagination,
): Promise<TrackingPage<TrackingReportCorrection>> {
  const [[visit]] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM production_tracking_visit WHERE id = CAST(? AS UNSIGNED)',
    [visitId],
  );
  if (!visit) throw trackingVisitNotFound();

  const page = await readTrackingPage<RowDataPacket & TrackingReportCorrection>(
    db,
    pagination,
    `l.id, l.target_id AS visitId, l.actor_id AS createdBy, l.created_at AS createdAt,
      JSON_VALUE(l.before_data,'$.operatorId') AS previousOperatorId,
      JSON_VALUE(l.before_data,'$.operatorCode') AS previousOperatorCode,
      JSON_VALUE(l.before_data,'$.operatorName') AS previousOperatorName,
      l.before_data->>'$.inputQuantity' AS previousInputQuantity,
      l.before_data->>'$.scrapQuantity' AS previousScrapQuantity,
      l.before_data->>'$.adjustmentQuantity' AS previousAdjustmentQuantity,
      l.before_data->>'$.reportedQuantity' AS previousReportedQuantity,
      l.after_data->>'$.operatorId' AS operatorId,
      l.after_data->>'$.operatorCode' AS operatorCode,
      l.after_data->>'$.operatorName' AS operatorName,
      l.after_data->>'$.inputQuantity' AS inputQuantity,
      l.after_data->>'$.scrapQuantity' AS scrapQuantity,
      l.after_data->>'$.adjustmentQuantity' AS adjustmentQuantity,
      l.after_data->>'$.reportedQuantity' AS reportedQuantity,
      l.after_data->>'$.personnelId' AS personnelId,
      l.after_data->>'$.personnelCode' AS personnelCode,
      l.after_data->>'$.personnelName' AS personnelName,
      l.after_data->>'$.reason' AS reason`,
    'operation_log l',
    ['l.target_id = CAST(? AS UNSIGNED)', 'l.action = ?'],
    [visitId, trackingVisitAuditActions.correctReport],
    'l.created_at DESC, l.id DESC',
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      previousInputQuantity: Number(row.previousInputQuantity),
      previousScrapQuantity: Number(row.previousScrapQuantity),
      previousAdjustmentQuantity: Number(row.previousAdjustmentQuantity),
      previousReportedQuantity: Number(row.previousReportedQuantity),
      inputQuantity: Number(row.inputQuantity),
      scrapQuantity: Number(row.scrapQuantity),
      adjustmentQuantity: Number(row.adjustmentQuantity),
      reportedQuantity: Number(row.reportedQuantity),
      createdAt: beijingWallDateTimeToISOString(row.createdAt),
    })),
  };
}
