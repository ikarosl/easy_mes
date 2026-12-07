import {
  otherInboundPermissions,
  otherOutboundPermissions,
  productionIssuePermissions,
  productionReturnPermissions,
  purchaseInboundPermissions,
  type InventoryBatchStatus,
  type InventoryDirection,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { permissionMatches } from '@mes/utils';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { assertUnreservedStock } from '../allocation/public.js';
import { prepareStockLines, type StockPreparedLine } from './stock-write-draft.js';
import {
  invalidStockDraft,
  lastStockInsertId,
  sortedStockIds,
  stockTables,
  type StockLineRow,
  type StockOrderSnapshot,
} from './stock-write-shared.js';

type StockCorrectionLine = Pick<
  StockPreparedLine,
  'id' | 'batchId' | 'correctsTransactionId' | 'quantity'
>;

type StockCorrectionValidation =
  | { mode: 'draft'; permissions: readonly string[]; previousLines: readonly StockLineRow[] }
  | { mode: 'confirm'; direction: InventoryDirection };

interface CorrectionRequest {
  batchId: string;
  quantity: bigint;
  needsSourcePermission: boolean;
}

interface OriginalTransactionRow extends RowDataPacket {
  id: string;
  batchId: string;
  quantityChange: number;
  direction: InventoryDirection;
}

const sourceDocumentView = {
  inbound: otherInboundPermissions.view,
  outbound: otherOutboundPermissions.view,
} as const;

interface StockPosting {
  detailId: string;
  batchId: string;
  quantityChange: number;
  correctsTransactionId: string | null;
}

interface VariantBalanceChange {
  variantId: string;
  batchStatus: InventoryBatchStatus;
  materialId: string;
  quantityChange: number;
}

export async function confirmStockLines(
  db: PoolConnection,
  direction: InventoryDirection,
  before: StockOrderSnapshot,
  actorId: string,
): Promise<StockPosting[]> {
  const active = before.lines.filter((line) => line.isRemoved === 0);
  const { kind, sourceType } = before.order;
  const lines = await prepareStockLines(db, direction, kind, active, [], sourceType);
  const purchaseBatchKeys = new Set<string>();
  for (const [index, line] of lines.entries()) {
    const stored = active[index];
    if (
      line.materialVariantId !== stored.materialVariantId ||
      line.productId !== stored.productId ||
      line.code !== stored.code ||
      line.unit !== stored.unit
    ) {
      invalidStockDraft('明细与库存对象或批次的资料不一致，请重新保存');
    }
    if (sourceType === 'purchase' && line.correctsTransactionId === null) {
      if (
        direction !== 'inbound' ||
        kind !== 'material' ||
        line.targetMode !== 'new' ||
        !line.newBatchKey ||
        purchaseBatchKeys.has(line.newBatchKey) ||
        !stored.purchaseOrderLineId ||
        !stored.procurementReceiptLineId
      ) {
        invalidStockDraft('采购入库每行须有采购和到货来源，并单独建立批次');
      }
      purchaseBatchKeys.add(line.newBatchKey);
      line.purchaseOrderLineId = stored.purchaseOrderLineId;
    }
  }
  await validateStockCorrections(db, lines, sourceType, { mode: 'confirm', direction });

  const sharedBatches = new Map<string, string>();
  const postings: StockPosting[] = [];
  const batchChanges = new Map<string, number>();
  const variantChanges = new Map<string, VariantBalanceChange>();
  for (const line of lines) {
    const detailId = line.id;
    if (detailId === null) throw new Error('库存记账明细缺少 ID');
    const batchId =
      line.batchId ?? (await createStockBatch(db, line, detailId, actorId, sharedBatches));
    const quantityChange = direction === 'inbound' ? line.quantity : -line.quantity;
    postings.push({
      detailId,
      batchId,
      quantityChange,
      correctsTransactionId: line.correctsTransactionId,
    });
    batchChanges.set(batchId, (batchChanges.get(batchId) ?? 0) + quantityChange);
    if (line.materialVariantId !== null && line.materialId !== null) {
      const key = line.materialVariantId + '/' + line.batchStatus;
      const previous = variantChanges.get(key);
      variantChanges.set(key, {
        variantId: line.materialVariantId,
        batchStatus: line.batchStatus,
        materialId: line.materialId,
        quantityChange: (previous?.quantityChange ?? 0) + quantityChange,
      });
    }
  }
  if (direction === 'outbound' && kind === 'material' && sourceType !== 'production_issue') {
    for (const batchId of sortedStockIds(batchChanges.keys())) {
      await assertUnreservedStock(db, batchId, -batchChanges.get(batchId)!);
    }
  }
  await updateStockBalances(db, batchChanges, variantChanges);
  for (const posting of postings) {
    await db.execute(
      `INSERT INTO inventory_transaction
         (batch_id, stock_status, quantity_change, detail_type, detail_id, posted_by, posted_at)
       VALUES (CAST(? AS UNSIGNED), 'available', ?, ?, CAST(? AS UNSIGNED),
               CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
      [
        posting.batchId,
        posting.quantityChange,
        stockTables[direction].detail,
        posting.detailId,
        actorId,
      ],
    );
  }
  return postings;
}

export async function validateStockCorrections(
  db: PoolConnection,
  lines: StockCorrectionLine[],
  sourceType: InventorySourceType,
  validation: StockCorrectionValidation,
): Promise<void> {
  const previousLinks =
    validation.mode === 'draft'
      ? new Map(
          validation.previousLines
            .filter((line) => line.isRemoved === 0)
            .map((line) => [line.id, line.correctsTransactionId]),
        )
      : null;
  const requests = new Map<string, CorrectionRequest>();
  for (const { id, batchId, correctsTransactionId, quantity } of lines) {
    if (correctsTransactionId === null) continue;
    if (batchId === null) invalidStockDraft('库存更正必须使用原流水批次');
    const previous = requests.get(correctsTransactionId);
    if (previous && previous.batchId !== batchId) invalidStockDraft('库存更正必须使用原流水批次');
    requests.set(correctsTransactionId, {
      batchId,
      quantity: (previous?.quantity ?? 0n) + BigInt(quantity),
      needsSourcePermission:
        previous?.needsSourcePermission ||
        (previousLinks !== null &&
          (id === null || previousLinks.get(id) !== correctsTransactionId)),
    });
  }
  if (requests.size === 0) return;

  const ids = sortedStockIds(requests.keys());
  for (const id of ids) {
    const [[original]] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM inventory_transaction WHERE id = CAST(? AS UNSIGNED) FOR UPDATE',
      [id],
    );
    if (!original) invalidStockDraft('所选原库存流水不存在');
  }
  const idPlaceholders = ids.map(() => 'CAST(? AS UNSIGNED)').join(', ');
  // 主单、明细、批次及产品资料都已用锁定读取得。锁住原流水后再建立一致性读快照，
  // 汇总可以读到先前提交的更正，也无需锁住别的草稿明细。
  const [originals] = await db.execute<OriginalTransactionRow[]>(
    `SELECT CAST(t.id AS CHAR) AS id, CAST(t.batch_id AS CHAR) AS batchId,
            t.quantity_change AS quantityChange,
            CASE WHEN io.id IS NOT NULL THEN 'inbound' ELSE 'outbound' END AS direction
       FROM inventory_transaction t
       LEFT JOIN inbound_detail i ON t.detail_type = 'inbound_detail' AND i.id = t.detail_id
       LEFT JOIN inbound_order io ON io.id = i.inbound_id
       LEFT JOIN outbound_detail o ON t.detail_type = 'outbound_detail' AND o.id = t.detail_id
       LEFT JOIN outbound_order oo ON oo.id = o.outbound_id
      WHERE t.id IN (${idPlaceholders}) AND t.stock_status = 'available'
        AND (
          (io.status = 'completed' AND io.source_type = ?
             AND i.is_removed = 0 AND i.corrects_transaction_id IS NULL
             AND t.batch_id = i.batch_id AND t.quantity_change = i.quantity AND t.quantity_change > 0)
          OR
          (oo.status = 'completed' AND oo.source_type = ?
             AND o.is_removed = 0 AND o.corrects_transaction_id IS NULL
             AND t.batch_id = o.batch_id AND t.quantity_change = -CAST(o.quantity AS SIGNED) AND t.quantity_change < 0)
        )`,
    [...ids, sourceType, sourceType],
  );
  if (originals.length !== ids.length) {
    invalidStockDraft('请选择已确认的原库存流水。历次更正请继续关联最初的流水');
  }
  for (const original of originals) {
    const request = requests.get(original.id);
    const sourceView = {
      other: sourceDocumentView[original.direction],
      purchase: purchaseInboundPermissions.view,
      production_issue: productionIssuePermissions.view,
      production_return: productionReturnPermissions.view,
    }[sourceType];
    if (
      validation.mode === 'draft' &&
      request?.needsSourcePermission &&
      !permissionMatches(validation.permissions, sourceView)
    ) {
      throw new BusinessRuleError(
        'forbidden',
        'STOCK_CORRECTION_SOURCE_FORBIDDEN',
        '关联原库存流水需要对应方向的单据查看权限',
      );
    }
    if (request?.batchId !== original.batchId) {
      invalidStockDraft('库存更正必须使用原流水批次');
    }
  }
  if (validation.mode === 'draft') return;
  const previous = await readStockCorrectionTotals(db, ids, idPlaceholders);
  const sign = validation.direction === 'inbound' ? 1n : -1n;
  for (const original of originals) {
    const requestedQuantity = requests.get(original.id)?.quantity ?? 0n;
    const remaining =
      BigInt(original.quantityChange) +
      (previous.get(original.id) ?? 0n) +
      sign * requestedQuantity;
    if (
      (original.quantityChange > 0 && remaining < 0n) ||
      (original.quantityChange < 0 && remaining > 0n)
    ) {
      throw new BusinessRuleError(
        'conflict',
        'STOCK_CORRECTION_LIMIT',
        '本单累计更正超过原流水的剩余可冲减数量，请核对历次更正',
      );
    }
  }
}

async function readStockCorrectionTotals(
  db: PoolConnection,
  ids: string[],
  idPlaceholders: string,
): Promise<Map<string, bigint>> {
  const totals = new Map<string, bigint>();
  for (const tables of Object.values(stockTables)) {
    const [rows] = await db.execute<(RowDataPacket & { originalId: string; total: string })[]>(
      `SELECT CAST(d.corrects_transaction_id AS CHAR) AS originalId,
              CAST(SUM(t.quantity_change) AS CHAR) AS total
         FROM ${tables.detail} d
         JOIN ${tables.order} o ON o.id = d.${tables.parent} AND o.status = 'completed'
         JOIN inventory_transaction t ON t.detail_type = ? AND t.detail_id = d.id
        WHERE d.corrects_transaction_id IN (${idPlaceholders}) AND d.is_removed = 0
        GROUP BY d.corrects_transaction_id`,
      [tables.detail, ...ids],
    );
    for (const row of rows) {
      totals.set(row.originalId, (totals.get(row.originalId) ?? 0n) + BigInt(row.total));
    }
  }
  return totals;
}

async function createStockBatch(
  db: PoolConnection,
  line: StockPreparedLine,
  detailId: string,
  actorId: string,
  sharedBatches: Map<string, string>,
): Promise<string> {
  const group = line.newBatchKey;
  if (group === null) throw new Error('新建库存批次缺少分组值');
  let batchId = sharedBatches.get(group);
  if (batchId === undefined) {
    const batchCode = await allocateBusinessNumber(db, 'inventory_batch');
    await db.execute(
      `INSERT INTO item_batch
         (batch_code, material_variant_id, product_id, item_code_snapshot, unit_snapshot,
          price_purchase_order_line_id, price_source, batch_status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'available', CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
      [
        batchCode,
        line.materialVariantId,
        line.productId,
        line.code,
        line.unit,
        line.purchaseOrderLineId,
        line.purchaseOrderLineId === null ? null : 'purchase',
        actorId,
      ],
    );
    batchId = await lastStockInsertId(db);
    sharedBatches.set(group, batchId);
  }
  await db.execute(
    `UPDATE inbound_detail SET batch_id = CAST(? AS UNSIGNED), new_batch_key = ?
     WHERE id = CAST(? AS UNSIGNED)`,
    [batchId, group, detailId],
  );
  return batchId;
}

async function updateStockBalances(
  db: PoolConnection,
  batchChanges: Map<string, number>,
  variantChanges: Map<string, VariantBalanceChange>,
): Promise<void> {
  for (const batchId of sortedStockIds(batchChanges.keys())) {
    const quantityChange = batchChanges.get(batchId)!;
    if (quantityChange > 0) {
      await db.execute(
        `INSERT INTO inventory_batch_balance (batch_id, stock_status, current_quantity)
         VALUES (CAST(? AS UNSIGNED), 'available', CAST(? AS SIGNED))
         ON DUPLICATE KEY UPDATE current_quantity = current_quantity + CAST(? AS SIGNED)`,
        [batchId, quantityChange, quantityChange],
      );
      continue;
    }
    const [updated] = await db.execute<ResultSetHeader>(
      `UPDATE inventory_batch_balance SET current_quantity = current_quantity - CAST(? AS SIGNED)
       WHERE batch_id = CAST(? AS UNSIGNED) AND stock_status = 'available'
         AND current_quantity >= CAST(? AS SIGNED)`,
      [-quantityChange, batchId, -quantityChange],
    );
    if (updated.affectedRows !== 1) {
      throw new BusinessRuleError(
        'conflict',
        'INSUFFICIENT_AVAILABLE_STOCK',
        '同批次合计出库数量超过可用库存，请核对数量后再确认',
      );
    }
  }

  // 同一精确版本的不同批次状态分别更新，整单始终按同一顺序上锁。
  for (const key of [...variantChanges.keys()].sort()) {
    const { variantId, batchStatus, materialId, quantityChange } = variantChanges.get(key)!;
    if (quantityChange > 0) {
      await db.execute(
        `INSERT INTO inventory_material_variant_balance
         (material_variant_id, material_id, stock_status, batch_status, current_quantity)
         VALUES (CAST(? AS UNSIGNED), CAST(? AS UNSIGNED), 'available', ?, 0)
         ON DUPLICATE KEY UPDATE current_quantity = current_quantity`,
        [variantId, materialId, batchStatus],
      );
    }
    const [updated] = await db.execute<ResultSetHeader>(
      `UPDATE inventory_material_variant_balance
          SET current_quantity = current_quantity + CAST(? AS SIGNED)
        WHERE material_variant_id = CAST(? AS UNSIGNED) AND material_id = CAST(? AS UNSIGNED)
          AND stock_status = 'available' AND batch_status = ?
          AND current_quantity >= CAST(? AS SIGNED)`,
      [quantityChange, variantId, materialId, batchStatus, Math.max(0, -quantityChange)],
    );
    if (updated.affectedRows !== 1) {
      throw new BusinessRuleError(
        'conflict',
        'STOCK_BALANCE_MISMATCH',
        '物料版本余额与批次库存不一致，请先核对库存流水',
      );
    }
  }
}
