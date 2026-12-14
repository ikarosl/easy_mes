import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../../common/business-rule-error.js';
import type { TrackingPage, TrackingPagination } from '../../application/tracking.repository.js';
import { auxiliaryCorrectionAction, type AuxiliaryCorrection } from '../../domain/tracking.js';
import { readTrackingPage } from '../mysql-tracking-query.js';

export function auxiliaryReportNotFound() {
  return new BusinessRuleError('not-found', 'AUXILIARY_REPORT_NOT_FOUND', '找不到这笔辅助报工');
}

export async function listAuxiliaryCorrections(
  db: PoolConnection,
  id: string,
  pagination: TrackingPagination,
): Promise<TrackingPage<AuxiliaryCorrection>> {
  const [[report]] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM production_work_report WHERE id = CAST(? AS UNSIGNED) AND report_type = 'auxiliary'",
    [id],
  );
  if (!report) throw auxiliaryReportNotFound();
  const page = await readTrackingPage<RowDataPacket & AuxiliaryCorrection>(
    db,
    pagination,
    `l.id, l.actor_id AS createdBy, l.created_at AS createdAt,
     CONCAT(l.before_data->>'$.operatorCode', ' / ', l.before_data->>'$.operatorName') AS previousOperator,
     CONCAT(l.after_data->>'$.operatorCode', ' / ', l.after_data->>'$.operatorName') AS operator,
     CONCAT(IFNULL(CONCAT(JSON_VALUE(l.before_data, '$.stepOrder'), '. '), ''),
            l.before_data->>'$.stepCode', ' / ', l.before_data->>'$.stepName') AS previousStep,
     CONCAT(IFNULL(CONCAT(JSON_VALUE(l.after_data, '$.stepOrder'), '. '), ''),
            l.after_data->>'$.stepCode', ' / ', l.after_data->>'$.stepName') AS step,
     CAST(l.before_data->>'$.inputQuantity' AS UNSIGNED) AS previousInputQuantity,
     CAST(l.before_data->>'$.scrapQuantity' AS UNSIGNED) AS previousScrapQuantity,
     CAST(l.after_data->>'$.inputQuantity' AS UNSIGNED) AS inputQuantity,
     CAST(l.after_data->>'$.scrapQuantity' AS UNSIGNED) AS scrapQuantity,
     CAST(l.before_data->>'$.quantity' AS UNSIGNED) AS previousQuantity,
     CAST(l.after_data->>'$.quantity' AS UNSIGNED) AS quantity,
     l.after_data->>'$.personnelId' AS personnelId,
     l.after_data->>'$.personnelCode' AS personnelCode,
     l.after_data->>'$.personnelName' AS personnelName,
     l.after_data->>'$.reason' AS reason`,
    'operation_log l',
    ['l.target_id = CAST(? AS UNSIGNED)', 'l.action = ?'],
    [id, auxiliaryCorrectionAction],
    'l.id DESC',
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      previousInputQuantity: Number(row.previousInputQuantity),
      previousScrapQuantity: Number(row.previousScrapQuantity),
      inputQuantity: Number(row.inputQuantity),
      scrapQuantity: Number(row.scrapQuantity),
      previousQuantity: Number(row.previousQuantity),
      quantity: Number(row.quantity),
      createdAt: beijingWallDateTimeToISOString(row.createdAt),
    })),
  };
}
