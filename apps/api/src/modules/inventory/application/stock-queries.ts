import type {
  InventoryItemKind as InventoryKind,
  InventoryDirection,
  InventorySourceType,
  shipmentLinkStatuses,
} from '@mes/contracts/inventory';
import type {
  PurchaseInboundReceiptQuery,
  PurchaseInboundReceiptSource,
  PurchaseInboundLineCheck,
} from '../../procurement/receipts/public.js';
import type { PurchaseSourceLine } from '../../procurement/public.js';
export type { InventoryKind, InventoryDirection };

export interface StockSearch {
  page?: number;
  pageSize?: number;
  keyword?: string;
  kind?: InventoryKind;
  materialId?: string;
  productId?: string;
  batchId?: string;
  batchCode?: string;
  exactBatchCode?: string;
  itemKeyword?: string;
  supplierName?: string;
  transactionId?: string;
  purchaseOrderLineId?: string;
  batchStatus?: string;
  forOtherInbound?: boolean;
  positiveAvailableOnly?: boolean;
  positiveAvailableToAllocateOnly?: boolean;
}

export interface InventoryOrderSearch extends Pick<
  StockSearch,
  'page' | 'pageSize' | 'purchaseOrderLineId' | 'batchCode'
> {
  kind: InventoryKind;
  orderNo?: string;
  itemKeyword?: string;
  procurementReceiptLineId?: string;
  receiptNo?: string;
  status?: string;
  shipmentLinkStatus?: (typeof shipmentLinkStatuses)[number];
}

export interface InventoryPage<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface InventoryBalance {
  materialId: string;
  code: string;
  name: string;
  unit: string;
  availableQuantity: string;
  frozenQuantity: string;
  issuable: boolean;
  issuableQuantity: string;
  reservedQuantity: string;
  availableToAllocateQuantity: string;
  outstandingQuantity: string;
  shortageQuantity: string;
}

export interface InventoryMaterialDemandSearch {
  page?: number;
  pageSize?: number;
  workOrderId?: string;
}

export type BatchPurchaseSource = Pick<PurchaseSourceLine, 'purchaseOrderLineId' | 'purchaseNo'>;

export interface BatchDetails {
  storageLocation: string | null;
  expiresOn: string | null;
  batchParameter: string | null;
  batchRemark: string | null;
}

export interface InventoryBatch extends BatchDetails {
  expiryDays: number | null;
  batchPurchaseSource?: BatchPurchaseSource | null;
  hasPurchaseSource?: boolean;
  version: number;
  supplierId: string | null;
  supplierName: string | null;
  id: string;
  batchCode: string;
  kind: InventoryKind;
  materialId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  batchStatus: string;
  bookQuantity: string;
  availableQuantity: string;
  availableToAllocateQuantity: string;
}

export const inventoryBatchHistoryFields = {
  'inventory.batch.status': ['batchStatus'],
  'inventory.batch.details': ['expiresOn', 'storageLocation', 'batchParameter', 'batchRemark'],
} as const;

type BatchHistoryAction = keyof typeof inventoryBatchHistoryFields;

export interface InventoryBatchHistoryField {
  field: (typeof inventoryBatchHistoryFields)[BatchHistoryAction][number];
  before: string | null;
  after: string | null;
}

export interface InventoryBatchHistory {
  id: string;
  createdAt: string;
  actorId: string;
  action: BatchHistoryAction;
  reason: string | null;
  fields: InventoryBatchHistoryField[];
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
  sourceType: InventorySourceType;
  quantityChange: number;
  stockStatus: string;
  postedAt: string;
  correctionId: string | null;
}

export interface ShipmentOutboundInfo {
  taskId: string;
  taskNo: string;
  productId: string;
  shipmentId: string | null;
  shipmentNo: string | null;
  linkedBy: string | null;
  linkedAt: string | null;
  quantity: number;
  unit: string;
}

export interface InventoryOrder {
  id: string;
  orderNo: string;
  kind: InventoryKind;
  direction: InventoryDirection;
  sourceType: InventorySourceType;
  status: string;
  version: number;
  lineCount: number;
  matchedReceiptQuantity?: string;
  shipmentOutbound?: ShipmentOutboundInfo;
  reason: string | null;
  remark: string | null;
  createdAt: string;
  createdBy: string;
  confirmedAt: string | null;
  confirmedBy: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
}

export interface InventoryLine extends BatchDetails {
  receivedAt: string | null;
  id: string;
  lineNo: number;
  materialId: string | null;
  productId: string | null;
  code: string;
  name: string;
  unit: string;
  batchId: string | null;
  batchCode: string | null;
  availableQuantity?: string;
  batchSupplierName: string | null;
  batchPurchaseSource?: BatchPurchaseSource | null;
  targetMode: string | null;
  newBatchKey: string | null;
  quantity: number;
  effectiveQuantity: number | null;
  remark: string | null;
  transactionId: string | null;
  purchaseOrderLineId: string | null;
  procurementReceiptLineId: string | null;
  source: PurchaseInboundSource | null;
  purchaseSource: PurchaseSourceLine | null;
  productionSource: ProductionStockLineSource | null;
  outputSource: OutputInboundSource | null;
}

export interface OutputInboundSource {
  outputId: string;
  taskId: string;
  taskNo: string;
  cardId: string | null;
  cardNo: string | null;
  remark: string | null;
}

export interface OutputInboundCandidate extends OutputInboundSource {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  quantity: number;
  confirmedAt: string;
  version: number;
}

export interface InventoryLineCorrection {
  id: string;
  beforeSource: string | null;
  afterSource: string | null;
  beforeQuantity: number;
  afterQuantity: number;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface ProductionStockLineSource {
  taskId: string;
  taskNo: string;
  workOrderId: string | null;
  workOrderNo: string | null;
  productId: string;
  allocationId: string;
  issueDetailId: string;
  issueOrderId: string;
  issueOrderNo: string;
  issueLineNo: number;
  issuedQuantity: string | null;
  returnedQuantity: string | null;
  netIssuedQuantity: string | null;
}

export type PurchaseInboundSourceQuery = PurchaseInboundReceiptQuery;

export interface PurchaseInboundSource extends PurchaseInboundReceiptSource {
  inboundQuantity: string;
}

export interface PurchaseInboundRecord {
  id: string;
  orderId: string;
  sourceType: 'purchase';
  orderNo: string;
  receiptLineId: string | null;
  receiptId: string | null;
  receiptNo: string | null;
  effectiveQuantity: number;
  batchId: string;
  batchCode: string;
  confirmedAt: string;
}

export interface PurchaseInboundRecordPage extends InventoryPage<PurchaseInboundRecord> {
  batchCount: number;
  cumulativeInboundQuantity: string;
  purchaseLineCheck: PurchaseInboundLineCheck | null;
}

export interface PurchaseSourceOption extends PurchaseSourceLine {
  materialName: string | null;
  cumulativeInboundQuantity: string;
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
