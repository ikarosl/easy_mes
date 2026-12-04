import { purchaseReceiptMaxLines } from '@mes/contracts/procurement';
import { toBeijingISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { allocateBusinessNumber } from '../../../../common/numbering/mysql-business-number.js';
import { requirePurchaseMaterial } from '../../../product/public.js';
import {
  documentCommand,
  invalidDocument,
  requireVersion,
} from '../../application/document-command.js';
import {
  lockPurchaseOrder,
  lockPurchaseOrderLines,
  markPurchaseLinesPricingPending,
  requirePurchaseSupplier,
} from '../../infrastructure/mysql-purchase-order-locks.js';
import type { ConfirmReceiptInput, VoidReceiptInput } from '../application/purchase-receipt.js';
import {
  ReceiptRepository,
  type ReceiptCommandContext,
} from '../application/receipt.repository.js';
import { lockActiveReceiptLine, lockReceipt, lockReceiptLines } from './mysql-receipt-locks.js';
import {
  getPurchaseReceipt,
  getReceiptLineLocation,
  getReceiptPurchaseOrder,
  listPurchaseReceipts,
  listReceiptLineHandling,
  listReceiptPurchaseOrderOptions,
} from './queries/mysql-purchase-receipts.js';
import { receiptStateError } from './receipt-errors.js';

@Injectable()
export class MysqlReceiptRepository extends ReceiptRepository {
  list = listPurchaseReceipts;
  get = getPurchaseReceipt;
  locateLine = getReceiptLineLocation;
  listHandling = listReceiptLineHandling;
  listOrderOptions = listReceiptPurchaseOrderOptions;
  getOrder = getReceiptPurchaseOrder;

  confirm(input: ConfirmReceiptInput, { actorId, request }: ReceiptCommandContext) {
    return documentCommand('receipt.confirm', actorId, request, input, (db) =>
      confirmReceipt(db, input, actorId),
    );
  }

  void(id: string, input: VoidReceiptInput, { actorId, request }: ReceiptCommandContext) {
    return documentCommand('receipt.void', actorId, request, { id, ...input }, (db) =>
      voidReceipt(db, id, input, actorId),
    );
  }

  recordHandling(id: string, note: string, { actorId, request }: ReceiptCommandContext) {
    return documentCommand('receipt.handle', actorId, request, { id, note }, async (db) => {
      const receipt = await lockActiveReceiptLine(db, id);
      await db.execute(
        `INSERT INTO procurement_receipt_handling (receipt_line_id, note, created_by)
         VALUES (CAST(? AS UNSIGNED), ?, CAST(? AS UNSIGNED))`,
        [id, note, actorId],
      );
      const handlingId = await lastInsertedId(db);
      await writeTransactionalAudit(db, {
        actorId,
        action: 'receipt.handle',
        targetId: receipt.id,
        before: null,
        after: { receiptNo: receipt.receiptNo, receiptLineId: id, handlingId },
      });
      return handlingId;
    });
  }
}

async function confirmReceipt(
  db: PoolConnection,
  input: ConfirmReceiptInput,
  actorId: string,
): Promise<string> {
  const { purchaseOrderId, purchaseOrderVersion, lines } = input;
  const selectedIds = new Set(lines.map((line) => line.purchaseOrderLineId));
  if (
    !lines.length ||
    lines.length > purchaseReceiptMaxLines ||
    selectedIds.size !== lines.length
  ) {
    invalidDocument(`请选择 1 至 ${purchaseReceiptMaxLines} 条不重复的采购行。`);
  }

  const order = await lockPurchaseOrder(db, purchaseOrderId);
  requireVersion(order.version, purchaseOrderVersion);
  if (order.status !== 'ordered' && order.status !== 'completed') {
    receiptStateError('采购单当前不能登记到货，请核对采购状态。');
  }
  const availableLines = new Map(
    (await lockPurchaseOrderLines(db, order.id)).map((line) => [line.id, line]),
  );
  await requirePurchaseSupplier(db, order.supplierId);

  const closedIds: string[] = [];
  for (const item of lines) {
    const line = availableLines.get(item.purchaseOrderLineId);
    if (!line) invalidDocument('所选采购行不属于本单。');
    requireVersion(line.version, item.version);
    if (line.status === 'closed' && item.freeReplacement) {
      closedIds.push(line.id);
    } else if (order.status !== 'ordered' || line.status !== 'open' || item.freeReplacement) {
      receiptStateError('普通到货请选择进行中的采购行。已结束的采购行只可登记免费补发。');
    }
    await requirePurchaseMaterial(line.materialVariantId);
  }

  const receiptNo = await allocateBusinessNumber(db, 'purchase_receipt');
  const receivedAt = toBeijingISOString(input.receivedAt);
  await db.execute(
    `INSERT INTO procurement_receipt
       (receipt_no, purchase_order_id, received_at, handover_evidence, remark, created_by)
     VALUES (?, CAST(? AS UNSIGNED), ?, ?, ?, CAST(? AS UNSIGNED))`,
    [
      receiptNo,
      order.id,
      receivedAt.slice(0, 23).replace('T', ' '),
      input.handoverEvidence || null,
      input.remark || null,
      actorId,
    ],
  );
  const receiptId = await lastInsertedId(db);
  for (const [index, line] of lines.entries()) {
    await db.execute(
      `INSERT INTO procurement_receipt_line (receipt_id, line_no, purchase_order_line_id, received_quantity)
       VALUES (CAST(? AS UNSIGNED), ?, CAST(? AS UNSIGNED), ?)`,
      [receiptId, index + 1, line.purchaseOrderLineId, line.receivedQuantity],
    );
  }
  if (closedIds.length) {
    await markPurchaseLinesPricingPending(db, order.id, closedIds, { actorId, receiptNo });
  }
  await writeTransactionalAudit(db, {
    actorId,
    action: 'receipt.confirm',
    targetId: receiptId,
    before: null,
    after: { receiptNo, purchaseOrderId, receivedAt, lines },
  });
  return receiptId;
}

async function voidReceipt(
  db: PoolConnection,
  id: string,
  input: VoidReceiptInput,
  actorId: string,
): Promise<string> {
  const receipt = await lockReceipt(db, id);
  requireVersion(receipt.version, input.version);
  if (receipt.isVoided) receiptStateError('到货单已作废，请查看历史记录。');

  const lines = await lockReceiptLines(db, id);
  const versions = new Map(input.lines.map((line) => [line.receiptLineId, line.version]));
  if (versions.size !== input.lines.length || versions.size !== lines.length) {
    invalidDocument('请预览并提交本张到货单的全部明细。');
  }
  for (const line of lines) requireVersion(line.version, versions.get(line.id) ?? 0);

  const [updated] = await db.execute<ResultSetHeader>(
    `UPDATE procurement_receipt SET is_voided = 1, void_reason = ?, voided_by = CAST(? AS UNSIGNED),
     voided_at = CURRENT_TIMESTAMP(3), version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [input.reason, actorId, id, input.version],
  );
  requireVersion(updated.affectedRows, 1);
  await db.execute(
    `UPDATE procurement_receipt_line SET version = version + 1 WHERE receipt_id = CAST(? AS UNSIGNED)`,
    [id],
  );
  await writeTransactionalAudit(db, {
    actorId,
    action: 'receipt.void',
    targetId: id,
    before: { receiptNo: receipt.receiptNo, isVoided: false, version: receipt.version },
    after: {
      isVoided: true,
      reason: input.reason,
      version: receipt.version + 1,
      lines: input.lines,
    },
  });
  return id;
}

async function lastInsertedId(db: PoolConnection): Promise<string> {
  const [[row]] = await db.query<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  if (!row) throw new Error('未取得到货记录 ID。');
  return row.id;
}
