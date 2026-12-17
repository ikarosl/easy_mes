import {
  calculatePurchaseLineAmount,
  PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
} from '@mes/utils/procurement-amount';
import type { PurchaseDraftLineDto, PurchaseLineDto } from '../../api/generated/api.schemas';

export function giftQuantityWarning(
  plannedQuantity: number,
  giftQuantity: string,
  billableQuantity: string | null,
): string {
  if (billableQuantity === null) return '免收费数量超过已入库数量，请核对。';
  if (BigInt(giftQuantity) > 0n && BigInt(billableQuantity) < BigInt(plannedQuantity))
    return '扣除免收费数量后，计价数量低于计划采购量，请核对。';
  return '';
}

export interface PurchaseOption {
  id: string;
  label: string;
  unit?: string;
}

export interface PurchaseQuoteFields {
  taxExclusiveAmount: string;
  taxRatePercent: string;
}

export interface DraftLine {
  key: number;
  material: PurchaseOption | null;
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
  { field: 'taxExclusiveAmount', label: '无税单价', width: 132, input: { step: '0.01' } },
  {
    field: 'taxRatePercent',
    label: '税率 %',
    width: 130,
    input: {
      max: 100,
      decimalPlaces: 4,
      emptyValue: PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
    },
  },
] as const;

type PurchaseMaterial = Pick<PurchaseLineDto, 'materialCode' | 'variantCode' | 'demandSources'>;
export function purchaseLineCode(item: PurchaseMaterial): string {
  return item.demandSources?.length ? item.materialCode : item.variantCode;
}
export function purchaseMaterialLabel(
  item: PurchaseMaterial & { materialName: string | null },
): string {
  return [item.materialName, purchaseLineCode(item)].filter(Boolean).join(' / ');
}

export function purchaseQuote(line?: PurchaseLineDto): PurchaseQuoteFields {
  return {
    taxExclusiveAmount: line?.taxExclusiveAmount ?? '',
    taxRatePercent: line?.taxRatePercent ?? PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
  };
}

export function draftLine(key: number, line?: PurchaseLineDto): DraftLine {
  return {
    key,
    material: line
      ? { id: line.materialVariantId, label: purchaseMaterialLabel(line), unit: line.unit }
      : null,
    plannedQuantity: line ? String(line.plannedQuantity) : '',
    quote: purchaseQuote(line),
  };
}

export function orderDraftPayload(lines: DraftLine[]): PurchaseDraftLineDto[] {
  if (!lines.length) throw new Error('请至少添加一条采购明细。');
  const variants = new Set<string>();
  return lines.map((line, index) => {
    if (!line.material) throw new Error(`第 ${index + 1} 行请选择物料版本。`);
    if (variants.has(line.material.id)) throw new Error(`第 ${index + 1} 行物料版本重复。`);
    variants.add(line.material.id);
    try {
      const amount = calculatePurchaseLineAmount({
        plannedQuantity: line.plannedQuantity,
        ...line.quote,
      });
      return {
        materialVariantId: line.material.id,
        plannedQuantity: Number(line.plannedQuantity),
        taxExclusiveAmount: amount.taxExclusiveAmount,
        taxRatePercent: amount.taxRatePercent,
      };
    } catch (cause) {
      if (cause instanceof RangeError) throw new Error(`第 ${index + 1} 行${cause.message}。`);
      throw cause;
    }
  });
}
