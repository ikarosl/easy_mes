import {
  taskFinishModeLabels,
  taskHistoryActions,
  taskStatusLabels,
  taskTypeLabels,
  workOrderCloseTypeLabels,
  workOrderHistoryActions,
  workOrderStatusLabels,
  workOrderTypeLabels,
} from '@mes/contracts/production';
import { formatBeijingDateTime, normalizeDateOnly } from '@mes/utils';

type Snapshot = Record<string, unknown>;
type Formatter = (value: unknown) => string | undefined;
interface Field {
  format: Formatter;
  label?: string;
  nullable?: boolean;
}
type Schema = Record<string, Field>;
interface ChangeDescription {
  title: string;
  fields: { label: string; before?: string; after?: string }[];
  reason?: string;
}

const text: Formatter = (value) => (typeof value === 'string' ? value : undefined);
const id: Formatter = (value) =>
  typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : undefined;
const positiveInteger: Formatter = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
const date: Formatter = (value) =>
  typeof value === 'string' ? normalizeDateOnly(value) : undefined;
const time: Formatter = (value) =>
  typeof value === 'string' ? formatBeijingDateTime(value) : undefined;

function lookup(labels: Readonly<Record<string, string>>, key: unknown): string | undefined {
  return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : undefined;
}
const named =
  (labels: Readonly<Record<string, string>>): Formatter =>
  (value) =>
    lookup(labels, value);
const field = (format: Formatter, label?: string): Field => ({ format, label });
const nullable = (format: Formatter, label?: string): Field => ({ format, label, nullable: true });

const commonFields = {
  id: field(id),
  version: field(positiveInteger),
  createdAt: field(time),
  updatedAt: field(time),
  releasedAt: nullable(time),
  cancelledAt: nullable(time),
  cancelledBy: nullable(id),
  cancelReason: nullable(text),
  unit: field(text, '单位'),
  productName: field(text, '成品名称'),
  plannedQuantity: field(positiveInteger, '计划数量'),
  remark: nullable(text, '备注'),
};

const orderFields = {
  ...commonFields,
  workOrderNo: field(text),
  orderType: field(named(workOrderTypeLabels), '工单类型'),
  status: field(named({ ...workOrderStatusLabels, doing: '生产中' }), '工单状态'),
  workOrderOwnerId: nullable(id, '负责人 ID'),
  productId: nullable(id, '成品 ID'),
  productCode: nullable(text, '成品编码'),
  productSpec: nullable(text, '规格'),
  planStartDate: field(date, '计划开始'),
  planEndDate: field(date, '计划完成'),
  customerName: nullable(text, '客户名称'),
  externalOrderNo: nullable(text, '外部订单号'),
  qualityLevel: nullable(text, '质量等级'),
  closeType: nullable(named(workOrderCloseTypeLabels), '关闭类型'),
  closedAt: nullable(time),
  closedBy: nullable(id),
  closeReason: nullable(text),
};

const taskFields = {
  ...commonFields,
  taskNo: field(text),
  taskType: field(named(taskTypeLabels), '任务类型'),
  status: field(named(taskStatusLabels), '任务状态'),
  workOrderId: nullable(id, '所属工单'),
  ownerId: field(id, '负责人 ID'),
  productId: field(id, '成品 ID'),
  productCode: field(text, '成品编码'),
  planStartDate: nullable(date, '计划开始'),
  planEndDate: nullable(date, '计划完成'),
  routeId: nullable(id, '工艺路线 ID'),
  routeCode: nullable(text, '路线编码'),
  createdBy: field(id),
  releasedBy: nullable(id),
  startedAt: nullable(time),
  startedBy: nullable(id),
  completedAt: nullable(time),
  completedBy: nullable(id),
  finishMode: nullable(named(taskFinishModeLabels), '结束方式'),
  finishReason: nullable(text),
};

const taskResultFields = {
  ...taskFields,
  workOrderNo: nullable(text),
  workOrderStatus: nullable(named(workOrderStatusLabels)),
};

function matches(value: unknown, schema: Schema): value is Snapshot {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Snapshot;
  if (Object.keys(record).length !== Object.keys(schema).length) return false;
  return Object.entries(schema).every(
    ([key, spec]) =>
      Object.hasOwn(record, key) &&
      ((record[key] === null && spec.nullable) || spec.format(record[key]) !== undefined),
  );
}

