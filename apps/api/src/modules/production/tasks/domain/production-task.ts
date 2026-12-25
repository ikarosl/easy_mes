import {
  workOrderQuantityMax,
  type TaskAction,
  type TaskFinishMode,
  type TaskStatus,
  type ReviewedTaskDemand,
  type WorkOrderProductSnapshot,
  type WorkOrderType,
} from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { isWorkOrderDate, type WorkOrderRecord } from '../../domain/work-order.js';

export const openTaskWorkOrderStatuses = ['released', 'doing'] as const;

export const taskErrorCodes = {
  notFound: 'PRODUCTION_TASK_NOT_FOUND',
  invalidState: 'PRODUCTION_TASK_INVALID_STATE',
  concurrentModification: 'CONCURRENT_MODIFICATION',
  ownerUnavailable: 'PRODUCTION_TASK_OWNER_UNAVAILABLE',
  productRequired: 'PRODUCTION_TASK_PRODUCT_REQUIRED',
  productUnavailable: 'PRODUCTION_TASK_PRODUCT_UNAVAILABLE',
  productMismatch: 'PRODUCTION_TASK_PRODUCT_MISMATCH',
  workOrderUnavailable: 'PRODUCTION_TASK_WORK_ORDER_UNAVAILABLE',
  workOrderTypeMismatch: 'PRODUCTION_TASK_WORK_ORDER_TYPE_MISMATCH',
  routeRequired: 'PRODUCTION_TASK_ROUTE_REQUIRED',
  routeUnavailable: 'TASK_ROUTE_UNAVAILABLE',
} as const;

export interface TaskPlan {
  taskType: WorkOrderType;
  ownerId: string | null;
  marketOwnerId: string | null;
  productModel: string | null;
  plannedQuantity: number;
  routeId: string | null;
  planStartDate: string | null;
  planEndDate: string | null;
  remark: string | null;
}

export type TaskProductSnapshot = {
  [K in keyof WorkOrderProductSnapshot]: WorkOrderProductSnapshot[K] | null;
};

export interface TaskDraft extends TaskPlan, TaskProductSnapshot {
  workOrderId: string | null;
}

export type CreateTaskInput = Pick<TaskPlan, 'taskType' | 'plannedQuantity'> &
  Partial<Pick<TaskPlan, 'planStartDate' | 'planEndDate' | 'remark'>> & {
    taskNo: string;
    productModel: string;
    marketOwnerId: string;
  };

export interface DemandDisposition extends ReviewedTaskDemand {
  disposition: 'withdraw' | 'retain';
}

export const taskMaterialStatuses = ['unconfigured', 'requested', 'closed'] as const;
export type TaskMaterialStatus = (typeof taskMaterialStatuses)[number];

export interface TaskStepSopInput {
  routeStepId: string;
  sopFileIds: string[];
}

export const taskStepSopLimit = 5;

export function isTaskStepSopIds(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= taskStepSopLimit &&
    value.every(isDatabaseId) &&
    new Set(value).size === value.length
  );
}

export type UpdateTaskInput = Partial<CreateTaskInput> & {
  reason?: string;
  ownerId?: string;
  routeId?: string | null;
  routeStepIds?: string[];
  orderedRouteStepIds?: string[];
  stepSops?: TaskStepSopInput[];
  productId?: string;
  workOrderId?: string | null;
  version: number;
  materialDispositions?: DemandDisposition[];
};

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
  enabled: boolean;
  routeStepId: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  remark: string | null;
}

export interface TaskStep extends TaskStepFields {
  id: string;
  sopFileIds: string[];
}

export interface TaskStepDraft extends TaskStepFields {
  processStepId: string;
  sopFileIds?: string[];
}

export type TaskWorkOrder = Pick<
  WorkOrderRecord,
  | 'id'
  | 'workOrderNo'
  | 'orderType'
  | 'productId'
  | 'productCode'
  | 'productName'
  | 'unit'
  | 'status'
>;

const taskActionStates: Record<
  TaskAction['type'],
  { allowed: readonly TaskStatus[]; message: string }
> = {
  release: { allowed: ['draft'], message: '只有草稿任务可以下达' },
  'configure-steps': {
    allowed: ['pending', 'doing'],
    message: '仅已下达或执行中的批量任务可调整工序',
  },
  start: { allowed: ['pending'], message: '只有已下达且尚未开工的任务可以开工' },
  finish: { allowed: ['pending', 'doing'], message: '只有已下达或执行中的任务可以结束' },
  cancel: { allowed: ['draft', 'pending'], message: '只有尚未开工的任务可以取消' },
  reopen: { allowed: ['completed'], message: '只有已结束的任务可以恢复执行' },
};

export function assertTaskAction(task: TaskRecord, action: TaskAction): void {
  const rule = taskActionStates[action.type];
  if (!rule.allowed.includes(task.status)) throw taskStateConflict(rule.message);
  if (action.type === 'configure-steps' && task.taskType !== 'mass_production') {
    throw taskStateConflict(rule.message);
  }
  if (action.type === 'finish' && action.mode === 'normal' && task.status !== 'doing') {
    throw taskStateConflict('请先开工再办理正常结束，尚未开工的任务可选择提前结束');
  }
  if ((action.type === 'start' || action.type === 'cancel') && task.startedAt !== null) {
    throw taskStateConflict('任务已有开工记录，请按当前任务状态办理');
  }
}

