export interface WorkOrderBomChoice {
  materialId: string;
  materialVariantId: string;
}

export interface WorkOrderBomSnapshotLine extends WorkOrderBomChoice {
  quantityPerUnit: number;
}

export interface UpdateWorkOrderBom {
  version: number;
  productBomVersion?: number | null;
  lines: WorkOrderBomChoice[];
}

export interface WorkOrderBomUpdateResult {
  workOrderId: string;
  version: number;
}

export interface WorkOrderBomLine {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  quantityPerUnit: number;
  materialVariantId: string | null;
  variantCode: string | null;
  selectable: boolean;
  referenceQuantity: string;
  availableQuantity: string | null;
}

export interface WorkOrderBom extends WorkOrderBomUpdateResult {
  productBomVersion: number | null;
  saved: boolean;
  plannedQuantity: number;
  lines: WorkOrderBomLine[];
}
