import { beijingWallDateTimeToISOString as toBeijingDateTime } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { displayWorkOrderStatus } from '../../domain/work-order.js';
import { readWorkOrderTaskTotals } from '../../infrastructure/mysql-work-order-task-totals.js';
import type {
  TaskListFilter,
  TaskListRecord,
  TaskOption,
  TaskOptionFilter,
  TaskPage,
  TaskPagination,
  TaskSearchFilter,
  TaskStoredDetail,
  TaskWithOrder,
  TaskWorkOrderOption,
} from '../application/production-task.repository.js';
import {
  openTaskWorkOrderStatuses,
  isTaskStepSopIds,
  taskErrorCodes,
  type TaskStep,
  type TaskRecord,
  type TaskWorkOrder,
} from '../domain/production-task.js';

interface TaskListRow extends RowDataPacket {
  id: string;
  task_no: string;
  task_type: TaskRecord['taskType'];
  work_order_id: string | null;
  product_id: string | null;
  product_code: string | null;
  product_name: string | null;
  unit: string | null;
  owner_id: string | null;
  market_owner_id: string | null;
  product_model: string | null;
  planned_quantity: number;
  plan_end_date: string | null;
  route_id: string | null;
  status: TaskRecord['status'];
  released_at: string | null;
}

interface TaskRow extends TaskListRow {
  plan_start_date: string | null;
  route_code: string | null;
  remark: string | null;
  released_by: string | null;
  started_at: string | null;
  started_by: string | null;
  completed_at: string | null;
  completed_by: string | null;
  finish_mode: TaskRecord['finishMode'];
  finish_reason: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  version: number;
}

interface TaskWithOrderRow extends TaskListRow {
  material_status: TaskWithOrder['materialStatus'];
  work_order_no: string | null;
  work_order_status: TaskWorkOrder['status'] | null;
}

interface TaskDetailRow extends TaskWithOrderRow, TaskRow {
  work_order_type: TaskWorkOrder['orderType'] | null;
  work_order_planned_quantity: number | null;
  work_order_unit: string | null;
}

interface WorkOrderRow extends RowDataPacket {
  id: string;
  work_order_no: string;
  order_type: TaskWorkOrder['orderType'];
  product_id: string | null;
  product_code: string | null;
  product_name: string;
  unit: string;
  planned_quantity: number;
  status: TaskWorkOrder['status'];
}

interface TaskStepRow extends RowDataPacket {
  sop_file_ids: unknown;
  enabled: number;
  id: string;
  route_step_id: string;
  step_order: number;
  step_code: string;
  step_name: string;
  remark: string | null;
}

interface CountRow extends RowDataPacket {
  total: string;
}

const taskListColumns = `t.id, t.task_no, t.task_type, t.market_owner_id, t.product_model, t.work_order_id,
  t.product_id, t.product_code, t.product_name, t.unit, t.owner_id, t.planned_quantity,
  t.plan_end_date, t.route_id, t.status, t.released_at`;
const taskColumns = `${taskListColumns}, t.plan_start_date, t.route_code, t.remark, t.released_by, t.started_at,
  t.started_by, t.completed_at, t.completed_by, t.finish_mode, t.finish_reason, t.cancelled_at,
  t.cancelled_by, t.cancel_reason, t.created_by, t.created_at, t.updated_at, t.version`;
const orderAndMaterialColumns = `w.work_order_no, w.status AS work_order_status,
  CASE WHEN EXISTS (
    SELECT 1 FROM production_material_request r JOIN production_material_demand d ON d.request_id = r.id
    WHERE r.task_id = t.id AND d.status = 'open'
  ) THEN 'requested' WHEN EXISTS (
    SELECT 1 FROM production_material_request r WHERE r.task_id = t.id AND r.product_id = t.product_id
  ) THEN 'closed' ELSE 'unconfigured' END AS material_status`;
const taskWithOrderFrom =
  'production_task t LEFT JOIN production_work_order w ON w.id = t.work_order_id';
const workOrderColumns = `w.id, w.work_order_no, w.order_type, w.product_id,
  w.product_code, w.product_name, w.unit, w.planned_quantity, w.status`;

function taskConditions(filter: TaskListFilter) {
  const conditions: string[] = [];
  const values: string[] = [];
  if (filter.visibility?.scope === 'assigned') {
    conditions.push('t.owner_id = CAST(? AS UNSIGNED)');
    values.push(filter.visibility.userId);
  } else if (filter.visibility?.scope === 'released') conditions.push('t.released_at IS NOT NULL');
  if (filter.preparation)
    conditions.push(
      "t.status = 'draft' AND t.owner_id IS " +
        (filter.preparation === 'assigned' ? 'NOT NULL' : 'NULL'),
    );
  if (filter.keyword) {
    const pattern = searchPattern(filter.keyword);
    conditions.push(`(t.product_model LIKE ? ESCAPE '!' OR t.task_no LIKE ? ESCAPE '!' OR t.product_code LIKE ? ESCAPE '!'
      OR t.product_name LIKE ? ESCAPE '!' OR w.work_order_no LIKE ? ESCAPE '!')`);
    values.push(pattern, pattern, pattern, pattern, pattern);
  }
  if (filter.productId) {
    conditions.push('t.product_id = CAST(? AS UNSIGNED)');
    values.push(filter.productId);
  }
  if (filter.ownerId) {
    conditions.push('t.owner_id = CAST(? AS UNSIGNED)');
    values.push(filter.ownerId);
  }
  if (filter.workOrderId) {
    conditions.push('t.work_order_id = CAST(? AS UNSIGNED)');
    values.push(filter.workOrderId);
  }
  if (filter.status) {
    conditions.push('t.status = ?');
    values.push(filter.status);
  }
  if (filter.taskType) {
    conditions.push('t.task_type = ?');
    values.push(filter.taskType);
  }
  return { conditions, values };
}

