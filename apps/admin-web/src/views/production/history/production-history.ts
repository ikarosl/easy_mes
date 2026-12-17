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
import {
  changes,
  date,
  field,
  id,
  lookup,
  matches,
  named,
  nullable,
  positiveInteger,
  text,
  time,
  type ChangeHistoryDescription,
} from '../../../utils/change-history';
import { describeTaskStepChange } from './task-step-history';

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
  taskNo: field(text, '任务号'),
  productModel: nullable(text, '产品型号'),
  marketOwnerId: nullable(id, '市场负责人 ID'),
  unit: nullable(text, '单位'),
  productName: nullable(text, '成品名称'),
  taskType: field(named(taskTypeLabels), '任务类型'),
  status: field(named(taskStatusLabels), '任务状态'),
  workOrderId: nullable(id, '所属工单', (value, snapshot) =>
    typeof snapshot.workOrderNo === 'string' ? snapshot.workOrderNo : `ID ${value}`,
  ),
  ownerId: nullable(id, '技术负责人 ID'),
  productId: nullable(id, '成品 ID'),
  productCode: nullable(text, '成品编码'),
  planStartDate: nullable(date, '计划开始'),
  planEndDate: nullable(date, '计划结束'),
  routeId: nullable(id, '工艺路线 ID'),
  routeCode: nullable(text, '路线编码'),
  createdBy: field(id),
  releasedBy: nullable(id),
  startedAt: nullable(time),
  startedBy: nullable(id),
  completedAt: nullable(time),
  completedBy: nullable(id),
  finishMode: nullable(named(taskFinishModeLabels)),
  finishReason: nullable(text),
};

const taskResultFields = {
  ...taskFields,
  workOrderNo: nullable(text),
  workOrderStatus: nullable(named(workOrderStatusLabels)),
};

function bomHistoryVersions(snapshot: unknown): Map<string, string> | null {
  if (
    !snapshot ||
    typeof snapshot !== 'object' ||
    !('lines' in snapshot) ||
    !Array.isArray(snapshot.lines)
  )
    return null;
  const versions = new Map<string, string>();
  for (const line of snapshot.lines) {
    if (!line || typeof line.materialCode !== 'string' || typeof line.variantCode !== 'string')
      return null;
    versions.set(line.materialCode, line.variantCode);
  }
  return versions;
}

export function describeWorkOrderChange(
  action: string,
  before: unknown,
  after: unknown,
): ChangeHistoryDescription | null {
  const title = lookup(workOrderHistoryActions, action);
  if (!title) return null;
  if (action === 'work-order.bom.update') {
    const oldVersions = bomHistoryVersions(before);
    const newVersions = bomHistoryVersions(after);
    if (!oldVersions || !newVersions) return null;
    return {
      title,
      fields: Array.from(newVersions)
        .filter(([code, variant]) => oldVersions.get(code) !== variant)
        .map(([code, variant]) => ({ label: code, before: oldVersions.get(code), after: variant })),
    };
  }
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

export function describeTaskChange(
  action: string,
  before: unknown,
  after: unknown,
): ChangeHistoryDescription | null {
  const title = lookup(taskHistoryActions, action);
  if (!title) return null;
  if (action === 'production.task.demo.initialize') {
    const schema = { taskNo: field(text, '任务号'), productId: field(id, '成品 ID') };
    return before === null && matches(after, schema) ? changes(title, schema, null, after) : null;
  }
  if (action === 'production-task.configure-steps')
    return describeTaskStepChange(title, before, after);
  if (
    action === 'production-task.update' &&
    after &&
    typeof after === 'object' &&
    Object.hasOwn(after, 'preparedSteps')
  ) {
    const prepared = { ...taskResultFields, preparedSteps: nullable(text, '任务工序') };
    if (!matches(before, prepared) || !matches(after, prepared) || before.id !== after.id)
      return null;
    return changes(title, prepared, before, after);
  }
  const includesSteps =
    action === 'production-task.release' &&
    !!after &&
    typeof after === 'object' &&
    Object.hasOwn(after, 'requiredSteps');
  const requiresReason = [
    'production-task.finish',
    'production-task.cancel',
    'production-task.reopen',
  ].includes(action);
  const allowsReason = [
    'production-task.assign-work-order',
    'production-task.correct-product',
  ].includes(action);
  const schema =
    requiresReason ||
    (allowsReason && after !== null && typeof after === 'object' && Object.hasOwn(after, 'reason'))
      ? { ...taskResultFields, reason: field(text) }
      : includesSteps
        ? { ...taskResultFields, requiredSteps: field(text) }
        : taskResultFields;
  if (!matches(after, schema)) return null;
  if (action === 'production-task.create') {
    return before === null ? changes(title, taskFields, null, after) : null;
  }
  if (
    (!matches(before, taskResultFields) && !matches(before, taskFields)) ||
    before.id !== after.id
  )
    return null;
  const result = changes(title, taskFields, before, after);
  if (includesSteps && typeof after.requiredSteps === 'string' && after.requiredSteps)
    result.fields?.push({ label: '必做工序', after: after.requiredSteps });
  if (action === 'production-task.finish') {
    const mode = lookup(taskFinishModeLabels, after.finishMode);
    if (!mode) return null;
    result.fields?.push({ label: '结束方式', after: mode });
  }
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
