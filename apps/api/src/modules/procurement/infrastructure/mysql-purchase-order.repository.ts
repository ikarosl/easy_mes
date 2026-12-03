import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { purchaseMaterialOptions, requirePurchaseMaterial } from '../../product/public.js';
import {
  documentCommand,
  invalidDocument,
  requireVersion,
} from '../application/document-command.js';
import {
  type PurchaseCommandContext,
  type PurchaseOrderCommand,
  type PurchasePageQuery,
  PurchaseOrderRepository,
} from '../application/ports/purchase-order.repository.js';
import {
  normalizePurchaseAmounts,
  purchaseLineNotFound,
  requirePurchaseLineState,
  requirePurchaseState,
  type PurchaseDraftInput,
  type PurchaseOrderLine,
  type PurchaseOrderStatus,
  type PurchaseOrderSummary,
} from '../domain/purchase-order.js';
import {
  findPurchaseOrderId,
  lockPurchaseOrder,
  lockPurchaseOrderLines,
  requirePurchaseSupplier,
} from './mysql-purchase-order-locks.js';
import { hasPurchaseReceiptHistory } from './mysql-purchase-receipt-facts.js';
import {
  getPurchaseOrder,
  listPurchaseOrders,
  listPurchaseOrigins,
  listPurchaseSuppliers,
} from './queries/mysql-purchase-order-queries.js';

type LineCommand = Extract<
  PurchaseOrderCommand,
  { type: 'close-line' | 'reopen-line' | 'update-pricing' }
>;
type OrderCommand = Exclude<PurchaseOrderCommand, LineCommand | { type: 'create' }>;
type AmountsCommand = Extract<OrderCommand, { type: 'correct-amounts' }>;

@Injectable()
export class MysqlPurchaseOrderRepository extends PurchaseOrderRepository {
  list = listPurchaseOrders;
  get = getPurchaseOrder;
  listSuppliers = listPurchaseSuppliers;
  listOrigins = listPurchaseOrigins;

  listMaterials({ keyword, page, pageSize }: PurchasePageQuery) {
    return purchaseMaterialOptions(keyword ?? '', page, pageSize);
  }

  execute(command: PurchaseOrderCommand, { actorId, requestId, keys }: PurchaseCommandContext) {
    const action = `purchase-order.${command.type}`;
    return documentCommand(
      action,
      actorId,
      { requestId, headersDistinct: { 'idempotency-key': keys } },
      command,
      async (db) => {
        if (command.type === 'create') {
          const orderId = await createDraft(db, command.body, actorId);
          await writeTransactionalAudit(db, {
            action,
            targetId: orderId,
            actorId,
            before: null,
            after: await snapshot(db, orderId),
          });
          return orderId;
        }

        const byLine = isLineCommand(command);
        const orderId = byLine ? await findPurchaseOrderId(db, command.id) : command.id;
        const order = await lockPurchaseOrder(db, orderId);
        const lines = await lockPurchaseOrderLines(db, orderId);
        const before = { order, lines };

        if (byLine) await executeLineCommand(db, order, lines, command);
        else await executeOrderCommand(db, order, lines, command, actorId);

        const after = await snapshot(db, orderId);
        const reason = 'reason' in command.body ? command.body.reason : undefined;
        await writeTransactionalAudit(db, {
          action,
          targetId: orderId,
          actorId,
          before,
          after: { ...after, reason },
        });
        return orderId;
      },
    );
  }
}

function isLineCommand(
  command: Exclude<PurchaseOrderCommand, { type: 'create' }>,
): command is LineCommand {
  return (
    command.type === 'close-line' ||
    command.type === 'reopen-line' ||
    command.type === 'update-pricing'
  );
}

async function snapshot(db: PoolConnection, orderId: string) {
  const order = await lockPurchaseOrder(db, orderId);
  const lines = await lockPurchaseOrderLines(db, orderId);
  return { order, lines };
}

async function prepareDraft(db: PoolConnection, draft: PurchaseDraftInput, orderId?: string) {
  await requirePurchaseSupplier(db, draft.supplierId);
  const versions = new Set<string>();
  const lines = [];
  for (const line of draft.lines) {
    if (versions.has(line.materialVariantId)) invalidDocument('同一物料版本只能列一条采购行');
    versions.add(line.materialVariantId);
    const material = await requirePurchaseMaterial(line.materialVariantId);
    if (line.originOrderLineId) {
      const [[origin]] = await db.execute<
        (RowDataPacket & Pick<PurchaseOrderLine, 'materialVariantId' | 'status' | 'orderId'>)[]
      >(
        `SELECT CAST(material_variant_id AS CHAR) AS materialVariantId, status,
                CAST(purchase_order_id AS CHAR) AS orderId
         FROM procurement_order_line WHERE id = CAST(? AS UNSIGNED) FOR SHARE`,
        [line.originOrderLineId],
      );
      if (
        !origin ||
        origin.materialVariantId !== line.materialVariantId ||
        origin.status !== 'closed' ||
        origin.orderId === orderId
      ) {
        throw new BusinessRuleError(
          'invalid-input',
          'INVALID_PURCHASE_ORIGIN',
          '余量换单需要选择其他采购单上同一物料版本的已结束行',
        );
      }
    }
    lines.push({ ...line, material, amounts: normalizePurchaseAmounts(line) });
  }
  return lines;
}

