import { normalizeDateOnly } from '@mes/utils';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

export const workOrderPermissions = {
  view: 'production:orders:view',
  create: 'production:orders:create',
  update: 'production:orders:update',
  transition: 'production:orders:transition',
} as const;

export const workOrderTypes = ['mass_production', 'research'] as const;
export const workOrderStatuses = [
  'draft',
  'released',
  'doing',
  'completed',
  'cancelled',
  'closed',
] as const;
export const workOrderCloseTypes = ['unproduced', 'underproduced', 'completed_archive'] as const;

export const workOrderErrorCodes = {
  notFound: 'WORK_ORDER_NOT_FOUND',
  concurrentModification: 'CONCURRENT_MODIFICATION',
  invalidState: 'WORK_ORDER_INVALID_STATE',
  productRequired: 'WORK_ORDER_PRODUCT_REQUIRED',
  productUnavailable: 'WORK_ORDER_PRODUCT_UNAVAILABLE',
  ownerRequired: 'WORK_ORDER_OWNER_REQUIRED',
  ownerUnavailable: 'WORK_ORDER_OWNER_UNAVAILABLE',
} as const;

export const workOrderMaxLength = {
  productName: 200,
  productSpec: 255,
  unit: 20,
  customerName: 255,
  externalOrderNo: 100,
  qualityLevel: 50,
  remark: 5000,
  reason: 5000,
  keyword: 100,
};

export const workOrderQuantityMax = 99_999_999;
export const workOrderVersionMax = 4_294_967_295;
export const defaultWorkOrderType = 'mass_production';

interface WorkOrderPlan {
  orderType: (typeof workOrderTypes)[number];
  plannedQuantity: number;
  workOrderOwnerId: string | null;
  customerName: string | null;
  externalOrderNo: string | null;
  qualityLevel: string | null;
  planStartDate: string;
  planEndDate: string;
  remark: string | null;
}

export interface WorkOrderProductSnapshot {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
}

export interface WorkOrderDraftInput extends WorkOrderPlan {
  productId: string;
}

export interface WorkOrderDraft extends WorkOrderPlan, WorkOrderProductSnapshot {}

export type CreateWorkOrderInput = Partial<WorkOrderPlan> &
  Pick<WorkOrderDraftInput, 'productId' | 'plannedQuantity' | 'planStartDate' | 'planEndDate'>;

export type UpdateWorkOrderInput = Partial<WorkOrderDraftInput> & { version: number };

export type WorkOrderStatus = (typeof workOrderStatuses)[number];

export interface WorkOrderRecord extends WorkOrderPlan {
  id: string;
  workOrderNo: string;
  productId: string | null;
  productCode: string | null;
  productName: string;
  productSpec: string | null;
  unit: string;
  status: WorkOrderStatus;
  releasedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closeReason: string | null;
  closeType: (typeof workOrderCloseTypes)[number] | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type WorkOrderAction = { type: 'release' } | { type: 'cancel' | 'close'; reason: string };

const workOrderActions = {
  release: { status: 'draft', error: '只有草稿工单可以下达' },
  cancel: { status: 'draft', error: '只有草稿工单可以取消' },
  close: { status: 'released', error: '只有已下达的工单可以按未生产关闭' },
} as const;

export function assertDraftCanBeEdited(status: WorkOrderStatus): void {
  if (status !== 'draft') {
    throw new BusinessRuleError(
      'conflict',
      workOrderErrorCodes.invalidState,
      '只有草稿工单可以编辑',
    );
  }
}

export function assertWorkOrderAction(
  status: WorkOrderStatus,
  action: WorkOrderAction['type'],
): void {
  const rule = workOrderActions[action];
  if (status !== rule.status) {
    throw new BusinessRuleError('conflict', workOrderErrorCodes.invalidState, rule.error);
  }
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
      '计划数量须为 1 至 99,999,999 的整数',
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
