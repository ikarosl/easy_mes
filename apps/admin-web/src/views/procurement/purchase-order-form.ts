import {
  calculatePurchaseLineAmount,
  PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT,
} from '@mes/utils/procurement-amount';
import type { PurchaseDraftLineDto, PurchaseLineDto } from '../../api/generated/api.schemas';

const maxPurchaseId = '18446744073709551615';

export function locatedId(id: unknown): string | undefined {
  return typeof id === 'string' &&
    /^[1-9][0-9]{0,19}$/.test(id) &&
    (id.length < maxPurchaseId.length || id <= maxPurchaseId)
    ? id
    : undefined;
}

export function purchaseIdError(input: string): string {
  const id = input.trim();
  if (!id || locatedId(id)) return '';
  if (id.length > maxPurchaseId.length) return '最多 20 位，请核对后再查询。';
  return `请输入 1 至 ${maxPurchaseId} 的整数。`;
}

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

export function purchaseMaterialLabel(item: {
  materialName: string | null;
  materialCode: string;
}): string {
  return [item.materialName, item.materialCode].filter(Boolean).join(' / ');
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
      ? { id: line.materialId, label: purchaseMaterialLabel(line), unit: line.unit }
      : null,
    plannedQuantity: line ? String(line.plannedQuantity) : '',
    quote: purchaseQuote(line),
  };
}

export function orderDraftPayload(lines: DraftLine[]): PurchaseDraftLineDto[] {
  if (!lines.length) throw new Error('请至少添加一条采购明细。');
  const materialIds = new Set<string>();
  return lines.map((line, index) => {
    if (!line.material) throw new Error(`第 ${index + 1} 行请选择物料。`);
    if (materialIds.has(line.material.id)) throw new Error(`第 ${index + 1} 行物料重复。`);
    materialIds.add(line.material.id);
    try {
      const amount = calculatePurchaseLineAmount({
        plannedQuantity: line.plannedQuantity,
        ...line.quote,
      });
      return {
        materialId: line.material.id,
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
