import { calculatePurchaseLineAmount } from '@mes/utils/procurement-amount';
import type { PurchaseDraftLineDto, PurchaseLineDto } from '../../api/generated/api.schemas';

export interface PurchaseOption {
  id: string;
  label: string;
  unit?: string;
}

export interface PurchaseQuoteFields {
  taxExclusiveAmount: string;
  taxInclusiveAmount: string;
  taxRatePercent: string;
  manualTotalAmount: string;
}

export interface DraftLine {
  key: number;
  material: PurchaseOption | null;
  origin: PurchaseOption | null;
  plannedQuantity: string;
  quote: PurchaseQuoteFields;
}

export type PurchaseAction =
  | 'place'
  | 'cancel'
  | 'close'
  | 'close-line'
  | 'reopen-line'
  | 'correct-amounts'
  | 'update-pricing';

export const purchaseQuoteFields = [
  { field: 'taxExclusiveAmount', label: '无税单价', width: 118 },
  { field: 'taxInclusiveAmount', label: '含税单价', width: 118 },
  { field: 'taxRatePercent', label: '税率 %', width: 95 },
  { field: 'manualTotalAmount', label: '手填总额', width: 118 },
] as const;

export function purchaseMaterialLabel(item: {
  materialName: string | null;
  variantCode: string;
}): string {
  return [item.materialName, item.variantCode].filter(Boolean).join(' / ');
}

export function purchaseQuote(line?: PurchaseLineDto): PurchaseQuoteFields {
  return {
    taxExclusiveAmount: line?.taxExclusiveAmount ?? '',
    taxInclusiveAmount: line?.taxInclusiveAmount ?? '',
    taxRatePercent: line?.taxRatePercent ?? '13',
    manualTotalAmount: line?.totalAmountSource === 'manual' ? (line.totalAmount ?? '') : '',
  };
}

export function draftLine(key: number, line?: PurchaseLineDto): DraftLine {
  return {
    key,
    material: line
      ? { id: line.materialVariantId, label: purchaseMaterialLabel(line), unit: line.unit }
      : null,
    origin: line?.originOrderLineId
      ? { id: line.originOrderLineId, label: line.originPurchaseNo ?? line.originOrderLineId }
      : null,
    plannedQuantity: line ? String(line.plannedQuantity) : '',
    quote: purchaseQuote(line),
  };
}

export function calculateDraftQuote(plannedQuantity: string | number, quote: PurchaseQuoteFields) {
  return calculatePurchaseLineAmount({ plannedQuantity, ...quote });
}

export function orderDraftPayload(lines: DraftLine[]): PurchaseDraftLineDto[] {
  if (!lines.length) throw new Error('请至少添加一条采购明细。');
  const variants = new Set<string>();
  return lines.map((line, index) => {
    if (!line.material) throw new Error(`第 ${index + 1} 行请选择物料版本。`);
    if (variants.has(line.material.id)) throw new Error(`第 ${index + 1} 行物料版本重复。`);
    variants.add(line.material.id);
    try {
      const amount = calculateDraftQuote(line.plannedQuantity, line.quote);
      return {
        materialVariantId: line.material.id,
        plannedQuantity: Number(line.plannedQuantity),
        originOrderLineId: line.origin?.id ?? null,
        taxExclusiveAmount: amount.taxExclusiveAmount,
        taxInclusiveAmount: amount.taxInclusiveAmount,
        taxRatePercent: amount.taxRatePercent,
        manualTotalAmount: amount.manualTotalAmount,
      };
    } catch (cause) {
      if (cause instanceof RangeError) throw new Error(`第 ${index + 1} 行${cause.message}。`);
      throw cause;
    }
  });
}

export function previewPlanTotal(quantity: string | number, quote: PurchaseQuoteFields): string {
  try {
    return calculateDraftQuote(quantity, quote).totalAmount ?? '待定';
  } catch {
    return '—';
  }
}
