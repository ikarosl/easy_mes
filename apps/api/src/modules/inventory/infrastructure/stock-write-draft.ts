import { readPostedBatchPurchases } from './queries/posted-batch-purchases.js';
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
import { toBeijingISOString } from '@mes/utils';
import type { BatchDetails } from '../application/stock-queries.js';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { lockStockItems } from '../../product/public.js';
import {
  lockEligiblePurchasePricingReference,
  readPurchaseSourceLines,
} from '../../procurement/public.js';
import {
  lockValidReceiptLine,
  readPurchaseInboundReceiptSources,
} from '../../procurement/receipts/public.js';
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
  supplierId: string | null;
  batchStatus: InventoryBatchStatus;
  materialId: string | null;
  productId: string | null;
  code: string;
  unit: string;
}

interface StockDraftLine extends BatchDetails {
  receivedAt: string | null;
  id: string | null;
  itemId: string | null;
  quantity: number;
  batchId: string | null;
  targetMode: InventoryTargetMode;
  newBatchKey?: string | null;
  remark: string | null;
}

export interface StockPreparedLine extends Omit<StockDraftLine, 'itemId' | 'newBatchKey'> {
  supplierId: string | null;
  batchStatus: InventoryBatchStatus;
  newBatchKey: string | null;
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
  if (direction === 'inbound' && sourceType === 'other' && batches.size) {
    const owners = await readPostedBatchPurchases(db, [...batches.keys()], true);
    if (owners.size) invalidStockDraft('其他入库不能选采购批次，请重新选择或新建批次');
  }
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
        (line.targetMode === 'new' &&
          (sourceType === 'other' || sourceType === 'production_output')) ||
        sourceType === 'production_issue',
    })),
  );
  const previousById = new Map(
    previousLines.filter((line) => line.isRemoved === 0).map((line) => [line.id, line]),
  );
  const groupKeys = new Set(
    [...details, ...previousLines].flatMap((line) => (line.newBatchKey ? [line.newBatchKey] : [])),
  );
  const groups = new Map<string, { itemId: string; unit: string; details: BatchDetails }>();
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
        invalidStockDraft('同一新增批次组必须使用同一物料或成品及单位');
      }
      if (
        existing &&
        (existing.details.storageLocation !== line.storageLocation ||
          existing.details.expiresOn !== line.expiresOn ||
          existing.details.batchParameter !== line.batchParameter ||
          existing.details.batchRemark !== line.batchRemark)
      )
        invalidStockDraft('同一新批次的有效期至、库位、参数和批次备注须一致');
      groups.set(newBatchKey, { itemId: id, unit, details: line });
    }
    return {
      id: line.id,
      batchStatus: batch?.batchStatus ?? 'available',
      supplierId: batch?.supplierId ?? null,
      receivedAt: line.receivedAt,
      storageLocation: line.storageLocation,
      expiresOn: line.expiresOn,
      batchParameter: line.batchParameter,
      batchRemark: line.batchRemark,
      quantity: line.quantity,
      batchId: line.batchId,
      targetMode: line.targetMode,
      newBatchKey,
      remark: line.remark,
      materialId: kind === 'material' ? id : null,
      productId: kind === 'finished_product' ? id : null,
      code: batch?.code ?? item.code,
      name: item.name,
      unit,
      purchaseOrderLineId: null,
      procurementReceiptLineId: null,
    };
  });
}

export function assertUniqueReceiptLines(
  lines: readonly { procurementReceiptLineId?: string | null }[],
): void {
  const seen = new Set<string>();
  for (const { procurementReceiptLineId: id } of lines) {
    if (id == null) continue;
    if (!isDatabaseId(id)) invalidStockDraft('请选择有效的到货明细');
    if (seen.has(id)) {
      invalidStockDraft(`到货行 ID ${id} 在本单中重复，请只保留一行并核对本次实收数量`);
    }
    seen.add(id);
  }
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
  assertUniqueReceiptLines(input);
  const purchases = await readPurchaseSourceLines(
    input.map((line) => line.purchaseOrderLineId),
    { requirePlacedOrder: true },
  );
  const retainedReceipts = await readPurchaseInboundReceiptSources(
    input.flatMap((line) =>
      line.procurementReceiptLineId &&
      line.id &&
      previousById.get(line.id)?.procurementReceiptLineId === line.procurementReceiptLineId
        ? [line.procurementReceiptLineId]
        : [],
    ),
  );
  for (const line of input) {
    const purchase = purchases.get(line.purchaseOrderLineId);
    if (!purchase) invalidStockDraft('请选择已正式下单的采购行');
    if (!line.procurementReceiptLineId) continue;
    const receipt =
      retainedReceipts.get(line.procurementReceiptLineId) ??
      (await lockValidReceiptLine(db, line.procurementReceiptLineId));
    if (receipt.purchaseOrderLineId !== line.purchaseOrderLineId || receipt.unit !== purchase.unit)
      invalidStockDraft('到货行须属于所选采购行，且物料和单位一致');
  }
  const prepared = await prepareStockLines(
    db,
    'inbound',
    'material',
    input.map((line) => ({
      ...line,
      materialId: purchases.get(line.purchaseOrderLineId)!.materialId,
    })),
    previousLines,
    'purchase',
  );
  for (const [i, line] of prepared.entries()) {
    line.purchaseOrderLineId = input[i].purchaseOrderLineId;
    line.procurementReceiptLineId = input[i].procurementReceiptLineId ?? null;
  }
  await validatePurchaseInboundTargets(db, prepared, purchases);
  return prepared;
}

