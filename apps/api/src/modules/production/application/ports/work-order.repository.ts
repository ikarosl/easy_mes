import type {
  TaskStatus,
  WorkOrderAction,
  WorkOrderProductSnapshot,
  WorkOrderStatus,
} from '@mes/contracts/production';
import type {
  WorkOrderDraft,
  WorkOrderDraftInput,
  WorkOrderRecord,
  WorkOrderTaskSummary,
  WorkOrderTaskTotals,
  WritableWorkOrderCloseType,
} from '../../domain/work-order.js';

export interface WorkOrderPagination {
  page: number;
  pageSize: number;
}

export interface WorkOrderListFilter extends WorkOrderPagination {
  keyword?: string;
  productId?: string;
  status?: WorkOrderStatus;
  hasRunningTasks?: boolean;
}

export interface WorkOrderPage<Item> extends WorkOrderPagination {
  total: number;
  items: Item[];
}

export interface WorkOrderFinalOutput {
  availableQuantity: number;
  inboundQuantity: number;
  pendingInboundQuantity: number;
  plannedShortfallQuantity: number | null;
  finalizedBatchCount: number;
  confirmedOutputCount: number;
}

export interface WorkOrderWithTaskTotals extends WorkOrderRecord, WorkOrderTaskTotals {}

export interface WorkOrderWithTasks {
  order: WorkOrderRecord;
  tasks: WorkOrderTaskSummary[];
}

export interface WorkOrderItem extends Omit<WorkOrderWithTaskTotals, 'status'> {
  status: WorkOrderStatus;
  ownerName: string | null;
  ownerEnabled: boolean | null;
  cancelledByName: string | null;
  closedByName: string | null;
  finalOutput: WorkOrderFinalOutput;
}

export interface WorkOrderDetail extends WorkOrderItem {
  batches: WorkOrderTaskSummary[];
}

export type SavedWorkOrder = Pick<WorkOrderRecord, 'id' | 'workOrderNo' | 'version'>;

export interface WorkOrderCreateContext {
  actorId: string;
  requestId: string;
  key: string;
}

export type WorkOrderChange =
  | Exclude<WorkOrderAction, { type: 'release' | 'close' }>
  | { type: 'release'; product: WorkOrderProductSnapshot }
  | (Extract<WorkOrderAction, { type: 'close' }> & { closeType: WritableWorkOrderCloseType })
  | { type: 'update'; draft: WorkOrderDraft };

export type PrepareWorkOrderChange = (
  before: WorkOrderRecord,
  readTaskStatuses: () => Promise<TaskStatus[]>,
) => Promise<WorkOrderChange>;

export abstract class WorkOrderRepository {
  abstract suggestNumber(): Promise<string>;
  abstract list(filter: WorkOrderListFilter): Promise<WorkOrderPage<WorkOrderWithTaskTotals>>;

  abstract find(id: string): Promise<WorkOrderRecord>;

  abstract findWithTasks(id: string): Promise<WorkOrderWithTasks>;

  abstract createOnce(
    context: WorkOrderCreateContext,
    order: WorkOrderDraftInput & { workOrderNo: string },
    work: () => Promise<SavedWorkOrder>,
  ): Promise<SavedWorkOrder>;

  abstract create(
    order: WorkOrderDraft,
    actorId: string,
    workOrderNo: string,
  ): Promise<SavedWorkOrder>;

  abstract change(
    id: string,
    version: number,
    actorId: string,
    prepare: PrepareWorkOrderChange,
  ): Promise<SavedWorkOrder>;
}
