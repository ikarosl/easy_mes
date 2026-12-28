import { withTransaction } from '@mes/database';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import {
  handleNumberConflict,
  registerProductionNumber,
  suggestProductionNumber,
} from '../../../../common/numbering/mysql-business-number.js';
import { assertNoProductionIssueForWorkOrder } from '../../../inventory/allocation/public.js';
import { AttachmentReferenceService, AttachmentService } from '../../../attachment/public.js';
import { displayWorkOrderStatus } from '../../domain/work-order.js';
import { closeTaskMaterials } from '../../material-demand/infrastructure/task-material-changes.js';
import { taskStepHistory } from '../application/task-step-history.js';
import {
  ProductionTaskRepository,
  type TaskChange,
  type TaskStateAction,
  type ConfigureSteps,
  type SavedTaskSteps,
  type TaskCommandContext,
  type SavedTask,
  type TaskListFilter,
  type TaskListRecord,
  type TaskOption,
  type TaskOptionFilter,
  type TaskPage,
  type TaskSearchFilter,
  type TaskStoredDetail,
  type TaskWorkOrderOption,
} from '../application/production-task.repository.js';
import {
  taskErrorCodes,
  changedTaskSteps,
  sameSopFiles,
  type TaskDraft,
  type TaskPlan,
  type TaskProductSnapshot,
  type TaskRecord,
  type TaskStepDraft,
  type TaskWorkOrder,
} from '../domain/production-task.js';
import {
  listOpenTaskWorkOrders,
  listTaskOptions,
  listTasks,
  lockTask,
  lockTaskWorkOrders,
  readTaskRecord,
  readTaskDetail,
  readTaskSteps,
} from './mysql-production-task-query.js';
import { decodeTaskResult, decodeSavedTaskSteps } from './production-task-result.js';

type SqlValue = string | number | null;
type ChangeSql = { assignments: string; values: SqlValue[] };

const productAssignments =
  'product_id = CAST(? AS UNSIGNED), product_code = ?, product_name = ?, unit = ?';

@Injectable()
export class MysqlProductionTaskRepository extends ProductionTaskRepository {
  constructor(
    private readonly references: AttachmentReferenceService,
    private readonly attachments: AttachmentService,
  ) {
    super();
  }

  suggestNumber(): Promise<string> {
    return suggestProductionNumber('production_batch');
  }

  list(filter: TaskListFilter): Promise<TaskPage<TaskListRecord>> {
    return withTransaction((db) => listTasks(db, filter));
  }

  listOptions(filter: TaskOptionFilter): Promise<TaskPage<TaskOption>> {
    return withTransaction((db) => listTaskOptions(db, filter));
  }

  listOpenWorkOrders(filter: TaskSearchFilter): Promise<TaskPage<TaskWorkOrderOption>> {
    return withTransaction((db) => listOpenTaskWorkOrders(db, filter));
  }

  find(id: string): Promise<TaskStoredDetail> {
    return withTransaction((db) => readTaskDetail(db, id));
  }

  findSteps(id: string) {
    return withTransaction((db) => readTaskSteps(db, id));
  }

  executeOnce(
    context: TaskCommandContext,
    action: 'create' | 'update' | TaskStateAction['type'],
    input: object,
    work: () => Promise<SavedTask>,
  ): Promise<SavedTask> {
    return executeIdempotently(
      { ...context, input, scope: `production.task.${action}.v3`, decodeResult: decodeTaskResult },
      work,
    );
  }

  create(actorId: string, taskNo: string, prepare: () => Promise<TaskDraft>): Promise<SavedTask> {
    return withTransaction(async (db) => {
      const draft = await prepare();
      await registerProductionNumber(db, 'production_batch', taskNo);
      await db
        .execute<ResultSetHeader>(
          `INSERT INTO production_task (
           task_no, work_order_id, task_type, owner_id, market_owner_id, product_model, planned_quantity, route_id,
           plan_start_date, plan_end_date, remark, product_id, product_code, product_name, unit, created_by
         ) VALUES (?, CAST(? AS UNSIGNED), ?, CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, CAST(? AS UNSIGNED),
           ?, ?, ?, CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED))`,
          [taskNo, draft.workOrderId, ...planValues(draft), ...productValues(draft), actorId],
        )
        .catch(handleNumberConflict);
      const [[{ id }]] = await db.execute<(RowDataPacket & { id: string })[]>(
        'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
      );
      const after = await readTaskRecord(db, id);
      await writeTransactionalAudit(db, {
        actorId,
        action: 'production-task.create',
        targetId: id,
        before: null,
        after: taskAudit(after),
      });
      return savedTask(after);
    });
  }