async function insertDraftLines(
  db: PoolConnection,
  orderId: string,
  lines: Awaited<ReturnType<typeof prepareDraft>>,
) {
  let lineNo = 0;
  for (const line of lines) {
    const { material, amounts } = line;
    lineNo += 1;
    await db.execute(
      `INSERT INTO procurement_order_line
       (purchase_order_id, line_no, material_variant_id, material_code_snapshot, variant_code_snapshot,
        unit_snapshot, planned_quantity, origin_order_line_id, tax_exclusive_amount, tax_inclusive_amount,
        tax_rate_percent, total_amount, total_amount_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        lineNo,
        material.materialVariantId,
        material.materialCode,
        material.variantCode,
        material.unit,
        line.plannedQuantity,
        line.originOrderLineId ?? null,
        amounts.taxExclusiveAmount,
        amounts.taxInclusiveAmount,
        amounts.taxRatePercent,
        amounts.totalAmount,
        amounts.totalAmountSource,
      ],
    );
  }
}

async function createDraft(
  db: PoolConnection,
  draft: PurchaseDraftInput,
  actorId: string,
): Promise<string> {
  const lines = await prepareDraft(db, draft);
  const purchaseNo = await allocateBusinessNumber(db, 'purchase_order');
  await db.execute(
    'INSERT INTO procurement_order (purchase_no, supplier_id, remark, created_by) VALUES (?, ?, ?, ?)',
    [purchaseNo, draft.supplierId, draft.remark?.trim() || null, actorId],
  );
  const [[inserted]] = await db.execute<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  await insertDraftLines(db, inserted.id, lines);
  return inserted.id;
}

async function executeOrderCommand(
  db: PoolConnection,
  order: PurchaseOrderSummary,
  lines: PurchaseOrderLine[],
  command: OrderCommand,
  actorId: string,
) {
  requireVersion(order.version, command.body.version);
  switch (command.type) {
    case 'update': {
      requirePurchaseState(order.status, ['draft']);
      const draftLines = await prepareDraft(db, command.body, order.id);
      const [saved] = await db.execute<ResultSetHeader>(
        `UPDATE procurement_order SET supplier_id = ?, remark = ?, version = version + 1
         WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [command.body.supplierId, command.body.remark?.trim() || null, order.id, order.version],
      );
      requireVersion(saved.affectedRows, 1);
      await db.execute(
        'DELETE FROM procurement_order_line WHERE purchase_order_id = CAST(? AS UNSIGNED)',
        [order.id],
      );
      await insertDraftLines(db, order.id, draftLines);
      return;
    }
    case 'place': {
      requirePurchaseState(order.status, ['draft']);
      const placedLines = await prepareDraft(
        db,
        {
          supplierId: order.supplierId,
          lines: lines.map((line) => ({
            ...line,
            manualTotalAmount: line.totalAmountSource === 'manual' ? line.totalAmount : null,
          })),
        },
        order.id,
      );
      for (const [index, { material }] of placedLines.entries()) {
        const line = lines[index];
        const [saved] = await db.execute<ResultSetHeader>(
          `UPDATE procurement_order_line SET material_code_snapshot = ?, variant_code_snapshot = ?,
             unit_snapshot = ?, status = 'open', version = version + 1
           WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [material.materialCode, material.variantCode, material.unit, line.id, line.version],
        );
        requireVersion(saved.affectedRows, 1);
      }
      const [saved] = await db.execute<ResultSetHeader>(
        `UPDATE procurement_order SET status = 'ordered', ordered_by = ?, ordered_at = CURRENT_TIMESTAMP(3),
           version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
        [actorId, order.id, order.version],
      );
      requireVersion(saved.affectedRows, 1);
      return;
    }
    case 'cancel':
      requirePurchaseState(order.status, ['draft', 'ordered']);
      if (await hasPurchaseReceiptHistory(db, order.id)) {
        throw new BusinessRuleError(
          'conflict',
          'PURCHASE_HAS_RECEIPTS',
          '本单已有到货登记，无法取消整单',
        );
      }
      await db.execute(
        `UPDATE procurement_order_line SET status = 'cancelled', version = version + 1
         WHERE purchase_order_id = CAST(? AS UNSIGNED)`,
        [order.id],
      );
      await advanceOrderVersion(db, order, 'cancelled');
      return;
    case 'close':
      requirePurchaseState(order.status, ['ordered']);
      await db.execute(
        `UPDATE procurement_order_line SET status = 'closed', version = version + 1
         WHERE purchase_order_id = CAST(? AS UNSIGNED) AND status = 'open'`,
        [order.id],
      );
      await advanceOrderVersion(db, order, 'completed');
      return;
    case 'correct-amounts':
      requirePurchaseState(order.status, ['ordered', 'completed']);
      await correctAmounts(db, lines, command);
      await advanceOrderVersion(db, order, order.status);
      return;
  }
}

