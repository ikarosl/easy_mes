import { DatabaseError } from '@mes/database';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { lockBakingTray } from '../../trays/infrastructure/mysql-baking-trays.js';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import {
  lockTrackingCard,
  lockTrackingTask,
} from '../../core/infrastructure/mysql-tracking-locks.js';
import type {
  SaveTrackingItemMarksInput,
  SaveTrackingItemMarksResult,
} from '../application/tracking-events.repository.js';
import {
  groupTrackingMarkChanges,
  isEditableTrackingCard,
  requireTrackingCardVersion,
  trackingMarkAuditActions,
  type MarkHistoryAction,
} from '../domain/tracking-events.js';
import {
  insertedTrackingId,
  trackingIdPlaceholders,
  type TrackingPersonnelSnapshot,
} from './mysql-tracking-event-sql.js';

type LockedTrackingMark = RowDataPacket & {
  id: string;
  markCode: string;
  version: number;
  scrapAbnormalityId: string | null;
};

export async function readOccupiedTrackingMarks(
  connection: PoolConnection,
  cardId: string,
  currentRead = true,
): Promise<LockedTrackingMark[]> {
  const [marks] = await connection.execute<LockedTrackingMark[]>(
    `SELECT m.id, m.mark_code AS markCode, m.version, s.abnormality_id AS scrapAbnormalityId
     FROM production_tracking_item_mark m
     LEFT JOIN production_tracking_scrap_item_mark s ON s.item_mark_id = m.id
     WHERE m.card_id = CAST(? AS UNSIGNED) AND m.active_code IS NOT NULL
     ORDER BY m.id${currentRead ? ' FOR SHARE' : ''}`,
    [cardId],
  );
  return marks;
}

