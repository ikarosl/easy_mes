import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  isWorkOrderDate,
  workOrderQuantityMax,
  workOrderStatuses,
  workOrderTypes,
  type WorkOrderStatus,
} from '../../domain/work-order.js';

export const taskPermissions = {
  view: 'production:tasks:view',
  create: 'production:tasks:create',
  update: 'production:tasks:update',
  transition: 'production:tasks:transition',
} as const;

export const taskTypes = workOrderTypes;
export const taskStatuses = ['draft', 'pending', 'doing', 'completed', 'cancelled'] as const;
export const taskFinishModes = ['normal', 'early'] as const;
export const taskWorkOrderStatuses = workOrderStatuses;
export const openTaskWorkOrderStatuses = ['released', 'doing'] as const;
export const taskSopOverrideLimit = 200;
export const taskTextLimit = 5000;

export const taskErrorCodes = {
  notFound: 'PRODUCTION_TASK_NOT_FOUND',
  invalidState: 'PRODUCTION_TASK_INVALID_STATE',
  concurrentModification: 'CONCURRENT_MODIFICATION',
  ownerUnavailable: 'PRODUCTION_TASK_OWNER_UNAVAILABLE',
  productRequired: 'PRODUCTION_TASK_PRODUCT_REQUIRED',
  productUnavailable: 'PRODUCTION_TASK_PRODUCT_UNAVAILABLE',
  productMismatch: 'PRODUCTION_TASK_PRODUCT_MISMATCH',
  workOrderUnavailable: 'PRODUCTION_TASK_WORK_ORDER_UNAVAILABLE',
  routeRequired: 'PRODUCTION_TASK_ROUTE_REQUIRED',
  routeUnavailable: 'TASK_ROUTE_UNAVAILABLE',
} as const;

export type TaskType = (typeof taskTypes)[number];
export type TaskStatus = (typeof taskStatuses)[number];
export type TaskFinishMode = (typeof taskFinishModes)[number];
export type TaskWorkOrderStatus = (typeof taskWorkOrderStatuses)[number];

export interface TaskPlan {
  taskType: TaskType;
  ownerId: string;
  plannedQuantity: number;
  routeId: string | null;
  planStartDate: string | null;
  planEndDate: string | null;
  remark: string | null;
}

export interface TaskProductSnapshot {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
}

export interface TaskDraft extends TaskPlan, TaskProductSnapshot {
  workOrderId: string | null;
}

export type CreateTaskInput = Partial<TaskPlan> &
  Pick<TaskPlan, 'ownerId' | 'plannedQuantity'> & {
    workOrderId?: string | null;
    productId?: string;
  };

export type UpdateTaskInput = Partial<TaskPlan> & { productId?: string; version: number };

