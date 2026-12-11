import type { InventorySourceType, InventoryTargetMode } from '@mes/contracts/inventory';
import type { OutstandingMaterialDemand } from '../../production/public.js';
import type {
  InventoryBalance,
  InventoryBatch,
  InventoryDirection,
  InventoryItemOption,
  InventoryKind,
  InventoryLineCorrection,
  InventoryMaterialDemandSearch,
  InventoryOrder,
  InventoryOrderDetail,
  InventoryPage,
  InventoryTransaction,
  PurchaseInboundRecordPage,
  PurchaseInboundSource,
  PurchaseInboundSourceQuery,
  PurchaseSourceOption,
  UnlinkedInboundLine,
  StockSearch,
} from './stock-queries.js';

export interface StockDraftLineInput {
  id?: string | null;
  materialVariantId?: string | null;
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

export interface StockLineCorrectionInput extends StockVersionInput {
  expectedEffectiveQuantity: number;
  quantity: number;
  reason: string;
}

export type StockUpdateInput = StockDraftInput & StockVersionInput;

export interface PurchaseInboundLineInput {
  id?: string;
  procurementReceiptLineId: string;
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

export interface PurchaseSourceUpdate extends StockVersionInput {
  purchaseOrderLineId: string;
  receiptLineId: string | null;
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
  abstract listUnlinkedInboundLines(
    purchaseLineId: string,
    query: StockSearch,
  ): Promise<InventoryPage<UnlinkedInboundLine>>;
  abstract listPurchaseSourceOptions(
    orderId: string,
    lineId: string,
    query: StockSearch,
  ): Promise<InventoryPage<PurchaseSourceOption>>;
  abstract updatePurchaseSource(
    orderId: string,
    lineId: string,
    input: PurchaseSourceUpdate,
    context: StockWriteContext,
  ): Promise<StockWriteResult>;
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
    materialVariantId: string,
    query: InventoryMaterialDemandSearch,
  ): Promise<InventoryPage<OutstandingMaterialDemand>>;
  abstract listBatches(
    query: StockSearch & { kind: InventoryKind },
  ): Promise<InventoryPage<InventoryBatch>>;
  abstract listItemOptions(
    query: StockSearch & { kind: InventoryKind },
  ): Promise<InventoryPage<InventoryItemOption>>;
  abstract listOrders(
    direction: InventoryDirection,
    query: StockSearch & { kind: InventoryKind },
    sourceTypes: readonly InventorySourceType[],
  ): Promise<InventoryPage<InventoryOrder>>;
  abstract readOrder(
    direction: InventoryDirection,
    id: string,
    sourceTypes: readonly InventorySourceType[],
  ): Promise<InventoryOrderDetail>;
  abstract listPurchaseInboundRecords(
    purchaseOrderLineId: string,
    query: Pick<StockSearch, 'page' | 'pageSize'>,
  ): Promise<PurchaseInboundRecordPage>;
  abstract listPurchaseInboundSources(
    query: PurchaseInboundSourceQuery,
  ): Promise<InventoryPage<PurchaseInboundSource>>;
  abstract listTransactions(
    query: StockSearch & { batchId: string },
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