export async function validatePurchaseInboundForPosting(
  db: PoolConnection,
  lines: StockPreparedLine[],
) {
  const purchaseIds = sortedStockIds(
    lines.flatMap((line) => (line.purchaseOrderLineId ? [line.purchaseOrderLineId] : [])),
  );
  const purchases = new Map<string, { materialId: string; unit: string; supplierId: string }>();
  const closedIds = new Set<string>();
  for (const id of purchaseIds) {
    const target = await lockEligiblePurchasePricingReference(id);
    if (!target)
      invalidStockDraft(
        `采购行 ID ${id} 当前不能入库，整单未入账。请有编辑权限的人员重选进行中的采购行。`,
      );
    if (target.lineStatus === 'closed') closedIds.add(id);
    purchases.set(id, target);
  }
  const closedLines = lines.filter(
    (line) => line.purchaseOrderLineId && closedIds.has(line.purchaseOrderLineId),
  );
  const receipts = await readPurchaseInboundReceiptSources(
    closedLines.flatMap((line) =>
      line.procurementReceiptLineId ? [line.procurementReceiptLineId] : [],
    ),
    { lockReceipts: true },
  );
  for (const { purchaseOrderLineId, procurementReceiptLineId } of closedLines) {
    const receipt = procurementReceiptLineId && receipts.get(procurementReceiptLineId);
    if (!receipt || receipt.isVoided || receipt.purchaseOrderLineId !== purchaseOrderLineId)
      invalidStockDraft(
        `采购行 ID ${purchaseOrderLineId} 已结束，整单未入库。请有编辑权限的人员补选有效到货行，或请采购员恢复该采购行后再确认。`,
      );
  }
  return validatePurchaseInboundTargets(db, lines, purchases);
}

