import { withTransaction } from '@mes/database';
import type { PoolConnection } from 'mysql2/promise';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';
import {
  readPurchasePricingQuote,
  type PurchasePricingQuote,
} from '../../../../procurement/public.js';
import type { InventoryPage } from '../../../application/stock-queries.js';
import type {
  BatchPricePageQuery,
  InventoryBatchPricing,
  PurchaseLineInventoryReconciliation,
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

async function getPurchaseStockPrice(
  db: PoolConnection,
  quote: PurchasePricingQuote,
): Promise<PurchaseStockPrice> {
  const id = quote.purchaseOrderLineId;
  const quantities = await readPurchaseInboundQuantities(db, [id]);
  return pricePurchaseStock(quote, quantities.get(id) ?? '0');
}

export function getBatchPricing(batchId: string): Promise<InventoryBatchPricing> {
  return withTransaction(async (db) => {
    const { version, materialVariantId, purchaseOrderLineId, priceSource, manualUnitPrice } =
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
      materialVariantId,
      purchaseOrderLineId,
      priceSource,
      manualUnitPrice,
      purchasePrice,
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
    const { cumulativeInboundQuantity } = purchasePrice;
    const linkedBatchInboundQuantity = await readLinkedBatchInboundQuantity(db, id);
    const batches = await readReconciliationBatches(db, id, query);
    return {
      purchasePrice,
      linkedBatchInboundQuantity,
      cumulativeInboundQuantity,
      quantityDifference: (
        BigInt(linkedBatchInboundQuantity) - BigInt(cumulativeInboundQuantity)
      ).toString(),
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
