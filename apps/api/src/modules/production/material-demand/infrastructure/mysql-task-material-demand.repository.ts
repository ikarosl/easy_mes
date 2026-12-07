import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { materialDemandIssuedTotalsQuery } from '../../../inventory/allocation/public.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import { readWorkOrder } from '../../infrastructure/mysql-work-order.repository.js';
import type {
  TaskCommandContext,
  TaskPage,
  TaskPagination,
} from '../../tasks/application/production-task.repository.js';
import { taskErrorCodes } from '../../tasks/domain/production-task.js';
import {
  lockTask,
  lockTaskWorkOrders,
} from '../../tasks/infrastructure/mysql-production-task-query.js';
import {
  TaskMaterialDemandRepository,
  type CreateTaskMaterialRequest,
  type PreparedTaskMaterialLine,
  type StoredTaskMaterialDemand,
  type TaskMaterialTask,
} from '../application/task-material-demand.repository.js';
import {
  requireTaskOpenForMaterials,
  taskMaterialVersionConflict,
  type CloseTaskMaterial,
  type MaterialDemandStatus,
  type RetainedWorkOrderMaterial,
  type TaskMaterialCloseResult,
  type TaskMaterialRequestResult,
} from '../domain/task-material-demand.js';
import { closeMaterialDemand, type OpenMaterialDemand } from './task-material-changes.js';

interface StoredDemandRow
  extends RowDataPacket, Omit<StoredTaskMaterialDemand, 'outstandingQuantity'> {}

interface DemandToClose extends RowDataPacket, OpenMaterialDemand {
  status: MaterialDemandStatus;
}

const demandFrom = `FROM production_material_request r
  JOIN production_material_demand d ON d.request_id = r.id`;
const taskScope = 'WHERE r.task_id = CAST(? AS UNSIGNED)';

@Injectable()
export class MysqlTaskMaterialDemandRepository extends TaskMaterialDemandRepository {
  read<T>(
    id: string,
    project: (task: TaskMaterialTask, initialConfirmed: boolean) => Promise<T>,
  ): Promise<T> {
    return withTransaction(async (db) => {
      const task = await readTask(db, id);
      return project(task, await hasInitialRequest(db, id));
    });
  }

  async checkTask(taskId: string): Promise<void> {
    await withTransaction((db) => readTask(db, taskId));
  }

  list(id: string, page: TaskPagination): Promise<TaskPage<StoredTaskMaterialDemand>> {
    return withTransaction(async (db) => {
      await readTask(db, id);
      const total = await countRows(db, demandFrom, taskScope, id);
      if (page.page > Math.ceil(total / page.pageSize)) return { total, items: [], ...page };
      const [rows] = await db.execute<StoredDemandRow[]>(
        `SELECT CAST(d.id AS CHAR) AS id, CAST(r.id AS CHAR) AS requestId,
          CAST(r.task_id AS CHAR) AS taskId, CAST(r.product_id AS CHAR) AS productId,
          CAST(r.work_order_id AS CHAR) AS workOrderId, r.request_kind AS requestKind,
          r.planned_quantity AS plannedQuantity, r.reason, CAST(r.created_by AS CHAR) AS createdBy,
          r.created_at AS createdAt, CAST(d.material_variant_id AS CHAR) AS materialVariantId,
          d.variant_code AS variantCode, d.unit, d.quantity_per_unit AS quantityPerUnit,
          d.requested_quantity AS requestedQuantity,
          COALESCE(issued.issued_quantity, 0) AS issuedQuantity,
          d.closed_quantity AS closedQuantity, d.status,
          CAST(d.retained_for_work_order_id AS CHAR) AS retainedForWorkOrderId, d.version
         ${demandFrom} LEFT JOIN (${materialDemandIssuedTotalsQuery()}) issued ON issued.demand_id = d.id
         ${taskScope}
         ORDER BY r.id DESC, d.id LIMIT ? OFFSET ?`,
        [id, page.pageSize, (page.page - 1) * page.pageSize],
      );
      return {
        total,
        ...page,
        items: rows.map((row) => ({
          ...row,
          createdAt: beijingWallDateTimeToISOString(row.createdAt),
          issuedQuantity: Number(row.issuedQuantity),
          outstandingQuantity:
            row.status === 'open' ? row.requestedQuantity - Number(row.issuedQuantity) : 0,
        })),
      };
    });
  }

