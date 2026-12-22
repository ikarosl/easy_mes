import {
  trackingScrapCorrectionAuditAction,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { DatabaseError } from '@mes/database';
import { createHash } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import {
  laterCompletedVisitSql,
  quantityBlockSql,
  correctWorkQuantities,
  finishScrappedWork,
} from './mysql-scrap-quantities.js';
import { trackingStateConflict } from '../../core/domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTaskForCard,
  type LockedTrackingCard,
} from '../../core/infrastructure/mysql-tracking-locks.js';
import type {
  CorrectTrackingScrapInput,
  CreateTrackingAbnormalityInput,
  TrackingCardEventResult,
  TrackingScrappedItemMark,
} from '../application/tracking-events.repository.js';
import {
  getTrackingScrapCorrectionBlockedReason,
  invalidInput,
  requireTrackingAbnormalityQuantity,
  requireTrackingCardVersion,
  requireTrackingScrapMarks,
  trackingAbnormalityNotFound,
  type TrackingResolution,
} from '../domain/tracking-events.js';
import {
  insertedTrackingId,
  trackingIdPlaceholders,
  type TrackingPersonnelSnapshot,
} from './mysql-tracking-event-sql.js';
import { readOccupiedTrackingMarks } from './mysql-tracking-item-marks.js';
import {
  lockCardForTrackingEvent,
  recordTrackingQuantityChange,
  updateTrackingCardForEvent,
} from './mysql-tracking-quantity.js';