function displayValue(record: Snapshot, key: string, spec: Field): string | undefined {
  if (record[key] === null) return undefined;
  if (key === 'workOrderId') {
    return typeof record.workOrderNo === 'string' ? record.workOrderNo : `ID ${record[key]}`;
  }
  return spec.format(record[key]);
}

function changes(
  title: string,
  schema: Schema,
  before: Snapshot | null,
  after: Snapshot,
): ChangeDescription {
  const fields: ChangeDescription['fields'] = [];
  for (const [key, spec] of Object.entries(schema)) {
    if (!spec.label || before?.[key] === after[key]) continue;
    if (before === null && after[key] === null) continue;
    fields.push({
      label: spec.label,
      before:
        before && Object.hasOwn(before, key)
          ? (displayValue(before, key, spec) ?? '未填写')
          : undefined,
      after: displayValue(after, key, spec) ?? '未填写',
    });
  }
  return { title, fields };
}

function describeOrder(action: string, before: unknown, after: unknown): ChangeDescription | null {
  const title = lookup(workOrderHistoryActions, action);
  if (!title) return null;
  if (
    action === 'work-order.demo.mass-production.initialize' ||
    action === 'work-order.demo.research.initialize'
  ) {
    const schema = { id: field(id), workOrderNo: field(text, '工单号') };
    return before === null && matches(after, schema) ? changes(title, schema, null, after) : null;
  }
  if (action === 'work-order.demo.product.assign') {
    const original = {
      productId: nullable(id, '成品 ID'),
      productName: commonFields.productName,
      unit: commonFields.unit,
    };
    const assigned = {
      ...original,
      productId: field(id, '成品 ID'),
      productCode: field(text, '成品编码'),
    };
    return matches(before, original) && matches(after, assigned)
      ? changes(title, assigned, before, after)
      : null;
  }
  if (!matches(after, orderFields)) return null;
  if (action === 'work-order.create') {
    return before === null ? changes(title, orderFields, null, after) : null;
  }
  if (!matches(before, orderFields) || before.id !== after.id) return null;
  const result = changes(title, orderFields, before, after);
  const reason =
    action === 'work-order.cancel'
      ? after.cancelReason
      : action === 'work-order.close'
        ? after.closeReason
        : null;
  if (typeof reason === 'string') result.reason = reason;
  return result;
}

function describeTask(action: string, before: unknown, after: unknown): ChangeDescription | null {
  const title = lookup(taskHistoryActions, action);
  if (!title) return null;
  if (action === 'production.task.demo.initialize') {
    const schema = { taskNo: field(text, '任务号'), productId: field(id, '成品 ID') };
    return before === null && matches(after, schema) ? changes(title, schema, null, after) : null;
  }
  const needsReason = [
    'production-task.finish',
    'production-task.cancel',
    'production-task.reopen',
    'production-task.assign-work-order',
    'production-task.correct-product',
  ].includes(action);
  const schema = needsReason ? { ...taskResultFields, reason: field(text) } : taskResultFields;
  if (!matches(after, schema)) return null;
  if (action === 'production-task.create') {
    return before === null ? changes(title, taskFields, null, after) : null;
  }
  if (!matches(before, taskFields) || before.id !== after.id) return null;
  const result = changes(title, taskFields, before, after);
  if (action === 'production-task.assign-work-order') {
    result.title =
      after.workOrderId === null
        ? '解除工单关联'
        : before.workOrderId === null
          ? '关联工单'
          : '改挂工单';
  }
  if (typeof after.reason === 'string') result.reason = after.reason;
  return result;
}

export function describeProductionChange(
  entity: 'work-order' | 'task',
  entry: { action: string; beforeData: string | null; afterData: string },
): ChangeDescription | null {
  try {
    const before: unknown = entry.beforeData === null ? null : JSON.parse(entry.beforeData);
    const after: unknown = JSON.parse(entry.afterData);
    return entity === 'work-order'
      ? describeOrder(entry.action, before, after)
      : describeTask(entry.action, before, after);
  } catch (error) {
    // JSON 或历史日期无法识别时，时间线仍能展示接口返回的原文。
    if (error instanceof SyntaxError || error instanceof RangeError) return null;
    throw error;
  }
}