async function validatePurchaseInboundTargets(
  db: PoolConnection,
  lines: StockPreparedLine[],
  purchases: ReadonlyMap<string, { materialId: string; unit: string; supplierId: string }>,
) {
  const batchIds = sortedStockIds(lines.flatMap((line) => (line.batchId ? [line.batchId] : [])));
  const owners = await readPostedBatchPurchases(db, batchIds, true);
  for (const line of lines) {
    const id = line.purchaseOrderLineId;
    const purchase = purchases.get(id ?? '');
    if (!id || !purchase || purchase.materialId !== line.materialId || purchase.unit !== line.unit)
      invalidStockDraft('采购行的物料和单位须与入库行一致');
    if (line.batchId) {
      if (line.supplierId !== purchase.supplierId)
        invalidStockDraft('已有批次的供应商须与采购行一致，请重新选择批次');
      const ids = owners.get(line.batchId);
      if (ids?.size !== 1 || !ids.has(id))
        invalidStockDraft('只能选择同一采购行的采购批次，请重新选择或新建批次');
    } else {
      line.supplierId = purchase.supplierId;
    }
  }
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
    (previous.materialId ?? previous.productId) === itemId &&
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
      line.materialId,
      line.productId,
      line.quantity,
      line.code,
      line.name,
      line.unit,
      line.remark,
    ];
    const inbound = direction === 'inbound';
    if (inbound) {
      values.push(
        line.targetMode,
        line.newBatchKey,
        line.purchaseOrderLineId,
        line.procurementReceiptLineId,
        line.receivedAt?.slice(0, 23).replace('T', ' ') ?? null,
        line.storageLocation,
        line.expiresOn,
        line.batchParameter,
        line.batchRemark,
      );
    }
    if (line.id !== null) {
      await db.execute(
        `UPDATE ${tables.detail}
         SET batch_id = ?, material_id = ?, product_id = ?, quantity = ?,
             item_code_snapshot = ?, item_name_snapshot = ?, unit_snapshot = ?, remark = ?${
               inbound
                 ? `, target_mode = ?, new_batch_key = ?,
             purchase_order_line_id = ?, procurement_receipt_line_id = ?, received_at = ?,
             draft_storage_location = ?, draft_expires_on = ?, draft_batch_parameter = ?, draft_batch_remark = ?`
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
         (${tables.parent}, line_no, batch_id, material_id, product_id, quantity,
          item_code_snapshot, item_name_snapshot, unit_snapshot, remark
          ${
            inbound
              ? `, target_mode, new_batch_key, purchase_order_line_id, procurement_receipt_line_id, received_at,
          draft_storage_location, draft_expires_on, draft_batch_parameter, draft_batch_remark`
              : ''
          })
       VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?, ?, ?, ?, ?, ?${inbound ? ', ?, ?, ?, ?, ?, ?, ?, ?, ?' : ''})`,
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
  const materialId = optionalStockId(line.materialId, '物料');
  const productId = optionalStockId(line.productId, '成品');
  if (
    (kind === 'material' && productId !== null) ||
    (kind === 'finished_product' && materialId !== null)
  ) {
    invalidStockDraft('库存对象类型须与主单一致');
  }
  const itemId = materialId ?? productId;
  const batchId = optionalStockId(line.batchId, '库存批次');
  const targetMode =
    line.targetMode ?? (direction === 'inbound' && batchId === null ? 'new' : 'existing');
  const newBatchKey = line.newBatchKey === undefined ? undefined : line.newBatchKey?.trim() || null;
  if (line.newBatchKey != null && Array.from(line.newBatchKey).length > 100) {
    invalidStockDraft('新批次分组最多 100 个字符');
  }
  if (targetMode === 'new') {
    if (direction !== 'inbound' || itemId === null || batchId !== null) {
      invalidStockDraft('新批次只能用于入库，请选用物料或成品');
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
  if (
    targetMode === 'existing' &&
    (line.storageLocation != null ||
      line.expiresOn != null ||
      line.batchParameter != null ||
      line.batchRemark != null)
  ) {
    invalidStockDraft('已有批次的资料请在库存批次详情维护');
  }
  if (direction === 'outbound' && line.receivedAt != null)
    invalidStockDraft('出库行不能填写实际入库时间');
  return {
    receivedAt: direction === 'inbound' ? toBeijingISOString(line.receivedAt ?? Date.now()) : null,
    storageLocation: cleanStockText(line.storageLocation, '库位'),
    expiresOn: line.expiresOn ?? null,
    batchParameter: cleanStockText(line.batchParameter, '参数'),
    batchRemark: cleanStockText(line.batchRemark, '批次备注'),
    id,
    itemId,
    batchId,
    targetMode,
    newBatchKey,
    quantity: line.quantity,
    remark: cleanStockText(line.remark, '明细备注'),
  };
}

function optionalStockId(id: string | null | undefined, label: string): string | null {
  if (id == null) return null;
  if (!isDatabaseId(id)) invalidStockDraft(`${label} ID 无效`);
  return id;
}

export async function lockStockBatches(
  db: PoolConnection,
  ids: string[],
  allowInactive: boolean,
): Promise<Map<string, StockBatchRow>> {
  const batches = new Map<string, StockBatchRow>();
  for (const id of sortedStockIds(ids)) {
    const [[batch]] = await db.execute<StockBatchRow[]>(
      `SELECT batch_status AS batchStatus, CAST(supplier_id AS CHAR) AS supplierId,
         CAST(material_id AS CHAR) AS materialId, CAST(product_id AS CHAR) AS productId,
         item_code_snapshot AS code, unit_snapshot AS unit
       FROM item_batch WHERE id = CAST(? AS UNSIGNED) FOR UPDATE`,
      [id],
    );
    if (!batch || (!allowInactive && batch.batchStatus !== 'available')) {
      throw new BusinessRuleError(
        'conflict',
        'STOCK_BATCH_UNAVAILABLE',
        '库存批次不存在、已冻结或已停用，请先核对批次状态',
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
  const batchItemId = kind === 'material' ? batch.materialId : batch.productId;
  if (
    !batchItemId ||
    (batch.materialId !== null && batch.productId !== null) ||
    (line.itemId !== null && line.itemId !== batchItemId)
  ) {
    invalidStockDraft('库存批次与单据的物料或成品不一致');
  }
  return batchItemId;
}
