import type {
  InventoryItemKind as InventoryKind,
  InventoryDirection,
} from '@mes/contracts/inventory';
export type { InventoryKind, InventoryDirection };

export interface StockSearch {
  page?: number;
  pageSize?: number;
  keyword?: string;
  kind?: InventoryKind;
  materialVariantId?: string;
  productId?: string;
  batchId?: string;
  transactionId?: string;
  correctsTransactionId?: string;
  batchStatus?: string;
  positiveAvailableOnly?: boolean;
  status?: string;
}

export interface InventoryPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface InventoryBalance {
  materialVariantId: string;
  code: string;
  name: string;
  unit: string;
  availableQuantity: string;
  otherQuantity: string;
}

export interface InventoryBatch {
  id: string;
  batchCode: string;
  kind: InventoryKind;
  materialVariantId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  batchStatus: string;
  availableQuantity: string;
  otherQuantity: string;
}

export interface InventoryTransaction {
  id: string;
  batchId: string;
  batchCode: string;
  orderId: string;
  orderNo: string;
  lineId: string;
  lineNo: number;
  direction: InventoryDirection;
  quantityChange: number;
  stockStatus: string;
  postedAt: string;
  correctsTransactionId: string | null;
}

export interface InventoryOrder {
  id: string;
  orderNo: string;
  kind: InventoryKind;
  direction: InventoryDirection;
  status: string;
  version: number;
  lineCount: number;
  reason: string;
  remark: string | null;
  createdAt: string;
  createdBy: string;
  confirmedAt: string | null;
  confirmedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
}

export interface InventoryLine {
  id: string;
  lineNo: number;
  materialVariantId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  batchId: string | null;
  batchCode: string | null;
  targetMode: string | null;
  newBatchKey: string | null;
  quantity: number;
  remark: string | null;
  transactionId: string | null;
  correctsTransactionId: string | null;
  purchaseOrderLineId: string | null;
  procurementReceiptLineId: string | null;
}

export interface InventoryItemOption {
  id: string;
  code: string;
  name: string;
  unit: string;
}

export interface InventoryOrderDetail extends InventoryOrder {
  lines: InventoryLine[];
}