export async function listTaskOptions(
  db: PoolConnection,
  filter: TaskOptionFilter,
): Promise<TaskPage<TaskOption>> {
  const { conditions, values } = taskConditions(filter);
  return readPage<RowDataPacket & TaskOption>(
    db,
    filter,
    't.id, t.task_no AS taskNo, t.product_name AS productName, t.product_model AS productModel',
    filter.keyword ? taskWithOrderFrom : 'production_task t',
    conditions,
    values,
    't.created_at DESC, t.id DESC',
  );
}

export async function listTasks(
  db: PoolConnection,
  filter: TaskListFilter,
): Promise<TaskPage<TaskListRecord>> {
  const { conditions, values } = taskConditions(filter);
  const rows = await readPage<TaskWithOrderRow>(
    db,
    filter,
    `${taskListColumns}, ${orderAndMaterialColumns}`,
    taskWithOrderFrom,
    conditions,
    values,
    't.created_at DESC, t.id DESC',
  );
  return {
    ...rows,
    items: rows.items.map((row) => ({ ...mapTaskListFields(row), ...mapOrderAndMaterial(row) })),
  };
}

export async function listOpenTaskWorkOrders(
  db: PoolConnection,
  filter: TaskSearchFilter,
): Promise<TaskPage<TaskWorkOrderOption>> {
  const conditions = ['w.status IN (?, ?)', 'w.product_id IS NOT NULL'];
  const values: string[] = [...openTaskWorkOrderStatuses];
  if (filter.keyword) {
    const pattern = searchPattern(filter.keyword);
    conditions.push(`(w.work_order_no LIKE ? ESCAPE '!' OR w.product_code LIKE ? ESCAPE '!'
      OR w.product_name LIKE ? ESCAPE '!')`);
    values.push(pattern, pattern, pattern);
  }
  if (filter.productId) {
    conditions.push('w.product_id = CAST(? AS UNSIGNED)');
    values.push(filter.productId);
  }
  const rows = await readPage<WorkOrderRow & { product_id: string }>(
    db,
    filter,
    workOrderColumns,
    'production_work_order w',
    conditions,
    values,
    'w.created_at DESC, w.id DESC',
  );
  const totals = await readWorkOrderTaskTotals(
    db,
    rows.items.map(({ id }) => id),
  );
  return {
    ...rows,
    items: rows.items.map((row) => ({
      id: row.id,
      workOrderNo: row.work_order_no,
      orderType: row.order_type,
      productId: row.product_id,
      productCode: row.product_code,
      productName: row.product_name,
      plannedQuantity: row.planned_quantity,
      assignedQuantity: totals.get(row.id)?.assignedQuantity ?? 0,
      unit: row.unit,
    })),
  };
}

export function lockTask(db: PoolConnection, id: string): Promise<TaskRecord> {
  return readTaskRecord(db, id, true);
}

export async function readTaskRecord(
  db: PoolConnection,
  id: string,
  lock = false,
): Promise<TaskRecord> {
  const [[row]] = await db.execute<TaskRow[]>(
    `SELECT ${taskColumns} FROM production_task t WHERE t.id = CAST(? AS UNSIGNED) ${lock ? 'FOR UPDATE' : ''}`,
    [id],
  );
  if (!row) throw taskNotFound();
  return mapTask(row);
}

export async function lockTaskWorkOrders(
  db: PoolConnection,
  ids: (string | null)[],
): Promise<Map<string, TaskWorkOrder>> {
  const orderedIds = [...new Set(ids.filter((id) => id !== null))].sort(
    (left, right) => left.length - right.length || left.localeCompare(right),
  );
  const orders = new Map<string, TaskWorkOrder>();
  for (const id of orderedIds) {
    const [[row]] = await db.execute<WorkOrderRow[]>(
      `SELECT ${workOrderColumns} FROM production_work_order w
       WHERE w.id = CAST(? AS UNSIGNED) FOR UPDATE`,
      [id],
    );
    if (row) orders.set(id, mapWorkOrder(row));
  }
  return orders;
}

export async function readTaskSteps(db: PoolConnection, id: string): Promise<TaskStep[]> {
  const [steps] = await db.execute<TaskStepRow[]>(
    `SELECT id, route_step_id, enabled, step_order, step_code, step_name, remark, sop_file_ids
     FROM production_task_step WHERE task_id = CAST(? AS UNSIGNED) ORDER BY step_order`,
    [id],
  );
  return steps.map(mapTaskStep);
}

