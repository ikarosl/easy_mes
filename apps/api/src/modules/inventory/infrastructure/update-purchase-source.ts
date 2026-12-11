import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  lockEligiblePurchasePricingReference,
  readPurchaseSourceLines,
  type PurchaseSourceLine,
} from '../../procurement/public.js';
import {
  lockValidReceiptLine,
  readPurchaseInboundReceiptSources,
} from '../../procurement/receipts/public.js';
import type {
  PurchaseSourceUpdate,
  StockWriteContext,
} from '../application/inventory.repository.js';
import { readPricingBatch } from '../pricing/infrastructure/queries/batch-pricing-queries.js';
import { executeStockWrite } from './stock-write.js';
import { invalidStockDraft, lockCompletedStockLine } from './stock-write-shared.js';

function describe(
  line: PurchaseSourceLine | undefined,
  receiptLineId: string | null,
  receiptNo?: string,
) {
  if (!line) return '未关联采购行';
  const purchase = line.purchaseNo + ' · 采购行 ID ' + line.purchaseOrderLineId;
  return receiptLineId
    ? purchase + ' · ' + (receiptNo ?? '到货单') + ' · 到货行 ID ' + receiptLineId
    : purchase;
}

async function checkBatchSources(
  db: PoolConnection,
  batchId: string,
  lineId: string,
  purchaseLineId: string,
) {
  const [conflicts] = await db.execute<RowDataPacket[]>(
    `SELECT CAST(d.id AS CHAR) AS id, o.inbound_no AS orderNo
     FROM inbound_detail d JOIN inbound_order o ON o.id=d.inbound_id
     WHERE d.batch_id=CAST(? AS UNSIGNED) AND d.id<>CAST(? AS UNSIGNED)
       AND d.is_removed=0 AND o.status='completed' AND d.purchase_order_line_id<>CAST(? AS UNSIGNED)
     ORDER BY d.id LIMIT 10 FOR SHARE`,
    [batchId, lineId, purchaseLineId],
  );
  if (conflicts.length)
    invalidStockDraft(
      '同一批次已关联其他采购行，请核对入库行：' +
        conflicts.map((row) => row.orderNo + '（ID ' + row.id + '）').join('、'),
    );
}

