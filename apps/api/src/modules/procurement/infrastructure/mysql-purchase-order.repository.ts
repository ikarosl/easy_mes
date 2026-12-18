import { Injectable } from '@nestjs/common';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { purchaseMaterialOptions, requirePurchaseMaterial } from '../../product/public.js';
import {
  documentCommand,
  runDocumentCommand,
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
import { hasConfirmedInboundForPurchaseLines } from '../../inventory/public.js';
import { listPurchaseOrderHistory } from './queries/mysql-purchase-order-history.js';
import {
  getPurchaseOrder,
  listPurchaseOrders,
  listPurchaseSuppliers,
} from './queries/mysql-purchase-order-queries.js';

import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { groupDemandDrafts, type DemandPurchaseInput } from '../domain/purchase-demand.js';
import {
  listPurchaseDemandTasks,
  listPurchaseDemands,
  readPurchaseDemands,
} from './queries/mysql-purchase-demands.js';

type LineCommand = Extract<
  PurchaseOrderCommand,
  { type: 'close-line' | 'reopen-line' | 'update-pricing' }
>;
type OrderCommand = Exclude<PurchaseOrderCommand, LineCommand | { type: 'create' }>;
type AmountsCommand = Extract<OrderCommand, { type: 'correct-amounts' }>;

@Injectable()
export class MysqlPurchaseOrderRepository extends PurchaseOrderRepository {
  list = listPurchaseOrders;
  listDemandTasks = listPurchaseDemandTasks;
  listDemands = listPurchaseDemands;

  createDemandDrafts(
    { taskId, lines }: DemandPurchaseInput,
    { actorId, requestId, keys }: PurchaseCommandContext,
  ) {
    return runDocumentCommand(
      'purchase-order.create-from-demand',
      actorId,
      { requestId, headersDistinct: { 'idempotency-key': keys } },
      { taskId, lines },
      async (db) => {
        // 先取第一张单号，再核对需求，避免两次同时制单都看不到对方的草稿。
        const firstNo = await allocateBusinessNumber(db, 'purchase_order');
        const demands = await readPurchaseDemands(db, taskId, [
          ...new Set(lines.map((l) => l.materialCode)),
        ]);
        const drafts = groupDemandDrafts(lines, demands);
        const taskNo = demands[0]?.sources[0]?.taskNo;
        if (!taskNo) invalidDocument('请先选择有未完成需求的生产任务。');
        const ids: string[] = [];
        for (const draft of drafts) {
          const orderId = await createDraft(db, draft, actorId, {
            taskId,
            taskNo,
            reservedNo: ids.length ? undefined : firstNo,
          });
          const demandSources = demands
            .filter((d) => draft.lines.some((l) => l.materialId === d.materialId))
            .map(({ materialId, materialCode, sources }) => ({
              materialId,
              materialCode,
              sources,
            }));
          await db.query(
            `INSERT INTO procurement_order_demand
             (purchase_order_id, material_id, demand_id, outstanding_quantity) VALUES ?`,
            [
              demandSources.flatMap(({ materialId, sources }) =>
                sources.map(({ demandId, outstandingQuantity }) => [
                  orderId,
                  materialId,
                  demandId,
                  outstandingQuantity,
                ]),
              ),
            ],
          );
          await writeTransactionalAudit(db, {
            action: 'purchase-order.create',
            targetId: orderId,
            actorId,
            before: null,
            after: { ...(await snapshot(db, orderId)), demandSources },
          });
          ids.push(orderId);
        }
        return { ids };
      },
      (value) => {
        if (
          !value ||
          typeof value !== 'object' ||
          !('ids' in value) ||
          !Array.isArray(value.ids) ||
          !value.ids.length ||
          !value.ids.every(isDatabaseId)
        )
          throw new Error('无效的采购单回执');
        return { ids: value.ids };
      },
    );
  }
  get = getPurchaseOrder;
  listHistory = listPurchaseOrderHistory;
  listSuppliers = listPurchaseSuppliers;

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

async function prepareDraft(db: PoolConnection, draft: PurchaseDraftInput) {
  await requirePurchaseSupplier(db, draft.supplierId);
  const materialIds = new Set<string>();
  const lines = [];
  for (const line of draft.lines) {
    if (materialIds.has(line.materialId)) invalidDocument('同一物料只能列一条采购行');
    materialIds.add(line.materialId);
    const material = await requirePurchaseMaterial(line.materialId, lines.length + 1, 'draft');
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
       (purchase_order_id, line_no, material_id, material_code_snapshot,
        unit_snapshot, planned_quantity, tax_exclusive_amount, tax_rate_percent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        lineNo,
        material.materialId,
        material.materialCode,
        material.unit,
        line.plannedQuantity,
        amounts.taxExclusiveAmount,
        amounts.taxRatePercent,
      ],
    );
  }
}

async function createDraft(
  db: PoolConnection,
  draft: PurchaseDraftInput,
  actorId: string,
  demand?: { taskId: string; taskNo: string; reservedNo?: string },
): Promise<string> {
  const lines = await prepareDraft(db, draft);
  const purchaseNo = demand?.reservedNo ?? (await allocateBusinessNumber(db, 'purchase_order'));
  await db.execute(
    `INSERT INTO procurement_order (purchase_no, supplier_id, remark, created_by, task_id, task_no_snapshot)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      purchaseNo,
      draft.supplierId,
      draft.remark?.trim() || null,
      actorId,
      demand?.taskId ?? null,
      demand?.taskNo ?? null,
    ],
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
      if (order.taskId) {
        const original = new Set(lines.map((line) => line.materialId));
        const retained = command.body.lines.map((line) => line.materialId);
        if (retained.some((materialId) => !original.has(materialId))) {
          invalidDocument('按需求采购的草稿不能增加或更换物料。需要其他物料时，请重新按需求采购。');
        }
        // 草稿保存时会重建行 ID，按采购单和物料保留原需求来源。
        if (retained.length < original.size) {
          await db.query(
            'DELETE FROM procurement_order_demand WHERE purchase_order_id = CAST(? AS UNSIGNED) AND material_id NOT IN (?)',
            [order.id, retained],
          );
        }
      }
      const draftLines = await prepareDraft(db, command.body);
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
      await requirePurchaseSupplier(db, order.supplierId);
      for (const line of lines) {
        const material = await requirePurchaseMaterial(line.materialId, line.lineNo, 'place');
        const [saved] = await db.execute<ResultSetHeader>(
          `UPDATE procurement_order_line SET material_code_snapshot = ?,
             unit_snapshot = ?, status = 'open', version = version + 1
           WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
          [material.materialCode, material.unit, line.id, line.version],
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
      if (
        await hasConfirmedInboundForPurchaseLines(
          db,
          lines.map((line) => line.id),
        )
      ) {
        throw new BusinessRuleError(
          'conflict',
          'PURCHASE_HAS_INBOUND',
          '本单已有入库行确认记账，可结束采购单，无法取消整单',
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
    const { remark, giftQuantity } = command.body;
    if (BigInt(giftQuantity) > 18_446_744_073_709_551_615n)
      invalidDocument('累计免收费数量超过允许范围');
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE procurement_order_line SET pricing_note = ?, gift_quantity = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [remark || null, giftQuantity, line.id, line.version],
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
      taxRatePercent:
        correction.taxRatePercent === undefined ? line.taxRatePercent : correction.taxRatePercent,
    });
    if (
      amounts.taxExclusiveAmount === line.taxExclusiveAmount &&
      Number(amounts.taxRatePercent) === Number(line.taxRatePercent)
    )
      continue;
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE procurement_order_line SET tax_exclusive_amount = ?, tax_rate_percent = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [amounts.taxExclusiveAmount, amounts.taxRatePercent, line.id, line.version],
    );
    requireVersion(saved.affectedRows, 1);
    changed += 1;
  }
  if (changed === 0) invalidDocument('请至少更正一条采购行的无税单价或税率');
}
