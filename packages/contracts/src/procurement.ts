export const purchaseOrderPermissions = {
  view: 'procurement:orders:view',
  create: 'procurement:orders:create',
  update: 'procurement:orders:update',
  place: 'procurement:orders:place',
  cancel: 'procurement:orders:cancel',
  close: 'procurement:orders:close',
  price: 'procurement:orders:price',
} as const;

export const purchaseOrderStatuses = ['draft', 'ordered', 'completed', 'cancelled'] as const;
export const purchaseOrderStatusLabels = {
  draft: '草稿',
  ordered: '已下单',
  completed: '已结束',
  cancelled: '已取消',
} as const;
export const purchaseLineStatusLabels = {
  draft: '草稿',
  open: '进行中',
  closed: '已结束',
  cancelled: '已取消',
} as const;
export const pricingStatuses = ['standard', 'pending', 'confirmed'] as const;
export type PricingStatus = (typeof pricingStatuses)[number];

export const receiptPermissions = {
  view: 'warehouse:receipts:view',
  confirm: 'warehouse:receipts:confirm',
  void: 'warehouse:receipts:void',
  handle: 'warehouse:receipts:handle',
} as const;
export const purchaseReceiptMaxLines = 100;
export const purchaseReceiptMaxQuantity = 99_999_999;
export const purchaseReceiptMaxTextLength = 2_000;

export const incomingInspectionPermissions = {
  view: 'quality:inbound-inspections:view',
  inspect: 'quality:inbound-inspections:inspect',
} as const;
export const incomingInspectionMethods = ['full', 'sampling'] as const;
export const incomingInspectionMethodLabels = { full: '全检', sampling: '抽检' } as const;
export const incomingInspectionQuantityMax = 99_999_999;
export const incomingInspectionTextMaxLength = 4_000;
