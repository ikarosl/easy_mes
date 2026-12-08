import type { MaterialRequestKind } from '@mes/contracts/production';
import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

export interface MaterialAllocationSearch extends StockSearch {
  taskId?: string;
  workOrderId?: string;
  demandId?: string;
}

export interface MaterialAllocationDemand {
  demandId: string;
  requestKind: MaterialRequestKind;
  taskId: string;
  taskNo: string;
  workOrderId: string | null;
  workOrderNo: string | null;
  materialVariantId: string;
  variantCode: string;
  materialName: string;
  unit: string;
  version: number;
  requestedQuantity: number;
  issuedQuantity: number;
  outstandingQuantity: number;
  reservedQuantity: number;
  availableToAllocateQuantity: number;
}

export interface MaterialAllocation {
  id: string;
  demandId: string;
  taskId: string;
  taskNo: string;
  workOrderNo: string | null;
  variantCode: string;
  unit: string;
  batchId: string;
  batchCode: string;
  allocatedQuantity: number;
  issuedQuantity: number;
  releasedQuantity: number;
  reservedQuantity: number;
  pendingQuantity: number;
  availableToReleaseQuantity: number;
  createdBy: string;
  createdAt: string;
  releasedBy: string | null;
  releasedAt: string | null;
  version: number;
}

export interface AllocateMaterial {
  taskId: string;
  demandId: string;
  version: number;
  lines: { batchId: string; quantity: number }[];
}

export interface ReleaseMaterialAllocation {
  taskId: string;
  demandId: string;
  version: number;
  quantity: number;
  reason?: string;
}

export interface MaterialAllocationContext {
  actorId: string;
  requestId: string;
  key: string;
}

export abstract class MaterialAllocationRepository {
  abstract listDemands(
    query: MaterialAllocationSearch,
  ): Promise<InventoryPage<MaterialAllocationDemand>>;
  abstract listAllocations(
    query: MaterialAllocationSearch,
  ): Promise<InventoryPage<MaterialAllocation>>;
  abstract allocate(
    input: AllocateMaterial,
    context: MaterialAllocationContext,
  ): Promise<{ ids: string[] }>;
  abstract release(
    allocationId: string,
    input: ReleaseMaterialAllocation,
    context: MaterialAllocationContext,
  ): Promise<{ id: string }>;
}
