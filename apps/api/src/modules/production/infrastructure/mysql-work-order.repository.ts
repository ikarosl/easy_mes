import type { WorkOrderProductSnapshot } from '@mes/contracts/production';
import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString as toBeijingDateTime } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import {
  handleNumberConflict,
  registerProductionNumber,
  suggestProductionNumber,
} from '../../../common/numbering/mysql-business-number.js';
import {
  WorkOrderRepository,
  type PrepareWorkOrderChange,
  type SavedWorkOrder,
  type WorkOrderChange,
  type WorkOrderCreateContext,
  type WorkOrderListFilter,
  type WorkOrderPage,
  type WorkOrderWithTaskTotals,
  type WorkOrderWithTasks,
} from '../application/ports/work-order.repository.js';
import {
  emptyWorkOrderTaskTotals,
  workOrderErrorCodes,
  type WorkOrderDraft,
  type WorkOrderDraftInput,
  type WorkOrderRecord,
  type WorkOrderTaskSummary,
} from '../domain/work-order.js';
import { readWorkOrderTaskTotals } from './mysql-work-order-task-totals.js';
import { decodeWorkOrderCreateResult } from './work-order-create-result.js';

interface WorkOrderRow extends RowDataPacket {
  id: string;
  work_order_no: string;
  order_type: WorkOrderRecord['orderType'];
  product_id: string | null;
  product_code: string | null;
  product_name: string;
  product_spec: string | null;
  unit: string;
  planned_quantity: number;
  owner_id: string | null;
  customer_name: string | null;
  external_order_no: string | null;
  quality_level: string | null;
  plan_start_date: string;
  plan_end_date: string;
  remark: string | null;
  status: WorkOrderRecord['status'];
  released_at: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  closed_at: string | null;
  closed_by: string | null;
  close_reason: string | null;
  close_type: WorkOrderRecord['closeType'];
  version: number;
  created_at: string;
  updated_at: string;
}

interface CountRow extends RowDataPacket {
  total: string;
}

interface WorkOrderTaskRow extends RowDataPacket {
  id: string;
  task_no: string;
  status: WorkOrderTaskSummary['status'];
  planned_quantity: number;
  version: number;
}

const selectOrders = `SELECT id, work_order_no, order_type, product_id, product_code, product_name,
  product_spec, unit, planned_quantity, owner_id, customer_name, external_order_no, quality_level,
  plan_start_date, plan_end_date, remark, status, released_at, cancelled_at, cancelled_by,
  cancel_reason, closed_at, closed_by, close_reason, close_type, version, created_at, updated_at
  FROM production_work_order`;

const productAssignments =
  'product_id = CAST(? AS UNSIGNED), product_code = ?, product_name = ?, unit = ?';

const transitionUpdates = {
  release: `${productAssignments}, status = 'released', released_at = CURRENT_TIMESTAMP(3)`,
  cancel: `status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP(3),
    cancelled_by = CAST(? AS UNSIGNED), cancel_reason = ?`,
  complete: `status = 'completed'`,
  close: `status = 'closed', closed_at = CURRENT_TIMESTAMP(3),
    closed_by = CAST(? AS UNSIGNED), close_reason = ?, close_type = ?`,
} as const;

@Injectable()
export class MysqlWorkOrderRepository extends WorkOrderRepository {
  suggestNumber(): Promise<string> {
    return suggestProductionNumber('work_order');
  }