export async function readTaskDetail(db: PoolConnection, id: string): Promise<TaskStoredDetail> {
  const [[row]] = await db.execute<TaskDetailRow[]>(
    `SELECT ${taskColumns}, ${orderAndMaterialColumns}, w.order_type AS work_order_type,
       w.planned_quantity AS work_order_planned_quantity, w.unit AS work_order_unit
     FROM ${taskWithOrderFrom} WHERE t.id = CAST(? AS UNSIGNED)`,
    [id],
  );
  if (!row) throw taskNotFound();
  const task = {
    ...mapTask(row),
    ...mapOrderAndMaterial(row),
    workOrderType: row.work_order_type,
    steps: await readTaskSteps(db, id),
  };
  if (
    row.work_order_id === null ||
    row.work_order_planned_quantity === null ||
    row.work_order_unit === null
  ) {
    return { ...task, workOrderAllocation: null };
  }

  const totals = await readWorkOrderTaskTotals(db, [row.work_order_id]);
  return {
    ...task,
    workOrderAllocation: {
      plannedQuantity: row.work_order_planned_quantity,
      assignedQuantity: totals.get(row.work_order_id)?.assignedQuantity ?? 0,
      unit: row.work_order_unit,
    },
  };
}

async function readPage<Row extends RowDataPacket>(
  db: PoolConnection,
  { page, pageSize }: TaskPagination,
  columns: string,
  from: string,
  conditions: string[],
  values: string[],
  orderBy: string,
): Promise<TaskPage<Row>> {
  const where = conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`;
  const [[count]] = await db.execute<CountRow[]>(
    `SELECT COUNT(*) AS total FROM ${from} ${where}`,
    values,
  );
  const total = Number(count.total);
  if (page > Math.ceil(total / pageSize)) return { items: [], total, page, pageSize };
  const [items] = await db.execute<Row[]>(
    `SELECT ${columns} FROM ${from} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...values, pageSize, (page - 1) * pageSize],
  );
  return { items, total, page, pageSize };
}

function mapTaskListFields(row: TaskListRow) {
  return {
    id: row.id,
    taskNo: row.task_no,
    taskType: row.task_type,
    workOrderId: row.work_order_id,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    unit: row.unit,
    marketOwnerId: row.market_owner_id,
    productModel: row.product_model,
    ownerId: row.owner_id,
    plannedQuantity: row.planned_quantity,
    planEndDate: row.plan_end_date,
    routeId: row.route_id,
    status: row.status,
    releasedAt: row.released_at === null ? null : toBeijingDateTime(row.released_at),
  };
}

function mapTask(row: TaskRow): TaskRecord {
  return {
    ...mapTaskListFields(row),
    planStartDate: row.plan_start_date,
    routeCode: row.route_code,
    remark: row.remark,
    releasedBy: row.released_by,
    startedAt: row.started_at === null ? null : toBeijingDateTime(row.started_at),
    startedBy: row.started_by,
    completedAt: row.completed_at === null ? null : toBeijingDateTime(row.completed_at),
    completedBy: row.completed_by,
    finishMode: row.finish_mode,
    finishReason: row.finish_reason,
    cancelledAt: row.cancelled_at === null ? null : toBeijingDateTime(row.cancelled_at),
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    createdBy: row.created_by,
    createdAt: toBeijingDateTime(row.created_at),
    updatedAt: toBeijingDateTime(row.updated_at),
    version: row.version,
  };
}

function mapOrderAndMaterial(row: TaskWithOrderRow) {
  return {
    materialStatus: row.material_status,
    workOrderNo: row.work_order_no,
    workOrderStatus:
      row.work_order_status === null ? null : displayWorkOrderStatus(row.work_order_status),
  };
}

function mapWorkOrder(row: WorkOrderRow): TaskWorkOrder {
  return {
    id: row.id,
    workOrderNo: row.work_order_no,
    orderType: row.order_type,
    productId: row.product_id,
    productCode: row.product_code,
    productName: row.product_name,
    unit: row.unit,
    status: row.status,
  };
}

export function parseTaskStepSopIds(value: unknown): string[] {
  const ids: unknown = typeof value === 'string' ? JSON.parse(value) : (value ?? []);
  if (!isTaskStepSopIds(ids)) throw new Error('任务工序 SOP 附件 ID 格式无效');
  return ids;
}

function mapTaskStep(row: TaskStepRow): TaskStep {
  return {
    sopFileIds: parseTaskStepSopIds(row.sop_file_ids),
    id: row.id,
    routeStepId: row.route_step_id,
    enabled: row.enabled === 1,
    stepOrder: row.step_order,
    stepCode: row.step_code,
    stepName: row.step_name,
    remark: row.remark,
  };
}

function searchPattern(value: string): string {
  return `%${value.replace(/[!%_]/g, '!$&')}%`;
}

function taskNotFound(): BusinessRuleError {
  return new BusinessRuleError('not-found', taskErrorCodes.notFound, '生产任务不存在');
}