export function sameSopFiles(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export function changedTaskSteps(
  steps: readonly TaskStep[],
  { routeStepIds, orderedRouteStepIds }: Extract<TaskAction, { type: 'configure-steps' }>,
) {
  const available = new Set(steps.map((step) => step.routeStepId));
  requireTaskSelection(routeStepIds, available);
  const selected = new Set(routeStepIds);
  if (orderedRouteStepIds) requireTaskStepOrder(orderedRouteStepIds, available);
  const orders = new Map(orderedRouteStepIds?.map((id, index) => [id, index + 1]));
  return steps.flatMap((step) => {
    const enabled = selected.has(step.routeStepId);
    const stepOrder = orders.get(step.routeStepId) ?? step.stepOrder;
    return enabled === step.enabled && stepOrder === step.stepOrder
      ? []
      : [{ step, enabled, stepOrder }];
  });
}

export function requireTaskStepOrder(
  ordered: readonly string[],
  available: ReadonlySet<string>,
): void {
  if (
    ordered.length !== available.size ||
    new Set(ordered).size !== available.size ||
    ordered.some((id) => !available.has(id))
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请核对所选路线，工序不能遗漏或重复。',
    );
  }
}

export function requireTaskSelection(
  selected: readonly string[],
  available: ReadonlySet<string>,
): void {
  if (
    !selected.length ||
    new Set(selected).size !== selected.length ||
    selected.some((id) => !available.has(id))
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '请从本任务路线中至少选择一道随卡工序，同一位置不能重复选择。',
    );
  }
}

const taskPlanFields = [
  'taskType',
  'ownerId',
  'marketOwnerId',
  'productModel',
  'plannedQuantity',
  'routeId',
  'planStartDate',
  'planEndDate',
  'remark',
] as const satisfies readonly (keyof TaskPlan)[];

export function taskPlanChanges(before: TaskPlan, after: TaskPlan): (keyof TaskPlan)[] {
  return taskPlanFields.filter((field) => before[field] !== after[field]);
}

export const releasedMarketFields: readonly (keyof TaskPlan)[] = [
  'marketOwnerId',
  'plannedQuantity',
  'planStartDate',
  'planEndDate',
  'remark',
];

export function assertTaskCanBeEdited(
  task: TaskRecord,
  planChanges: readonly (keyof TaskPlan)[],
  changingOrderOrProduct: boolean,
  reason?: string,
): void {
  if (task.status === 'cancelled') {
    throw taskStateConflict('已取消的生产任务不能编辑');
  }
  if (task.status === 'completed' && (planChanges.length > 0 || !changingOrderOrProduct)) {
    throw taskStateConflict('已结束的任务只能更改所属工单或更正产品');
  }
  if (
    task.status !== 'draft' &&
    planChanges.some((field) => field !== 'ownerId' && !releasedMarketFields.includes(field))
  ) {
    throw taskStateConflict('任务下达后不能修改产品型号、任务类型和工艺路线');
  }
  if (task.status !== 'draft' && planChanges.includes('plannedQuantity')) {
    if (!reason?.trim()) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写订单数量变更原因');
    }
  } else if (reason !== undefined) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '仅下达后修改订单数量时填写变更原因',
    );
  }
}

export function createTaskPlan(input: Partial<TaskPlan>, current?: TaskPlan): TaskPlan {
  const taskType = input.taskType ?? current?.taskType;
  if (!taskType) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请选择任务类型');
  }
  const ownerId = input.ownerId ?? current?.ownerId ?? null;
  const marketOwnerId = input.marketOwnerId ?? current?.marketOwnerId ?? null;
  const productModel = input.productModel?.trim() ?? current?.productModel ?? null;
  if (input.productModel !== undefined && !productModel)
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写产品型号');
  const plannedQuantity = input.plannedQuantity ?? current?.plannedQuantity ?? 0;
  if (
    !Number.isInteger(plannedQuantity) ||
    plannedQuantity < 1 ||
    plannedQuantity > workOrderQuantityMax
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `订单数量须为 1 至 ${workOrderQuantityMax.toLocaleString('zh-CN')} 的整数`,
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
      '计划结束日期不能早于计划开始日期',
    );
  }
  const routeId =
    input.routeId === undefined
      ? taskType === 'research'
        ? null
        : (current?.routeId ?? null)
      : input.routeId;
  if (taskType === 'research' && routeId !== null) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '研发任务无需选择工艺路线');
  }
  return {
    taskType,
    ownerId,
    marketOwnerId,
    productModel,
    plannedQuantity,
    routeId,
    planStartDate,
    planEndDate,
    remark: input.remark === undefined ? (current?.remark ?? null) : input.remark?.trim() || null,
  };
}

export function requireOpenTaskWorkOrder(order: TaskWorkOrder | undefined): TaskWorkOrder {
  if (order === undefined) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.workOrderUnavailable,
      '找不到所属或所选工单，请刷新后核对工单状态',
    );
  }
  if (!openTaskWorkOrderStatuses.some((status) => order.status === status)) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.workOrderUnavailable,
      '所属或所选工单已不开放，请刷新后核对工单状态',
    );
  }
  return order;
}

export function assertTaskMatchesWorkOrder(
  taskType: WorkOrderType,
  productId: string,
  order: TaskWorkOrder,
): void {
  if (productId !== order.productId) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.productMismatch,
      '生产任务和工单须选择同一产品。请核对产品和所属工单。',
    );
  }
  if (taskType !== order.orderType) {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.workOrderTypeMismatch,
      '任务与工单类型不一致，请选择同类型工单或清空所属工单',
    );
  }
}

function taskStateConflict(message: string): BusinessRuleError {
  return new BusinessRuleError('conflict', taskErrorCodes.invalidState, message);
}
