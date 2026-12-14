import type {
  InventoryBatchStatus,
  InventoryDirection,
  InventoryTransactionDetailType,
} from '@mes/contracts/inventory';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { assertUnreservedStock } from '../allocation/public.js';
import {
  assertUniqueReceiptLines,
  prepareStockLines,
  validatePurchaseInboundForPosting,
  type StockPreparedLine,
} from './stock-write-draft.js';
import {
  invalidStockDraft,
  lastStockInsertId,
  sortedStockIds,
  stockTables,
  type StockOrderSnapshot,
} from './stock-write-shared.js';

interface StockPosting {
  detailId: string;
  batchId: string;
  quantityChange: number;
}

interface StockBalanceChange {
  batchId: string;
  batchStatus: InventoryBatchStatus;
  materialVariantId: string | null;
  materialId: string | null;
  quantityChange: number;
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
  if (sourceType === 'purchase') assertUniqueReceiptLines(active);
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
    if (sourceType === 'purchase') {
      if (direction !== 'inbound' || kind !== 'material' || !stored.purchaseOrderLineId) {
        invalidStockDraft('采购入库明细须关联采购行');
      }
      if (line.targetMode === 'new') {
        if (!line.newBatchKey || purchaseBatchKeys.has(line.newBatchKey))
          invalidStockDraft('采购入库的新批次须逐行建立');
        purchaseBatchKeys.add(line.newBatchKey);
      }
      line.purchaseOrderLineId = stored.purchaseOrderLineId;
    }
  }

  if (sourceType === 'purchase') await validatePurchaseInboundForPosting(db, lines);

  const sharedBatches = new Map<string, string>();
  const postings: StockPosting[] = [];
  const balanceChanges: StockBalanceChange[] = [];
  for (const line of lines) {
    const detailId = line.id;
    if (detailId === null) throw new Error('库存记账明细缺少 ID');
    const batchId =
      line.batchId ?? (await createStockBatch(db, line, detailId, actorId, sharedBatches));
    const quantityChange = direction === 'inbound' ? line.quantity : -line.quantity;
    postings.push({ detailId, batchId, quantityChange });
    balanceChanges.push({
      batchId,
      batchStatus: line.batchStatus,
      materialVariantId: line.materialVariantId,
      materialId: line.materialId,
      quantityChange,
    });
  }
  await updateStockBalances(
    db,
    balanceChanges,
    direction === 'outbound' && kind === 'material' && sourceType !== 'production_issue',
  );
  const tables = stockTables[direction];
  for (const posting of postings) {
    await appendStockTransaction(db, tables.detail, posting, actorId);
  }
  const [initialized] = await db.execute<ResultSetHeader>(
    `UPDATE ${tables.detail} SET effective_quantity = quantity
     WHERE ${tables.parent} = CAST(? AS UNSIGNED) AND is_removed = 0 AND effective_quantity IS NULL`,
    [before.order.id],
  );
  if (initialized.affectedRows !== postings.length) {
    throw new Error('库存明细的生效数量初始化失败');
  }
  return postings;
}

export async function appendStockTransaction(
  db: PoolConnection,
  detailType: InventoryTransactionDetailType,
  posting: StockPosting,
  actorId: string,
): Promise<void> {
  await db.execute(
    `INSERT INTO inventory_transaction
       (batch_id, stock_status, quantity_change, detail_type, detail_id, posted_by, posted_at)
     VALUES (CAST(? AS UNSIGNED), 'available', ?, ?, CAST(? AS UNSIGNED),
             CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
    [posting.batchId, posting.quantityChange, detailType, posting.detailId, actorId],
  );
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
          supplier_id, price_source, storage_location, expires_on, batch_parameter, batch_remark, batch_status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
      [
        batchCode,
        line.materialVariantId,
        line.productId,
        line.code,
        line.unit,
        line.supplierId,
        line.purchaseOrderLineId === null ? null : 'purchase',
        line.storageLocation,
        line.expiresOn,
        line.batchParameter,
        line.batchRemark,
        actorId,
      ],
    );
    batchId = await lastStockInsertId(db);
    sharedBatches.set(group, batchId);
  }
  await db.execute(
    `UPDATE inbound_detail SET batch_id = CAST(? AS UNSIGNED), new_batch_key = ?,
       draft_storage_location = NULL, draft_expires_on = NULL, draft_batch_parameter = NULL, draft_batch_remark = NULL
     WHERE id = CAST(? AS UNSIGNED)`,
    [batchId, group, detailId],
  );
  return batchId;
}

export async function updateStockBalances(
  db: PoolConnection,
  changes: readonly StockBalanceChange[],
  checkUnreserved: boolean,
): Promise<void> {
  const batchChanges = new Map<string, number>();
  const variantChanges = new Map<string, VariantBalanceChange>();
  for (const change of changes) {
    const { batchId, batchStatus, materialVariantId, materialId, quantityChange } = change;
    batchChanges.set(batchId, (batchChanges.get(batchId) ?? 0) + quantityChange);
    if (materialVariantId !== null && materialId !== null) {
      const key = materialVariantId + '/' + batchStatus;
      const previous = variantChanges.get(key);
      variantChanges.set(key, {
        variantId: materialVariantId,
        batchStatus,
        materialId,
        quantityChange: (previous?.quantityChange ?? 0) + quantityChange,
      });
    }
  }
  const batchIds = sortedStockIds(batchChanges.keys());
  if (checkUnreserved) {
    for (const batchId of batchIds) {
      const quantityChange = batchChanges.get(batchId)!;
      if (quantityChange < 0) await assertUnreservedStock(db, batchId, -quantityChange);
    }
  }

  for (const batchId of batchIds) {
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
        '本次扣减数量超过批次可用库存，请核对数量后再确认',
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
