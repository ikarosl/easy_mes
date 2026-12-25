import type {
  WorkOrderFinalOutput,
  WorkOrderPage,
  WorkOrderPagination,
} from '../../application/ports/work-order.repository.js';

export type OutputScope = 'task' | 'workOrder';
export const outputReceiptFilters = ['confirmed', 'pending', 'received'] as const;
export type OutputReceiptFilter = (typeof outputReceiptFilters)[number];
export interface OutputOwner {
  id: string;
  plannedQuantity: number;
}

export interface ProductionOutputRecord {
  id: string;
  taskId: string;
  taskNo: string;
  cardId: string | null;
  cardNo: string | null;
  remark: string | null;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
  version: number;
  status: 'confirmed' | 'revoked';
  confirmedBy: string;
  confirmedByName: string | null;
  confirmedAt: string;
  revokedBy: string | null;
  revokedByName: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  inboundOrderId: string | null;
  inboundOrderNo: string | null;
  batchId: string | null;
  batchCode: string | null;
  inboundAt: string | null;
}

export interface ProductionOutputPage extends WorkOrderPage<ProductionOutputRecord> {
  finalOutput: WorkOrderFinalOutput;
}

export abstract class OutputReadRepository {
  abstract summaries(
    scope: OutputScope,
    owners: readonly OutputOwner[],
  ): Promise<Map<string, WorkOrderFinalOutput>>;

  abstract list(
    scope: OutputScope,
    owner: OutputOwner,
    page: WorkOrderPagination,
    receipt?: OutputReceiptFilter,
  ): Promise<ProductionOutputPage>;
}
