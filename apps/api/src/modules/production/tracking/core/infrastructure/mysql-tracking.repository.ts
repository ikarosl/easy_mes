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
import { ProcessStepService } from '../../../../product/processes/public.js';
import { TrackingPersonnelDirectory } from '../../../../identity/public.js';
import { releaseNormalMarksForVoid } from '../../events/infrastructure/mysql-tracking-item-marks.js';
import {
  TrackingRepository,
  type AuxiliaryReportInput,
  type CorrectAuxiliaryReportInput,
  type AssignTrackingOperatorInput,
  type CorrectTrackingOperatorInput,
  type TrackingCardBulkCreationInput,
  type TrackingCardCreationInput,
  type TrackingCardFilter,
  type TrackingCardScanInput,
  type TrackingCardVoidInput,
  type TrackingCommandContext,
  type TrackingPage,
  type TrackingPagination,
  type TrackingReportFilter,
  type TrackingTaskFilter,
  type TrackingVisitCommandInput,
} from '../application/tracking.repository.js';
import {
  requireExecutingTrackingTask,
  auxiliaryCorrectionAction,
  trackingCardAuditActions,
  trackingCardNotFound,
  trackingCardVersionConflict,
  trackingStateConflict,
  trackingVisitAuditActions,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingOperatorCorrection,
  type TrackingPersonnelSnapshot,
  type ProductionReport,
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
  auxiliaryCorrectionWindowSql,
  latestAuxiliaryCorrectionSql,
  listTrackingReports,
  listTrackingTaskOptions,
  readTrackingCard,
  readTrackingCards,
  readTrackingSteps,
  readTrackingWorkbench,
} from './mysql-tracking-query.js';
import {
  assignTrackingOperator,
  completeTrackingVisit,
  correctTrackingOperator,
} from './mysql-tracking-visit.js';
import { readTrackingCardVoidReasons } from './queries/mysql-tracking-card-void-query.js';
import {
  auxiliaryReportNotFound,
  listAuxiliaryCorrections,
} from './queries/mysql-auxiliary-corrections-query.js';
import { listTrackingOperatorCorrections } from './queries/mysql-tracking-operator-corrections-query.js';
import { decodeTrackingCard, decodeTrackingCards, decodeTrackingScan } from './tracking-result.js';

interface CardIdentityRow extends RowDataPacket {
  id: string;
  task_id: string;
}

interface VisitIdRow extends RowDataPacket {
  id: string;
}

function decodeAuxiliaryId(id: unknown) {
  if (!isDatabaseId(id)) throw new Error('辅助报工记录编号无效');
  return id;
}

const auxiliaryAction = 'production.auxiliary.report';
type TrackingAction =
  | typeof auxiliaryAction
  | typeof auxiliaryCorrectionAction
  | (typeof trackingCardAuditActions)[keyof typeof trackingCardAuditActions]
  | (typeof trackingVisitAuditActions)[keyof typeof trackingVisitAuditActions];

