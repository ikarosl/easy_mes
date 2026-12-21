import type { MaterialRequestKind, TaskStatus } from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { taskErrorCodes } from '../../tasks/domain/production-task.js';

export const materialDemandStatuses = ['open', 'fulfilled', 'closed'] as const;

export type MaterialDemandStatus = (typeof materialDemandStatuses)[number];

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

export interface TaskMaterialDemandGroup {
  requestId: string;
  taskId: string;
  requestKind: MaterialRequestKind;
  plannedQuantity: number | null;
  reason: string | null;
  createdBy: string;
  createdAt: string;
  lineCount: number;
  openLineCount: number;
  requestedQuantity: number;
  issuedQuantity: number;
  outstandingQuantity: number;
  closedQuantity: number;
}

export interface TaskMaterialBasisLine {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantityPerUnit: number;
  requiredQuantity: string;
  selectable: boolean;
}

export interface TaskMaterialPreview {
  taskId: string;
  version: number;
  status: TaskStatus;
  productId: string;
  workOrderId: string | null;
  plannedQuantity: number;
  initialConfirmed: boolean;
  productBomVersion: number;
  lines: TaskMaterialBasisLine[];
}

export interface TaskMaterialEntry {
  materialId: string;
  quantity: number;
}

export interface TaskMaterialPlan {
  materialId: string;
  plannedQuantity: number;
}

export interface ConfirmTaskMaterials {
  version: number;
  productBomVersion: number;
  lines: TaskMaterialPlan[];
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
  materialId: string;
  materialCode: string;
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