  listRetainedForWorkOrder(
    id: string,
    page: TaskPagination,
  ): Promise<TaskPage<RetainedWorkOrderMaterial>> {
    return withTransaction(async (db) => {
      await readWorkOrder(db, id);
      const from = `${demandFrom} JOIN production_task t ON t.id = r.task_id`;
      const scope = `WHERE d.retained_for_work_order_id = CAST(? AS UNSIGNED)
        AND d.status = 'closed' AND d.closed_quantity > 0`;
      const total = await countRows(db, from, scope, id);
      if (page.page > Math.ceil(total / page.pageSize)) return { total, items: [], ...page };
      const [items] = await db.execute<(RowDataPacket & RetainedWorkOrderMaterial)[]>(
        `SELECT CAST(d.id AS CHAR) AS id, CAST(t.id AS CHAR) AS taskId, t.task_no AS taskNo,
          CAST(d.material_variant_id AS CHAR) AS materialVariantId, d.variant_code AS variantCode,
          d.unit, d.closed_quantity AS retainedQuantity
         ${from} ${scope} ORDER BY d.id DESC LIMIT ? OFFSET ?`,
        [id, page.pageSize, (page.page - 1) * page.pageSize],
      );
      return { total, items, ...page };
    });
  }

  create(
    taskId: string,
    input: CreateTaskMaterialRequest,
    context: TaskCommandContext,
    prepare: (
      task: TaskMaterialTask,
      initialConfirmed: boolean,
    ) => Promise<PreparedTaskMaterialLine[]>,
  ): Promise<TaskMaterialRequestResult> {
    return executeIdempotently(
      {
        ...context,
        scope: `production.task.material-request.${input.kind}.v1`,
        input: { taskId, ...input },
        decodeResult: decodeRequestResult,
      },
      () =>
        withTransaction(async (db) => {
          const task = await lockTask(db, taskId);
          if (task.version !== input.version) {
            throw taskMaterialVersionConflict('任务资料已变化，请刷新后核对用料。');
          }
          requireTaskOpenForMaterials(task.status);

          // 和任务生命周期保持先任务、后工单的顺序。取得工单锁后再建立一致性读视图。
          const initial = input.kind === 'initial';
          if (initial && task.workOrderId !== null)
            await lockTaskWorkOrders(db, [task.workOrderId]);
          const lines = await prepare(task, initial && (await hasInitialRequest(db, taskId)));
          const plannedQuantity = initial ? task.plannedQuantity : null;
          const reason = input.kind === 'manual_addition' ? input.reason : null;
          await db.execute(
            `INSERT INTO production_material_request
           (task_id, product_id, work_order_id, request_kind, planned_quantity, reason, created_by)
           VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED))`,
            [
              taskId,
              task.productId,
              task.workOrderId,
              input.kind,
              plannedQuantity,
              reason,
              context.actorId,
            ],
          );
          const [[{ id: requestId }]] = await db.execute<(RowDataPacket & { id: string })[]>(
            'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
          );
          await writeDemandLines(db, requestId, lines);
          await writeTransactionalAudit(db, {
            actorId: context.actorId,
            action: `production-material-request.${input.kind}`,
            targetId: requestId,
            before: null,
            after: {
              taskId,
              productId: task.productId,
              workOrderId: task.workOrderId,
              requestKind: input.kind,
              plannedQuantity,
              reason,
              lineCount: lines.length,
            },
          });
          return { requestId };
        }),
    );
  }

