import {
  bindBakingTray,
  lockBakingTray,
  releaseTrayForVoid,
} from '../../trays/infrastructure/mysql-baking-trays.js';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../../common/idempotency/mysql-idempotency.js';
import { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import { releaseNormalMarksForVoid } from '../../events/infrastructure/mysql-tracking-item-marks.js';
import {
  TrackingRepository,
  type TrackingCardBulkCreationInput,
  type TrackingCardCreationInput,
  type TrackingCardFilter,
  type TrackingCardScanInput,
  type TrackingCardVoidInput,
  type TrackingCommandContext,
  type TrackingPage,
  type TrackingReportFilter,
  type TrackingTaskFilter,
} from '../application/tracking.repository.js';
import {
  trackingCardAuditActions,
  trackingCardNotFound,
  trackingStateConflict,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingPersonnelSnapshot,
  type TrackingReport,
  type TrackingScanResult,
  type TrackingTask,
  type TrackingWorkbench,
} from '../domain/tracking.js';
import {
  lockTrackingCard,
  lockTrackingTask,
  lockTrackingTaskForCard,
  type LockedTrackingCard,
  type LockedTrackingTask,
} from './mysql-tracking-locks.js';
import { allocateTrackingCardNumbers } from './mysql-tracking-number.js';
import {
  listTrackingCards,
  listTrackingReports,
  listTrackingTaskOptions,
  readTrackingCard,
  readTrackingCards,
  readTrackingSteps,
  readTrackingWorkbench,
} from './mysql-tracking-query.js';
import { readTrackingCardVoidReasons } from './queries/mysql-tracking-card-void-query.js';
import { decodeTrackingCard, decodeTrackingCards, decodeTrackingScan } from './tracking-result.js';

interface CardIdentityRow extends RowDataPacket {
  id: string;
  task_id: string;
}

interface VisitIdRow extends RowDataPacket {
  id: string;
}

@Injectable()
export class MysqlTrackingRepository extends TrackingRepository {
  constructor(private readonly personnel: TrackingPersonnelDirectory) {
    super();
  }

  listCards(filter: TrackingCardFilter): Promise<TrackingPage<TrackingCard>> {
    return withTransaction((db) => listTrackingCards(db, filter));
  }

  getCard(cardId: string): Promise<TrackingCardDetail> {
    return withTransaction((db) => readTrackingCard(db, cardId));
  }

  listTaskOptions(filter: TrackingTaskFilter): Promise<TrackingPage<TrackingTask>> {
    return withTransaction((db) => listTrackingTaskOptions(db, filter));
  }

  getWorkbench(taskId: string, includeSummary?: boolean): Promise<TrackingWorkbench> {
    return withTransaction((db) => readTrackingWorkbench(db, taskId, includeSummary));
  }

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<TrackingReport>> {
    return withTransaction((db) => listTrackingReports(db, filter));
  }

  createCard(
    taskId: string,
    input: TrackingCardCreationInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.executeOnce(
      trackingCardAuditActions.create,
      { taskId, ...input },
      context,
      decodeTrackingCard,
      async (db) => {
        const task = await lockTrackingTask(db, taskId);
        const firstStepId = await requireCreationStep(db, task);
        const person = await this.requirePersonnel(db, input.personnelId);
        const cardId = await createCardAtFirstStep(
          db,
          task,
          firstStepId,
          input,
          person,
          context.actorId,
        );
        return readTrackingCard(db, cardId);
      },
    );
  }

  createCards(
    taskId: string,
    input: TrackingCardBulkCreationInput,
    quantities: readonly number[],
    context: TrackingCommandContext,
  ): Promise<CreateTrackingCardsResult> {
    return this.executeOnce(
      trackingCardAuditActions.createBulk,
      { taskId, ...input },
      context,
      decodeTrackingCards,
      async (db) => {
        const task = await lockTrackingTask(db, taskId);
        await requireCreationStep(db, task);
        const person = await this.requirePersonnel(db, input.personnelId);
        const cardNos = await allocateTrackingCardNumbers(
          db,
          taskId,
          task.task_no,
          quantities.length,
        );
        const cardIds: string[] = [];
        for (const [index, quantity] of quantities.entries()) {
          const cardId = await insertCard(
            db,
            taskId,
            cardNos[index],
            quantity,
            null,
            input.remark ?? null,
            person,
            context.actorId,
          );
          cardIds.push(cardId);
        }
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: trackingCardAuditActions.createBulk,
          targetId: taskId,
          before: null,
          after: { ...input, ...person, cardIds, cardNos, quantities },
        });
        return { cards: await readTrackingCards(db, cardIds) };
      },
    );
  }

  scanCard(
    input: TrackingCardScanInput,
    context: TrackingCommandContext,
    mayCreate: boolean,
  ): Promise<TrackingScanResult> {
    return this.executeOnce(
      trackingCardAuditActions.scan,
      input,
      context,
      decodeTrackingScan,
      async (db) => {
        const task = await lockTrackingTask(db, input.taskId);
        let identity: CardIdentityRow | undefined;
        if (input.scanMode === 'tray') {
          const trayId = input.cardNo.slice(2);
          if (!input.cardNo.startsWith('p-') || !isDatabaseId(trayId))
            throw new BusinessRuleError(
              'invalid-input',
              'VALIDATION_ERROR',
              '请输入烤盘标签上的盘号，如 p-1',
            );
          const tray = await lockBakingTray(db, trayId);
          if (tray.card_id === null) {
            const firstStepId = await requireCreationStep(db, task);
            if (input.stepId !== firstStepId)
              throw trackingStateConflict('该烤盘空闲，请在首站扫码建卡或先手动绑定已有追踪卡');
            if (!mayCreate)
              throw new BusinessRuleError(
                'forbidden',
                'FORBIDDEN',
                '首站扫空盘建卡还需要办理追踪卡权限',
              );
            if (input.quantity === undefined)
              throw new BusinessRuleError(
                'invalid-input',
                'VALIDATION_ERROR',
                '首站扫空盘时请填写本盘数量',
              );
            const person = await this.requirePersonnel(db, input.personnelId);
            const cardId = await createCardAtFirstStep(
              db,
              task,
              firstStepId,
              { quantity: input.quantity, personnelId: input.personnelId },
              person,
              context.actorId,
            );
            await bindBakingTray(db, tray, cardId, context.actorId);
            return {
              createdCard: true,
              card: await readTrackingCard(db, cardId),
              duplicate: false,
              completedVisitId: null,
            };
          }
          [[identity]] = await db.execute<CardIdentityRow[]>(
            'SELECT id, task_id FROM production_tracking_card WHERE id = CAST(? AS UNSIGNED)',
            [tray.card_id],
          );
        } else {
          [[identity]] = await db.execute<CardIdentityRow[]>(
            'SELECT id, task_id FROM production_tracking_card WHERE card_no = ?',
            [input.cardNo],
          );
        }
        if (!identity) throw trackingCardNotFound();
        if (identity.task_id !== task.id)
          throw trackingStateConflict('追踪卡属于其他任务，请先在工作台切换任务');
        const card = await lockTrackingCard(db, identity.id, task.id);
        const steps = await readTrackingSteps(db, task.id);
        const target = steps.findIndex((step) => step.id === input.stepId);
        if (target < 0) {
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '所选工序不属于追踪卡所在任务',
          );
        }
        if (card.status === 'voided' || card.status === 'scrapped' || card.quantity === 0) {
          throw trackingStateConflict('这张追踪卡已作废或整盘报废，无法扫码流转');
        }
        const person = await this.requirePersonnel(db, input.personnelId);
        const [[existing]] = await db.execute<VisitIdRow[]>(
          `SELECT id FROM production_tracking_visit
         WHERE card_id = CAST(? AS UNSIGNED) AND task_step_id = CAST(? AS UNSIGNED)`,
          [card.id, input.stepId],
        );
        if (existing)
          return {
            card: await readTrackingCard(db, card.id),
            duplicate: true,
            completedVisitId: null,
          };

        requireExecutingTrackingTask(task);
        requireMutableTrackingCard(card);
        const current = steps.findIndex((step) => step.id === card.current_task_step_id);
        if (
          (card.status === 'unused' && card.current_task_step_id !== null) ||
          (card.status === 'in_progress' && current === -1)
        ) {
          throw trackingStateConflict('当前卡状态和到站记录不符，请刷新并核对追踪卡');
        }
        if (target !== current + 1) {
          const expected = steps[current + 1];
          throw trackingStateConflict(
            expected
              ? `请先流转至第 ${expected.step_order} 步「${expected.step_name}」并扫码`
              : '追踪卡已到达末站，请核对当前位置',
          );
        }
        const completedVisitId =
          card.current_task_step_id === null
            ? null
            : await completeVisit(
                db,
                card.id,
                card.current_task_step_id,
                card.quantity,
                task.unit,
                context.actorId,
              );
        await insertVisit(db, card.id, input.stepId, person, context.actorId);
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE production_tracking_card SET status = 'in_progress',
           current_task_step_id = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [input.stepId, card.id, card.version],
        );
        if (updated.affectedRows !== 1) throw cardVersionConflict();
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: trackingCardAuditActions.scan,
          targetId: card.id,
          before: { stepId: card.current_task_step_id },
          after: {
            stepId: input.stepId,
            completedVisitId,
            quantity: card.quantity,
            unit: task.unit,
            ...person,
          },
        });
        return { card: await readTrackingCard(db, card.id), duplicate: false, completedVisitId };
      },
    );
  }

  voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.executeOnce(
      trackingCardAuditActions.void,
      { cardId, ...input },
      context,
      decodeTrackingCard,
      async (db) => {
        const task = await lockTrackingTaskForCard(db, cardId);
        const card = await lockTrackingCard(db, cardId, task.id);
        if (card.version !== input.version) throw cardVersionConflict();
        const blockedReason = (await readTrackingCardVoidReasons(db, [cardId])).get(cardId);
        if (blockedReason === undefined) throw trackingCardNotFound();
        if (blockedReason !== null) throw trackingStateConflict(blockedReason);
        await releaseTrayForVoid(db, card.id, context.actorId);
        await releaseNormalMarksForVoid(db, cardId, input.reason, context.actorId);
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE production_tracking_card
         SET status = 'voided', void_reason = ?, voided_by = CAST(? AS UNSIGNED),
           voided_at = NOW(3), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [input.reason, context.actorId, card.id, input.version],
        );
        if (updated.affectedRows !== 1) throw cardVersionConflict();
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: trackingCardAuditActions.void,
          targetId: card.id,
          before: { status: card.status, version: card.version },
          after: { status: 'voided', version: card.version + 1, reason: input.reason },
        });
        return readTrackingCard(db, cardId);
      },
    );
  }

  private async requirePersonnel(
    db: PoolConnection,
    id: string,
  ): Promise<TrackingPersonnelSnapshot> {
    const person = await this.personnel.requireActive(id, db);
    return { personnelId: person.id, personnelCode: person.code, personnelName: person.name };
  }

  private executeOnce<TResult>(
    action: (typeof trackingCardAuditActions)[keyof typeof trackingCardAuditActions],
    input: object,
    context: TrackingCommandContext,
    decodeResult: (value: unknown) => TResult,
    write: (db: PoolConnection) => Promise<TResult>,
  ): Promise<TResult> {
    return executeIdempotently({ ...context, scope: `${action}.v1`, input, decodeResult }, () =>
      withTransaction(write),
    );
  }
}

