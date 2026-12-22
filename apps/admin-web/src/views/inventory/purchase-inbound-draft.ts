import type {
  InventoryBatchDto,
  InventoryOrderDetailDto,
  PurchaseInboundSourceDto,
  PurchaseSourceOptionDto,
} from '../../api/generated/api.schemas';
import {
  inboundFields,
  inboundFieldsBody,
  lineQuantityError,
  newBatchKey,
  type InboundFields,
} from './inventory-draft';

type DraftPurchase = Pick<
  PurchaseSourceOptionDto,
  'purchaseOrderLineId' | 'purchaseNo' | 'supplierName' | 'materialCode' | 'materialName' | 'unit'
>;

type DraftBatch = Pick<
  InventoryBatchDto,
  'id' | 'batchCode' | 'supplierName' | 'code' | 'batchPurchaseSource'
>;

export interface PurchaseInboundDraftLine extends InboundFields {
  purchase: DraftPurchase | null;
  batch: DraftBatch | null;
  key: string;
  id?: string;
  source: PurchaseInboundSourceDto | null;
  quantity?: number;
  remark: string;
}

export interface PurchaseInboundDraft {
  lines: PurchaseInboundDraftLine[];
  remark?: string | null;
}

export function newPurchaseInboundLine(
  source: PurchaseInboundSourceDto | null = null,
): PurchaseInboundDraftLine {
  return {
    ...inboundFields(),
    key: newBatchKey(),
    purchase: source ? purchaseFromReceipt(source) : null,
    source,
    batch: null,
    remark: '',
  };
}

export function purchaseFromReceipt(source: PurchaseInboundSourceDto): DraftPurchase {
  return {
    purchaseOrderLineId: source.purchaseOrderLineId,
    purchaseNo: source.purchaseNo,
    supplierName: source.supplierName,
    materialCode: source.code,
    materialName: source.name,
    unit: source.unit,
  };
}

function purchaseBatchSourceLabel({ batchPurchaseSource }: DraftBatch) {
  return batchPurchaseSource
    ? batchPurchaseSource.purchaseNo + ' · 采购行 ID ' + batchPurchaseSource.purchaseOrderLineId
    : '—';
}

export function purchaseBatchLabel(batch: DraftBatch) {
  return [
    batch.batchCode,
    batch.supplierName ?? '—',
    batch.code,
    purchaseBatchSourceLabel(batch),
  ].join(' · ');
}

export function purchaseInboundDraftFromOrder(
  order: InventoryOrderDetailDto,
): PurchaseInboundDraft {
  return {
    remark: order.remark,
    lines: order.lines.map((line) => ({
      ...inboundFields(line),
      key: line.id,
      id: line.id,
      purchase: line.source
        ? purchaseFromReceipt(line.source)
        : line.purchaseSource && { ...line.purchaseSource, materialName: line.name },
      batch:
        line.batchId && line.batchCode
          ? {
              id: line.batchId,
              batchCode: line.batchCode,
              supplierName: line.batchSupplierName,
              code: line.code,
              batchPurchaseSource: line.batchPurchaseSource,
            }
          : null,
      source: line.source,
      quantity: line.quantity,
      remark: line.remark ?? '',
    })),
  };
}

export function duplicateReceiptLineIds(ids: (string | null | undefined)[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (!id) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return duplicates;
}

export function purchaseInboundDraftBody(draft: PurchaseInboundDraft) {
  if (
    !draft.lines.length ||
    duplicateReceiptLineIds(draft.lines.map((line) => line.source?.receiptLineId)).size
  )
    return;
  const lines = [];
  for (const line of draft.lines) {
    const { id, purchase, source, quantity, remark, batch } = line;
    if (
      !purchase ||
      (source && source.purchaseOrderLineId !== purchase.purchaseOrderLineId) ||
      (!id && source?.isVoided) ||
      quantity === undefined ||
      lineQuantityError(quantity)
    )
      return;
    lines.push({
      ...inboundFieldsBody(line, !!batch),
      id,
      purchaseOrderLineId: purchase.purchaseOrderLineId,
      procurementReceiptLineId: source?.receiptLineId ?? null,
      batchId: batch?.id ?? null,
      quantity,
      remark: remark.trim() || null,
    });
  }
  return { lines, remark: draft.remark };
}

export function purchaseInboundDifference(
  source: PurchaseInboundSourceDto,
  quantityInDraft: number,
): bigint {
  return BigInt(source.inboundQuantity) + BigInt(quantityInDraft) - BigInt(source.receivedQuantity);
}
