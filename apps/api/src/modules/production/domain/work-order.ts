import {
  defaultWorkOrderType,
  workOrderMaxLength,
  workOrderQuantityMax,
  type TaskStatus,
  type WorkOrderAction,
  type WorkOrderCloseType,
  type WorkOrderProductSnapshot,
  type WorkOrderStatus,
  type WorkOrderTaskProgress,
  type WorkOrderType,
} from '@mes/contracts/production';
import { textLength } from '@mes/contracts/text';
import { normalizeDateOnly } from '@mes/utils';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

export const workOrderErrorCodes = {
  notFound: 'WORK_ORDER_NOT_FOUND',
  concurrentModification: 'CONCURRENT_MODIFICATION',
  invalidState: 'WORK_ORDER_INVALID_STATE',
  completionNotAllowed: 'WORK_ORDER_COMPLETION_NOT_ALLOWED',
  closeNotAllowed: 'WORK_ORDER_CLOSE_NOT_ALLOWED',
  productRequired: 'WORK_ORDER_PRODUCT_REQUIRED',
  productUnavailable: 'WORK_ORDER_PRODUCT_UNAVAILABLE',
  ownerRequired: 'WORK_ORDER_OWNER_REQUIRED',
  ownerUnavailable: 'WORK_ORDER_OWNER_UNAVAILABLE',
} as const;

export const workOrderVersionMax = 4_294_967_295;

interface WorkOrderPlan {
  orderType: WorkOrderType;
  plannedQuantity: number;
  workOrderOwnerId: string | null;
  customerName: string | null;
  externalOrderNo: string | null;
  qualityLevel: string | null;
  planStartDate: string;
  planEndDate: string;
  remark: string | null;
}

export interface WorkOrderDraftInput extends WorkOrderPlan {
  productId: string;
}

export interface WorkOrderDraft extends WorkOrderPlan, WorkOrderProductSnapshot {}

export type CreateWorkOrderInput = { workOrderNo: string } & Partial<WorkOrderPlan> &
  Pick<WorkOrderDraftInput, 'productId' | 'plannedQuantity' | 'planStartDate' | 'planEndDate'>;

export type UpdateWorkOrderInput = Partial<WorkOrderDraftInput> & { version: number };

export type WritableWorkOrderCloseType = Exclude<WorkOrderCloseType, 'underproduced'>;

