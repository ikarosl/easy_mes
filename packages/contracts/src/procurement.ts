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
