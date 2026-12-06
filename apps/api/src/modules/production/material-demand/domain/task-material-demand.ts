import type { TaskStatus } from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { taskErrorCodes } from '../../tasks/domain/production-task.js';

export const materialRequestKinds = ['initial', 'manual_addition'] as const;
export const materialDemandStatuses = ['open', 'fulfilled', 'closed'] as const;
export const taskMaterialSources = ['work_order', 'product', 'none'] as const;

export type MaterialRequestKind = (typeof materialRequestKinds)[number];
export type MaterialDemandStatus = (typeof materialDemandStatuses)[number];
export type TaskMaterialSource = (typeof taskMaterialSources)[number];

export interface TaskMaterialDemandLine {
  id: string;
  requestId: string;
  taskId: string;
  productId: string;
  workOrderId: string | null;
  requestKind: MaterialRequestKind;
  plannedQuantity: number | null;
  reason: string | null;
  createdBy: string;
  createdAt: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  materialVariantId: string;
  variantCode: string;
  unit: string;
  quantityPerUnit: number | null;
  requestedQuantity: number;
  issuedQuantity: number;
  outstandingQuantity: number;
  closedQuantity: number;
  status: MaterialDemandStatus;
  retainedForWorkOrderId: string | null;
  version: number;
}

export interface TaskMaterialBasisLine {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantityPerUnit: number;
  requiredQuantity: string;
  defaultVariantId: string | null;
  defaultVariantCode: string | null;
  defaultVariantSelectable: boolean;
}

export interface TaskMaterialPreview {
  taskId: string;
  version: number;
  status: TaskStatus;
  productId: string;
  workOrderId: string | null;
  plannedQuantity: number;
  initialConfirmed: boolean;
  source: TaskMaterialSource;
  sourceVersion: number | null;
  lines: TaskMaterialBasisLine[];
}

export interface TaskMaterialEntry {
  materialVariantId: string;
  quantity: number;
}

export interface ConfirmTaskMaterials {
  version: number;
  source: Exclude<TaskMaterialSource, 'none'>;
  sourceVersion: number;
  lines: TaskMaterialEntry[];
}

export interface AddTaskMaterials {
  version: number;
  reason: string;
  lines: TaskMaterialEntry[];
}

export interface CloseTaskMaterial {
  version: number;
  reason: string;
}

export interface TaskMaterialRequestResult {
  requestId: string;
}

export interface TaskMaterialCloseResult {
  demandId: string;
  version: number;
}

export interface RetainedWorkOrderMaterial {
  id: string;
  taskId: string;
  taskNo: string;
  materialVariantId: string;
  variantCode: string;
  unit: string;
  retainedQuantity: number;
}

export function requireTaskOpenForMaterials(status: TaskStatus): void {
  if (status !== 'pending' && status !== 'doing') {
    throw new BusinessRuleError(
      'conflict',
      taskErrorCodes.invalidState,
      '任务须已下达或正在执行才能办理用料需求。',
    );
  }
}

export function taskMaterialVersionConflict(message: string): BusinessRuleError {
  return new BusinessRuleError('conflict', taskErrorCodes.concurrentModification, message);
}
