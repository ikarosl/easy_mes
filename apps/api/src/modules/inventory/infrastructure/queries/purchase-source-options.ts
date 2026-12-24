import { withTransaction } from '@mes/database';
import { listOpenPurchaseSourceLines } from '../../../procurement/public.js';
import { purchaseMaterialNames } from '../../../product/public.js';
import type { StockSearch } from '../../application/stock-queries.js';
import { readPurchaseInboundQuantities } from './inbound-quantities.js';
export function listPurchaseDraftSources(query: StockSearch) {
  return withTransaction(async (db) => {
    const page = await listOpenPurchaseSourceLines(query);
    const names = await purchaseMaterialNames(page.items.map((row) => row.materialId));
    const totals = await readPurchaseInboundQuantities(
      db,
      page.items.map((row) => row.purchaseOrderLineId),
    );
    return {
      ...page,
      items: page.items.map((line) => ({
        ...line,
        materialName: names.get(line.materialId) ?? null,
        cumulativeInboundQuantity: totals.get(line.purchaseOrderLineId) ?? '0',
      })),
    };
  });
}
