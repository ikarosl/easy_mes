import type { MaterialAllocationDisplayStatus } from '@mes/contracts/inventory';
import type { MaterialRequestKind } from '@mes/contracts/production';
import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

export interface MaterialAllocationScope extends Pick<
  StockSearch,
  'page' | 'pageSize' | 'keyword' | 'materialVariantId' | 'batchId' | 'batchCode'
> {
  taskId?: string;
  workOrderId?: string;
  demandId?: string;
  variantCode?: string;
}

export interface MaterialAllocationTaskSearch extends MaterialAllocationScope {
  onlyPending?: boolean;
}

export interface MaterialAllocationDemandSearch extends MaterialAllocationScope {
  taskId: string;
}

export interface MaterialAllocationSearch extends MaterialAllocationDemandSearch {
  allocationId?: string;
}

export interface MaterialAllocationTask {
  taskId: string;
  taskNo: string;
  workOrderId: string | null;
  workOrderNo: string | null;
  productCode: string;
  productName: string;
  pendingDemandCount: number;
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

export interface MaterialAllocationIssueOrder {
  id: string;
  orderNo: string;
  status: 'pending_picking' | 'completed';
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
  status: MaterialAllocationDisplayStatus;
  issueOrder: MaterialAllocationIssueOrder | null;
  createdAt: string;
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
  reason?: string;
}

export interface MaterialAllocationContext {
  actorId: string;
  requestId: string;
  key: string;
}

export abstract class MaterialAllocationRepository {
  abstract listTasks(
    query: MaterialAllocationTaskSearch,
  ): Promise<InventoryPage<MaterialAllocationTask>>;
  abstract listDemands(
    query: MaterialAllocationDemandSearch,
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
