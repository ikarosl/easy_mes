import { trackingReportCorrectionHours } from '@mes/contracts/production';
import { beijingWallDateTimeToISOString as toBeijingDateTime } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import {
  searchText,
  trackingCardFilter,
} from '../../../../../../common/persistence/mysql-search.js';
import {
  laterCompletedVisitSql,
  quantityBlockSql,
  actualScrapQuantitySql,
} from '../mysql-scrap-quantities.js';
import { trackingCardNotFound, trackingVisitAuditActions } from '../../../core/domain/tracking.js';
import { workOrderPageDefaults } from '../../../../application/work-order.service.js';
import { trackingReportCorrectionSql } from '../../../core/infrastructure/mysql-tracking-query.js';
import type {
  TrackingAbnormality,
  TrackingEventPage,
  TrackingEventPagination,
  TrackingItemMark,
  TrackingItemMarkAvailability,
  TrackingItemMarkQuery,
  TrackingLabelQuery,
  TrackingQuantityChange,
  TrackingScrapReport,
  TrackingScrappedItemMarkDetail,
} from '../../application/tracking-events.repository.js';
import { trackingAbnormalityNotFound } from '../../domain/tracking-events.js';
import {
  escapeTrackingSearch,
  queryTrackingPage,
  trackingIdPlaceholders,
  type TrackingQueryConnection,
} from '../mysql-tracking-event-sql.js';

type VisitCheck = { hasLaterCompletedVisit: number | string };
type ItemMarkRow = RowDataPacket &
  VisitCheck &
  Omit<TrackingItemMark, 'canClear' | 'hasLaterCompletedVisit'> & { canClear: number | string };
type AbnormalityRow = RowDataPacket &
  VisitCheck &
  Omit<TrackingAbnormality, 'labels' | 'scrappedItemMarks' | 'report' | 'hasLaterCompletedVisit'>;

export async function readTrackingItemMarks(
  connection: TrackingQueryConnection,
  query: TrackingItemMarkQuery,
): Promise<TrackingEventPage<TrackingItemMark>> {
  // 刻码列按 ASCII 存储，非 ASCII 搜索词不可能匹配，避免数据库转换字符集失败。
  if (query.keyword && /[^\p{ASCII}]/u.test(query.keyword)) {
    return {
      items: [],
      total: 0,
      page: query.page ?? workOrderPageDefaults.page,
      pageSize: query.pageSize ?? workOrderPageDefaults.pageSize,
    };
  }
  const values: string[] = [];
  let where = 'WHERE 1 = 1';
  if (query.taskId) {
    where += ' AND c.task_id = CAST(? AS UNSIGNED)';
    values.push(query.taskId);
  }
  if (query.cardId) {
    where += ' AND m.card_id = CAST(? AS UNSIGNED)';
    values.push(query.cardId);
  }
  where += trackingCardFilter('c.card_no', query.cardNo, values);
  where += searchText(['m.mark_code'], query.keyword, values);
  const checkScrap = query.status === 'active' || query.status === 'scrapped';
  if (checkScrap) {
    where += ' AND m.active_code IS NOT NULL';
    where +=
      query.status === 'active' ? ' AND s.item_mark_id IS NULL' : ' AND s.item_mark_id IS NOT NULL';
  } else if (query.status === 'cancelled') {
    where += ' AND m.active_code IS NULL';
  } else if (query.status === 'occupied' || query.keyword || !query.cardId) {
    where += ' AND m.active_code IS NOT NULL';
  }

  const cardJoin = 'JOIN production_tracking_card c ON c.id = m.card_id';
  const scrapJoin = 'LEFT JOIN production_tracking_scrap_item_mark s ON s.item_mark_id = m.id';
  const page = await queryTrackingPage<ItemMarkRow>(
    connection,
    query,
    {
      countFrom: `FROM production_tracking_item_mark m
                  ${query.taskId || query.cardNo ? cardJoin : ''}
                  ${checkScrap ? scrapJoin : ''}
                  ${where}`,
      from: `FROM production_tracking_item_mark m
             ${cardJoin}
             JOIN production_task t ON t.id = c.task_id
             ${scrapJoin}
             LEFT JOIN production_tracking_abnormality a ON a.id = s.abnormality_id
             ${where}`,
      select: `m.id, m.card_id AS cardId, c.card_no AS cardNo, c.task_id AS taskId,
               t.task_no AS taskNo, c.version AS cardVersion, m.mark_code AS markCode, m.version,
               CASE WHEN m.active_code IS NULL THEN 'cancelled'
                    WHEN s.item_mark_id IS NOT NULL THEN 'scrapped' ELSE 'active' END AS status,
               (m.active_code IS NOT NULL AND s.item_mark_id IS NULL
                AND t.status = 'doing' AND c.status IN ('unused', 'in_progress')) AS canClear,
               m.personnel_id AS personnelId, m.personnel_code AS personnelCode,
               m.personnel_name AS personnelName, m.bound_by AS createdBy, m.bound_at AS createdAt,
               s.abnormality_id AS scrapAbnormalityId, m.unbind_reason AS unbindReason,
               ${laterCompletedVisitSql} AS hasLaterCompletedVisit`,
      order: query.keyword ? '(m.mark_code = ?) DESC, m.id DESC' : 'm.id DESC',
    },
    values,
    query.keyword ? [query.keyword] : [],
  );
  return {
    ...page,
    items: page.items.map((mark) => ({
      ...mark,
      canClear: Number(mark.canClear) === 1,
      hasLaterCompletedVisit: Number(mark.hasLaterCompletedVisit) === 1,
      createdAt: toBeijingDateTime(mark.createdAt),
    })),
  };
}

