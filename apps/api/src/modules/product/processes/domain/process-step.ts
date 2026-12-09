import type { ProcessStepType } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import type { ProductStatus } from '../../domain/product.js';

export const processStepPermissions = {
  view: 'product:processes:view',
  create: 'product:processes:create',
  update: 'product:processes:update',
  changeStatus: 'product:processes:change-status',
  uploadSop: 'product:processes:upload-sop',
} as const;

export const processStepErrorCodes = {
  notFound: 'PROCESS_STEP_NOT_FOUND',
  codeTaken: 'PROCESS_STEP_CODE_TAKEN',
  notAvailable: 'PROCESS_STEP_NOT_AVAILABLE',
} as const;

export const processStepMaxLength = {
  code: 100,
  name: 100,
  description: 255,
  remarkBytes: 65_535,
};

export interface ProcessStepFields {
  stepType: ProcessStepType;
  stepCode: string;
  stepName: string;
  description: string | null;
  status: ProductStatus;
  remark: string | null;
}

export interface ProcessStep extends ProcessStepFields {
  id: string;
  defaultSopFileId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type ProcessStepRouteDefinition = Pick<
  ProcessStep,
  'id' | 'stepCode' | 'stepName' | 'description' | 'defaultSopFileId'
>;

interface ProcessStepSopDetails {
  sopFileName: string | null;
  sopFileVersionNo: string | null;
}

export type ProcessStepWithSop = ProcessStep & ProcessStepSopDetails;
export type ProcessStepOption = ProcessStepRouteDefinition & ProcessStepSopDetails;

export function requireProcessStepStatusPermission(
  before: ProductStatus,
  after: ProductStatus,
  permissions: readonly string[],
): void {
  if (before !== after && !permissionMatches(permissions, processStepPermissions.changeStatus)) {
    throw new BusinessRuleError('forbidden', 'FORBIDDEN', '修改工序状态需要变更工序状态权限');
  }
}
