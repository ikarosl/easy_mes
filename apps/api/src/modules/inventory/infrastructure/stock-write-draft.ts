import { randomUUID } from 'node:crypto';
import {
  inventoryItemKinds,
  inventoryMaxLines,
  inventoryMaxQuantity,
  type InventoryBatchStatus,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
  type InventoryTargetMode,
} from '@mes/contracts/inventory';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { lockStockItems } from '../../product/public.js';
import { readPurchaseInboundReceiptSources } from '../../procurement/receipts/public.js';
import type {
  PurchaseInboundLineInput,
  StockDraftLineInput,
} from '../application/inventory.repository.js';
import {
  invalidStockDraft,
  sortedStockIds,
  stockTables,
  type StockLineRow,
} from './stock-write-shared.js';

interface StockBatchRow extends RowDataPacket {
  batchStatus: InventoryBatchStatus;
  materialVariantId: string | null;
  productId: string | null;
  code: string;
  unit: string;
}

interface StockDraftLine {
  id: string | null;
  itemId: string | null;
  quantity: number;
  batchId: string | null;
  targetMode: InventoryTargetMode;
  newBatchKey?: string | null;
  remark: string | null;
  correctsTransactionId: string | null;
}

export interface StockPreparedLine extends Omit<StockDraftLine, 'itemId' | 'newBatchKey'> {
  batchStatus: InventoryBatchStatus;
  newBatchKey: string | null;
  materialVariantId: string | null;
  materialId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  purchaseOrderLineId: string | null;
  procurementReceiptLineId: string | null;
}

export async function prepareStockLines(
  db: PoolConnection,
  direction: InventoryDirection,
  kind: InventoryItemKind,
  input: StockDraftLineInput[],
  previousLines: StockLineRow[] = [],
  sourceType: InventorySourceType = 'other',
): Promise<StockPreparedLine[]> {
  if (!inventoryItemKinds.includes(kind)) invalidStockDraft('请选择物料或成品类型');
  if (input.length < 1 || input.length > inventoryMaxLines) {
    invalidStockDraft(`库存单据须有 1 至 ${inventoryMaxLines} 条有效明细`);
  }
  const details = input.map((line) => parseStockDraftLine(direction, kind, line));
  const lineIds = details.flatMap((line) => (line.id === null ? [] : [line.id]));
  if (new Set(lineIds).size !== lineIds.length) invalidStockDraft('单据明细 ID 不能重复');
  const batches = await lockStockBatches(
    db,
    details.flatMap((line) => (line.batchId === null ? [] : [line.batchId])),
    sourceType === 'production_return',
  );
  const targets = details.map((line) => {
    const batch = line.batchId === null ? undefined : batches.get(line.batchId);
    const id = stockItemId(kind, line, batch);
    return { line, batch, id };
  });
  const items = await lockStockItems(
    kind,
    targets.map(({ line, id }) => ({
      id,
      requireEnabled:
        (line.targetMode === 'new' && sourceType === 'other') ||
        (sourceType === 'production_issue' && line.correctsTransactionId === null),
    })),
  );
  const previousById = new Map(
    previousLines.filter((line) => line.isRemoved === 0).map((line) => [line.id, line]),
  );
  const groupKeys = new Set(
    [...details, ...previousLines].flatMap((line) => (line.newBatchKey ? [line.newBatchKey] : [])),
  );
  const groups = new Map<string, { itemId: string; unit: string }>();
  return targets.map(({ line, batch, id }): StockPreparedLine => {
    const item = items.get(id);
    if (!item) throw new Error('未取得已核验的库存对象');
    const unit = batch?.unit ?? item.unit;
    const previous = line.id === null ? undefined : previousById.get(line.id);
    let newBatchKey: string | null = null;
    if (line.targetMode === 'new') {
      newBatchKey = chooseStockBatchKey(line, previous, id, unit, groupKeys);
      const existing = groups.get(newBatchKey);
      if (existing && (existing.itemId !== id || existing.unit !== unit)) {
        invalidStockDraft('同一新增批次组必须使用同一精确物料版本或成品及单位');
      }
      groups.set(newBatchKey, { itemId: id, unit });
    }
    return {
      id: line.id,
      batchStatus: batch?.batchStatus ?? 'available',
      quantity: line.quantity,
      batchId: line.batchId,
      targetMode: line.targetMode,
      newBatchKey,
      remark: line.remark,
      correctsTransactionId: line.correctsTransactionId,
      materialId: item.materialId,
      materialVariantId: kind === 'material' ? id : null,
      productId: kind === 'finished_product' ? id : null,
      code: batch?.code ?? item.code,
      name: item.name,
      unit,
      purchaseOrderLineId: null,
      procurementReceiptLineId: null,
    };
  });
}

