import { defaultKeywordLimit } from './text.js';

import { purchaseOrderPermissions } from './procurement.js';

export const inventoryPermissions = {
  view: 'warehouse:inventory:view',
  viewFinishedProduct: 'warehouse:finished-product-inventory:view',
} as const;

export const inventoryViewPermissions = {
  material: [inventoryPermissions.view],
  finished_product: [inventoryPermissions.view, inventoryPermissions.viewFinishedProduct],
} as const;

export const materialAllocationPermissions = {
  view: 'warehouse:material-allocations:view',
  allocate: 'warehouse:material-allocations:allocate',
  release: 'warehouse:material-allocations:release',
} as const;

export const materialAllocationStatuses = ['allocated', 'issued', 'released'] as const;
export type MaterialAllocationStatus = (typeof materialAllocationStatuses)[number];
export const materialAllocationDisplayStatuses = [
  ...materialAllocationStatuses,
  'pending',
] as const;
export type MaterialAllocationDisplayStatus = (typeof materialAllocationDisplayStatuses)[number];
export const materialAllocationStatusLabels = {
  allocated: '已分配',
  pending: '领料待确认',
  issued: '已出库',
  released: '已释放',
} as const;

export const productionIssuePermissions = {
  view: 'warehouse:production-issues:view',
  create: 'warehouse:production-issues:create',
  confirm: 'warehouse:production-issues:confirm',
  cancel: 'warehouse:production-issues:cancel',
} as const;

export const productionReturnPermissions = {
  view: 'warehouse:production-returns:view',
  create: 'warehouse:production-returns:create',
  confirm: 'warehouse:production-returns:confirm',
  cancel: 'warehouse:production-returns:cancel',
} as const;

export const outputInboundPermissions = {
  view: 'warehouse:output-inbounds:view',
  confirm: 'warehouse:output-inbounds:confirm',
} as const;

export const shipmentPermissions = {
  view: 'warehouse:shipments:view',
  create: 'warehouse:shipments:create',
  update: 'warehouse:shipments:update',
  link: 'warehouse:shipments:link',
} as const;

export const shipmentOutboundPermissions = {
  view: 'warehouse:shipment-outbounds:view',
  create: 'warehouse:shipment-outbounds:create',
  update: 'warehouse:shipment-outbounds:update',
  confirm: 'warehouse:shipment-outbounds:confirm',
  cancel: 'warehouse:shipment-outbounds:cancel',
} as const;

export const shipmentLinkStatuses = ['linked', 'unlinked'] as const;
export const shipmentMaxLength = {
  carrier: 50,
  trackingNo: 100,
  remark: 200,
} as const;

export const purchaseInboundPermissions = {
  view: 'warehouse:purchase-inbounds:view',
  create: 'warehouse:purchase-inbounds:create',
  update: 'warehouse:purchase-inbounds:update',
  confirm: 'warehouse:purchase-inbounds:confirm',
  cancel: 'warehouse:purchase-inbounds:cancel',
} as const;

export const batchPricingPermissions = {
  view: 'warehouse:batch-pricing:view',
  update: 'warehouse:batch-pricing:update',
} as const;

export const batchSupplierMaintenancePermissions = [
  purchaseOrderPermissions.place,
  purchaseInboundPermissions.confirm,
];

export const purchaseInboundRecordPermissions = [
  purchaseInboundPermissions.view,
  purchaseInboundPermissions.confirm,
  purchaseOrderPermissions.place,
];

export const batchPriceSources = ['manual', 'purchase'] as const;
export type BatchPriceSource = (typeof batchPriceSources)[number];

export const otherInboundPermissions = {
  view: 'warehouse:other-inbounds:view',
  create: 'warehouse:other-inbounds:create',
  update: 'warehouse:other-inbounds:update',
  confirm: 'warehouse:other-inbounds:confirm',
  cancel: 'warehouse:other-inbounds:cancel',
} as const;

