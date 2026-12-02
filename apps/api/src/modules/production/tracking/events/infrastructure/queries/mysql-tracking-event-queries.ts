import { beijingWallDateTimeToISOString as toBeijingDateTime } from '@mes/utils';
import type { RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../../common/business-rule-error.js';
import { trackingCardNotFound } from '../../../core/domain/tracking.js';
import type {
  TrackingAbnormality,
  TrackingEventPage,
  TrackingEventPagination,
  TrackingItemMark,
  TrackingItemMarkAvailability,
  TrackingItemMarkHistory,
  TrackingItemMarkQuery,
  TrackingLabelQuery,
  TrackingQuantityChange,
  TrackingScrappedItemMarkDetail,
} from '../../application/tracking-events.repository.js';
import {
  markHistoryActions,
  trackingMarkAuditActions,
  trackingAbnormalityNotFound,
} from '../../domain/tracking-events.js';
import {
  escapeTrackingSearch,
  queryTrackingPage,
  trackingIdPlaceholders,
  type TrackingQueryConnection,
} from '../mysql-tracking-event-sql.js';

type ItemMarkRow = RowDataPacket &
  Omit<TrackingItemMark, 'canClear'> & { canClear: number | string };
type AbnormalityRow = RowDataPacket & Omit<TrackingAbnormality, 'labels' | 'scrappedItemMarks'>;

export async function readTrackingItemMarks(
  connection: TrackingQueryConnection,
  query: TrackingItemMarkQuery,
): Promise<TrackingEventPage<TrackingItemMark>> {
  const filters: string[] = [];
  const values: string[] = [];
  if (query.taskId) {
    filters.push('c.task_id = CAST(? AS UNSIGNED)');
    values.push(query.taskId);
  }
  if (query.cardId) {
    filters.push('c.id = CAST(? AS UNSIGNED)');
    values.push(query.cardId);
  }
  if (query.cardNo) {
    filters.push("c.card_no LIKE ? ESCAPE '!'");
    values.push(`%${escapeTrackingSearch(query.cardNo)}%`);
  }
  if (query.keyword) {
    filters.push("m.mark_code LIKE ? ESCAPE '!'");
    values.push(`%${escapeTrackingSearch(query.keyword)}%`);
  }
  if (query.status === 'active') {
    filters.push('m.active_code IS NOT NULL', 's.item_mark_id IS NULL');
  } else if (query.status === 'scrapped') {
    filters.push('m.active_code IS NOT NULL', 's.item_mark_id IS NOT NULL');
  } else if (query.status === 'cancelled') {
    filters.push('m.active_code IS NULL');
  } else if (query.status === 'occupied' || query.keyword || !query.cardId) {
    filters.push('m.active_code IS NOT NULL');
  }

  const page = await queryTrackingPage<ItemMarkRow>(
    connection,
    query,
    {
      from: `FROM production_tracking_item_mark m
             JOIN production_tracking_card c ON c.id = m.card_id
             JOIN production_task t ON t.id = c.task_id
             LEFT JOIN production_tracking_scrap_item_mark s ON s.item_mark_id = m.id
             ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}`,
      select: `m.id, m.card_id AS cardId, c.card_no AS cardNo, c.task_id AS taskId,
               t.task_no AS taskNo, c.version AS cardVersion, m.mark_code AS markCode, m.version,
               CASE WHEN m.active_code IS NULL THEN 'cancelled'
                    WHEN s.item_mark_id IS NOT NULL THEN 'scrapped' ELSE 'active' END AS status,
               (m.active_code IS NOT NULL AND s.item_mark_id IS NULL
                AND t.status = 'doing' AND c.status IN ('unused', 'in_progress')) AS canClear,
               m.personnel_id AS personnelId, m.personnel_code AS personnelCode,
               m.personnel_name AS personnelName, m.bound_by AS createdBy, m.bound_at AS createdAt,
               s.abnormality_id AS scrapAbnormalityId, m.unbind_reason AS unbindReason`,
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

export async function readTrackingItemMarkHistory(
  connection: TrackingQueryConnection,
  id: string,
  query: TrackingEventPagination,
): Promise<TrackingEventPage<TrackingItemMarkHistory>> {
  const [[mark]] = await connection.execute<RowDataPacket[]>(
    'SELECT id FROM production_tracking_item_mark WHERE id = CAST(? AS UNSIGNED)',
    [id],
  );
  if (!mark) {
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TRACKING_MARK_NOT_FOUND',
      '该实物码绑定不存在',
    );
  }
  type MarkAuditRow = RowDataPacket &
    Pick<TrackingItemMarkHistory, 'id' | 'createdBy' | 'createdAt'> & {
      action: string;
      before: unknown;
      after: unknown;
    };
  const page = await queryTrackingPage<MarkAuditRow>(
    connection,
    query,
    {
      from: `FROM operation_log l WHERE l.target_id = CAST(? AS UNSIGNED)
             AND l.action IN (${markHistoryActions.map(() => '?').join(', ')})`,
      select: `l.id, l.action, l.actor_id AS createdBy, l.created_at AS createdAt,
               l.before_data AS \`before\`, l.after_data AS \`after\``,
      order: 'l.id DESC',
    },
    [id, ...markHistoryActions.map((action) => trackingMarkAuditActions[action])],
  );
  return {
    ...page,
    items: page.items.map((row) => {
      const action = markHistoryActions.find(
        (candidate) => trackingMarkAuditActions[candidate] === row.action,
      );
      if (!action) throw new Error('实物码操作记录类型有误');
      return {
        id: row.id,
        action,
        previousMarkCode: auditString(row.before, 'markCode'),
        markCode: auditString(row.after, 'markCode'),
        reason: auditString(row.after, 'reason'),
        createdBy: row.createdBy,
        createdAt: toBeijingDateTime(row.createdAt),
      };
    }),
  };
}

function auditString(value: unknown, field: string): string | null {
  if (typeof value !== 'object' || value === null || !(field in value)) return null;
  const entry = (value as Record<string, unknown>)[field];
  return typeof entry === 'string' ? entry : null;
}

export async function readTrackingLabelPage(
  connection: TrackingQueryConnection,
  processStepId: string | null,
  query: TrackingLabelQuery,
): Promise<TrackingEventPage<string>> {
  const filter = query.keyword ? " AND l.label LIKE ? ESCAPE '!'" : '';
  const values = [processStepId ?? '0'];
  if (query.keyword) values.push(`%${escapeTrackingSearch(query.keyword)}%`);
  const page = await queryTrackingPage<RowDataPacket & { label: string }>(
    connection,
    query,
    {
      from: `FROM production_tracking_abnormality_label l
             WHERE l.scope_key = CAST(? AS UNSIGNED)${filter}`,
      select: 'l.label',
      order: 'l.id DESC',
    },
    values,
  );
  return { ...page, items: page.items.map(({ label }) => label) };
}

const abnormalityFrom = `FROM production_tracking_abnormality a
  LEFT JOIN production_task_step current_step ON current_step.id = a.task_step_id
  LEFT JOIN production_task_step related_step ON related_step.id = a.related_task_step_id
  WHERE a.card_id = CAST(? AS UNSIGNED)`;
const abnormalityColumns = `a.id, a.card_id AS cardId, a.task_step_id AS taskStepId,
  current_step.step_name AS taskStepName, a.related_task_step_id AS relatedTaskStepId,
  related_step.step_name AS relatedTaskStepName, a.resolution, a.quantity,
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

async function addTrackingAbnormalityDetails(
  connection: TrackingQueryConnection,
  rows: AbnormalityRow[],
): Promise<TrackingAbnormality[]> {
  if (!rows.length) return [];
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
