import type { PurchaseOrderHistoryRecord } from '../../domain/purchase-order-history.js';
import type {
  PurchaseAmountsCorrection,
  PurchaseDraftInput,
  PurchaseOrderDetails,
  PurchaseOrderStatus,
  PurchaseOrderSummary,
} from '../../domain/purchase-order.js';

import type {
  DemandPurchaseInput,
  PurchaseDemand,
  PurchaseDemandTask,
} from '../../domain/purchase-demand.js';
export interface PurchasePageQuery {
  page: number;
  pageSize: number;
  keyword?: string;
}

export interface PurchaseListQuery extends Pick<PurchasePageQuery, 'page' | 'pageSize'> {
  purchaseNo?: string;
  supplierName?: string;
  taskNo?: string;
  status?: PurchaseOrderStatus;
  supplierId?: string;
  taskId?: string;
  demandId?: string;
  source?: 'independent' | 'demand';
}

export interface PurchaseDemandTaskQuery extends Pick<PurchasePageQuery, 'page' | 'pageSize'> {
  taskNo?: string;
  productModel?: string;
}

export interface PurchaseDemandQuery extends PurchasePageQuery {
  taskId: string;
  materialIds?: string;
}

export interface PurchaseHistoryQuery extends Pick<PurchasePageQuery, 'page' | 'pageSize'> {
  materialId?: string;
}

export interface PurchaseOrderHistoryItem extends PurchaseOrderHistoryRecord {
  actorName: string | null;
}

export interface PurchasePage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PurchaseSupplierOption {
  id: string;
  supplierName: string;
}

export interface PurchaseMaterialOption {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
}

export interface PurchaseVersion {
  version: number;
}

export interface PurchaseReason extends PurchaseVersion {
  reason: string;
}

export interface PurchaseCommandContext {
  actorId: string;
  requestId?: string;
  keys?: string[];
}

export type PurchaseOrderCommand =
  | { type: 'create'; body: PurchaseDraftInput }
  | { type: 'update'; id: string; body: PurchaseDraftInput & PurchaseVersion }
  | { type: 'place'; id: string; body: PurchaseVersion }
  | { type: 'cancel' | 'close'; id: string; body: PurchaseReason }
  | { type: 'close-line' | 'reopen-line'; id: string; body: PurchaseReason }
  | {
      type: 'correct-amounts';
      id: string;
      body: PurchaseReason & { lines: PurchaseAmountsCorrection[] };
    }
  | {
      type: 'update-pricing';
      id: string;
      body: PurchaseVersion & { giftQuantity: string; remark?: string | null };
    };

export abstract class PurchaseOrderRepository {
  abstract list(query: PurchaseListQuery): Promise<PurchasePage<PurchaseOrderSummary>>;
  abstract listDemandTasks(
    query: PurchaseDemandTaskQuery,
  ): Promise<PurchasePage<PurchaseDemandTask>>;
  abstract listDemands(query: PurchaseDemandQuery): Promise<PurchasePage<PurchaseDemand>>;
  abstract createDemandDrafts(
    input: DemandPurchaseInput,
    context: PurchaseCommandContext,
  ): Promise<{ ids: string[] }>;
  abstract get(
    id: string,
    includeReceiptHistory?: boolean,
    includeDemandSources?: boolean,
  ): Promise<PurchaseOrderDetails>;
  abstract listHistory(
    id: string,
    query: PurchaseHistoryQuery,
  ): Promise<PurchasePage<PurchaseOrderHistoryRecord>>;
  abstract listSuppliers(query: PurchasePageQuery): Promise<PurchasePage<PurchaseSupplierOption>>;
  abstract listMaterials(query: PurchasePageQuery): Promise<PurchasePage<PurchaseMaterialOption>>;
  abstract execute(
    command: PurchaseOrderCommand,
    context: PurchaseCommandContext,
  ): Promise<{ id: string }>;
}