export const storageLocationNameMaxLength = 100;
export const storageLocationPermissions = {
  manage: 'warehouse:storage-locations:manage',
} as const;
export const storageLocationOptionPermissions = [
  storageLocationPermissions.manage,
  purchaseInboundPermissions.create,
  purchaseInboundPermissions.update,
  purchaseInboundPermissions.confirm,
  otherInboundPermissions.create,
  otherInboundPermissions.update,
  otherInboundPermissions.confirm,
] as const;

const purchaseSourceOrderTypes = ['purchase'] as const;
export type PurchaseSourceOrderType = (typeof purchaseSourceOrderTypes)[number];

export function readablePurchaseSourceOrders(hasPermission: (code: string) => boolean) {
  return hasPermission(purchaseInboundPermissions.view) ? [...purchaseSourceOrderTypes] : [];
}

export const otherOutboundPermissions = {
  view: 'warehouse:other-outbounds:view',
  create: 'warehouse:other-outbounds:create',
  update: 'warehouse:other-outbounds:update',
  confirm: 'warehouse:other-outbounds:confirm',
  cancel: 'warehouse:other-outbounds:cancel',
} as const;

export const inventoryDirections = ['inbound', 'outbound'] as const;
export type InventoryDirection = (typeof inventoryDirections)[number];

export const inventoryItemKinds = ['material', 'finished_product'] as const;
export type InventoryItemKind = (typeof inventoryItemKinds)[number];
export const inventoryItemKindLabels = { material: '物料', finished_product: '产品' } as const;

export const inventorySourceTypes = [
  'other',
  'purchase',
  'production_issue',
  'production_return',
  'production_output',
  'shipment',
] as const;
export type InventorySourceType = (typeof inventorySourceTypes)[number];

export function isProductionStockSource(source: InventorySourceType) {
  return source === 'production_issue' || source === 'production_return';
}

export const inventoryOrderStatuses = [
  'pending',
  'pending_picking',
  'completed',
  'cancelled',
] as const;
export type InventoryOrderStatus = (typeof inventoryOrderStatuses)[number];
export const inventoryOrderStatusLabels = {
  pending: '待确认',
  pending_picking: '待确认',
  completed: '已确认',
  cancelled: '已取消',
} as const;

export const inventoryTargetModes = ['new', 'existing'] as const;
export type InventoryTargetMode = (typeof inventoryTargetModes)[number];
export const inventoryTargetModeLabels = { new: '新建批次', existing: '已有批次' } as const;

export const inventoryBatchUpdateStatuses = ['available', 'frozen'] as const;
export type InventoryBatchUpdateStatus = (typeof inventoryBatchUpdateStatuses)[number];
export const inventoryBatchStatuses = [...inventoryBatchUpdateStatuses, 'disabled'] as const;
export type InventoryBatchStatus = (typeof inventoryBatchStatuses)[number];
export const inventoryBatchStatusLabels = {
  available: '可用',
  frozen: '冻结',
  disabled: '停用',
} as const;

export const inventoryStockStatuses = [
  'available',
  'pending_inspection',
  'frozen',
  'defective',
] as const;
export type InventoryStockStatus = (typeof inventoryStockStatuses)[number];
export const inventoryStockStatusLabels = {
  available: '可用',
  pending_inspection: '待检',
  frozen: '冻结',
  defective: '不良',
} as const;

export const inventoryTransactionDetailTypes = [
  'inbound_detail',
  'outbound_detail',
  'quantity_correction',
] as const;
export type InventoryTransactionDetailType = (typeof inventoryTransactionDetailTypes)[number];

export const inventoryMaxLength = {
  keyword: defaultKeywordLimit,
  batchParameter: 50,
  batchRemark: 200,
  lineRemark: 200,
  orderRemark: 500,
  reason: 200,
} as const;
export const inventoryExpiryWarningDays = 30;
export const inventoryMaxLines = 50;
export const outputInboundLimit = inventoryMaxLines;
export const inventoryMaxQuantity = 99_999_999;
