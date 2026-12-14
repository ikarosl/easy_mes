import { withTransaction } from '@mes/database';
import { listPurchasePricingQuotes } from '../../../procurement/public.js';
import type { StockSearch } from '../../application/stock-queries.js';
import { readPurchaseInboundQuantities } from './inbound-quantities.js';
export function listPurchaseDraftSources(query: StockSearch) {
  return withTransaction(async (db) => {
    const page = await listPurchasePricingQuotes(query);
    const totals = await readPurchaseInboundQuantities(
      db,
      page.items.map((row) => row.purchaseOrderLineId),
    );
    return {
      ...page,
      items: page.items.map(
        ({
          purchaseOrderLineId,
          purchaseOrderId,
          purchaseNo,
          supplierId,
          supplierName,
          materialVariantId,
          variantCode,
          unit,
        }) => ({
          purchaseOrderLineId,
          purchaseOrderId,
          purchaseNo,
          supplierId,
          supplierName,
          materialVariantId,
          variantCode,
          unit,
          cumulativeInboundQuantity: totals.get(purchaseOrderLineId) ?? '0',
        }),
      ),
    };
  });
}