async function advanceOrderVersion(
  db: PoolConnection,
  order: PurchaseOrderSummary,
  status: PurchaseOrderStatus,
): Promise<void> {
  const [saved] = await db.execute<ResultSetHeader>(
    `UPDATE procurement_order SET status = ?, version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [status, order.id, order.version],
  );
  requireVersion(saved.affectedRows, 1);
}

async function executeLineCommand(
  db: PoolConnection,
  order: PurchaseOrderSummary,
  lines: PurchaseOrderLine[],
  command: LineCommand,
): Promise<void> {
  const line = lines.find((entry) => entry.id === command.id) ?? purchaseLineNotFound();
  requireVersion(line.version, command.body.version);
  requirePurchaseState(order.status, ['ordered', 'completed']);

  if (command.type === 'update-pricing') {
    const { pricingStatus, reason, giftQuantity } = command.body;
    if (BigInt(giftQuantity) > 18_446_744_073_709_551_615n)
      invalidDocument('累计免收费数量超过允许范围');
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE procurement_order_line SET pricing_status = ?, pricing_note = ?, gift_quantity = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [pricingStatus, reason, giftQuantity, line.id, line.version],
    );
    requireVersion(saved.affectedRows, 1);
    await advanceOrderVersion(db, order, order.status);
    return;
  }

  const reopening = command.type === 'reopen-line';
  requirePurchaseLineState(line.status, reopening ? 'closed' : 'open');
  const [saved] = await db.execute<ResultSetHeader>(
    `UPDATE procurement_order_line SET status = ?, version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [reopening ? 'open' : 'closed', line.id, line.version],
  );
  requireVersion(saved.affectedRows, 1);
  const finished =
    !reopening && !lines.some((entry) => entry.id !== line.id && entry.status === 'open');
  await advanceOrderVersion(db, order, finished ? 'completed' : 'ordered');
}

async function correctAmounts(
  db: PoolConnection,
  lines: PurchaseOrderLine[],
  { body }: AmountsCommand,
): Promise<void> {
  const ids = new Set<string>();
  const byId = new Map(lines.map((line) => [line.id, line]));
  let changed = 0;
  for (const correction of body.lines) {
    if (ids.has(correction.id)) invalidDocument('金额更正不能重复提交同一采购行');
    ids.add(correction.id);
    const line = byId.get(correction.id) ?? purchaseLineNotFound();
    requireVersion(line.version, correction.version);
    const amounts = normalizePurchaseAmounts({
      plannedQuantity: line.plannedQuantity,
      taxExclusiveAmount:
        correction.taxExclusiveAmount === undefined
          ? line.taxExclusiveAmount
          : correction.taxExclusiveAmount,
      taxInclusiveAmount:
        correction.taxInclusiveAmount === undefined
          ? line.taxInclusiveAmount
          : correction.taxInclusiveAmount,
      taxRatePercent:
        correction.taxRatePercent === undefined ? line.taxRatePercent : correction.taxRatePercent,
      manualTotalAmount:
        correction.manualTotalAmount === undefined
          ? line.totalAmountSource === 'manual'
            ? line.totalAmount
            : null
          : correction.manualTotalAmount,
    });
    if (
      amounts.taxExclusiveAmount === line.taxExclusiveAmount &&
      amounts.taxInclusiveAmount === line.taxInclusiveAmount &&
      Number(amounts.taxRatePercent) === Number(line.taxRatePercent) &&
      amounts.totalAmount === line.totalAmount &&
      amounts.totalAmountSource === line.totalAmountSource
    )
      continue;
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE procurement_order_line SET tax_exclusive_amount = ?, tax_inclusive_amount = ?, tax_rate_percent = ?,
        total_amount = ?, total_amount_source = ?, version = version + 1 WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [
        amounts.taxExclusiveAmount,
        amounts.taxInclusiveAmount,
        amounts.taxRatePercent,
        amounts.totalAmount,
        amounts.totalAmountSource,
        line.id,
        line.version,
      ],
    );
    requireVersion(saved.affectedRows, 1);
    changed += 1;
  }
  if (changed === 0) invalidDocument('请至少更正一条采购行的报价、税率或手填总额');
}