export interface TaskRecord extends TaskDraft {
  id: string;
  taskNo: string;
  routeCode: string | null;
  status: TaskStatus;
  releasedAt: string | null;
  releasedBy: string | null;
  startedAt: string | null;
  startedBy: string | null;
  completedAt: string | null;
  completedBy: string | null;
  finishMode: TaskFinishMode | null;
  finishReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

interface TaskStepFields {
  routeStepId: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  description: string | null;
  defaultSopFileId: string | null;
  defaultSopName: string | null;
  overrideSopFileId: string | null;
  overrideSopName: string | null;
  remark: string | null;
}

export interface TaskStep extends TaskStepFields {
  id: string;
}

export interface TaskStepDraft extends TaskStepFields {
  defaultSopObjectKey: string | null;
  overrideSopObjectKey: string | null;
}

export interface StoredTaskStep extends TaskStepDraft {
  id: string;
}

export interface TaskWorkOrder {
  id: string;
  workOrderNo: string;
  orderType: TaskType;
  productId: string | null;
  productCode: string | null;
  productName: string;
  unit: string;
  status: WorkOrderStatus | 'doing';
}

export interface TaskSopOverride {
  routeStepId: string;
  sopFileId: string;
}

export type TaskAction =
  | { type: 'release'; stepOverrides?: readonly TaskSopOverride[] }
  | { type: 'start' }
  | { type: 'finish'; mode: TaskFinishMode; reason: string }
  | { type: 'cancel'; reason: string }
  | { type: 'reopen'; reason: string }
  | { type: 'assign-work-order'; workOrderId: string | null; reason: string }
  | { type: 'correct-product'; productId: string; reason: string };

const activeStatuses: readonly TaskStatus[] = ['draft', 'pending', 'doing'];
const associationStatuses: readonly TaskStatus[] = [...activeStatuses, 'completed'];
const taskActionStates: Record<
  TaskAction['type'],
  { allowed: readonly TaskStatus[]; message: string }
> = {
  release: { allowed: ['draft'], message: '只有草稿任务可以下达' },
  start: { allowed: ['pending'], message: '只有已下达且尚未开工的任务可以开工' },
  finish: { allowed: ['pending', 'doing'], message: '只有已下达或执行中的任务可以结束' },
  cancel: { allowed: ['draft', 'pending'], message: '只有尚未开工的任务可以取消' },
  reopen: { allowed: ['completed'], message: '只有已结束的任务可以恢复执行' },
  'assign-work-order': { allowed: associationStatuses, message: '已取消的任务不能更改所属工单' },
  'correct-product': { allowed: associationStatuses, message: '已取消的任务不能更正成品' },
};

export function assertTaskAction(task: TaskRecord, action: TaskAction): void {
  const rule = taskActionStates[action.type];
  if (!rule.allowed.includes(task.status)) throw taskStateConflict(rule.message);
  if (action.type === 'finish' && action.mode === 'normal' && task.status !== 'doing') {
    throw taskStateConflict('请先开工再办理正常结束，尚未开工的任务可选择提前结束');
  }
  if ((action.type === 'start' || action.type === 'cancel') && task.startedAt !== null) {
    throw taskStateConflict('任务已有开工记录，请按当前任务状态办理');
  }
}

export function assertTaskCanBeEdited(
  before: TaskRecord,
  after: TaskPlan,
  productId: string,
): void {
  if (!activeStatuses.includes(before.status)) {
    throw taskStateConflict('已结束或已取消的生产任务不能编辑');
  }
  if (
    before.status !== 'draft' &&
    (after.taskType !== before.taskType ||
      after.routeId !== before.routeId ||
      after.planStartDate !== before.planStartDate ||
      after.planEndDate !== before.planEndDate ||
      after.remark !== before.remark ||
      productId !== before.productId)
  ) {
    throw taskStateConflict('任务下达后只能编辑计划数量和负责人，更正成品请使用更正成品操作');
  }
}

export function createTaskPlan(input: Partial<TaskPlan>, current?: TaskPlan): TaskPlan {
  const taskType = input.taskType ?? current?.taskType;
  if (!taskType) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请选择任务类型');
  }
  const ownerId = input.ownerId ?? current?.ownerId;
  if (!ownerId)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请选择任务负责人');
  const plannedQuantity = input.plannedQuantity ?? current?.plannedQuantity ?? 0;
  if (
    !Number.isInteger(plannedQuantity) ||
    plannedQuantity < 1 ||
    plannedQuantity > workOrderQuantityMax
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '计划数量须为 1 至 99,999,999 的整数',
    );
  }
  const planStartDate =
    input.planStartDate === undefined ? (current?.planStartDate ?? null) : input.planStartDate;
  const planEndDate =
    input.planEndDate === undefined ? (current?.planEndDate ?? null) : input.planEndDate;
  if (
    (planStartDate !== null && !isWorkOrderDate(planStartDate)) ||
    (planEndDate !== null && !isWorkOrderDate(planEndDate))
  ) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写有效的计划日期');
  }
  if (planStartDate !== null && planEndDate !== null && planEndDate < planStartDate) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '计划完成日期不能早于计划开始日期',
    );
  }
  const routeId = input.routeId === undefined ? (current?.routeId ?? null) : input.routeId;
  if (taskType === 'research' && routeId !== null) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '研发任务无需选择工艺路线');
  }
  return {
    taskType,
    ownerId,
    plannedQuantity,
    routeId,
    planStartDate,
    planEndDate,
    remark: input.remark === undefined ? (current?.remark ?? null) : input.remark?.trim() || null,
  };
}

export function requireTaskWorkOrder(order: TaskWorkOrder | undefined): TaskWorkOrder {
  if (order === undefined) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.workOrderUnavailable,
      '找不到所属或所选工单，请刷新后核对工单状态',
    );
  }
  return order;
}

export function requireOpenTaskWorkOrder(candidate: TaskWorkOrder | undefined): TaskWorkOrder {
  const order = requireTaskWorkOrder(candidate);
  if (!openTaskWorkOrderStatuses.some((status) => order.status === status)) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.workOrderUnavailable,
      '所属或所选工单已不开放，请刷新后核对工单状态',
    );
  }
  return order;
}

export function assertTaskWorkOrderProduct(productId: string, order: TaskWorkOrder): void {
  if (productId !== order.productId) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.productMismatch,
      '生产任务和工单须选择同一成品。如需在任务上换选成品，请先解除现有工单关联',
    );
  }
}

function taskStateConflict(message: string): BusinessRuleError {
  return new BusinessRuleError('conflict', taskErrorCodes.invalidState, message);
}
