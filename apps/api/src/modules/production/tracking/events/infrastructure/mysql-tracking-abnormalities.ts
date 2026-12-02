import { DatabaseError } from '@mes/database';
import { createHash } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import type { LockedTrackingCard } from '../../core/infrastructure/mysql-tracking-locks.js';
import type {
  CreateTrackingAbnormalityInput,
  TrackingCardEventResult,
  TrackingScrappedItemMark,
} from '../application/tracking-events.repository.js';
import {
  invalidInput,
  requireTrackingAbnormalityQuantity,
  requireTrackingScrapMarks,
} from '../domain/tracking-events.js';
import { insertedTrackingId, type TrackingPersonnelSnapshot } from './mysql-tracking-event-sql.js';
import { readOccupiedTrackingMarks } from './mysql-tracking-item-marks.js';
import {
  lockCardForTrackingEvent,
  recordTrackingQuantityChange,
  updateTrackingCardForEvent,
} from './mysql-tracking-quantity.js';

type RouteStepRow = RowDataPacket & { routeStepId: string };
type ResolveProcessStep = (routeStepId: string) => Promise<string>;
type ResolvePersonnel = () => Promise<TrackingPersonnelSnapshot>;

export async function readTrackingLabelRouteStep(
  connection: PoolConnection,
  taskStepId: string,
): Promise<string> {
  const [[row]] = await connection.execute<RouteStepRow[]>(
    `SELECT route_step_id AS routeStepId FROM production_task_step WHERE id = CAST(? AS UNSIGNED)`,
    [taskStepId],
  );
  if (!row) {
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TRACKING_STEP_NOT_FOUND',
      '找不到该任务工序',
    );
  }
  return row.routeStepId;
}

