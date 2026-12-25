import { defaultKeywordLimit } from './text.js';

export const procurementMaxLength = {
  keyword: defaultKeywordLimit,
  supplierName: 100,
  orderRemark: 500,
  pricingNote: 200,
  reason: 200,
  receiptNo: 100,
  handoverEvidence: 100,
  receiptRemark: 500,
  handlingNote: 500,
  inspectionRemark: 500,
  correctionReason: 200,
} as const;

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

export const purchaseOrderHistoryActions = {
  'purchase-order.create': '创建采购草稿',
  'purchase-order.update': '编辑采购草稿',
  'purchase-order.place': '正式下单',
  'purchase-order.cancel': '取消整单',
  'purchase-order.close': '结束整单',
  'purchase-order.close-line': '结束采购行',
  'purchase-order.reopen-line': '恢复采购行',
  'purchase-order.correct-amounts': '更正金额',
  'purchase-order.update-pricing': '登记免收费',
} as const;
export type PurchaseOrderHistoryAction = keyof typeof purchaseOrderHistoryActions;

export const receiptPermissions = {
  view: 'warehouse:receipts:view',
  confirm: 'warehouse:receipts:confirm',
  void: 'warehouse:receipts:void',
  handle: 'warehouse:receipts:handle',
} as const;
export const purchaseReceiptMaxLines = 100;
export const purchaseReceiptMaxQuantity = 99_999_999;

export const incomingInspectionPermissions = {
  view: 'quality:inbound-inspections:view',
  inspect: 'quality:inbound-inspections:inspect',
} as const;
export const incomingInspectionMethods = ['full', 'sampling'] as const;
export const incomingInspectionMethodLabels = { full: '全检', sampling: '抽检' } as const;
export const incomingInspectionQuantityMax = 99_999_999;