  close(
    taskId: string,
    demandId: string,
    input: CloseTaskMaterial,
    context: TaskCommandContext,
  ): Promise<TaskMaterialCloseResult> {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.task.material-demand.close.v1',
        input: { taskId, demandId, ...input },
        decodeResult: decodeCloseResult,
      },
      () =>
        withTransaction(async (db) => {
          const task = await lockTask(db, taskId);
          requireTaskOpenForMaterials(task.status);
          const [[demand]] = await db.execute<DemandToClose[]>(
            `SELECT CAST(d.id AS CHAR) AS id, d.version, d.variant_code AS variantCode,
            d.unit, d.requested_quantity AS requestedQuantity, d.status
           ${demandFrom} ${taskScope} AND d.id = CAST(? AS UNSIGNED) FOR UPDATE OF d`,
            [taskId, demandId],
          );
          if (!demand) {
            throw new BusinessRuleError(
              'not-found',
              'TASK_MATERIAL_DEMAND_NOT_FOUND',
              '任务用料需求不存在。',
            );
          }
          if (demand.version !== input.version) {
            throw taskMaterialVersionConflict('需求已变化，请刷新后核对剩余量。');
          }
          if (demand.status !== 'open') {
            throw new BusinessRuleError(
              'conflict',
              'TASK_MATERIAL_DEMAND_NOT_OPEN',
              '这条需求已关闭或领齐。',
            );
          }
          await closeMaterialDemand(db, demand, context.actorId, taskId, input.reason);
          return { demandId, version: demand.version + 1 };
        }),
    );
  }
}

async function readTask(db: PoolConnection, id: string): Promise<TaskMaterialTask> {
  const [[task]] = await db.execute<(RowDataPacket & TaskMaterialTask)[]>(
    `SELECT CAST(id AS CHAR) AS id, status, CAST(product_id AS CHAR) AS productId,
      CAST(work_order_id AS CHAR) AS workOrderId, planned_quantity AS plannedQuantity, version
     FROM production_task WHERE id = CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!task) throw new BusinessRuleError('not-found', taskErrorCodes.notFound, '生产任务不存在。');
  return task;
}

async function hasInitialRequest(db: PoolConnection, id: string): Promise<boolean> {
  const [[request]] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM production_material_request
     WHERE task_id = CAST(? AS UNSIGNED) AND request_kind = 'initial' LIMIT 1`,
    [id],
  );
  return request !== undefined;
}

async function countRows(
  db: PoolConnection,
  from: string,
  scope: string,
  id: string,
): Promise<number> {
  const [[result]] = await db.execute<(RowDataPacket & { total: string })[]>(
    `SELECT COUNT(*) AS total ${from} ${scope}`,
    [id],
  );
  return Number(result.total);
}

async function writeDemandLines(
  db: PoolConnection,
  requestId: string,
  lines: PreparedTaskMaterialLine[],
): Promise<void> {
  const batchSize = 500;
  for (let start = 0; start < lines.length; start += batchSize) {
    const batch = lines.slice(start, start + batchSize);
    await db.query(
      `INSERT INTO production_material_demand
       (request_id, material_variant_id, variant_code, unit, quantity_per_unit, requested_quantity)
       VALUES ?`,
      [
        batch.map((line) => [
          requestId,
          line.materialVariantId,
          line.variantCode,
          line.unit,
          line.quantityPerUnit,
          line.requestedQuantity,
        ]),
      ],
    );
  }
}

function decodeRequestResult(value: unknown): TaskMaterialRequestResult {
  if (value && typeof value === 'object' && 'requestId' in value && isDatabaseId(value.requestId)) {
    return { requestId: value.requestId };
  }
  throw new Error('任务提料保存结果格式无效');
}

function decodeCloseResult(value: unknown): TaskMaterialCloseResult {
  if (
    value &&
    typeof value === 'object' &&
    'demandId' in value &&
    isDatabaseId(value.demandId) &&
    'version' in value &&
    typeof value.version === 'number' &&
    Number.isInteger(value.version) &&
    value.version >= 1 &&
    value.version <= workOrderVersionMax
  ) {
    return { demandId: value.demandId, version: value.version };
  }
  throw new Error('任务需求关闭结果格式无效');
}