export function updatePurchaseSource(
  orderId: string,
  lineId: string,
  input: PurchaseSourceUpdate,
  context: StockWriteContext,
) {
  const { purchaseOrderLineId, receiptLineId, version } = input;
  const reason = input.reason.trim();
  if (!reason || reason.length > 2000) invalidStockDraft('请填写 1 至 2000 字的办理原因');
  return executeStockWrite(
    'inventory.inbound.purchase_source.v1',
    { lineId, ...input, reason },
    context,
    orderId,
    async (db) => {
      const [[found]] = await db.execute<RowDataPacket[]>(
        `SELECT o.source_type AS sourceType,CAST(d.batch_id AS CHAR) AS batchId
       FROM inbound_order o JOIN inbound_detail d ON d.inbound_id=o.id
       WHERE o.id=CAST(? AS UNSIGNED) AND d.id=CAST(? AS UNSIGNED)
       AND o.item_kind='material' AND o.source_type IN ('purchase','other') AND o.status='completed' AND d.is_removed=0`,
        [orderId, lineId],
      );
      if (!found?.batchId)
        throw new BusinessRuleError(
          'not-found',
          'INVENTORY_LINE_NOT_FOUND',
          '请选择已确认的采购或其他物料入库行',
        );
      const batch = await readPricingBatch(db, found.batchId, true);
      const { line } = await lockCompletedStockLine(
        db,
        'inbound',
        orderId,
        lineId,
        version,
        found.sourceType,
      );
      if (
        line.batchId !== batch.batchId ||
        line.materialVariantId !== batch.materialVariantId ||
        line.unit !== batch.unit
      )
        invalidStockDraft('入库行的物料版本和单位须与批次一致');
      if (
        line.purchaseOrderLineId === purchaseOrderLineId &&
        line.procurementReceiptLineId === receiptLineId
      )
        invalidStockDraft('采购来源与更正前相同');
      const target = await lockEligiblePurchasePricingReference(purchaseOrderLineId);
      if (
        !target ||
        target.materialVariantId !== line.materialVariantId ||
        target.unit !== line.unit
      )
        invalidStockDraft('请选择物料版本和单位一致、进行中或已结束的采购行');
      const sources = await readPurchaseSourceLines(
        line.purchaseOrderLineId
          ? [line.purchaseOrderLineId, purchaseOrderLineId]
          : [purchaseOrderLineId],
      );
      const previous = sources.get(line.purchaseOrderLineId ?? '');
      const next = sources.get(purchaseOrderLineId);
      if (!next || (previous && previous.supplierId !== next.supplierId))
        invalidStockDraft('新采购行的供应商须与原采购行一致');
      await checkBatchSources(db, batch.batchId, lineId, purchaseOrderLineId);
      const oldReceipt = line.procurementReceiptLineId
        ? (await readPurchaseInboundReceiptSources([line.procurementReceiptLineId])).get(
            line.procurementReceiptLineId,
          )
        : undefined;
      let receiptNo = oldReceipt?.receiptNo;
      if (receiptLineId) {
        const receipt =
          receiptLineId === line.procurementReceiptLineId
            ? oldReceipt
            : await lockValidReceiptLine(db, receiptLineId);
        if (!receipt || receipt.purchaseOrderLineId !== purchaseOrderLineId)
          invalidStockDraft('所选到货行属于另一采购行，请重选或清除到货行');
        receiptNo = receipt.receiptNo;
        if (receiptLineId !== line.procurementReceiptLineId) {
          const [[duplicate]] = await db.execute<RowDataPacket[]>(
            `SELECT id FROM inbound_detail WHERE inbound_id=CAST(? AS UNSIGNED) AND is_removed=0
           AND id<>CAST(? AS UNSIGNED) AND procurement_receipt_line_id=CAST(? AS UNSIGNED) LIMIT 1 FOR SHARE`,
            [orderId, lineId, receiptLineId],
          );
          if (duplicate) invalidStockDraft('本单另一行已选这个到货行');
        }
      }
      await db.execute(
        `UPDATE inbound_detail SET purchase_order_line_id=CAST(? AS UNSIGNED),
      procurement_receipt_line_id=CAST(? AS UNSIGNED) WHERE id=CAST(? AS UNSIGNED)`,
        [purchaseOrderLineId, receiptLineId, lineId],
      );
      const priceSource = batch.priceSource ?? 'purchase';
      if (batch.purchaseOrderLineId !== purchaseOrderLineId || batch.priceSource !== priceSource) {
        await db.execute(
          `UPDATE item_batch SET price_purchase_order_line_id=CAST(? AS UNSIGNED),
        price_source=?,version=version+1 WHERE id=CAST(? AS UNSIGNED)`,
          [purchaseOrderLineId, priceSource, batch.batchId],
        );
      }
      await db.execute('UPDATE inbound_order SET version=version+1 WHERE id=CAST(? AS UNSIGNED)', [
        orderId,
      ]);
      await writeTransactionalAudit(db, {
        actorId: context.actorId,
        action: 'inventory.inbound.purchase_source',
        targetId: lineId,
        before: {
          orderId,
          purchaseOrderLineId: line.purchaseOrderLineId,
          receiptLineId: line.procurementReceiptLineId,
          label: describe(previous, line.procurementReceiptLineId, oldReceipt?.receiptNo),
          batchPurchaseLineId: batch.purchaseOrderLineId,
          priceSource: batch.priceSource,
        },
        after: {
          orderId,
          purchaseOrderLineId,
          receiptLineId,
          label: describe(next, receiptLineId, receiptNo),
          reason,
          quantity: line.effectiveQuantity,
          batchId: batch.batchId,
          batchPurchaseLineId: purchaseOrderLineId,
          priceSource,
        },
      });
      return orderId;
    },
  );
}
