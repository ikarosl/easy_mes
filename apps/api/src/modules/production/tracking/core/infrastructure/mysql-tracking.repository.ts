import {
  bindBakingTray,
  lockBakingTray,
  releaseTrayForCard,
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
  type TaskStepReportInput,
  type CorrectAuxiliaryReportInput,
  type AssignTrackingOperatorInput,
  type CorrectTrackingReportInput,
  type ReportSummaryFilter,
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
  type CorrectTrackingReportResult,
  type CreateTrackingCardsResult,
  type TrackingCard,
  type TrackingCardDetail,
  type TrackingReportCorrection,
  type TrackingPersonnelSnapshot,
  type ProductionReport,
  type StepReportSummary,
  type TrackingScanResult,
  type TrackingTaskOption,
  type TrackingWorkbench,
  type TrackingWorkbenchStatistics,
  type VoidedTrackingCard,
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
  readReportSummary,
  readTrackingSteps,
  readTrackingWorkbench,
  readWorkbenchSopIds,
} from './mysql-tracking-query.js';
import {
  assignTrackingOperator,
  completeTrackingVisit,
  correctTrackingReport,
} from './mysql-tracking-visit.js';
import { readTrackingCardVoidReasons } from './queries/mysql-tracking-card-void-query.js';
import {
  auxiliaryReportNotFound,
  listAuxiliaryCorrections,
} from './queries/mysql-auxiliary-corrections-query.js';
import { listTrackingReportCorrections } from './queries/mysql-tracking-report-corrections-query.js';
import {
  decodeCorrectedTrackingReport,
  decodeTrackingCard,
  decodeTrackingCards,
  decodeTrackingScan,
  decodeVoidedTrackingCard,
} from './tracking-result.js';
import {
  openTrackingWork,
  recordAuxiliaryWork,
  requireTaskReportStep,
  type ReportStep,
} from './mysql-work-report.js';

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
const taskStepReportAction = 'production.auxiliary.report-step';
type TrackingAction =
  | typeof auxiliaryAction
  | typeof taskStepReportAction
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

  listTaskOptions(filter: TrackingTaskFilter): Promise<TrackingPage<TrackingTaskOption>> {
    return withTransaction((db) => listTrackingTaskOptions(db, filter));
  }

  getWorkbench(
    taskId: string,
    statistics: TrackingWorkbenchStatistics,
  ): Promise<TrackingWorkbench> {
    return withTransaction((db) => readTrackingWorkbench(db, taskId, statistics));
  }

  getWorkbenchSopIds(taskId: string, stepId?: string): Promise<Map<string, string[]>> {
    return withTransaction((db) => readWorkbenchSopIds(db, taskId, stepId));
  }

  listReports(filter: TrackingReportFilter): Promise<TrackingPage<ProductionReport>> {
    return withTransaction((db) => listTrackingReports(db, filter));
  }

  getReportSummary(filter: ReportSummaryFilter): Promise<StepReportSummary[]> {
    return withTransaction((db) => readReportSummary(db, filter));
  }

  reportAuxiliary(
    input: AuxiliaryReportInput | TaskStepReportInput,
    context: TrackingCommandContext,
  ): Promise<string> {
    const action = 'stepId' in input ? taskStepReportAction : auxiliaryAction;
    return this.executeOnce(action, { ...input }, context, decodeAuxiliaryId, async (db) => {
      const task = await lockTrackingTask(db, input.taskId);
      if (task.task_type !== 'mass_production' || !['pending', 'doing'].includes(task.status))
        throw trackingStateConflict('请选择已下达或执行中的批量任务办理辅助报工');
      const step =
        'stepId' in input
          ? await requireTaskReportStep(db, task.id, input.stepId)
          : await this.requireAuxiliaryStep(input.processStepId);
      const leader = await this.personnel.requireActive(input.personnelId, db, 'leader');
      const operator = await this.personnel.requireActive(input.operatorId, db);
      await recordAuxiliaryWork(db, task.id, step, operator, input, leader, context.actorId);
      const [[row]] = await db.execute<VisitIdRow[]>('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
      await writeTransactionalAudit(db, {
        actorId: context.actorId,
        action,
        targetId: row.id,
        before: null,
        after: { ...input, ...step, quantity: input.inputQuantity - input.scrapQuantity },
      });
      return row.id;
    });
  }

  private async requireAuxiliaryStep(processStepId: string): Promise<ReportStep> {
    const { stepCode, stepName } = await this.steps.requireAuxiliaryStep(processStepId);
    return { stepId: null, stepOrder: null, processStepId, stepCode, stepName };
  }

  private async correctedReportStep(
    db: PoolConnection,
    current: ReportStep & { taskId: string },
    input: CorrectAuxiliaryReportInput,
  ): Promise<ReportStep> {
    if (current.stepId !== null && input.stepId && input.processStepId === undefined) {
      return input.stepId === current.stepId
        ? current
        : requireTaskReportStep(db, current.taskId, input.stepId);
    }
    if (current.stepId === null && input.processStepId && input.stepId === undefined) {
      return input.processStepId === current.processStepId
        ? current
        : this.requireAuxiliaryStep(input.processStepId);
    }
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      current.stepId === null ? '请选择辅助工序' : '请从原任务的工艺路线中选择一道工序',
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
          (RowDataPacket &
            ReportStep & {
              taskId: string;
              operatorId: string;
              operatorCode: string;
              operatorName: string;
              inputQuantity: number;
              scrapQuantity: number;
              quantity: number;
            })[]
        >(
          `SELECT r.task_id AS taskId, r.auxiliary_task_step_id AS stepId, s.step_order AS stepOrder,
                r.process_step_id AS processStepId, r.step_code AS stepCode, r.step_name AS stepName,
                r.operator_id AS operatorId, r.operator_code AS operatorCode, r.operator_name AS operatorName,
                r.input_quantity AS inputQuantity, r.scrap_quantity AS scrapQuantity, r.reported_quantity AS quantity
         FROM production_work_report r LEFT JOIN production_task_step s ON s.id = r.auxiliary_task_step_id
         WHERE r.id = CAST(? AS UNSIGNED) AND r.report_type = 'auxiliary' FOR UPDATE OF r`,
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
        const step = await this.correctedReportStep(db, current, input);
        if (
          current.operatorId === input.operatorId &&
          current.stepId === step.stepId &&
          current.processStepId === step.processStepId &&
          current.inputQuantity === input.inputQuantity &&
          current.scrapQuantity === input.scrapQuantity
        ) {
          throw new BusinessRuleError(
            'invalid-input',
            'VALIDATION_ERROR',
            '请修改操作员、工序、投入量或报废量',
          );
        }

        const leader = await this.requireLeader(db, input.personnelId);
        const operator =
          current.operatorId === input.operatorId
            ? { code: current.operatorCode, name: current.operatorName }
            : await this.personnel.requireActive(input.operatorId, db);
        const [updated] = await db.execute<ResultSetHeader>(
          `UPDATE production_work_report r
         SET auxiliary_task_step_id = ?, process_step_id = ?, step_code = ?, step_name = ?, operator_id = ?,
             operator_code = ?, operator_name = ?, input_quantity = ?, scrap_quantity = ?
         WHERE r.id = CAST(? AS UNSIGNED) AND r.report_type = 'auxiliary' AND ${auxiliaryCorrectionWindowSql}`,
          [
            step.stepId,
            step.processStepId,
            step.stepCode,
            step.stepName,
            input.operatorId,
            operator.code,
            operator.name,
            input.inputQuantity,
            input.scrapQuantity,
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
            stepId: step.stepId,
            stepOrder: step.stepOrder,
            processStepId: step.processStepId,
            stepCode: step.stepCode,
            stepName: step.stepName,
            operatorId: input.operatorId,
            operatorCode: operator.code,
            operatorName: operator.name,
            inputQuantity: input.inputQuantity,
            scrapQuantity: input.scrapQuantity,
            quantity: input.inputQuantity - input.scrapQuantity,
            ...leader,
            reason: input.reason,
          },
        });
        return id;
      },
    );
  }

  listReportCorrections(
    visitId: string,
    pagination: TrackingPagination,
  ): Promise<TrackingPage<TrackingReportCorrection>> {
    return withTransaction((db) => listTrackingReportCorrections(db, visitId, pagination));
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
        await requireCreationStep(db, task, input.stepId);
        const person = await this.requireLeader(db, input.personnelId);
        const cardId = await createCardAtFirstStep(db, task, input, person, context.actorId);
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
      (value) => decodeTrackingCards(value, quantities),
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
        return {
          cards: cardIds.map((id, index) => ({
            id,
            cardNo: cardNos[index],
            quantity: quantities[index],
            unit: task.unit,
          })),
        };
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
            const first = await requireCreationStep(db, task, input.stepId, input.cardNo);
            if (!mayCreate)
              throw new BusinessRuleError(
                'forbidden',
                'FORBIDDEN',
                `烤盘 ${input.cardNo} 尚未绑定追踪卡。请核对盘号，建卡还需要「办理追踪卡」权限。`,
              );
            if (input.createIfEmpty !== true)
              throw trackingStateConflict(
                `烤盘 ${input.cardNo} 尚未绑定追踪卡。请核对盘号，需要在「${first.step_name}」建卡时先勾选「扫空盘自动建卡」。`,
              );
            if (input.quantity === undefined)
              throw new BusinessRuleError(
                'invalid-input',
                'VALIDATION_ERROR',
                '扫空盘时请填写本盘数量',
              );
            const person = await this.requireLeader(db, input.personnelId);
            const cardId = await createCardAtFirstStep(
              db,
              task,
              { quantity: input.quantity, personnelId: input.personnelId, stepId: input.stepId },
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
        const target = steps.find((step) => step.id === input.stepId);
        if (!target) {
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
        const [visits] = await db.execute<
          (RowDataPacket & { task_step_id: string; completed_at: string | null })[]
        >(
          'SELECT task_step_id, completed_at FROM production_tracking_visit WHERE card_id = CAST(? AS UNSIGNED)',
          [card.id],
        );
        const visited = new Map(visits.map((visit) => [visit.task_step_id, visit]));
        if (visited.has(input.stepId))
          return {
            card: await readTrackingCard(db, card.id),
            duplicate: true,
            previousStepPending: false,
          };

        requireExecutingTrackingTask(task.task_type, task.status);
        requireMutableTrackingCard(card);
        if (!target.enabled)
          throw trackingStateConflict(
            '该工序不随卡，不能扫码到站。如需登记工作量，请使用辅助报工。',
          );
        if (
          (card.status === 'unused' && card.current_task_step_id !== null) ||
          (card.status === 'in_progress' &&
            !steps.some((step) => step.id === card.current_task_step_id))
        ) {
          throw trackingStateConflict('当前卡状态和到站记录不符，请刷新并核对追踪卡');
        }
        const next = steps.find((step) => step.enabled && !visited.has(step.id));
        if (next && next.id !== target.id) {
          throw trackingStateConflict(
            `本盘应先到「${next.step_name}」（序号 ${next.step_order}）。请核对盘号和当前工作工序。`,
          );
        }
        if (card.current_task_step_id !== null) {
          const previous = visited.get(card.current_task_step_id);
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

  correctReport(
    visitId: string,
    input: CorrectTrackingReportInput,
    context: TrackingCommandContext,
  ): Promise<CorrectTrackingReportResult> {
    return this.executeOnce(
      trackingVisitAuditActions.correctReport,
      { visitId, ...input },
      context,
      decodeCorrectedTrackingReport,
      (db) => correctTrackingReport(db, this.personnel, visitId, input, context.actorId),
    );
  }

  voidCard(
    cardId: string,
    input: TrackingCardVoidInput,
    context: TrackingCommandContext,
  ): Promise<VoidedTrackingCard> {
    return this.executeOnce(
      trackingCardAuditActions.void,
      { cardId, ...input },
      context,
      decodeVoidedTrackingCard,
      async (db) => {
        const task = await lockTrackingTaskForCard(db, cardId);
        const card = await lockTrackingCard(db, cardId, task.id);
        if (card.version !== input.version) throw trackingCardVersionConflict();
        const blockedReason = (await readTrackingCardVoidReasons(db, [cardId])).get(cardId);
        if (blockedReason === undefined) throw trackingCardNotFound();
        if (blockedReason !== null) throw trackingStateConflict(blockedReason);
        await releaseTrayForCard(db, card.id, 'voided', context.actorId);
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
        return { id: card.id };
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
  input: TrackingCardCreationInput,
  person: TrackingPersonnelSnapshot,
  actorId: string,
): Promise<string> {
  const firstStepId = input.stepId;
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

async function requireCreationStep(
  db: PoolConnection,
  task: LockedTrackingTask,
  stepId?: string,
  trayNo?: string,
) {
  requireExecutingTrackingTask(task.task_type, task.status);
  const first = (await readTrackingSteps(db, task.id)).find((step) => step.enabled);
  if (!first) throw trackingStateConflict('本任务没有随卡工序，请刷新任务并核对工序。');
  if (stepId !== undefined && stepId !== first.id) {
    const message = trayNo ? `烤盘 ${trayNo} 尚未绑定追踪卡。请核对盘号。` : '';
    throw trackingStateConflict(
      `${message}只能在首道随卡工序「${first.step_name}」（序号 ${first.step_order}）建卡。`,
    );
  }
  return first;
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
  await openTrackingWork(db, cardId, stepId);
}
