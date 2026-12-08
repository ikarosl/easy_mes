import { withTransaction } from '@mes/database';
import type { PoolConnection } from 'mysql2/promise';
import {
  listPurchaseInboundReceiptSources,
  readPurchaseInboundReceiptSources,
  type PurchaseInboundReceiptSource,
} from '../../../procurement/receipts/public.js';
import type {
  InventoryPage,
  PurchaseInboundSource,
  PurchaseInboundSourceQuery,
} from '../../application/stock-queries.js';
import { readPurchaseInboundQuantities } from './inbound-quantities.js';

export function listPurchaseInboundSources(
  query: PurchaseInboundSourceQuery,
): Promise<InventoryPage<PurchaseInboundSource>> {
  return withTransaction(async (db) => {
    const page = await listPurchaseInboundReceiptSources(query);
    return { ...page, items: await addInboundQuantities(db, page.items) };
  });
}

export async function readPurchaseInboundSources(
  db: PoolConnection,
  receiptLineIds: readonly string[],
): Promise<Map<string, PurchaseInboundSource>> {
  const sources = await readPurchaseInboundReceiptSources(receiptLineIds);
  const items = await addInboundQuantities(db, [...sources.values()]);
  return new Map(items.map((source) => [source.receiptLineId, source]));
}

async function addInboundQuantities(
  db: PoolConnection,
  sources: readonly PurchaseInboundReceiptSource[],
): Promise<PurchaseInboundSource[]> {
  const quantities = await readPurchaseInboundQuantities(
    db,
    sources.map((source) => source.receiptLineId),
    'receiptLineId',
  );
  return sources.map((source) => ({
    ...source,
    inboundQuantity: quantities.get(source.receiptLineId) ?? '0',
  }));
}
