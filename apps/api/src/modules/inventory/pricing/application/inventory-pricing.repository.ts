import type { BatchPriceSource, InventoryBatchStatus } from '@mes/contracts/inventory';
import type { PurchasePricingQuote } from '../../../procurement/public.js';
import type { InventoryPage, StockSearch } from '../../application/stock-queries.js';

export const purchasePriceStatuses = [
  'calculated',
  'no_inbound',
  'quantity_mismatch',
  'unpriced',
] as const;
export type PurchasePriceStatus = (typeof purchasePriceStatuses)[number];

export interface PurchaseStockPrice extends PurchasePricingQuote {
  cumulativeInboundQuantity: string;
  billableQuantity: string | null;
  taxInclusiveUnitPrice: string | null;
  accruedPurchaseAmount: string | null;
  purchaseUnitPrice: string | null;
  purchasePriceStatus: PurchasePriceStatus;
}

export interface BatchPricingSettings {
  batchId: string;
  version: number;
  materialId: string;
  purchaseOrderLineId: string | null;
  manualUnitPrice: string | null;
  priceSource: BatchPriceSource | null;
}

export interface InventoryBatchPricing extends BatchPricingSettings {
  purchasePrice: PurchaseStockPrice | null;
  selectedUnitPrice: string | null;
  reconciliation: PurchaseLineReconciliationTotals | null;
}

export interface ReconciliationBatch {
  batchId: string;
  batchCode: string;
  version: number;
  batchStatus: InventoryBatchStatus;
  unit: string;
  purchaseOrderLineId: string | null;
  batchInboundQuantity: string;
  purchaseInboundQuantity: string;
  otherInboundQuantity: string;
  priceSource: BatchPriceSource | null;
  manualUnitPrice: string | null;
}

export interface PurchaseLineReconciliationTotals {
  linkedBatchInboundQuantity: string;
  quantityDifference: string;
}

export interface PurchaseLineInventoryReconciliation extends PurchaseLineReconciliationTotals {
  purchasePrice: PurchaseStockPrice;
  cumulativeInboundQuantity: string;
  batches: InventoryPage<ReconciliationBatch>;
}

export interface BatchPricingUpdate {
  version: number;
  manualUnitPrice?: string | null;
  priceSource?: BatchPriceSource | null;
}

export interface BatchPricingUpdateContext {
  actorId: string;
  key: string;
  requestId: string;
}

export interface BatchPricingUpdateResult {
  id: string;
  version: number;
}

export type BatchPricePageQuery = Pick<StockSearch, 'page' | 'pageSize' | 'keyword'>;

export abstract class InventoryPricingRepository {
  abstract getBatchPricing(
    batchId: string,
    includeReconciliation?: boolean,
  ): Promise<InventoryBatchPricing>;
  abstract getPurchaseLineReconciliation(
    id: string,
    query: BatchPricePageQuery,
  ): Promise<PurchaseLineInventoryReconciliation>;
  abstract updateBatchPricing(
    batchId: string,
    update: BatchPricingUpdate,
    context: BatchPricingUpdateContext,
  ): Promise<BatchPricingUpdateResult>;
}
