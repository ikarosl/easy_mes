import type { PricingStatus } from '@mes/contracts/procurement';

export interface PurchasePricingQuote {
  purchaseOrderLineId: string;
  purchaseOrderId: string;
  purchaseNo: string;
  supplierName: string;
  materialVariantId: string;
  variantCode: string;
  unit: string;
  taxExclusiveAmount: string | null;
  taxRatePercent: string;
  giftQuantity: string;
  pricingStatus: PricingStatus;
}
