import type {
  WorkOrderAction,
  WorkOrderDraft,
  WorkOrderDraftInput,
  WorkOrderProductSnapshot,
  WorkOrderRecord,
  WorkOrderStatus,
} from '../../domain/work-order.js';

export interface WorkOrderPagination {
  page: number;
  pageSize: number;
}

export interface WorkOrderListFilter extends WorkOrderPagination {
  keyword?: string;
  productId?: string;
  status?: WorkOrderStatus;
}

export interface WorkOrderPage<Item> extends WorkOrderPagination {
  total: number;
  items: Item[];
}

export interface WorkOrderFinalOutput {
  availableQuantity: number;
  inboundQuantity: number;
  pendingInboundQuantity: number;
  plannedShortfallQuantity: number;
  finalizedBatchCount: number;
  confirmedOutputCount: number;
}

export interface WorkOrderItem extends WorkOrderRecord {
  ownerName: string | null;
  ownerEnabled: boolean | null;
  cancelledByName: string | null;
  closedByName: string | null;
  assignedQuantity: number;
  finalOutput: WorkOrderFinalOutput;
}

export interface WorkOrderDetail extends WorkOrderItem {
  batches: never[];
}

export interface WorkOrderCreateContext {
  actorId: string;
  requestId: string;
  key: string;
}

export type WorkOrderChange =
  | Exclude<WorkOrderAction, { type: 'release' }>
  | { type: 'release'; product: WorkOrderProductSnapshot }
  | { type: 'update'; draft: WorkOrderDraft };

export abstract class WorkOrderRepository {
  abstract list(filter: WorkOrderListFilter): Promise<WorkOrderPage<WorkOrderRecord>>;

  abstract find(id: string): Promise<WorkOrderRecord>;

  abstract createOnce(
    context: WorkOrderCreateContext,
    order: WorkOrderDraftInput,
    work: () => Promise<WorkOrderDetail>,
  ): Promise<WorkOrderDetail>;

  abstract create(order: WorkOrderDraft, actorId: string): Promise<WorkOrderRecord>;

  abstract change(
    id: string,
    version: number,
    actorId: string,
    prepare: (before: WorkOrderRecord) => Promise<WorkOrderChange>,
    render: (after: WorkOrderRecord) => Promise<WorkOrderDetail>,
  ): Promise<WorkOrderDetail>;
}
