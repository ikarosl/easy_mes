import { getPool, withActiveConnection, withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString as toBeijingDateTime } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import {
  WorkOrderRepository,
  type WorkOrderChange,
  type WorkOrderCreateContext,
  type WorkOrderDetail,
  type WorkOrderListFilter,
  type WorkOrderPage,
} from '../application/ports/work-order.repository.js';
import {
  workOrderErrorCodes,
  type WorkOrderDraft,
  type WorkOrderDraftInput,
  type WorkOrderProductSnapshot,
  type WorkOrderRecord,
} from '../domain/work-order.js';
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
  close: `status = 'closed', closed_at = CURRENT_TIMESTAMP(3),
    closed_by = CAST(? AS UNSIGNED), close_reason = ?, close_type = 'unproduced'`,
} as const;

@Injectable()
export class MysqlWorkOrderRepository extends WorkOrderRepository {
  list(filter: WorkOrderListFilter): Promise<WorkOrderPage<WorkOrderRecord>> {
    const { page, pageSize, keyword, status, productId } = filter;
    const conditions: string[] = [];
    const parameters: (string | number)[] = [];
    if (keyword) {
      const search = `%${keyword.replace(/[!%_]/g, '!$&')}%`;
      conditions.push(
        "(work_order_no LIKE ? ESCAPE '!' OR product_code LIKE ? ESCAPE '!' OR product_name LIKE ? ESCAPE '!')",
      );
      parameters.push(search, search, search);
    }
    if (status) {
      conditions.push('status = ?');
      parameters.push(status);
    }
    if (productId) {
      conditions.push('product_id = CAST(? AS UNSIGNED)');
      parameters.push(productId);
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
      return { items: rows.map(mapWorkOrder), total, page, pageSize };
    });
  }

  find(id: string): Promise<WorkOrderRecord> {
    return withActiveConnection(getPool(), (executor) => readWorkOrder(executor, id));
  }

  createOnce(
    context: WorkOrderCreateContext,
    order: WorkOrderDraftInput,
    work: () => Promise<WorkOrderDetail>,
  ): Promise<WorkOrderDetail> {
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

  create(order: WorkOrderDraft, actorId: string): Promise<WorkOrderRecord> {
    return withTransaction((connection) => createWorkOrder(connection, order, actorId));
  }

  change(
    id: string,
    version: number,
    actorId: string,
    prepare: (before: WorkOrderRecord) => Promise<WorkOrderChange>,
    render: (after: WorkOrderRecord) => Promise<WorkOrderDetail>,
  ): Promise<WorkOrderDetail> {
    return withTransaction(async (connection) => {
      const before = await readWorkOrder(connection, id, true);
      if (before.version !== version) throw versionConflict();

      const change = await prepare(before);
      const { assignments, values } = workOrderChangeSql(change, actorId);
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE production_work_order SET ${assignments}, version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [...values, id, version],
      );
      if (result.affectedRows !== 1) throw versionConflict();

      const after = await readWorkOrder(connection, id);
      await writeTransactionalAudit(connection, {
        actorId,
        action: `work-order.${change.type}`,
        targetId: id,
        before,
        after,
      });
      return render(after);
    });
  }
}

export async function createWorkOrder(
  connection: PoolConnection,
  order: WorkOrderDraft,
  actorId: string,
): Promise<WorkOrderRecord> {
  const workOrderNo = await allocateBusinessNumber(connection, 'work_order');
  await connection.execute<ResultSetHeader>(
    `INSERT INTO production_work_order (
       work_order_no, order_type, product_id, product_code, product_name, unit, planned_quantity, owner_id,
       customer_name, external_order_no, quality_level, plan_start_date, plan_end_date, remark, created_by
     ) VALUES (?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED))`,
    [workOrderNo, ...draftValues(order), actorId],
  );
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
  return after;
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
  return {
    assignments: transitionUpdates[change.type],
    values: change.type === 'release' ? productValues(change.product) : [actorId, change.reason],
  };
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

async function readWorkOrder(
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

function versionConflict(): BusinessRuleError {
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