export async function readTrackingItemMarkAvailability(
  connection: TrackingQueryConnection,
  markCodes: readonly string[],
): Promise<TrackingItemMarkAvailability[]> {
  const [rows] = await connection.execute<(RowDataPacket & { markCode: string })[]>(
    `SELECT active_code AS markCode FROM production_tracking_item_mark
     WHERE active_code IN (${markCodes.map(() => '?').join(', ')})`,
    [...markCodes],
  );
  const occupied = new Set(rows.map(({ markCode }) => markCode));
  return markCodes.map((markCode) => ({ markCode, available: !occupied.has(markCode) }));
}

export async function readTrackingLabelPage(
  connection: TrackingQueryConnection,
  query: TrackingLabelQuery,
): Promise<TrackingEventPage<string>> {
  const filter = query.keyword ? " WHERE l.label LIKE ? ESCAPE '!'" : '';
  const values = query.keyword ? [`%${escapeTrackingSearch(query.keyword)}%`] : [];
  const page = await queryTrackingPage<RowDataPacket & { label: string }>(
    connection,
    query,
    {
      from: `FROM production_tracking_abnormality_label l${filter}`,
      select: 'l.label',
      order: 'l.id DESC',
    },
    values,
  );
  return { ...page, items: page.items.map(({ label }) => label) };
}

const abnormalityFrom = `FROM production_tracking_abnormality a
  LEFT JOIN production_tracking_visit v ON v.id = a.visit_id
  LEFT JOIN production_task_step current_step ON current_step.id = a.task_step_id
  WHERE a.card_id = CAST(? AS UNSIGNED)`;
const abnormalityColumns = `a.id, a.card_id AS cardId, a.visit_id AS visitId,a.work_report_id AS workReportId, ${quantityBlockSql} AS quantityBlockedReason,
  ${laterCompletedVisitSql} AS hasLaterCompletedVisit,
  a.task_step_id AS taskStepId, current_step.step_name AS taskStepName,
  v.operator_id AS operatorId, v.operator_code AS operatorCode, v.operator_name AS operatorName,
  a.resolution, a.quantity,
  a.personnel_id AS personnelId, a.personnel_code AS personnelCode,
  a.personnel_name AS personnelName, a.created_by AS createdBy, a.created_at AS createdAt`;

export async function readTrackingAbnormality(
  connection: TrackingQueryConnection,
  cardId: string,
  abnormalityId: string,
): Promise<TrackingAbnormality> {
  const [rows] = await connection.execute<AbnormalityRow[]>(
    `SELECT ${abnormalityColumns} ${abnormalityFrom} AND a.id = CAST(? AS UNSIGNED)`,
    [cardId, abnormalityId],
  );
  if (!rows.length) throw trackingAbnormalityNotFound();
  const [record] = await addTrackingAbnormalityDetails(connection, rows);
  return record;
}

export async function readTrackingAbnormalities(
  connection: TrackingQueryConnection,
  cardId: string,
  query: TrackingEventPagination,
): Promise<TrackingEventPage<TrackingAbnormality>> {
  await requireReadableTrackingCard(connection, cardId);
  const page = await queryTrackingPage<AbnormalityRow>(
    connection,
    query,
    {
      from: abnormalityFrom,
      select: abnormalityColumns,
      order: 'a.id DESC',
    },
    [cardId],
  );
  return { ...page, items: await addTrackingAbnormalityDetails(connection, page.items) };
}