export async function preparePurchaseInboundLines(
  db: PoolConnection,
  input: PurchaseInboundLineInput[],
  previousLines: StockLineRow[],
): Promise<StockPreparedLine[]> {
  if (input.length < 1 || input.length > inventoryMaxLines) {
    invalidStockDraft(`库存单据须有 1 至 ${inventoryMaxLines} 条有效明细`);
  }
  const previousById = new Map(
    previousLines.filter((line) => line.isRemoved === 0).map((line) => [line.id, line]),
  );
  const newReceiptLineIds = input.flatMap(({ id, procurementReceiptLineId }) => {
    if (!isDatabaseId(procurementReceiptLineId)) invalidStockDraft('请选择有效的到货明细');
    return id === undefined ? [procurementReceiptLineId] : [];
  });
  const receiptLines = await readPurchaseInboundReceiptSources(newReceiptLineIds);
  const sources = input.map(({ id, procurementReceiptLineId }) => {
    if (id !== undefined) {
      const previous = previousById.get(id);
      if (
        !previous ||
        previous.procurementReceiptLineId !== procurementReceiptLineId ||
        previous.purchaseOrderLineId === null ||
        previous.correctsTransactionId !== null
      ) {
        invalidStockDraft('采购入库明细须保留原到货来源，换来源时请新增明细');
      }
      return previous;
    }
    const receiptLine = receiptLines.get(procurementReceiptLineId);
    if (!receiptLine || receiptLine.isVoided) {
      throw new BusinessRuleError(
        'conflict',
        'PURCHASE_INBOUND_SOURCE_UNAVAILABLE',
        '到货行不存在或已作废，请重新选择有效的到货行',
      );
    }
    return receiptLine;
  });
  const prepared = await prepareStockLines(
    db,
    'inbound',
    'material',
    input.map(({ id, quantity, remark }, index) => ({
      id,
      quantity,
      remark,
      materialVariantId: sources[index].materialVariantId,
    })),
    previousLines,
    'purchase',
  );
  return prepared.map((line, index) => {
    const source = sources[index];
    if (line.code !== source.code || line.unit !== source.unit) {
      invalidStockDraft('到货行的物料版本或单位与档案不一致，请核对来源');
    }
    return {
      ...line,
      name: source.name,
      purchaseOrderLineId: source.purchaseOrderLineId,
      procurementReceiptLineId: input[index].procurementReceiptLineId,
    };
  });
}

function chooseStockBatchKey(
  line: StockDraftLine,
  previous: StockLineRow | undefined,
  itemId: string,
  unit: string,
  groupKeys: Set<string>,
): string {
  if (line.newBatchKey) return line.newBatchKey;
  if (
    line.newBatchKey === undefined &&
    previous?.targetMode === 'new' &&
    previous.newBatchKey &&
    (previous.materialVariantId ?? previous.productId) === itemId &&
    previous.unit === unit
  ) {
    return previous.newBatchKey;
  }
  let key = randomUUID();
  while (groupKeys.has(key)) key = randomUUID();
  groupKeys.add(key);
  return key;
}

export async function saveStockLines(
  db: PoolConnection,
  direction: InventoryDirection,
  orderId: string,
  before: StockLineRow[],
  lines: StockPreparedLine[],
): Promise<void> {
  const tables = stockTables[direction];
  const active = new Map(
    before.filter((line) => line.isRemoved === 0).map((line) => [line.id, line]),
  );
  const retained = new Set(lines.flatMap((line) => (line.id === null ? [] : [line.id])));
  for (const id of retained) {
    if (!active.has(id)) invalidStockDraft('明细不属于本单或已移除，请刷新后核对');
  }
  let lineNo = before.at(-1)?.lineNo ?? 0;
  for (const id of active.keys()) {
    if (retained.has(id)) continue;
    await db.execute(`UPDATE ${tables.detail} SET is_removed = 1 WHERE id = CAST(? AS UNSIGNED)`, [
      id,
    ]);
  }
  for (const line of lines) {
    const values = [
      line.batchId,
      line.materialVariantId,
      line.productId,
      line.quantity,
      line.code,
      line.name,
      line.unit,
      line.remark,
      line.correctsTransactionId,
    ];
    const inbound = direction === 'inbound';
    if (inbound) {
      values.push(
        line.targetMode,
        line.newBatchKey,
        line.purchaseOrderLineId,
        line.procurementReceiptLineId,
      );
    }
    if (line.id !== null) {
      await db.execute(
        `UPDATE ${tables.detail}
         SET batch_id = ?, material_variant_id = ?, product_id = ?, quantity = ?,
             item_code_snapshot = ?, item_name_snapshot = ?, unit_snapshot = ?, remark = ?,
             corrects_transaction_id = ?${
               inbound
                 ? `, target_mode = ?, new_batch_key = ?,
             purchase_order_line_id = ?, procurement_receipt_line_id = ?`
                 : ''
             }
         WHERE id = CAST(? AS UNSIGNED)`,
        [...values, line.id],
      );
      continue;
    }
    if (++lineNo > 4_294_967_295) invalidStockDraft('单据行号已达上限，请新建单据');
    await db.execute(
      `INSERT INTO ${tables.detail}
         (${tables.parent}, line_no, batch_id, material_variant_id, product_id, quantity,
          item_code_snapshot, item_name_snapshot, unit_snapshot, remark, corrects_transaction_id
          ${inbound ? ', target_mode, new_batch_key, purchase_order_line_id, procurement_receipt_line_id' : ''})
       VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${inbound ? ', ?, ?, ?, ?' : ''})`,
      [orderId, lineNo, ...values],
    );
  }
}

