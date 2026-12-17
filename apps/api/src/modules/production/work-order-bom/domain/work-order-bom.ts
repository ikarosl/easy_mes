import type { WorkOrderRecord } from '../../domain/work-order.js';

export interface WorkOrderBomLine {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantityPerUnit: number;
  selectable: boolean;
  referenceQuantity: string;
  availableQuantity: string | null;
}

export interface WorkOrderBom extends Pick<
  WorkOrderRecord,
  'productId' | 'productCode' | 'productName' | 'unit'
> {
  workOrderId: string;
  plannedQuantity: number;
  lines: WorkOrderBomLine[];
}
