export interface ReceiptSearchQuery {
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface ReceiptQuery extends ReceiptSearchQuery {
  receiptNo?: string;
  voided?: boolean;
  purchaseOrderLineId?: string;
}

export interface ReceiptPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReceiptSummary {
  id: string;
  receiptNo: string;
  purchaseOrderId: string;
  purchaseNo: string;
  supplierName: string;
  receivedAt: string;
  isVoided: boolean;
  lineCount: number;
}

export interface ReceiptMatchedLine {
  receiptLineId: string;
  receivedQuantity: number;
  unit: string;
}

export interface ReceiptListItem extends ReceiptSummary {
  matchedLine?: ReceiptMatchedLine;
}

export type ReceiptSource = Pick<ReceiptSummary, 'purchaseNo'> & Pick<ReceiptLine, 'materialName'>;

export interface PurchaseReceiptPage extends ReceiptPage<ReceiptListItem> {
  source?: ReceiptSource | null;
}

export interface ReceiptLine {
  id: string;
  receiptId: string;
  purchaseOrderLineId: string;
  lineNo: number;
  materialName: string;
  materialCode: string;
  variantCode: string;
  unit: string;
  receivedQuantity: number;
  version: number;
}

export interface ReceiptHandling {
  id: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface ReceiptDetail extends ReceiptSummary {
  handoverEvidence: string | null;
  remark: string | null;
  createdBy: string;
  createdAt: string;
  voidReason: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  version: number;
  lines: (ReceiptLine & {
    cumulativeInboundQuantity: string;
    inboundOrderCount?: number;
    singleInboundOrderNo?: string;
  })[];
}

export interface ReceiptLineLocation {
  receiptId: string;
  receiptLineId: string;
}

export interface ReceiptPurchaseOrderOption {
  id: string;
  purchaseNo: string;
  supplierName: string;
  status: 'ordered' | 'completed';
  lineCount: number;
  version: number;
}

export interface ReceiptPurchaseOrderLine {
  id: string;
  lineNo: number;
  materialName: string;
  materialCode: string;
  variantCode: string;
  unit: string;
  plannedQuantity: number;
  receivedQuantity: string;
  status: 'open' | 'closed';
  canReceive: boolean;
  version: number;
}

export interface ReceiptPurchaseOrderDetail extends ReceiptPurchaseOrderOption {
  lines: ReceiptPurchaseOrderLine[];
}

export interface ReceiptInspectionSource extends Omit<ReceiptSummary, 'id' | 'lineCount'> {
  receiptId: string;
  receiptLineId: string;
  purchaseOrderLineId: string;
  materialName: string;
  materialCode: string;
  variantCode: string;
  unit: string;
  receivedQuantity: number;
  voidReason: string | null;
}

export interface PurchaseInboundReceiptQuery extends ReceiptSearchQuery {
  receiptId?: string;
  receiptLineId?: string;
  purchaseOrderLineId?: string;
}

export interface PurchaseInboundReceiptSource extends Omit<ReceiptSummary, 'id' | 'lineCount'> {
  receiptId: string;
  receiptLineId: string;
  purchaseOrderLineId: string;
  materialVariantId: string;
  code: string;
  name: string;
  unit: string;
  receivedQuantity: number;
}

export interface ConfirmReceiptInput {
  purchaseOrderId: string;
  purchaseOrderVersion: number;
  receivedAt: string;
  handoverEvidence?: string | null;
  remark?: string | null;
  lines: {
    purchaseOrderLineId: string;
    version: number;
    receivedQuantity: number;
    freeReplacement?: boolean;
  }[];
}

export interface VoidReceiptInput {
  version: number;
  reason: string;
  lines: { receiptLineId: string; version: number }[];
}
