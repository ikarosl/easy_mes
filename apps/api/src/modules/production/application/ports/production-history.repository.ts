import type { WorkOrderPage, WorkOrderPagination } from './work-order.repository.js';

export type ProductionHistoryTarget =
  | 'work-order'
  | 'task'
  | 'tracking-item-mark'
  | { kind: 'tracking-scrap'; cardId: string };

export interface ProductionHistoryRecord {
  id: string;
  action: string;
  actorId: string;
  createdAt: string;
  beforeData: string | null;
  afterData: string;
}

export interface ProductionHistoryItem extends ProductionHistoryRecord {
  actorName: string | null;
}

export abstract class ProductionHistoryRepository {
  abstract list(
    target: ProductionHistoryTarget,
    id: string,
    pagination: WorkOrderPagination,
  ): Promise<WorkOrderPage<ProductionHistoryRecord> | null>;
}
