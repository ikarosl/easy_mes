import type {
  InventoryBatchUpdateStatus,
  InventorySourceType,
  InventoryTargetMode,
} from '@mes/contracts/inventory';
import type { OutstandingMaterialDemand } from '../../production/public.js';
import type {
  InventoryBalance,
  InventoryBatch,
  InventoryBatchHistory,
  InventoryDirection,
  InventoryItemOption,
  InventoryKind,
  InventoryLineCorrection,
  InventoryMaterialDemandSearch,
  InventoryOrder,
  InventoryOrderDetail,
  InventoryOrderSearch,
  InventoryPage,
  InventoryTransaction,
  OutputInboundCandidate,
  PurchaseInboundRecordPage,
  PurchaseInboundSource,
  PurchaseInboundSourceQuery,
  PurchaseSourceOption,
  StockSearch,
} from './stock-queries.js';

export interface BatchDetailsInput {
  storageLocation?: string | null;
  expiresOn?: string | null;
  batchParameter?: string | null;
  batchRemark?: string | null;
}

export interface InboundDetailsInput extends BatchDetailsInput {
  receivedAt?: string | null;
}

export interface StockDraftLineInput extends InboundDetailsInput {
  id?: string | null;
  materialId?: string | null;
  productId?: string | null;
  quantity: number;
  batchId?: string | null;
  targetMode?: InventoryTargetMode | null;
  newBatchKey?: string | null;
  remark?: string | null;
}

export interface StockDraftInput {
  reason: string;
  remark?: string | null;
  lines: StockDraftLineInput[];
}

export interface StockCreateInput extends StockDraftInput {
  kind: InventoryKind;
}

export interface StockVersionInput {
  version: number;
}

export interface BatchStatusUpdateInput extends StockVersionInput {
  status: InventoryBatchUpdateStatus;
  reason: string;
}

export interface ConfirmOutputInboundInput {
  outputs: (StockVersionInput & { outputId: string })[];
}

interface ShipmentOutboundLineInput {
  batchId: string;
  quantity: number;
  remark?: string | null;
}

export interface ShipmentOutboundDraftInput {
  taskId: string;
  shipmentId?: string;
  shipmentVersion?: number;
  lines: ShipmentOutboundLineInput[];
}

export interface ShipmentOutboundUpdateInput extends StockVersionInput {
  lines: (ShipmentOutboundLineInput & { id?: string })[];
}

export interface StockLineCorrectionInput extends StockVersionInput {
  expectedEffectiveQuantity: number;
  quantity: number;
  reason: string;
}

export type StockUpdateInput = StockDraftInput & StockVersionInput;

export interface PurchaseInboundLineInput extends InboundDetailsInput {
  id?: string;
  purchaseOrderLineId: string;
  procurementReceiptLineId?: string | null;
  batchId?: string | null;
  quantity: number;
  remark?: string | null;
}

export interface PurchaseInboundDraftInput {
  remark?: string | null;
  lines: PurchaseInboundLineInput[];
}

export type PurchaseInboundUpdateInput = PurchaseInboundDraftInput & StockVersionInput;

export interface StockCancelInput extends StockVersionInput {
  reason: string;
}

export interface StockWriteContext {
  actorId: string;
  requestId: string;
  key: string;
  permissions: readonly string[];
}

export interface StockWriteResult {
  id: string;
}

export abstract class InventoryRepository {
  abstract listOutputInboundCandidates(
    query: StockSearch,
  ): Promise<InventoryPage<OutputInboundCandidate>>;
  abstract confirmOutputInbound(
    input: ConfirmOutputInboundInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract createShipmentOutbound(
    input: ShipmentOutboundDraftInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract updateShipmentOutbound(
    id: string,
    input: ShipmentOutboundUpdateInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract updateBatchDetails(
    id: string,
    input: BatchDetailsInput & StockVersionInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract updateBatchStatus(
    id: string,
    input: BatchStatusUpdateInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract updateBatchSupplier(
    id: string,
    input: { version: number; supplierId: string | null },
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract listPurchaseDraftSources(
    query: StockSearch,
  ): Promise<InventoryPage<PurchaseSourceOption>>;
  abstract listLineCorrections(
    direction: InventoryDirection,
    id: string,
    lineId: string,
    query: StockSearch,
    sourceTypes: readonly InventorySourceType[],
  ): Promise<InventoryPage<InventoryLineCorrection>>;
  abstract correctLine(
    direction: InventoryDirection,
    id: string,
    lineId: string,
    input: StockLineCorrectionInput,
    context: StockWriteContext,
    sourceType: InventorySourceType,
  ): Promise<StockWriteResult>;
  abstract listBalances(query: StockSearch): Promise<InventoryPage<InventoryBalance>>;
  abstract listMaterialDemands(
    materialId: string,
    query: InventoryMaterialDemandSearch,
  ): Promise<InventoryPage<OutstandingMaterialDemand>>;
  abstract listBatches(
    query: StockSearch & { kind: InventoryKind },
  ): Promise<InventoryPage<InventoryBatch>>;
  abstract listBatchHistory(
    id: string,
    query: Pick<StockSearch, 'page' | 'pageSize'>,
    canViewMaterials: boolean,
  ): Promise<InventoryPage<InventoryBatchHistory>>;
  abstract listItemOptions(
    query: StockSearch & { kind: InventoryKind },
  ): Promise<InventoryPage<InventoryItemOption>>;
  abstract listOrders(
    direction: InventoryDirection,
    query: InventoryOrderSearch,
    sourceTypes: readonly InventorySourceType[],
  ): Promise<InventoryPage<InventoryOrder>>;
  abstract readOrder(
    direction: InventoryDirection,
    id: string,
    sourceTypes: readonly InventorySourceType[],
  ): Promise<InventoryOrderDetail>;
  abstract listPurchaseInboundRecords(
    purchaseOrderLineId: string,
    query: Pick<StockSearch, 'page' | 'pageSize'> & { includePurchaseLineCheck?: boolean },
  ): Promise<PurchaseInboundRecordPage>;
  abstract listPurchaseInboundSources(
    query: PurchaseInboundSourceQuery,
  ): Promise<InventoryPage<PurchaseInboundSource>>;
  abstract listTransactions(
    query: StockSearch & { batchId: string },
    canViewMaterials: boolean,
  ): Promise<InventoryPage<InventoryTransaction>>;
  abstract createDraft(
    direction: InventoryDirection,
    input: StockCreateInput,
    context: StockWriteContext,
    sourceType: InventorySourceType,
  ): Promise<StockWriteResult>;
  abstract createPurchaseInboundDraft(
    input: PurchaseInboundDraftInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract updateDraft(
    direction: InventoryDirection,
    id: string,
    input: StockUpdateInput,
    context: StockWriteContext,
    sourceType: InventorySourceType,
  ): Promise<StockWriteResult>;
  abstract updatePurchaseInboundDraft(
    id: string,
    input: PurchaseInboundUpdateInput,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
  abstract confirmOrder(
    direction: InventoryDirection,
    id: string,
    input: StockVersionInput,
    context: StockWriteContext,
    sourceType: InventorySourceType,
  ): Promise<StockWriteResult>;
  abstract cancelOrder(
    direction: InventoryDirection,
    id: string,
    input: StockCancelInput,
    context: StockWriteContext,
    sourceType: InventorySourceType,
  ): Promise<StockWriteResult>;
}
