import type { BatchPriceSource } from '@mes/contracts/inventory';
import type { PurchaseStockPriceDto } from '../../api/generated/api.schemas';

export const batchPriceSourceLabels = {
  manual: '手动单价',
  purchase: '采购推算价',
} as const satisfies Record<BatchPriceSource, string>;

const priceStatusLabels = {
  calculated: '待定',
  no_inbound: '尚无已入账实收',
  quantity_mismatch: '免收费数超过实收，请核对',
  pending: '计价约定待确认',
  unpriced: '采购报价待定',
} as const satisfies Record<PurchaseStockPriceDto['purchasePriceStatus'], string>;

export function batchUnitPriceLabel(value: string | null, unit: string, empty = '未填写'): string {
  return value === null ? empty : `${value} 元/${unit}`;
}

export function purchaseStockPriceLabel(price: PurchaseStockPriceDto | null): string {
  if (!price) return '未关联采购行';
  return batchUnitPriceLabel(
    price.purchaseUnitPrice,
    price.unit,
    priceStatusLabels[price.purchasePriceStatus],
  );
}

export function batchPurchaseLineLabel(line: PurchaseStockPriceDto): string {
  return [line.purchaseNo, line.variantCode, line.supplierName].join(' · ');
}

export function batchPurchaseLineLocation(line: PurchaseStockPriceDto) {
  return {
    name: 'procurement-orders',
    query: { purchaseOrderId: line.purchaseOrderId, purchaseOrderLineId: line.purchaseOrderLineId },
  };
}