async function createCardAtFirstStep(
  db: PoolConnection,
  task: LockedTrackingTask,
  firstStepId: string,
  input: TrackingCardCreationInput,
  person: TrackingPersonnelSnapshot,
  actorId: string,
): Promise<string> {
  const [cardNo] = await allocateTrackingCardNumbers(db, task.id, task.task_no, 1);
  const cardId = await insertCard(
    db,
    task.id,
    cardNo,
    input.quantity,
    firstStepId,
    input.remark ?? null,
    person,
    actorId,
  );
  await insertVisit(db, cardId, firstStepId, person, actorId);
  await writeTransactionalAudit(db, {
    actorId: actorId,
    action: trackingCardAuditActions.create,
    targetId: cardId,
    before: null,
    after: {
      taskId: task.id,
      cardNo,
      firstStepId,
      quantity: input.quantity,
      remark: input.remark,
      ...person,
    },
  });
  return cardId;
}

async function requireCreationStep(db: PoolConnection, task: LockedTrackingTask): Promise<string> {
  requireExecutingTrackingTask(task);
  const [first] = await readTrackingSteps(db, task.id);
  if (!first) throw trackingStateConflict('该任务缺少已下达的工序，请核对工艺路线');
  return first.id;
}

function requireExecutingTrackingTask(task: LockedTrackingTask): void {
  if (task.task_type !== 'mass_production') throw trackingStateConflict('批量任务才可办理追踪卡');
  if (task.status !== 'doing') throw trackingStateConflict('请在任务执行中办理追踪卡');
}