async function readScrapReports(
  connection: TrackingQueryConnection,
  rows: AbnormalityRow[],
): Promise<Map<string, TrackingScrapReport>> {
  const ids = [
    ...new Set(
      rows.flatMap((row) =>
        row.resolution === 'scrap' && row.workReportId ? [row.workReportId] : [],
      ),
    ),
  ];
  if (!ids.length) return new Map();
  const [reports] = await connection.execute<
    (RowDataPacket & {
      id: string;
      scrapQuantity: number;
      reportedQuantity: number;
      actualScrapQuantity: string;
      quantitiesCorrected: number;
      canCorrect: number;
      correctionDeadline: string;
    })[]
  >(
    `SELECT r.id, r.scrap_quantity AS scrapQuantity, r.reported_quantity AS reportedQuantity,
            ${actualScrapQuantitySql} AS actualScrapQuantity,
            EXISTS (SELECT 1 FROM operation_log l
              WHERE l.target_id=v.id AND l.action=? AND l.after_data->>'$.quantitiesChanged'='true') AS quantitiesCorrected,
            (${trackingReportCorrectionSql}) AS canCorrect,
            DATE_ADD(v.completed_at, INTERVAL ${trackingReportCorrectionHours} HOUR) AS correctionDeadline
       FROM production_work_report r JOIN production_tracking_visit v ON v.id=r.visit_id
      WHERE r.id IN (${trackingIdPlaceholders(ids)}) AND v.completion_kind='reported' AND r.completed_at IS NOT NULL`,
    [trackingVisitAuditActions.correctReport, ...ids],
  );
  return new Map(
    reports.map(({ id, ...report }) => [
      id,
      {
        ...report,
        actualScrapQuantity: Number(report.actualScrapQuantity),
        quantitiesCorrected: Number(report.quantitiesCorrected) === 1,
        canCorrect: Number(report.canCorrect) === 1,
        correctionDeadline: toBeijingDateTime(report.correctionDeadline),
      },
    ]),
  );
}

async function addTrackingAbnormalityDetails(
  connection: TrackingQueryConnection,
  rows: AbnormalityRow[],
): Promise<TrackingAbnormality[]> {
  if (!rows.length) return [];
  const reports = await readScrapReports(connection, rows);
  const ids = rows.map(({ id }) => id);
  const [labels] = await connection.execute<
    (RowDataPacket & { abnormalityId: string; label: string })[]
  >(
    `SELECT a.abnormality_id AS abnormalityId, l.label
     FROM production_tracking_abnormality_label_assignment a
     JOIN production_tracking_abnormality_label l ON l.id = a.label_id
     WHERE a.abnormality_id IN (${trackingIdPlaceholders(ids)})
     ORDER BY a.abnormality_id, a.label_order`,
    ids,
  );
  const [marks] = await connection.execute<
    (RowDataPacket & TrackingScrappedItemMarkDetail & { abnormalityId: string })[]
  >(
    `SELECT s.abnormality_id AS abnormalityId, s.item_mark_id AS itemMarkId,
            s.mark_code_snapshot AS markCode, m.active_code AS currentMarkCode
     FROM production_tracking_scrap_item_mark s
     LEFT JOIN production_tracking_item_mark m ON m.id = s.item_mark_id
     WHERE s.abnormality_id IN (${trackingIdPlaceholders(ids)})
     ORDER BY s.abnormality_id, s.item_mark_id`,
    ids,
  );
  const labelsByAbnormality = new Map<string, string[]>();
  for (const { abnormalityId, label } of labels) {
    const group = labelsByAbnormality.get(abnormalityId) ?? [];
    group.push(label);
    labelsByAbnormality.set(abnormalityId, group);
  }
  const marksByAbnormality = new Map<string, TrackingScrappedItemMarkDetail[]>();
  for (const { abnormalityId, itemMarkId, markCode, currentMarkCode } of marks) {
    const group = marksByAbnormality.get(abnormalityId) ?? [];
    group.push({ itemMarkId, markCode, currentMarkCode });
    marksByAbnormality.set(abnormalityId, group);
  }
  return rows.map((row) => ({
    ...row,
    hasLaterCompletedVisit: Number(row.hasLaterCompletedVisit) === 1,
    report:
      row.resolution === 'scrap' && row.workReportId
        ? (reports.get(row.workReportId) ?? null)
        : null,
    labels: labelsByAbnormality.get(row.id) ?? [],
    scrappedItemMarks: marksByAbnormality.get(row.id) ?? [],
    createdAt: toBeijingDateTime(row.createdAt),
  }));
}

export async function readTrackingQuantityChanges(
  connection: TrackingQueryConnection,
  cardId: string,
  query: TrackingEventPagination,
): Promise<TrackingEventPage<TrackingQuantityChange>> {
  await requireReadableTrackingCard(connection, cardId);
  const page = await queryTrackingPage<RowDataPacket & TrackingQuantityChange>(
    connection,
    query,
    {
      from: 'FROM production_tracking_quantity_change q WHERE q.card_id = CAST(? AS UNSIGNED)',
      select: `q.id, q.card_id AS cardId, q.abnormality_id AS abnormalityId, q.scenario,
               q.previous_quantity AS previousQuantity, q.quantity, q.reason,
               q.personnel_id AS personnelId, q.personnel_code AS personnelCode,
               q.personnel_name AS personnelName, q.created_by AS createdBy,
               q.created_at AS createdAt`,
      order: 'q.id DESC',
    },
    [cardId],
  );
  return {
    ...page,
    items: page.items.map((row) => ({ ...row, createdAt: toBeijingDateTime(row.createdAt) })),
  };
}

async function requireReadableTrackingCard(
  connection: TrackingQueryConnection,
  cardId: string,
): Promise<void> {
  const [[card]] = await connection.execute<RowDataPacket[]>(
    'SELECT id FROM production_tracking_card WHERE id = CAST(? AS UNSIGNED)',
    [cardId],
  );
  if (!card) throw trackingCardNotFound();
}