  configureSteps(
    id: string,
    version: number,
    action: ConfigureSteps,
    context: TaskCommandContext,
    authorize: (task: TaskRecord, orders: ReadonlyMap<string, TaskWorkOrder>) => void,
  ): Promise<SavedTaskSteps> {
    return executeIdempotently(
      {
        ...context,
        input: { id, version, ...action },
        scope: 'production.task.configure-steps.v3',
        decodeResult: decodeSavedTaskSteps,
      },
      () =>
        withTransaction(async (db) => {
          const task = await lockTask(db, id);
          if (task.version !== version) throw versionConflict();
          authorize(task, await lockTaskWorkOrders(db, [task.workOrderId]));

          const before = await readTaskSteps(db, id);
          const changes = changedTaskSteps(before, action);
          if (!changes.length) return { id, version };
          await updateTaskSteps(db, { id, steps: before }, changes);
          const [result] = await db.execute<ResultSetHeader>(
            'UPDATE production_task SET updated_at = CURRENT_TIMESTAMP(3), version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?',
            [id, version],
          );
          if (result.affectedRows !== 1) throw versionConflict();

          // 调整随卡和顺序不改变工序身份或附件。用已写入的值生成差异，保留未改工序用于同名判断。
          const byId = new Map(changes.map((change) => [change.step.id, change]));
          const after = before
            .map((step) => {
              const change = byId.get(step.id);
              return change
                ? { ...step, enabled: change.enabled, stepOrder: change.stepOrder }
                : step;
            })
            .sort((a, b) => a.stepOrder - b.stepOrder);
          const steps = await taskStepHistory(before, after, this.attachments);
          if (!steps) throw new Error('任务工序变更记录缺失');
          const saved = { id, version: version + 1 };
          await writeTransactionalAudit(db, {
            actorId: context.actorId,
            action: 'production-task.configure-steps',
            targetId: id,
            before: { id, version, steps: steps.before },
            after: { ...saved, steps: steps.after },
          });
          return saved;
        }),
    );
  }