function requireMutableTrackingCard(card: LockedTrackingCard): void {
  if (card.quantity < 1 || (card.status !== 'unused' && card.status !== 'in_progress')) {
    throw trackingStateConflict('只有盘量为正的未使用或流转中追踪卡可以办理此操作');
  }
}

async function insertCard(
  db: PoolConnection,
  taskId: string,
  cardNo: string,
  quantity: number,
  stepId: string | null,
  remark: string | null,
  person: TrackingPersonnelSnapshot,
  actorId: string,
): Promise<string> {
  await db.execute(
    `INSERT INTO production_tracking_card (
       task_id, card_no, quantity, status, current_task_step_id,
       personnel_id, personnel_code, personnel_name, remark, created_by
     ) VALUES (CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED))`,
    [
      taskId,
      cardNo,
      quantity,
      stepId === null ? 'unused' : 'in_progress',
      stepId,
      person.personnelId,
      person.personnelCode,
      person.personnelName,
      remark,
      actorId,
    ],
  );
  const [[card]] = await db.execute<VisitIdRow[]>('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
  return card.id;
}

async function insertVisit(
  db: PoolConnection,
  cardId: string,
  stepId: string,
  person: TrackingPersonnelSnapshot,
  actorId: string,
): Promise<void> {
  await db.execute(
    `INSERT INTO production_tracking_visit (card_id, task_step_id, personnel_id, personnel_code, personnel_name, arrived_by)
     VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, CAST(? AS UNSIGNED))`,
    [cardId, stepId, person.personnelId, person.personnelCode, person.personnelName, actorId],
  );
}

async function completeVisit(
  db: PoolConnection,
  cardId: string,
  stepId: string,
  quantity: number,
  unit: string,
  actorId: string,
): Promise<string> {
  const [[visit]] = await db.execute<VisitIdRow[]>(
    `SELECT id FROM production_tracking_visit
     WHERE card_id = CAST(? AS UNSIGNED) AND task_step_id = CAST(? AS UNSIGNED)
       AND completed_at IS NULL FOR UPDATE`,
    [cardId, stepId],
  );
  if (!visit) throw trackingStateConflict('前站未登记到站或已完成报工，请刷新并核对记录');
  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE production_tracking_visit SET completed_at = NOW(3), completed_by = CAST(? AS UNSIGNED),
       reported_quantity = ?, reported_unit = ? WHERE id = CAST(? AS UNSIGNED) AND completed_at IS NULL`,
    [actorId, quantity, unit, visit.id],
  );
  if (updated.affectedRows !== 1) throw cardVersionConflict();
  return visit.id;
}

function cardVersionConflict(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    'CONCURRENT_MODIFICATION',
    '追踪卡已更新，请刷新后重新核对',
  );
}
