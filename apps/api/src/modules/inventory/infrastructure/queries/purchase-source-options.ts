import { withTransaction } from '@mes/database';
import {
  listOpenPurchaseSourceLines,
  type PurchaseSourceQuery,
} from '../../../procurement/public.js';
import { readPurchaseInboundQuantities } from './inbound-quantities.js';
export function listPurchaseDraftSources(query: PurchaseSourceQuery) {
  return withTransaction(async (db) => {
    const page = await listOpenPurchaseSourceLines(query);
    const totals = await readPurchaseInboundQuantities(
      db,
      page.items.map((row) => row.purchaseOrderLineId),
    );
    return {
      ...page,
      items: page.items.map((line) => ({
        ...line,
        cumulativeInboundQuantity: totals.get(line.purchaseOrderLineId) ?? '0',
      })),
    };
  });
}
