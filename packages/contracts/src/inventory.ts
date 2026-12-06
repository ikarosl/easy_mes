export const inventoryPermissions = {
  view: 'warehouse:inventory:view',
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

export const batchPriceSources = ['manual', 'purchase'] as const;
export type BatchPriceSource = (typeof batchPriceSources)[number];

export const otherInboundPermissions = {
  view: 'warehouse:other-inbounds:view',
  create: 'warehouse:other-inbounds:create',
  update: 'warehouse:other-inbounds:update',
  confirm: 'warehouse:other-inbounds:confirm',
  cancel: 'warehouse:other-inbounds:cancel',
} as const;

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
export const inventoryItemKindLabels = { material: '物料', finished_product: '成品' } as const;

export const inventorySourceTypes = ['other', 'purchase'] as const;
export type InventorySourceType = (typeof inventorySourceTypes)[number];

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

export const inventoryBatchStatuses = ['available', 'frozen', 'disabled'] as const;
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

export const inventoryTransactionDetailTypes = ['inbound_detail', 'outbound_detail'] as const;
export type InventoryTransactionDetailType = (typeof inventoryTransactionDetailTypes)[number];

export const inventoryMaxLines = 50;
export const inventoryMaxQuantity = 99_999_999;
