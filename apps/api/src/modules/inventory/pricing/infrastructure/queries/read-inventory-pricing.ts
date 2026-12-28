import { withTransaction } from '@mes/database';
import type { PoolConnection } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import {
  readPurchasePricingQuote,
  readPurchasePricingQuotes,
  type PurchasePricingQuote,
} from '../../../../procurement/public.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import type {
  BatchPricePageQuery,
  InventoryBatchPricing,
  PurchaseLineInventoryReconciliation,
  PurchaseLineReconciliationTotals,
  PurchaseStockPrice,
  ReconciliationBatch,
} from '../../application/inventory-pricing.repository.js';
import { pricePurchaseStock } from '../../application/purchase-stock-price.js';
import {
  listPricingBatches,
  readBatchInboundQuantities,
  readLinkedBatchInboundQuantity,
  readResolvedPricingBatch,
} from './batch-pricing-queries.js';
import { readPurchaseInboundQuantities } from '../../../infrastructure/queries/inbound-quantities.js';
import { readPostedBatchPurchases } from '../../../infrastructure/queries/posted-batch-purchases.js';

/** 按采购行的全部已确认入库量取价，同一采购行的多个批次共用未舍入的单价。 */
export async function readBatchPurchaseUnitPrices(
  db: PoolConnection,
  batchIds: string[],
): Promise<Map<string, string | null>> {
  const owners = await readPostedBatchPurchases(db, batchIds, false);
  const byBatch = new Map<string, string>();
  for (const [batchId, lineIds] of owners) {
    const lineId = lineIds.values().next().value;
    if (lineIds.size === 1 && lineId) byBatch.set(batchId, lineId);
  }
  const lineIds = [...new Set(byBatch.values())];
  const quotes = await readPurchasePricingQuotes(lineIds);
  const quantities = await readPurchaseInboundQuantities(db, lineIds);
  const prices = new Map<string, string | null>();
  for (const [id, quote] of quotes) {
    prices.set(id, pricePurchaseStock(quote, quantities.get(id) ?? '0').purchaseUnitPrice);
  }
  const result = new Map<string, string | null>();
  for (const [batchId, id] of byBatch) result.set(batchId, prices.get(id) ?? null);
  return result;
}

async function getPurchaseStockPrice(
  db: PoolConnection,
  quote: PurchasePricingQuote,
): Promise<PurchaseStockPrice> {
  const id = quote.purchaseOrderLineId;
  const quantities = await readPurchaseInboundQuantities(db, [id]);
  return pricePurchaseStock(quote, quantities.get(id) ?? '0');
}

async function readReconciliationTotals(
  db: PoolConnection,
  { purchaseOrderLineId, cumulativeInboundQuantity }: PurchaseStockPrice,
): Promise<PurchaseLineReconciliationTotals> {
  const linkedBatchInboundQuantity = await readLinkedBatchInboundQuantity(db, purchaseOrderLineId);
  return {
    linkedBatchInboundQuantity,
    quantityDifference: (
      BigInt(linkedBatchInboundQuantity) - BigInt(cumulativeInboundQuantity)
    ).toString(),
  };
}

export function getBatchPricing(
  batchId: string,
  includeReconciliation = false,
): Promise<InventoryBatchPricing> {
  return withTransaction(async (db) => {
    const { version, materialId, purchaseOrderLineId, priceSource, manualUnitPrice } =
      await readResolvedPricingBatch(db, batchId);
    const quote = purchaseOrderLineId ? await readPurchasePricingQuote(purchaseOrderLineId) : null;
    const purchasePrice = quote ? await getPurchaseStockPrice(db, quote) : null;
    const unitPrices = {
      manual: manualUnitPrice,
      purchase: purchasePrice?.purchaseUnitPrice ?? null,
    };
    return {
      batchId,
      version,
      materialId,
      purchaseOrderLineId,
      priceSource,
      manualUnitPrice,
      purchasePrice,
      reconciliation:
        includeReconciliation && purchasePrice
          ? await readReconciliationTotals(db, purchasePrice)
          : null,
      selectedUnitPrice: priceSource === null ? null : unitPrices[priceSource],
    };
  });
}

async function requirePurchaseQuote(id: string): Promise<PurchasePricingQuote> {
  const quote = await readPurchasePricingQuote(id);
  if (!quote)
    throw new BusinessRuleError(
      'not-found',
      'PURCHASE_ORDER_LINE_NOT_FOUND',
      '采购行不存在或不可取价',
    );
  return quote;
}

export function getPurchaseLineReconciliation(
  id: string,
  query: BatchPricePageQuery,
): Promise<PurchaseLineInventoryReconciliation> {
  return withTransaction(async (db) => {
    const purchasePrice = await getPurchaseStockPrice(db, await requirePurchaseQuote(id));
    const totals = await readReconciliationTotals(db, purchasePrice);
    const batches = await readReconciliationBatches(db, id, query);
    return {
      purchasePrice,
      cumulativeInboundQuantity: purchasePrice.cumulativeInboundQuantity,
      ...totals,
      batches,
    };
  });
}

async function readReconciliationBatches(
  db: PoolConnection,
  purchaseOrderLineId: string,
  query: BatchPricePageQuery,
): Promise<InventoryPage<ReconciliationBatch>> {
  const page = await listPricingBatches(db, purchaseOrderLineId, query);
  const batchIds = page.items.map((row) => row.batchId);
  const origins = await readBatchInboundQuantities(db, batchIds);
  const items = page.items.map((row) => {
    const { batchId, batchCode, version, batchStatus, unit, priceSource, manualUnitPrice } = row;
    const original = origins.get(batchId);
    return {
      batchId,
      batchCode,
      version,
      batchStatus,
      unit,
      purchaseOrderLineId,
      priceSource,
      manualUnitPrice,
      batchInboundQuantity: original?.batchInboundQuantity ?? '0',
      purchaseInboundQuantity: original?.purchaseInboundQuantity ?? '0',
      otherInboundQuantity: original?.otherInboundQuantity ?? '0',
    };
  });
  return { ...page, items };
}