export interface WorkOrderRecord
  extends WorkOrderPlan, Omit<WorkOrderProductSnapshot, 'productId' | 'productCode'> {
  id: string;
  workOrderNo: string;
  productId: string | null;
  productCode: string | null;
  productSpec: string | null;
  status: WorkOrderStatus | 'doing';
  releasedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closeReason: string | null;
  closeType: WorkOrderCloseType | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkOrderTaskSummary {
  id: string;
  taskNo: string;
  status: TaskStatus;
  plannedQuantity: number;
  version: number;
}

export interface WorkOrderTaskTotals {
  assignedQuantity: number;
  taskProgress: WorkOrderTaskProgress;
}

const taskCountFields = {
  draft: 'draftCount',
  pending: 'pendingCount',
  doing: 'doingCount',
  completed: 'completedCount',
  cancelled: 'cancelledCount',
} as const satisfies Record<TaskStatus, keyof WorkOrderTaskProgress>;

export function emptyWorkOrderTaskTotals(): WorkOrderTaskTotals {
  return {
    assignedQuantity: 0,
    taskProgress: {
      draftCount: 0,
      pendingCount: 0,
      doingCount: 0,
      completedCount: 0,
      cancelledCount: 0,
    },
  };
}

export function addWorkOrderTaskTotals(
  totals: WorkOrderTaskTotals,
  status: TaskStatus,
  count: number,
  plannedQuantity: number,
): void {
  totals.taskProgress[taskCountFields[status]] += count;
  if (status !== 'cancelled') totals.assignedQuantity += plannedQuantity;
}

const workOrderActions: Record<
  WorkOrderAction['type'],
  { statuses: readonly WorkOrderStatus[]; error: string }
> = {
  release: { statuses: ['draft'], error: '只有草稿工单可以下达' },
  cancel: { statuses: ['draft'], error: '只有草稿工单可以取消' },
  complete: { statuses: ['released'], error: '只有已下达的工单可以确认完工' },
  close: { statuses: ['released', 'completed'], error: '只有已下达或已完工的工单可以关闭' },
} as const;

export function displayWorkOrderStatus(status: WorkOrderRecord['status']): WorkOrderStatus {
  return status === 'doing' ? 'released' : status;
}

export function assertDraftCanBeEdited(status: WorkOrderRecord['status']): void {
  if (status !== 'draft') {
    throw new BusinessRuleError(
      'conflict',
      workOrderErrorCodes.invalidState,
      '只有草稿工单可以编辑',
    );
  }
}

export function assertWorkOrderAction(
  status: WorkOrderRecord['status'],
  action: WorkOrderAction['type'],
): void {
  const rule = workOrderActions[action];
  if (!rule.statuses.includes(displayWorkOrderStatus(status))) {
    throw new BusinessRuleError('conflict', workOrderErrorCodes.invalidState, rule.error);
  }
}

export function assertWorkOrderTasksCompleted(tasks: readonly WorkOrderTaskSummary[]): void {
  const current = tasks.filter(({ status }) => status !== 'cancelled');
  if (!current.length || current.some(({ status }) => status !== 'completed')) {
    throw new BusinessRuleError(
      'conflict',
      workOrderErrorCodes.completionNotAllowed,
      '工单须有已结束的任务，且所有未取消任务都已结束，才能确认完工',
    );
  }
}

export function resolveWorkOrderCloseType(
  status: WorkOrderRecord['status'],
  tasks: readonly WorkOrderTaskSummary[],
  reason: string | null,
): WritableWorkOrderCloseType {
  if (status === 'completed') return 'completed_archive';
  if (tasks.some((task) => task.status !== 'cancelled')) {
    throw new BusinessRuleError(
      'conflict',
      workOrderErrorCodes.closeNotAllowed,
      '工单仍有关联的未取消任务，请核对任务后办理关闭',
    );
  }
  if (!reason) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写未生产关闭原因');
  }
  if (textLength(reason) > workOrderMaxLength.reason) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `关闭原因最多可填写 ${workOrderMaxLength.reason} 个字符`,
    );
  }
  return 'unproduced';
}

export function isWorkOrderDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    normalizeDateOnly(value);
    return true;
  } catch {
    return false;
  }
}

export function assertWorkOrderPlanDates(start: string, end: string): void {
  if (!isWorkOrderDate(start) || !isWorkOrderDate(end)) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请填写有效的计划起止日期');
  }
  if (end < start) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '计划完成日期不能早于计划开始日期',
    );
  }
}

export function prepareWorkOrderPlan(
  input: Partial<WorkOrderPlan>,
  current?: WorkOrderPlan,
): WorkOrderPlan {
  const draft: WorkOrderPlan = {
    orderType: input.orderType ?? current?.orderType ?? defaultWorkOrderType,
    plannedQuantity: input.plannedQuantity ?? current?.plannedQuantity ?? 0,
    workOrderOwnerId:
      input.workOrderOwnerId === undefined
        ? (current?.workOrderOwnerId ?? null)
        : input.workOrderOwnerId,
    customerName: optionalText(input.customerName, current?.customerName),
    externalOrderNo: optionalText(input.externalOrderNo, current?.externalOrderNo),
    qualityLevel: optionalText(input.qualityLevel, current?.qualityLevel),
    planStartDate: input.planStartDate ?? current?.planStartDate ?? '',
    planEndDate: input.planEndDate ?? current?.planEndDate ?? '',
    remark: optionalText(input.remark, current?.remark),
  };
  if (
    !Number.isInteger(draft.plannedQuantity) ||
    draft.plannedQuantity < 1 ||
    draft.plannedQuantity > workOrderQuantityMax
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `计划数量须为 1 至 ${workOrderQuantityMax.toLocaleString('zh-CN')} 的整数`,
    );
  }
  assertWorkOrderPlanDates(draft.planStartDate, draft.planEndDate);
  return draft;
}

function optionalText(
  value: string | null | undefined,
  previous: string | null | undefined,
): string | null {
  return value === undefined ? (previous ?? null) : value?.trim() || null;
}
