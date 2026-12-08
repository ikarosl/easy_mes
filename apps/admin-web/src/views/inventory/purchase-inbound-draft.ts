import type {
  InventoryOrderDetailDto,
  PurchaseInboundSourceDto,
} from '../../api/generated/api.schemas';
import { lineQuantityError, newBatchKey } from './inventory-draft';

export interface PurchaseInboundDraftLine {
  key: string;
  id?: string;
  source: PurchaseInboundSourceDto | null;
  quantity?: number;
  remark?: string | null;
}

export interface PurchaseInboundDraft {
  lines: PurchaseInboundDraftLine[];
  remark?: string | null;
}

export function newPurchaseInboundLine(
  source: PurchaseInboundSourceDto | null = null,
): PurchaseInboundDraftLine {
  return { key: newBatchKey(), source };
}

export function purchaseInboundDraftFromOrder(
  order: InventoryOrderDetailDto,
): PurchaseInboundDraft {
  return {
    remark: order.remark,
    lines: order.lines.map((line) => ({
      key: line.id,
      id: line.id,
      source: line.source,
      quantity: line.quantity,
      remark: line.remark,
    })),
  };
}

export function purchaseInboundDraftBody(draft: PurchaseInboundDraft) {
  if (!draft.lines.length) return;
  const lines = [];
  for (const { id, source, quantity, remark } of draft.lines) {
    if (
      !source ||
      (!id && source.isVoided) ||
      quantity === undefined ||
      lineQuantityError(quantity)
    )
      return;
    lines.push({ id, procurementReceiptLineId: source.receiptLineId, quantity, remark });
  }
  return { lines, remark: draft.remark };
}

export function purchaseInboundDifference(
  source: PurchaseInboundSourceDto,
  quantityInDraft: number,
): bigint {
  return BigInt(source.inboundQuantity) + BigInt(quantityInDraft) - BigInt(source.receivedQuantity);
}
