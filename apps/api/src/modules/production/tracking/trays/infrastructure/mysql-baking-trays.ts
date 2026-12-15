import { DatabaseError, withTransaction } from '@mes/database';
import { normalizeTrackingCardNo } from '@mes/utils/tracking-card-barcode';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import type { TrackingCommandContext } from '../../core/application/tracking.repository.js';
import { trackingCardNotFound, trackingStateConflict } from '../../core/domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTaskForCard,
} from '../../core/infrastructure/mysql-tracking-locks.js';
import {
  BakingTrays,
  type BakingTray,
  type BakingTrayFilter,
  type TrayChange,
} from '../application/baking-trays.js';

interface TrayRow extends RowDataPacket {
  id: string;
  card_id: string | null;
  remark: string;
  version: number;
}

export async function lockBakingTray(db: PoolConnection, id: string): Promise<TrayRow> {
  const [[row]] = await db.execute<TrayRow[]>(
    'SELECT id, card_id, remark, version FROM production_baking_tray WHERE id = CAST(? AS UNSIGNED) FOR UPDATE',
    [id],
  );
  if (!row)
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TRAY_NOT_FOUND',
      '盘号未登记或已删除，请在烤盘绑定页核对',
    );
  return row;
}

export async function bindBakingTray(
  db: PoolConnection,
  tray: TrayRow,
  cardId: string,
  actorId: string,
): Promise<void> {
  if (tray.card_id !== null) throw trackingStateConflict('该烤盘已占用，请核对当前绑定');
  try {
    await db.execute(
      'UPDATE production_baking_tray SET card_id = CAST(? AS UNSIGNED), version = version + 1 WHERE id = CAST(? AS UNSIGNED)',
      [cardId, tray.id],
    );
  } catch (error) {
    if (error instanceof DatabaseError && error.code === 'ER_DUP_ENTRY')
      throw trackingStateConflict('这张追踪卡已占用其他烤盘');
    throw error;
  }
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production.baking_tray.bind',
    targetId: tray.id,
    before: { cardId: null },
    after: { cardId },
  });
}

type AutomaticReleaseReason = 'voided' | 'required_steps_completed';

async function releaseTray(
  db: PoolConnection,
  tray: TrayRow,
  reason: 'manual' | AutomaticReleaseReason,
  actorId: string,
) {
  await db.execute(
    'UPDATE production_baking_tray SET card_id = NULL, version = version + 1 WHERE id = CAST(? AS UNSIGNED)',
    [tray.id],
  );
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production.baking_tray.unbind',
    targetId: tray.id,
    before: { cardId: tray.card_id },
    after: { cardId: null, reason },
  });
}

export async function releaseTrayForCard(
  db: PoolConnection,
  cardId: string,
  reason: AutomaticReleaseReason,
  actorId: string,
): Promise<void> {
  const [[tray]] = await db.execute<TrayRow[]>(
    'SELECT id, card_id, remark, version FROM production_baking_tray WHERE card_id = CAST(? AS UNSIGNED) FOR UPDATE',
    [cardId],
  );
  if (tray) await releaseTray(db, tray, reason, actorId);
}