export async function createTrackingAbnormality(
  connection: PoolConnection,
  cardId: string,
  input: CreateTrackingAbnormalityInput,
  actorId: string,
  requirePersonnel: ResolvePersonnel,
  resolveProcessStep: ResolveProcessStep,
): Promise<TrackingCardEventResult> {
  const card = await lockCardForTrackingEvent(connection, cardId, input.version);
  const { resolution, quantity, relatedTaskStepId } = input;
  requireTrackingAbnormalityQuantity(quantity, card.quantity);
  const processStepId =
    relatedTaskStepId === null
      ? null
      : await resolveProcessStep(
          await requireVisitedRouteStep(connection, card, relatedTaskStepId),
        );
  const scrappedMarks =
    resolution === 'scrap'
      ? await requireScrappedTrackingMarks(connection, card, quantity, input.scrappedItemMarkIds)
      : [];
  const personnel = await requirePersonnel();
  const labelIds = await resolveTrackingLabels(connection, processStepId, input.labels, actorId);

  await connection.execute(
    `INSERT INTO production_tracking_abnormality
       (card_id, task_step_id, related_task_step_id, resolution, quantity,
        personnel_id, personnel_code, personnel_name, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cardId,
      card.current_task_step_id,
      relatedTaskStepId,
      resolution,
      quantity,
      personnel.id,
      personnel.code,
      personnel.name,
      actorId,
    ],
  );
  const abnormalityId = await insertedTrackingId(connection);
  await connection.execute(
    `INSERT INTO production_tracking_abnormality_label_assignment
       (abnormality_id, label_id, label_order) VALUES ${labelIds.map(() => '(?, ?, ?)').join(', ')}`,
    labelIds.flatMap((labelId, index) => [abnormalityId, labelId, index + 1]),
  );

  let currentQuantity = card.quantity;
  if (resolution === 'scrap') {
    currentQuantity -= quantity;
    await recordScrappedTrackingMarks(connection, abnormalityId, scrappedMarks);
    await recordTrackingQuantityChange(connection, card, {
      abnormalityId,
      scenario: 'scrap',
      quantity: currentQuantity,
      reason: null,
      personnel,
      actorId,
    });
  } else {
    await updateTrackingCardForEvent(connection, card);
  }
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'production.tracking.abnormality.create',
    targetId: abnormalityId,
    before: null,
    after: {
      cardId,
      taskStepId: card.current_task_step_id,
      relatedTaskStepId,
      resolution,
      quantity,
      personnelId: personnel.id,
      labels: input.labels,
      scrappedItemMarkCount: scrappedMarks.length,
    },
  });
  return { id: abnormalityId, cardId, cardVersion: card.version + 1, currentQuantity };
}

async function requireVisitedRouteStep(
  connection: PoolConnection,
  card: LockedTrackingCard,
  taskStepId: string,
): Promise<string> {
  const [[row]] = await connection.execute<RouteStepRow[]>(
    `SELECT s.route_step_id AS routeStepId FROM production_tracking_visit v
     JOIN production_task_step s ON s.id = v.task_step_id
     WHERE v.card_id = CAST(? AS UNSIGNED) AND v.task_step_id = CAST(? AS UNSIGNED)
       AND s.task_id = CAST(? AS UNSIGNED) FOR SHARE`,
    [card.id, taskStepId, card.task_id],
  );
  if (!row) invalidInput('关联工序须为本卡已到达或经过的工序');
  return row.routeStepId;
}

async function requireScrappedTrackingMarks(
  connection: PoolConnection,
  card: LockedTrackingCard,
  quantity: number,
  itemMarkIds: readonly string[],
): Promise<TrackingScrappedItemMark[]> {
  if (itemMarkIds.length !== new Set(itemMarkIds).size) invalidInput('报废实物码不能重复');
  const [[lastStep]] = await connection.execute<(RowDataPacket & { id: string })[]>(
    `SELECT id FROM production_task_step WHERE task_id = CAST(? AS UNSIGNED)
     ORDER BY step_order DESC LIMIT 1 FOR SHARE`,
    [card.task_id],
  );
  const isLastStep =
    card.current_task_step_id !== null && card.current_task_step_id === lastStep?.id;
  const marks = (await readOccupiedTrackingMarks(connection, card.id)).filter(
    (mark) => mark.scrapAbnormalityId === null,
  );
  requireTrackingScrapMarks(
    itemMarkIds.length,
    card.quantity - quantity,
    quantity,
    marks.length,
    isLastStep,
  );
  const byId = new Map(marks.map((mark) => [mark.id, mark.markCode]));
  return itemMarkIds.map((itemMarkId) => {
    const markCode = byId.get(itemMarkId);
    if (markCode === undefined) invalidInput('只能选择本卡正常绑定的实物码办理报废');
    return { itemMarkId, markCode };
  });
}

async function resolveTrackingLabels(
  connection: PoolConnection,
  processStepId: string | null,
  labels: readonly string[],
  actorId: string,
): Promise<string[]> {
  const idByLabel = new Map<string, string>();
  // Dictionary entries are shared among tasks. Take insertion locks in the same order.
  const ordered = labels
    .map((label) => ({ label, hash: createHash('sha256').update(label, 'utf8').digest() }))
    .sort((first, second) => Buffer.compare(first.hash, second.hash));
  for (const { label, hash } of ordered) {
    const existing = await findTrackingLabel(connection, processStepId, label, hash);
    if (existing !== undefined) {
      idByLabel.set(label, existing);
      continue;
    }
    try {
      await connection.execute(
        `INSERT INTO production_tracking_abnormality_label
           (process_step_id, label, label_hash, created_by) VALUES (?, ?, ?, ?)`,
        [processStepId, label, hash, actorId],
      );
      idByLabel.set(label, await insertedTrackingId(connection));
    } catch (error) {
      if (!(error instanceof DatabaseError) || error.code !== 'ER_DUP_ENTRY') throw error;
      const concurrent = await findTrackingLabel(connection, processStepId, label, hash, true);
      if (concurrent === undefined) throw error;
      idByLabel.set(label, concurrent);
    }
  }
  return labels.map((label) => {
    const id = idByLabel.get(label);
    if (id === undefined) throw new Error('保存异常标签后未取得字典 ID');
    return id;
  });
}

async function findTrackingLabel(
  connection: PoolConnection,
  processStepId: string | null,
  label: string,
  hash: Buffer,
  currentRead = false,
): Promise<string | undefined> {
  const [[row]] = await connection.execute<(RowDataPacket & { id: string; label: string })[]>(
    `SELECT id, label FROM production_tracking_abnormality_label
     WHERE scope_key = CAST(? AS UNSIGNED) AND label_hash = ?${currentRead ? ' FOR SHARE' : ''}`,
    [processStepId ?? '0', hash],
  );
  if (row && row.label !== label) {
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_TRACKING_LABEL_HASH_CONFLICT',
      '异常标签冲突，请联系管理员核对',
    );
  }
  return row?.id;
}

async function recordScrappedTrackingMarks(
  connection: PoolConnection,
  abnormalityId: string,
  marks: readonly TrackingScrappedItemMark[],
): Promise<void> {
  for (let offset = 0; offset < marks.length; offset += 500) {
    const batch = marks.slice(offset, offset + 500);
    await connection.execute(
      `INSERT INTO production_tracking_scrap_item_mark
         (abnormality_id, item_mark_id, mark_code_snapshot)
       VALUES ${batch.map(() => '(?, ?, ?)').join(', ')}`,
      batch.flatMap(({ itemMarkId, markCode }) => [abnormalityId, itemMarkId, markCode]),
    );
  }
}