export async function saveTrackingItemMarks(
  connection: PoolConnection,
  taskId: string,
  input: SaveTrackingItemMarksInput,
  actorId: string,
  requirePersonnel: () => Promise<TrackingPersonnelSnapshot>,
): Promise<SaveTrackingItemMarksResult> {
  const { changes, reason } = input;
  const { byCard, previousCodes, newCodes } = groupTrackingMarkChanges(changes, reason);
  const isReassignment = ({ previousMarkCode, markCode }: (typeof changes)[number]) =>
    (previousMarkCode !== null && newCodes.has(previousMarkCode)) ||
    (markCode !== null && previousCodes.has(markCode));

  const task = await lockTrackingTask(connection, taskId);
  if (task.task_type !== 'mass_production') {
    throw new BusinessRuleError(
      'conflict',
      'PRODUCTION_TRACKING_TASK_NOT_BATCH',
      '只有批量生产任务可以办理实物码',
    );
  }
  const cardsWithChanges: string[] = [];
  for (const cardId of [...byCard.keys()].sort()) {
    const card = await lockTrackingCard(connection, cardId, taskId);
    if (input.trayId) {
      const tray = await lockBakingTray(connection, input.trayId);
      if (tray.card_id !== card.id) {
        throw new BusinessRuleError(
          'conflict',
          'PRODUCTION_TRAY_BINDING_CHANGED',
          '烤盘绑定已变化，请重新扫盘查卡。',
        );
      }
    }
    // The immutable card membership lookup starts a snapshot after taking the task lock.
    const marks = await readOccupiedTrackingMarks(connection, card.id, false);
    const byId = new Map(marks.map((mark) => [mark.id, mark]));
    const group = byCard.get(cardId) ?? [];
    const editable = isEditableTrackingCard(task.status, card.status);
    let normalCount = marks.filter((mark) => mark.scrapAbnormalityId === null).length;
    let bindingChanged = false;
    let normalMarkRenamed = false;

    for (const change of group) {
      requireTrackingCardVersion(card.version, change.cardVersion);
      if (change.markId === null) {
        if (!editable) {
          throw new BusinessRuleError(
            'conflict',
            'PRODUCTION_TRACKING_MARK_STATE',
            '只能在执行中任务的可办理卡上绑定实物码',
          );
        }
        normalCount += 1;
        bindingChanged = true;
        continue;
      }
      const original = byId.get(change.markId);
      if (
        !original ||
        original.markCode !== change.previousMarkCode ||
        original.version !== change.version
      ) {
        throw new BusinessRuleError(
          'conflict',
          'CONCURRENT_MODIFICATION',
          `追踪卡 ${card.card_no} 的原绑定已变化，请核对草稿`,
        );
      }
      if (change.markCode === null || isReassignment(change)) {
        if (!editable || original.scrapAbnormalityId !== null) {
          throw new BusinessRuleError(
            'conflict',
            'PRODUCTION_TRACKING_MARK_STATE',
            `实物码 ${original.markCode} 只允许更正录入号码`,
          );
        }
        bindingChanged = true;
      }
      if (change.markCode === null) normalCount -= 1;
      else if (original.scrapAbnormalityId === null) normalMarkRenamed = true;
    }
    if (bindingChanged && normalCount > card.quantity) {
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TRACKING_MARK_LIMIT',
        `追踪卡 ${card.card_no} 的正常绑定数不能超过当前盘量`,
      );
    }
    // A normal mark rename changes the candidates shown for scrap correction.
    if (bindingChanged || normalMarkRenamed) cardsWithChanges.push(cardId);
  }
  const personnel = await requirePersonnel();

  // Release this change set before assigning its final numbers, allowing swaps under the unique key.
  const markIds = changes.flatMap(({ markId }) => (markId === null ? [] : [markId]));
  for (let offset = 0; offset < markIds.length; offset += 500) {
    const ids = markIds.slice(offset, offset + 500);
    await connection.execute(
      `UPDATE production_tracking_item_mark SET active_code = NULL
       WHERE id IN (${trackingIdPlaceholders(ids)})`,
      ids,
    );
  }

  for (const change of changes) {
    const { cardId, markId, markCode, previousMarkCode } = change;
    let id = markId;
    let action: MarkHistoryAction;
    try {
      if (markId === null) {
        await connection.execute(
          `INSERT INTO production_tracking_item_mark
             (card_id, mark_code, active_code, personnel_id, personnel_code, personnel_name, bound_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [cardId, markCode, markCode, personnel.id, personnel.code, personnel.name, actorId],
        );
        id = await insertedTrackingId(connection);
        action = 'bind';
      } else if (markCode === null) {
        await unbindTrackingMark(connection, markId, reason, actorId);
        action = 'cancel';
      } else {
        await connection.execute(
          `UPDATE production_tracking_item_mark
           SET mark_code = ?, active_code = ?, version = version + 1 WHERE id = CAST(? AS UNSIGNED)`,
          [markCode, markCode, markId],
        );
        action = 'correct';
      }
    } catch (error) {
      if (error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY') {
        throw new BusinessRuleError(
          'conflict',
          'PRODUCTION_TRACKING_MARK_OCCUPIED',
          `实物码 ${markCode} 已被占用，请核对后重试`,
        );
      }
      throw error;
    }
    if (id === null) throw new Error('保存绑定后未取得实物码 ID');
    await writeTrackingMarkAudit(connection, action, id, {
      actorId,
      cardId,
      previousMarkCode,
      markCode,
      reason,
      personnelId: personnel.id,
    });
  }

  for (let offset = 0; offset < cardsWithChanges.length; offset += 500) {
    const ids = cardsWithChanges.slice(offset, offset + 500);
    await connection.execute<ResultSetHeader>(
      `UPDATE production_tracking_card SET version = version + 1
       WHERE id IN (${trackingIdPlaceholders(ids)})`,
      ids,
    );
  }
  return { changedCount: changes.length };
}

/** The caller already holds the task and card locks for voiding. */
export async function releaseNormalMarksForVoid(
  connection: PoolConnection,
  cardId: string,
  reason: string,
  actorId: string,
): Promise<void> {
  const marks = await readOccupiedTrackingMarks(connection, cardId);
  for (const mark of marks) {
    if (mark.scrapAbnormalityId !== null) continue;
    await unbindTrackingMark(connection, mark.id, reason, actorId);
    await writeTrackingMarkAudit(connection, 'cancel', mark.id, {
      actorId,
      cardId,
      previousMarkCode: mark.markCode,
      markCode: null,
      reason,
      personnelId: null,
    });
  }
}

async function unbindTrackingMark(
  connection: PoolConnection,
  markId: string,
  reason: string | null,
  actorId: string,
): Promise<void> {
  await connection.execute(
    `UPDATE production_tracking_item_mark
     SET active_code = NULL, unbound_at = CURRENT_TIMESTAMP(3), unbound_by = ?,
         unbind_reason = ?, version = version + 1
     WHERE id = CAST(? AS UNSIGNED)`,
    [actorId, reason, markId],
  );
}

function writeTrackingMarkAudit(
  connection: PoolConnection,
  action: MarkHistoryAction,
  id: string,
  values: {
    actorId: string;
    cardId: string;
    previousMarkCode: string | null;
    markCode: string | null;
    reason: string | null;
    personnelId: string | null;
  },
): Promise<void> {
  const { actorId, cardId, previousMarkCode, markCode, reason, personnelId } = values;
  return writeTransactionalAudit(connection, {
    actorId,
    action: trackingMarkAuditActions[action],
    targetId: id,
    before: previousMarkCode === null ? null : { cardId, markCode: previousMarkCode },
    after: { cardId, markCode, reason, personnelId },
  });
}
