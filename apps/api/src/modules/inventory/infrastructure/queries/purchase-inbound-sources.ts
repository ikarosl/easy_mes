import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import {
  listPurchaseInboundReceiptSources,
  readPurchaseInboundLineCheck,
  readPurchaseInboundReceiptSources,
  type PurchaseInboundReceiptSource,
} from '../../../procurement/receipts/public.js';
import type {
  InventoryPage,
  PurchaseInboundRecord,
  PurchaseInboundRecordPage,
  PurchaseInboundSource,
  PurchaseInboundSourceQuery,
  StockSearch,
} from '../../application/stock-queries.js';
import {
  confirmedInboundFrom,
  purchaseInboundCondition,
  readPurchaseInboundQuantities,
} from './inbound-quantities.js';

export function listPurchaseInboundRecords(
  purchaseOrderLineId: string,
  {
    page = 1,
    pageSize = 10,
    includePurchaseLineCheck,
  }: Pick<StockSearch, 'page' | 'pageSize'> & { includePurchaseLineCheck?: boolean },
): Promise<PurchaseInboundRecordPage> {
  return withTransaction(async (db) => {
    const scope = `${confirmedInboundFrom} AND ${purchaseInboundCondition}
      AND d.purchase_order_line_id = CAST(? AS UNSIGNED)`;
    const [[summary]] = await db.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS total, COUNT(DISTINCT d.batch_id) AS batchCount,
        CAST(COALESCE(SUM(d.effective_quantity), 0) AS CHAR) AS cumulativeInboundQuantity
       ${scope}`,
      [purchaseOrderLineId],
    );
    const result: PurchaseInboundRecordPage = {
      page,
      pageSize,
      total: Number(summary.total),
      batchCount: Number(summary.batchCount),
      cumulativeInboundQuantity: summary.cumulativeInboundQuantity,
      purchaseLineCheck: includePurchaseLineCheck
        ? await readPurchaseInboundLineCheck(db, purchaseOrderLineId)
        : null,
      items: [],
    };
    if (page > Math.ceil(result.total / pageSize)) return result;
    type RecordRow = RowDataPacket & Omit<PurchaseInboundRecord, 'receiptId' | 'receiptNo'>;
    const [rows] = await db.query<RecordRow[]>(
      `SELECT CAST(d.id AS CHAR) AS id, CAST(io.id AS CHAR) AS orderId, io.inbound_no AS orderNo,
        CAST(d.procurement_receipt_line_id AS CHAR) AS receiptLineId,
        io.source_type AS sourceType, d.effective_quantity AS effectiveQuantity, CAST(d.batch_id AS CHAR) AS batchId,
        (SELECT batch_code FROM item_batch WHERE id = d.batch_id) AS batchCode,
        io.confirmed_at AS confirmedAt
       ${scope} ORDER BY io.confirmed_at DESC, d.id DESC LIMIT ? OFFSET ?`,
      [purchaseOrderLineId, pageSize, (page - 1) * pageSize],
    );
    const sources = await readPurchaseInboundReceiptSources(
      rows.flatMap((row) => (row.receiptLineId ? [row.receiptLineId] : [])),
    );
    result.items = rows.map((row) => {
      const source = row.receiptLineId ? sources.get(row.receiptLineId) : undefined;
      return {
        ...row,
        confirmedAt: beijingWallDateTimeToISOString(row.confirmedAt),
        receiptId: source?.receiptId ?? null,
        receiptNo: source?.receiptNo ?? null,
      };
    });
    return result;
  });
}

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
