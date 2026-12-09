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
}