type RouteStepRow = RowDataPacket & { routeStepId: string };
type AbnormalityRow = RowDataPacket & {
  hasLaterCompletedVisit: number;
  workReportId: string | null;
  quantityBlockedReason: string | null;
  resolution: TrackingResolution;
  quantity: number;
  personnelId: string;
  personnelCode: string;
  personnelName: string;
};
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
  const { card } = await lockCardForTrackingEvent(connection, cardId, input.version);
  const visit = await requireAbnormalityVisit(connection, card);
  const visitId = visit?.id ?? null;
  const workReportId = visit?.workReportId ?? null;
  const { resolution, quantity, relatedTaskStepId } = input;
  requireTrackingAbnormalityQuantity(quantity, card.quantity);
  if (
    resolution === 'scrap' &&
    visit?.workReportId &&
    visit.scrapQuantity + quantity > workOrderQuantityMax
  )
    invalidInput('本站报废量合计不能超过 99,999,999，请核对报废记录。');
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
       (card_id, visit_id, work_report_id, task_step_id, related_task_step_id, resolution, quantity,
        personnel_id, personnel_code, personnel_name, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      cardId,
      visitId,
      workReportId,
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
  let completedVisitId: string | null = null;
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
    if (workReportId && visitId) {
      await connection.execute(
        'UPDATE production_work_report SET scrap_quantity=scrap_quantity+? WHERE id=CAST(? AS UNSIGNED)',
        [quantity, workReportId],
      );
      if (currentQuantity === 0) {
        await finishScrappedWork(connection, visitId, personnel, actorId);
        completedVisitId = visitId;
      }
    }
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
      visitId,
      workReportId,
      completedVisitId,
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

export async function correctTrackingScrap(
  connection: PoolConnection,
  cardId: string,
  abnormalityId: string,
  input: CorrectTrackingScrapInput,
  actorId: string,
  requirePersonnel: ResolvePersonnel,
): Promise<TrackingCardEventResult> {
  const task = await lockTrackingTaskForCard(connection, cardId);
  const card = await lockTrackingCard(connection, cardId, task.id);
  requireTrackingCardVersion(card.version, input.version);
  const blockedReason = getTrackingScrapCorrectionBlockedReason(
    task.task_type,
    task.status,
    card.status,
  );
  if (blockedReason !== null) throw trackingStateConflict(blockedReason);

  const [[scrap]] = await connection.execute<AbnormalityRow[]>(
    `SELECT resolution, quantity,work_report_id AS workReportId, ${quantityBlockSql} AS quantityBlockedReason,
            ${laterCompletedVisitSql} AS hasLaterCompletedVisit, personnel_id AS personnelId,
            personnel_code AS personnelCode, personnel_name AS personnelName
     FROM production_tracking_abnormality a
     WHERE a.id = CAST(? AS UNSIGNED) AND a.card_id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [abnormalityId, cardId],
  );
  if (!scrap) throw trackingAbnormalityNotFound();
  if (scrap.resolution !== 'scrap')
    throw trackingStateConflict('只能更正报废记录，请核对所选异常。');
  if (Number(scrap.hasLaterCompletedVisit))
    throw trackingStateConflict('后续工序已报工，不能更正这笔报废。');

  const delta = scrap.quantity - input.quantity;
  if (!delta && input.correctReport) invalidInput('仅更正实物码时不能同时更正报工。');
  if (delta !== 0 && scrap.quantityBlockedReason)
    throw trackingStateConflict(scrap.quantityBlockedReason);
  const currentQuantity = card.quantity + delta;
  if (currentQuantity < 0 || currentQuantity > workOrderQuantityMax)
    invalidInput('更正后剩余盘量须在 0 至 99,999,999 之间，请核对报废量。');
  const selectedIds = new Set(input.scrappedItemMarkIds);
  if (selectedIds.size !== input.scrappedItemMarkIds.length) invalidInput('报废实物码不能重复');
  const occupied = await readOccupiedTrackingMarks(connection, cardId);
  const candidates = new Map(
    occupied
      .filter(
        (mark) => mark.scrapAbnormalityId === null || mark.scrapAbnormalityId === abnormalityId,
      )
      .map((mark) => [mark.id, mark.markCode]),
  );
  const [previous] = await connection.execute<(RowDataPacket & TrackingScrappedItemMark)[]>(
    `SELECT item_mark_id AS itemMarkId, mark_code_snapshot AS markCode
     FROM production_tracking_scrap_item_mark
     WHERE abnormality_id = CAST(? AS UNSIGNED) ORDER BY item_mark_id FOR SHARE`,
    [abnormalityId],
  );
  if (
    previous.length > scrap.quantity ||
    previous.some(({ itemMarkId }) => !candidates.has(itemMarkId))
  ) {
    throw trackingStateConflict('原报废数量与实物码记录不一致，请核对后重试');
  }
  requireTrackingScrapMarks(selectedIds.size, currentQuantity, input.quantity, candidates.size);
  const previousCodes = new Map(previous.map(({ itemMarkId, markCode }) => [itemMarkId, markCode]));
  const corrected = input.scrappedItemMarkIds.map((itemMarkId) => {
    const currentCode = candidates.get(itemMarkId);
    if (currentCode === undefined) {
      invalidInput('只能选择本卡正常绑定或本次登记已报废的实物码');
    }
    return { itemMarkId, markCode: previousCodes.get(itemMarkId) ?? currentCode };
  });
  const removedIds = previous.flatMap(({ itemMarkId }) =>
    selectedIds.has(itemMarkId) ? [] : [itemMarkId],
  );
  const added = corrected.filter(({ itemMarkId }) => !previousCodes.has(itemMarkId));
  if (delta === 0 && removedIds.length === 0 && added.length === 0)
    invalidInput('请修改报废量或所选的报废实物码。');
  const personnel = await requirePersonnel();

  for (let offset = 0; offset < removedIds.length; offset += 500) {
    const ids = removedIds.slice(offset, offset + 500);
    await connection.execute(
      `DELETE FROM production_tracking_scrap_item_mark
       WHERE abnormality_id = CAST(? AS UNSIGNED) AND item_mark_id IN (${trackingIdPlaceholders(ids)})`,
      [abnormalityId, ...ids],
    );
  }
  await recordScrappedTrackingMarks(connection, abnormalityId, added);
  let changes = null;
  if (delta !== 0) {
    await connection.execute(
      'UPDATE production_tracking_abnormality SET quantity=? WHERE id=CAST(? AS UNSIGNED)',
      [input.quantity, abnormalityId],
    );
    // 先更新原报废记录，随后按本站所有报废记录的最新合计处理报工。
    changes = await correctWorkQuantities(
      connection,
      card,
      scrap.workReportId,
      delta,
      personnel,
      actorId,
      input,
    );
    await recordTrackingQuantityChange(connection, card, {
      abnormalityId,
      scenario: 'scrap_correction',
      quantity: currentQuantity,
      personnel,
      actorId,
      reason: input.reason,
    });
  } else {
    await updateTrackingCardForEvent(connection, card);
  }
  await writeTransactionalAudit(connection, {
    actorId,
    action: trackingScrapCorrectionAuditAction,
    targetId: abnormalityId,
    before: {
      cardId,
      quantity: scrap.quantity,
      scrappedItemMarks: previous,
      originalLeaderId: scrap.personnelId,
      originalLeaderCode: scrap.personnelCode,
      originalLeaderName: scrap.personnelName,
    },
    after: {
      cardId,
      quantity: input.quantity,
      currentQuantity,
      changes,
      scrappedItemMarks: corrected,
      reason: input.reason,
      correctionLeaderId: personnel.id,
      correctionLeaderCode: personnel.code,
      correctionLeaderName: personnel.name,
    },
  });
  return {
    id: abnormalityId,
    cardId,
    cardVersion: card.version + 1,
    currentQuantity,
  };
}

async function requireAbnormalityVisit(connection: PoolConnection, card: LockedTrackingCard) {
  const taskStepId = card.current_task_step_id;
  if (taskStepId === null && card.status === 'unused') return null;

  const [[visit]] = await connection.execute<
    (RowDataPacket & {
      id: string;
      operatorId: string | null;
      workReportId: string | null;
      scrapQuantity: number;
    })[]
  >(
    `SELECT v.id, v.operator_id AS operatorId, IF(r.completed_at IS NULL,r.id,NULL) AS workReportId,
            r.scrap_quantity AS scrapQuantity
     FROM production_tracking_visit v JOIN production_work_report r ON r.visit_id=v.id
     WHERE v.card_id = CAST(? AS UNSIGNED) AND v.task_step_id = CAST(? AS UNSIGNED) FOR UPDATE`,
    [card.id, taskStepId],
  );
  if (!visit) throw trackingStateConflict('本工序到站记录不存在，请刷新追踪卡后重试');
  if (visit.operatorId === null) throw trackingStateConflict('请先选择本工序操作员');
  return visit;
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
  const marks = (await readOccupiedTrackingMarks(connection, card.id)).filter(
    (mark) => mark.scrapAbnormalityId === null,
  );
  requireTrackingScrapMarks(itemMarkIds.length, card.quantity - quantity, quantity, marks.length);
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