  list(filter: WorkOrderListFilter): Promise<WorkOrderPage<WorkOrderWithTaskTotals>> {
    const { page, pageSize, keyword, status, productId, hasRunningTasks } = filter;
    const conditions: string[] = [];
    const parameters: (string | number)[] = [];
    if (keyword) {
      const search = `%${keyword.replace(/[!%_]/g, '!$&')}%`;
      conditions.push(
        "(work_order_no LIKE ? ESCAPE '!' OR product_code LIKE ? ESCAPE '!' OR product_name LIKE ? ESCAPE '!')",
      );
      parameters.push(search, search, search);
    }
    if (status === 'released') {
      conditions.push("status IN ('released', 'doing')");
    } else if (status) {
      conditions.push('status = ?');
      parameters.push(status);
    }
    if (productId) {
      conditions.push('product_id = CAST(? AS UNSIGNED)');
      parameters.push(productId);
    }
    if (hasRunningTasks !== undefined) {
      conditions.push(`${hasRunningTasks ? 'EXISTS' : 'NOT EXISTS'} (
        SELECT 1 FROM production_task AS task
        WHERE task.work_order_id = production_work_order.id AND task.status = 'doing'
      )`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    return withTransaction(async (connection) => {
      const [[count]] = await connection.execute<CountRow[]>(
        `SELECT COUNT(*) AS total FROM production_work_order ${where}`,
        parameters,
      );
      const total = Number(count.total);
      if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };

      const [rows] = await connection.execute<WorkOrderRow[]>(
        `${selectOrders} ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...parameters, pageSize, (page - 1) * pageSize],
      );
      const orders = rows.map(mapWorkOrder);
      const totals = await readWorkOrderTaskTotals(
        connection,
        orders.map(({ id }) => id),
      );
      const items = orders.map((order) => ({
        ...order,
        ...(totals.get(order.id) ?? emptyWorkOrderTaskTotals()),
      }));
      return { items, total, page, pageSize };
    });
  }

  find(id: string): Promise<WorkOrderRecord> {
    return withActiveConnection(getPool(), (executor) => readWorkOrder(executor, id));
  }

  findWithTasks(id: string): Promise<WorkOrderWithTasks> {
    return withTransaction(async (connection) => {
      const order = await readWorkOrder(connection, id);
      const tasks = await readWorkOrderTasks(connection, id);
      return { order, tasks };
    });
  }

  createOnce(
    context: WorkOrderCreateContext,
    order: WorkOrderDraftInput & { workOrderNo: string },
    work: () => Promise<SavedWorkOrder>,
  ): Promise<SavedWorkOrder> {
    return executeIdempotently(
      {
        ...context,
        scope: 'production.work-order.create.v1',
        input: order,
        decodeResult: decodeWorkOrderCreateResult,
      },
      work,
    );
  }

  create(order: WorkOrderDraft, actorId: string, workOrderNo: string): Promise<SavedWorkOrder> {
    return withTransaction(async (connection) => {
      await registerProductionNumber(connection, 'work_order', workOrderNo);
      return createWorkOrder(connection, order, actorId, workOrderNo);
    });
  }

  change(
    id: string,
    version: number,
    actorId: string,
    prepare: PrepareWorkOrderChange,
  ): Promise<SavedWorkOrder> {
    return withTransaction(async (connection) => {
      const before = await readWorkOrder(connection, id, true);
      if (before.version !== version) throw workOrderVersionConflict();

      // 任务写入先取得所属工单的锁。取得工单锁后再建立一致性读视图，不锁任务行。
      const change = await prepare(before, async () => {
        const [rows] = await connection.execute<
          (RowDataPacket & Pick<WorkOrderTaskSummary, 'status'>)[]
        >('SELECT status FROM production_task WHERE work_order_id = CAST(? AS UNSIGNED)', [id]);
        return rows.map(({ status }) => status);
      });
      const { assignments, values } = workOrderChangeSql(change, actorId);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE production_work_order SET ${assignments}, version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [...values, id, version],
      );
      if (result.affectedRows !== 1) throw workOrderVersionConflict();

      const after = await readWorkOrder(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: `work-order.${change.type}`,
        targetId: id,
        before,
        after,
      });
      return writeResult(after);
    });
  }
}

export async function createWorkOrder(
  connection: PoolConnection,
  order: WorkOrderDraft,
  actorId: string,
  workOrderNo: string,
): Promise<SavedWorkOrder> {
  await connection
    .execute<ResultSetHeader>(
      `INSERT INTO production_work_order (
       work_order_no, order_type, product_id, product_code, product_name, unit, planned_quantity, owner_id,
       customer_name, external_order_no, quality_level, plan_start_date, plan_end_date, remark, created_by
     ) VALUES (?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED))`,
      [workOrderNo, ...draftValues(order), actorId],
    )
    .catch(handleNumberConflict);
  const [[row]] = await connection.execute<WorkOrderRow[]>(
    `${selectOrders} WHERE id = LAST_INSERT_ID()`,
  );
  const after = mapWorkOrder(row);
  await writeTransactionalAudit(connection, {
    actorId,
    action: 'work-order.create',
    targetId: after.id,
    before: null,
    after,
  });
  return writeResult(after);
}

function writeResult({ id, workOrderNo, version }: WorkOrderRecord): SavedWorkOrder {
  return { id, workOrderNo, version };
}

function workOrderChangeSql(change: WorkOrderChange, actorId: string) {
  if (change.type === 'update') {
    return {
      assignments: `order_type = ?, ${productAssignments},
        planned_quantity = ?, owner_id = CAST(? AS UNSIGNED), customer_name = ?,
        external_order_no = ?, quality_level = ?, plan_start_date = ?, plan_end_date = ?, remark = ?`,
      values: draftValues(change.draft),
    };
  }
  const assignments = transitionUpdates[change.type];
  switch (change.type) {
    case 'release':
      return { assignments, values: productValues(change.product) };
    case 'cancel':
      return { assignments, values: [actorId, change.reason] };
    case 'complete':
      return { assignments, values: [] };
    case 'close':
      return { assignments, values: [actorId, change.reason, change.closeType] };
  }
}

function draftValues(draft: WorkOrderDraft): (string | number | null)[] {
  return [
    draft.orderType,
    ...productValues(draft),
    draft.plannedQuantity,
    draft.workOrderOwnerId,
    draft.customerName,
    draft.externalOrderNo,
    draft.qualityLevel,
    draft.planStartDate,
    draft.planEndDate,
    draft.remark,
  ];
}

function productValues({
  productId,
  productCode,
  productName,
  unit,
}: WorkOrderProductSnapshot): string[] {
  return [productId, productCode, productName, unit];
}

export async function readWorkOrder(
  executor: Pick<PoolConnection, 'execute'>,
  id: string,
  lock = false,
): Promise<WorkOrderRecord> {
  const [[row]] = await executor.execute<WorkOrderRow[]>(
    `${selectOrders} WHERE id = CAST(? AS UNSIGNED)${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!row) {
    throw new BusinessRuleError('not-found', workOrderErrorCodes.notFound, '生产工单不存在');
  }
  return mapWorkOrder(row);
}

async function readWorkOrderTasks(
  connection: PoolConnection,
  id: string,
): Promise<WorkOrderTaskSummary[]> {
  const [rows] = await connection.execute<WorkOrderTaskRow[]>(
    `SELECT id, task_no, status, planned_quantity, version
     FROM production_task WHERE work_order_id = CAST(? AS UNSIGNED)
     ORDER BY created_at DESC, id DESC`,
    [id],
  );
  return rows.map((row) => ({
    id: String(row.id),
    taskNo: row.task_no,
    status: row.status,
    plannedQuantity: row.planned_quantity,
    version: row.version,
  }));
}

export function workOrderVersionConflict(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    workOrderErrorCodes.concurrentModification,
    '工单已被修改，请刷新后核对最新版本',
  );
}

function mapWorkOrder(row: WorkOrderRow): WorkOrderRecord {
  return {
    id: String(row.id),
    workOrderNo: row.work_order_no,
    orderType: row.order_type,
    productId: row.product_id === null ? null : String(row.product_id),
    productCode: row.product_code,
    productName: row.product_name,
    productSpec: row.product_spec,
    unit: row.unit,
    plannedQuantity: row.planned_quantity,
    workOrderOwnerId: row.owner_id === null ? null : String(row.owner_id),
    customerName: row.customer_name,
    externalOrderNo: row.external_order_no,
    qualityLevel: row.quality_level,
    planStartDate: row.plan_start_date,
    planEndDate: row.plan_end_date,
    remark: row.remark,
    status: row.status,
    releasedAt: row.released_at === null ? null : toBeijingDateTime(row.released_at),
    cancelledAt: row.cancelled_at === null ? null : toBeijingDateTime(row.cancelled_at),
    cancelledBy: row.cancelled_by === null ? null : String(row.cancelled_by),
    cancelReason: row.cancel_reason,
    closedAt: row.closed_at === null ? null : toBeijingDateTime(row.closed_at),
    closedBy: row.closed_by === null ? null : String(row.closed_by),
    closeReason: row.close_reason,
    closeType: row.close_type,
    version: row.version,
    createdAt: toBeijingDateTime(row.created_at),
    updatedAt: toBeijingDateTime(row.updated_at),
  };
}
