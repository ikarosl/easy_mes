import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import type { ProductStatus } from '../../domain/product.js';

export const processRouteStatusTargets = ['enabled', 'disabled', 'archived'] as const;
export const processRouteStatuses = ['draft', ...processRouteStatusTargets] as const;
export const processRouteStepLimit = 200;
export const processRouteMaxLength = { code: 64, name: 128, remark: 255, keyword: 255 };

export const processRouteErrorCodes = {
  notFound: 'PROCESS_ROUTE_NOT_FOUND',
  codeTaken: 'PROCESS_ROUTE_CODE_TAKEN',
  immutable: 'IMMUTABLE_ROUTE',
  invalidStatus: 'INVALID_ROUTE',
  stepsRequired: 'ROUTE_STEPS_REQUIRED',
  invalidSop: 'ROUTE_SOP_INVALID',
} as const;

export type ProcessRouteStatusTarget = (typeof processRouteStatusTargets)[number];
export type ProcessRouteStatus = (typeof processRouteStatuses)[number];

export interface ProcessRouteFields {
  routeCode: string;
  routeName: string;
  remark: string | null;
}

export interface ProcessRoute extends ProcessRouteFields {
  id: string;
  status: ProcessRouteStatus;
  version: number;
  updatedAt: string;
}

export interface ProcessRouteListItem extends ProcessRoute {
  processSummary: string | null;
  stepCount: number;
}

export type ProcessRouteOption = Pick<ProcessRoute, 'id' | 'routeCode' | 'routeName'> & {
  status: 'enabled';
};

export interface ProcessRouteStepInput {
  processStepId: string;
  stepOrder: number;
  sopFileId?: string | null;
  status?: ProductStatus;
  remark?: string | null;
}

export interface ProcessRouteStep {
  id: string;
  processStepId: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  description: string | null;
  sopFileId: string | null;
  sopFileName: string | null;
  sopFileVersionNo: string | null;
  status: ProductStatus;
  remark: string | null;
}

export interface ProcessRouteSteps {
  version: number;
  items: ProcessRouteStep[];
}

const allowedTransitions: Record<ProcessRouteStatus, readonly ProcessRouteStatusTarget[]> = {
  draft: ['enabled', 'archived'],
  enabled: ['disabled', 'archived'],
  disabled: ['enabled', 'archived'],
  archived: [],
};

const statusLabels: Record<ProcessRouteStatus, string> = {
  draft: '草稿',
  enabled: '启用',
  disabled: '停用',
  archived: '归档',
};

export function requireDraftRoute(status: ProcessRouteStatus): void {
  if (status !== 'draft') {
    throw new BusinessRuleError(
      'conflict',
      processRouteErrorCodes.immutable,
      '只有草稿工艺路线可以编辑、配置工序或删除。需要调整时，请使用新的路线编码建档',
    );
  }
}

export function requireRouteStatusTransition(
  current: ProcessRouteStatus,
  target: ProcessRouteStatusTarget,
): void {
  if (current !== target && !allowedTransitions[current].includes(target)) {
    throw new BusinessRuleError(
      'conflict',
      processRouteErrorCodes.invalidStatus,
      `${statusLabels[current]}的工艺路线不能${statusLabels[target]}`,
    );
  }
}

export function orderRouteSteps(items: ProcessRouteStepInput[]): ProcessRouteStepInput[] {
  const ordered = [...items].sort((left, right) => left.stepOrder - right.stepOrder);
  if (
    ordered.length === 0 ||
    ordered.length > processRouteStepLimit ||
    ordered.some((item, index) => item.stepOrder !== index + 1)
  ) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `路线须配置 1 至 ${processRouteStepLimit} 个工序，工序顺序从 1 开始连续排列`,
    );
  }
  return ordered;
}