export function cleanStockText(
  value: string | null | undefined,
  label: string,
  required = false,
): string | null {
  const text = value?.trim() || null;
  if (required && text === null) invalidStockDraft(`${label}不能为空`);
  return text;
}

function parseStockDraftLine(
  direction: InventoryDirection,
  kind: InventoryItemKind,
  line: StockDraftLineInput,
): StockDraftLine {
  const id = optionalStockId(line.id, '明细');
  const materialVariantId = optionalStockId(line.materialVariantId, '物料版本');
  const productId = optionalStockId(line.productId, '成品');
  if (
    (kind === 'material' && productId !== null) ||
    (kind === 'finished_product' && materialVariantId !== null)
  ) {
    invalidStockDraft('库存对象类型须与主单一致');
  }
  const itemId = materialVariantId ?? productId;
  const batchId = optionalStockId(line.batchId, '库存批次');
  const targetMode =
    line.targetMode ?? (direction === 'inbound' && batchId === null ? 'new' : 'existing');
  const newBatchKey = line.newBatchKey === undefined ? undefined : line.newBatchKey?.trim() || null;
  if (line.newBatchKey != null && Array.from(line.newBatchKey).length > 100) {
    invalidStockDraft('新批次分组最多 100 个字符');
  }
  const correctsTransactionId = optionalStockId(line.correctsTransactionId, '原库存流水');
  if (targetMode === 'new') {
    if (
      direction !== 'inbound' ||
      itemId === null ||
      batchId !== null ||
      correctsTransactionId !== null
    ) {
      invalidStockDraft('新批次只能用于普通入库，请选用物料版本或成品');
    }
  } else if (targetMode !== 'existing' || batchId === null || newBatchKey != null) {
    invalidStockDraft('请选择已有库存批次');
  }
  if (
    !Number.isInteger(line.quantity) ||
    line.quantity < 1 ||
    line.quantity > inventoryMaxQuantity
  ) {
    invalidStockDraft(`请输入 1 至 ${inventoryMaxQuantity} 的整数数量`);
  }
  return {
    id,
    itemId,
    batchId,
    targetMode,
    newBatchKey,
    quantity: line.quantity,
    remark: cleanStockText(line.remark, '明细备注'),
    correctsTransactionId,
  };
}

function optionalStockId(id: string | null | undefined, label: string): string | null {
  if (id == null) return null;
  if (!isDatabaseId(id)) invalidStockDraft(`${label} ID 无效`);
  return id;
}

async function lockStockBatches(
  db: PoolConnection,
  ids: string[],
  allowInactive: boolean,
): Promise<Map<string, StockBatchRow>> {
  const batches = new Map<string, StockBatchRow>();
  for (const id of sortedStockIds(ids)) {
    const [[batch]] = await db.execute<StockBatchRow[]>(
      `SELECT batch_status AS batchStatus,
         CAST(material_variant_id AS CHAR) AS materialVariantId, CAST(product_id AS CHAR) AS productId,
         item_code_snapshot AS code, unit_snapshot AS unit
       FROM item_batch WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
      [id],
    );
    if (!batch || (!allowInactive && batch.batchStatus !== 'available')) {
      throw new BusinessRuleError(
        'conflict',
        'STOCK_BATCH_UNAVAILABLE',
        '库存批次不存在、已冻结或已停用，请重新选择批次',
      );
    }
    batches.set(id, batch);
  }
  return batches;
}

function stockItemId(
  kind: InventoryItemKind,
  line: StockDraftLine,
  batch: StockBatchRow | undefined,
): string {
  if (line.targetMode === 'new' && line.itemId !== null) return line.itemId;
  if (!batch) invalidStockDraft('请选择已有库存批次');
  const batchItemId = kind === 'material' ? batch.materialVariantId : batch.productId;
  if (
    !batchItemId ||
    (batch.materialVariantId !== null && batch.productId !== null) ||
    (line.itemId !== null && line.itemId !== batchItemId)
  ) {
    invalidStockDraft('库存批次与单据的精确物料版本或成品不一致');
  }
  return batchItemId;
}