async function registerTray(db: PoolConnection, remark: string, actorId: string): Promise<string> {
  await db.execute('INSERT INTO production_baking_tray (remark) VALUES (?)', [remark]);
  const [[row]] = await db.query<RowDataPacket[]>('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
  const id: string = row.id;
  await writeTransactionalAudit(db, {
    actorId,
    action: 'production.baking_tray.register',
    targetId: id,
    before: null,
    after: { remark },
  });
  return id;
}

export class MysqlBakingTrays extends BakingTrays {
  registerBatch(quantity: number, remark: string, context: TrackingCommandContext) {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.baking_tray.register_batch.v1',
        input: { quantity, remark },
        decodeResult(value: unknown) {
          if (
            !value ||
            typeof value !== 'object' ||
            !('ids' in value) ||
            !Array.isArray(value.ids) ||
            value.ids.length !== quantity ||
            !value.ids.every(isDatabaseId)
          ) {
            throw new Error('烤盘批量登记结果无效');
          }
          return { ids: value.ids };
        },
      },
      () =>
        withTransaction(async (db) => {
          const ids: string[] = [];
          for (let i = 0; i < quantity; i++) {
            ids.push(await registerTray(db, remark, context.actorId));
          }
          return { ids };
        }),
    );
  }

  list({ keyword, occupied, page, pageSize }: BakingTrayFilter) {
    return withTransaction(async (db) => {
      const filters: string[] = [];
      const params: string[] = [];
      const search = normalizeTrackingCardNo(keyword ?? '');
      if (search) {
        filters.push("(LOCATE(?, CONCAT('p-', t.id)) > 0 OR LOCATE(?, c.card_no) > 0)");
        params.push(search, search);
      }
      if (occupied !== undefined)
        filters.push(occupied ? 't.card_id IS NOT NULL' : 't.card_id IS NULL');
      const from = `FROM production_baking_tray t LEFT JOIN production_tracking_card c ON c.id = t.card_id ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}`;
      const [[count]] = await db.execute<RowDataPacket[]>(
        `SELECT COUNT(*) AS total ${from}`,
        params,
      );
      const [items] = await db.query<(RowDataPacket & BakingTray)[]>(
        `SELECT t.id, CONCAT('p-', t.id) AS trayNo, c.card_no AS cardNo, t.remark, t.version ${from} ORDER BY (CONCAT('p-', t.id) = ?) DESC, t.id DESC LIMIT ? OFFSET ?`,
        [...params, search, pageSize, (page - 1) * pageSize],
      );
      return { items, total: Number(count.total), page, pageSize };
    });
  }

  change(change: TrayChange, context: TrackingCommandContext) {
    return executeIdempotently(
      {
        ...context,
        scope: `production.baking_tray.${change.action}.v1`,
        input: change,
        decodeResult(value: unknown) {
          if (!value || typeof value !== 'object' || !('id' in value) || !isDatabaseId(value.id))
            throw new Error('烤盘办理结果无效');
          return { id: value.id };
        },
      },
      () =>
        withTransaction(async (db) => {
          const actorId = context.actorId;
          const action = `production.baking_tray.${change.action}`;
          if (change.action === 'register') {
            return { id: await registerTray(db, change.remark, actorId) };
          }
          const card =
            change.action === 'bind' ? await requireBindableCard(db, change.cardNo) : null;
          const tray = await lockBakingTray(db, change.id);
          if (tray.version !== change.version)
            throw new BusinessRuleError(
              'conflict',
              'CONCURRENT_MODIFICATION',
              '烤盘已更新，请刷新后核对',
            );
          if (card) {
            await bindBakingTray(db, tray, card.id, actorId);
          } else {
            if (change.action === 'edit') {
              await db.execute(
                'UPDATE production_baking_tray SET remark = ?, version = version + 1 WHERE id = CAST(? AS UNSIGNED)',
                [change.remark, tray.id],
              );
            } else if (change.action === 'unbind') {
              if (!tray.card_id) throw trackingStateConflict('该烤盘已经空闲');
              await releaseTray(db, tray, 'manual', actorId);
              return { id: tray.id };
            } else if (change.action === 'remove') {
              if (tray.card_id)
                throw trackingStateConflict('占用中的烤盘不能删除，请先核对实物并解绑');
              await db.execute(
                'DELETE FROM production_baking_tray WHERE id = CAST(? AS UNSIGNED)',
                [tray.id],
              );
            }
            await writeTransactionalAudit(db, {
              actorId,
              action,
              targetId: tray.id,
              before: { cardId: tray.card_id, remark: tray.remark },
              after: change.action === 'edit' ? { remark: change.remark } : { removed: true },
            });
          }
          return { id: tray.id };
        }),
    );
  }
}

async function requireBindableCard(db: PoolConnection, code: string) {
  const [[identity]] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM production_tracking_card WHERE card_no = ?',
    [normalizeTrackingCardNo(code)],
  );
  if (!identity) throw trackingCardNotFound();
  const task = await lockTrackingTaskForCard(db, identity.id);
  const card = await lockTrackingCard(db, identity.id, task.id);
  if (
    task.task_type !== 'mass_production' ||
    task.status !== 'doing' ||
    !['unused', 'in_progress'].includes(card.status) ||
    card.quantity < 1
  )
    throw trackingStateConflict('请选择执行中批量任务的未使用或流转中追踪卡');
  return card;
}
