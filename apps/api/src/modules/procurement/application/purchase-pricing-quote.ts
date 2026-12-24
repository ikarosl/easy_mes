export interface PurchaseSourceQuery {
  page?: number;
  pageSize?: number;
  purchaseNo?: string;
  purchaseOrderLineId?: string;
  supplierName?: string;
  itemKeyword?: string;
}

export interface PurchaseSourceLine {
  purchaseOrderLineId: string;
  purchaseOrderId: string;
  purchaseNo: string;
  supplierId: string;
  supplierName: string;
  materialId: string;
  materialCode: string;
  unit: string;
}

export interface PurchasePricingQuote extends PurchaseSourceLine {
  taxExclusiveAmount: string | null;
  taxRatePercent: string;
  giftQuantity: string;
}