  change(
    id: string,
    version: number,
    actorId: string,
    targetOrderId: string | null,
    prepare: (
      before: TaskRecord,
      orders: ReadonlyMap<string, TaskWorkOrder>,
    ) => Promise<TaskChange>,
  ): Promise<SavedTask> {
    return withTransaction(async (db) => {
      // 先锁任务，再按 ID 锁工单。工单完工只锁工单，以普通查询读取已提交的任务。
      const before = await lockTask(db, id);
      if (before.version !== version) throw versionConflict();
      const orders = await lockTaskWorkOrders(db, [before.workOrderId, targetOrderId]);
      const change = await prepare(before, orders);
      if (
        (change.type === 'assign-work-order' || change.type === 'update') &&
        change.workOrderId !== before.workOrderId
      ) {
        await assertNoProductionIssueForWorkOrder(db, id, before.workOrderId);
      }
      if (
        (change.type === 'correct-product' || change.type === 'update') &&
        change.product.productId !== before.productId
      ) {
        await closeTaskMaterials(
          db,
          before,
          actorId,
          '更正产品',
          change.materialDispositions ?? [],
        );
      }
      if (change.type === 'finish' || change.type === 'cancel') {
        await closeTaskMaterials(db, before, actorId, change.reason, change.reviewedDemands ?? []);
      }
      let previousSteps: TaskStoredDetail['steps'] | undefined;
      if (change.type === 'update' && change.steps !== undefined) {
        previousSteps = await readTaskSteps(db, id);
        const replace = change.plan.routeId !== before.routeId || !previousSteps.length;
        if (replace) {
          for (const step of previousSteps) {
            if (step.sopFileIds.length)
              await this.references.setReferences(
                'production_task_step',
                step.id,
                'sop',
                [],
                actorId,
              );
          }
          await db.execute('DELETE FROM production_task_step WHERE task_id = CAST(? AS UNSIGNED)', [
            id,
          ]);
          await writeTaskSteps(db, id, change.steps);
        } else {
          const changes = changedTaskSteps(previousSteps, {
            type: 'configure-steps',
            orderedRouteStepIds: change.steps.map((step) => step.routeStepId),
            routeStepIds: change.steps
              .filter((step) => step.enabled)
              .map((step) => step.routeStepId),
          });
          await updateTaskSteps(db, { id, steps: previousSteps }, changes);
        }
        if (change.steps.some((step) => step.sopFileIds !== undefined)) {
          // 首次保存或换路线后读取实际生成的任务工序 ID，重复的标准工序按路线步骤分别关联。
          const current = replace ? await readTaskSteps(db, id) : previousSteps;
          const byRouteStep = new Map(current.map((step) => [step.routeStepId, step]));
          for (const { routeStepId, sopFileIds } of change.steps) {
            if (sopFileIds === undefined) continue;
            const step = byRouteStep.get(routeStepId);
            if (!step) throw versionConflict();
            if (sameSopFiles(step.sopFileIds, sopFileIds)) continue;
            await this.references.setReferences(
              'production_task_step',
              step.id,
              'sop',
              sopFileIds,
              actorId,
            );
            await db.execute(
              'UPDATE production_task_step SET sop_file_ids = ? WHERE id = CAST(? AS UNSIGNED) AND task_id = CAST(? AS UNSIGNED)',
              [sopFileIds.length ? JSON.stringify(sopFileIds) : null, step.id, id],
            );
          }
        }
      }
      if (change.type === 'update' && change.taskNo !== before.taskNo) {
        await registerProductionNumber(db, 'production_batch', change.taskNo);
      }
      const { assignments, values } = changeSql(change, actorId);
      const [result] = await db
        .execute<ResultSetHeader>(
          `UPDATE production_task SET ${assignments}, version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [...values, id, version],
        )
        .catch(handleNumberConflict);
      if (result.affectedRows !== 1) throw versionConflict();
      const after = await readTaskRecord(db, id);
      const steps =
        previousSteps &&
        (await taskStepHistory(previousSteps, await readTaskSteps(db, id), this.attachments));
      await writeTransactionalAudit(db, {
        actorId,
        action: `production-task.${change.type}`,
        targetId: id,
        before: { ...taskAudit(before, orders), ...(steps && { steps: steps.before }) },
        after: {
          ...taskAudit(after, orders),
          ...(steps && { steps: steps.after }),
          ...('reason' in change && { reason: change.reason }),
          ...(change.type === 'release' && {
            requiredSteps: requiredSteps(change.steps),
          }),
        },
      });
      return savedTask(after);
    });
  }
}

async function updateTaskSteps(
  db: PoolConnection,
  task: Pick<TaskStoredDetail, 'id' | 'steps'>,
  changes: ReturnType<typeof changedTaskSteps>,
): Promise<void> {
  const moved = changes.filter(({ step, stepOrder }) => step.stepOrder !== stepOrder);
  if (moved.length) {
    // 先腾出发生变化的序号，避免互换位置时触发任务内序号唯一约束。
    const offset = Math.max(...task.steps.map((step) => step.stepOrder));
    const placeholders = moved.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    await db.execute(
      `UPDATE production_task_step SET step_order = step_order + ?
       WHERE task_id = CAST(? AS UNSIGNED) AND id IN (${placeholders})`,
      [offset, task.id, ...moved.map(({ step }) => step.id)],
    );
    const positions = moved.map(() => 'WHEN CAST(? AS UNSIGNED) THEN ?').join(' ');
    await db.execute(
      `UPDATE production_task_step SET step_order = CASE id ${positions} END
       WHERE task_id = CAST(? AS UNSIGNED) AND step_order > ?`,
      [...moved.flatMap(({ step, stepOrder }) => [step.id, stepOrder]), task.id, offset],
    );
  }
  for (const enabled of [true, false]) {
    const ids = changes
      .filter((item) => item.enabled === enabled && item.step.enabled !== enabled)
      .map(({ step }) => step.id);
    if (!ids.length) continue;
    const placeholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
    await db.execute(
      `UPDATE production_task_step SET enabled = ? WHERE task_id = CAST(? AS UNSIGNED) AND id IN (${placeholders})`,
      [Number(enabled), task.id, ...ids],
    );
  }
}

function requiredSteps(steps: TaskStoredDetail['steps']): string {
  return steps
    .filter((step) => step.enabled)
    .map((step) => `${step.stepOrder}. ${step.stepName} (${step.stepCode})`)
    .join('、');
}

function changeSql(change: TaskChange, actorId: string): ChangeSql {
  switch (change.type) {
    case 'update':
      return {
        assignments: `task_no = ?, work_order_id = CAST(? AS UNSIGNED),
          task_type = ?, owner_id = CAST(? AS UNSIGNED), market_owner_id=CAST(? AS UNSIGNED),product_model=?, planned_quantity = ?,
          route_id = CAST(? AS UNSIGNED), plan_start_date = ?, plan_end_date = ?, remark = ?,
          ${productAssignments}`,
        values: [
          change.taskNo,
          change.workOrderId,
          ...planValues(change.plan),
          ...productValues(change.product),
        ],
      };
    case 'release':
      return {
        assignments: `status = 'pending', route_code = ?, released_at = CURRENT_TIMESTAMP(3),
          released_by = CAST(? AS UNSIGNED)`,
        values: [change.routeCode, actorId],
      };
    case 'start':
      return {
        assignments: `status = 'doing', started_at = CURRENT_TIMESTAMP(3), started_by = CAST(? AS UNSIGNED)`,
        values: [actorId],
      };
    case 'finish':
      return {
        assignments: `status = 'completed', completed_at = CURRENT_TIMESTAMP(3),
          completed_by = CAST(? AS UNSIGNED), finish_mode = ?, finish_reason = ?`,
        values: [actorId, change.mode, change.reason],
      };
    case 'cancel':
      return {
        assignments: `status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP(3),
          cancelled_by = CAST(? AS UNSIGNED), cancel_reason = ?`,
        values: [actorId, change.reason],
      };
    case 'reopen':
      return {
        assignments:
          'status = ?, completed_at = NULL, completed_by = NULL, finish_mode = NULL, finish_reason = NULL',
        values: [change.status],
      };
    case 'assign-work-order':
      return { assignments: 'work_order_id = CAST(? AS UNSIGNED)', values: [change.workOrderId] };
    case 'correct-product':
      return { assignments: productAssignments, values: productValues(change.product) };
  }
}

async function writeTaskSteps(
  db: PoolConnection,
  taskId: string,
  steps: TaskStepDraft[],
): Promise<void> {
  if (steps.length === 0) return;
  const values = steps.flatMap((step) => [
    taskId,
    step.routeStepId,
    step.processStepId,
    Number(step.enabled),
    step.stepOrder,
    step.stepCode,
    step.stepName,
    step.remark,
  ]);
  const placeholders = steps.map(
    () => '(CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, ?, ?, ?)',
  );
  await db.execute(
    `INSERT INTO production_task_step (
       task_id, route_step_id, process_step_id, enabled, step_order, step_code, step_name, remark
     ) VALUES ${placeholders.join(', ')}`,
    values,
  );
}

function planValues(plan: TaskPlan): SqlValue[] {
  return [
    plan.taskType,
    plan.ownerId,
    plan.marketOwnerId,
    plan.productModel,
    plan.plannedQuantity,
    plan.routeId,
    plan.planStartDate,
    plan.planEndDate,
    plan.remark,
  ];
}

function productValues(product: TaskProductSnapshot): SqlValue[] {
  return [product.productId, product.productCode, product.productName, product.unit];
}

function savedTask({ id, taskNo, version, workOrderId }: TaskRecord): SavedTask {
  return { id, taskNo, version, workOrderId };
}

function taskAudit(task: TaskRecord, orders?: ReadonlyMap<string, TaskWorkOrder>) {
  const order = task.workOrderId === null ? undefined : orders?.get(task.workOrderId);
  return {
    ...task,
    workOrderNo: order?.workOrderNo ?? null,
    workOrderStatus: order ? displayWorkOrderStatus(order.status) : null,
  };
}

function versionConflict(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    taskErrorCodes.concurrentModification,
    '生产任务已被修改，请刷新后重试',
  );
}