@Injectable()
export class MysqlTrackingRepository extends TrackingRepository {
  constructor(
    private readonly personnel: TrackingPersonnelDirectory,
    private readonly steps: ProcessStepService,
  ) {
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

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<ProductionReport>> {
    return withTransaction((db) => listTrackingReports(db, filter));
  }

  reportAuxiliary(input: AuxiliaryReportInput, context: TrackingCommandContext): Promise<string> {
    return this.executeOnce(
      auxiliaryAction,
      { ...input },
      context,
      decodeAuxiliaryId,
      async (db) => {
        const task = await lockTrackingTask(db, input.taskId);
        if (task.status !== 'pending' && task.status !== 'doing')
          throw trackingStateConflict('只有已下达或执行中的任务可以辅助报工，请重新选择任务');
        const step = await this.steps.requireAuxiliaryStep(input.processStepId);
        const leader = await this.requireLeader(db, input.personnelId);
        const operator = await this.personnel.requireActive(input.operatorId, db);
        await db.execute(
          `INSERT INTO production_work_report
          (report_type, task_id, process_step_id, step_code, step_name, operator_id, operator_code, operator_name,
           report_leader_id, report_leader_code, report_leader_name, reported_quantity, completed_by)
         VALUES ('auxiliary', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            task.id,
            step.id,
            step.stepCode,
            step.stepName,
            operator.id,
            operator.code,
            operator.name,
            leader.personnelId,
            leader.personnelCode,
            leader.personnelName,
            input.quantity,
            context.actorId,
          ],
        );
        const [[row]] = await db.execute<VisitIdRow[]>(
          'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
        );
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: auxiliaryAction,
          targetId: row.id,
          before: null,
          after: { ...input },
        });
        return row.id;
      },
    );
  }

  listAuxiliaryCorrections(id: string, pagination: TrackingPagination) {
    return withTransaction((db) => listAuxiliaryCorrections(db, id, pagination));
  }

  correctAuxiliaryReport(
    id: string,
    input: CorrectAuxiliaryReportInput,
    context: TrackingCommandContext,
  ) {
    return this.executeOnce(
      auxiliaryCorrectionAction,
      { id, ...input },
      context,
      decodeAuxiliaryId,
      async (db) => {
        const [[current]] = await db.execute<
          (RowDataPacket & {
            processStepId: string;
            stepCode: string;
            stepName: string;
            operatorId: string;
            operatorCode: string;
            operatorName: string;
            quantity: number;
          })[]
        >(
          `SELECT process_step_id AS processStepId, step_code AS stepCode, step_name AS stepName,
                operator_id AS operatorId, operator_code AS operatorCode, operator_name AS operatorName,
                reported_quantity AS quantity
         FROM production_work_report
         WHERE id = CAST(? AS UNSIGNED) AND report_type = 'auxiliary' FOR UPDATE`,
          [id],
        );
        if (!current) throw auxiliaryReportNotFound();

        // 拿到明细行锁后再读最近的日志，确保包含刚提交的更正。
        const [[version]] = await db.execute<RowDataPacket[]>(
          `SELECT (${latestAuxiliaryCorrectionSql}) AS latestId FROM production_work_report r WHERE r.id = CAST(? AS UNSIGNED)`,
          [id],
        );
        if (version.latestId !== input.latestCorrectionId) {
          throw new BusinessRuleError(
            'conflict',
            'CONCURRENT_MODIFICATION',
            '辅助报工已更正，请刷新后核对',
          );
        }
        if (
          current.operatorId === input.operatorId &&
          current.processStepId === input.processStepId &&
          current.quantity === input.quantity
        ) {
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '请修改操作员、辅助工序或报工数量',
          );
        }

        const leader = await this.requireLeader(db, input.personnelId);
        const step =
          current.processStepId === input.processStepId
            ? current
            : await this.steps.requireAuxiliaryStep(input.processStepId);
        const operator =
          current.operatorId === input.operatorId
            ? { code: current.operatorCode, name: current.operatorName }
            : await this.personnel.requireActive(input.operatorId, db);
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE production_work_report r
         SET process_step_id = ?, step_code = ?, step_name = ?, operator_id = ?,
             operator_code = ?, operator_name = ?, reported_quantity = ?
         WHERE r.id = CAST(? AS UNSIGNED) AND r.report_type = 'auxiliary' AND ${auxiliaryCorrectionWindowSql}`,
          [
            input.processStepId,
            step.stepCode,
            step.stepName,
            input.operatorId,
            operator.code,
            operator.name,
            input.quantity,
            id,
          ],
        );
        if (updated.affectedRows !== 1)
          throw trackingStateConflict('该辅助报工已满 48 小时，只能查看记录');
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          targetId: id,
          action: auxiliaryCorrectionAction,
          before: { ...current },
          after: {
            processStepId: input.processStepId,
            stepCode: step.stepCode,
            stepName: step.stepName,
            operatorId: input.operatorId,
            operatorCode: operator.code,
            operatorName: operator.name,
            quantity: input.quantity,
            ...leader,
            reason: input.reason,
          },
        });
        return id;
      },
    );
  }

  listOperatorCorrections(
    visitId: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<TrackingOperatorCorrection>> {
    return withTransaction((db) => listTrackingOperatorCorrections(db, visitId, pagination));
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
        const person = await this.requireLeader(db, input.personnelId);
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
        const person = await this.requireLeader(db, input.personnelId);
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
            const person = await this.requireLeader(db, input.personnelId);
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
              previousStepPending: false,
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
        const person = await this.requireLeader(db, input.personnelId);
        const [[existing]] = await db.execute<VisitIdRow[]>(
          `SELECT id FROM production_tracking_visit
         WHERE card_id = CAST(? AS UNSIGNED) AND task_step_id = CAST(? AS UNSIGNED)`,
          [card.id, input.stepId],
        );
        if (existing)
          return {
            card: await readTrackingCard(db, card.id),
            duplicate: true,
            previousStepPending: false,
          };

        requireExecutingTrackingTask(task.task_type, task.status);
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
        if (card.current_task_step_id !== null) {
          const [[previous]] = await db.execute<
            (RowDataPacket & { completed_at: string | null })[]
          >(
            `SELECT completed_at FROM production_tracking_visit
             WHERE card_id = CAST(? AS UNSIGNED) AND task_step_id = CAST(? AS UNSIGNED)`,
            [card.id, card.current_task_step_id],
          );
          if (!previous) throw trackingStateConflict('前站缺少到站记录，请刷新并核对追踪卡');
          if (previous.completed_at === null) {
            return {
              card: await readTrackingCard(db, card.id),
              duplicate: false,
              previousStepPending: true,
            };
          }
        }
        await insertVisit(db, card.id, input.stepId, person, context.actorId);
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE production_tracking_card SET status = 'in_progress',
           current_task_step_id = CAST(? AS UNSIGNED), version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [input.stepId, card.id, card.version],
        );
        if (updated.affectedRows !== 1) throw trackingCardVersionConflict();
        await writeTransactionalAudit(db, {
          actorId: context.actorId,
          action: trackingCardAuditActions.scan,
          targetId: card.id,
          before: { stepId: card.current_task_step_id },
          after: {
            stepId: input.stepId,
            quantity: card.quantity,
            unit: task.unit,
            ...person,
          },
        });
        return {
          card: await readTrackingCard(db, card.id),
          duplicate: false,
          previousStepPending: false,
        };
      },
    );
  }

  assignOperator(
    visitId: string,
    input: AssignTrackingOperatorInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.executeOnce(
      trackingVisitAuditActions.assignOperator,
      { visitId, ...input },
      context,
      decodeTrackingCard,
      (db) => assignTrackingOperator(db, this.personnel, visitId, input, context.actorId),
    );
  }

  completeVisit(
    visitId: string,
    input: TrackingVisitCommandInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.executeOnce(
      trackingVisitAuditActions.complete,
      { visitId, ...input },
      context,
      decodeTrackingCard,
      (db) => completeTrackingVisit(db, this.personnel, visitId, input, context.actorId),
    );
  }

  correctOperator(
    visitId: string,
    input: CorrectTrackingOperatorInput,
    context: TrackingCommandContext,
  ): Promise<TrackingCardDetail> {
    return this.executeOnce(
      trackingVisitAuditActions.correctOperator,
      { visitId, ...input },
      context,
      decodeTrackingCard,
      (db) => correctTrackingOperator(db, this.personnel, visitId, input, context.actorId),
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
        if (card.version !== input.version) throw trackingCardVersionConflict();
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
        if (updated.affectedRows !== 1) throw trackingCardVersionConflict();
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

  private async requireLeader(db: PoolConnection, id: string): Promise<TrackingPersonnelSnapshot> {
    const person = await this.personnel.requireActive(id, db, 'leader');
    return { personnelId: person.id, personnelCode: person.code, personnelName: person.name };
  }

  private executeOnce<TResult>(
    action: TrackingAction,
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
  requireExecutingTrackingTask(task.task_type, task.status);
  const [first] = await readTrackingSteps(db, task.id);
  if (!first) throw trackingStateConflict('该任务缺少已下达的工序，请核对工艺路线');
  return first.id;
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
