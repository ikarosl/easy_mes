export const workOrderTypes = ['mass_production', 'research'] as const;
export type WorkOrderType = (typeof workOrderTypes)[number];
export const defaultWorkOrderType = 'mass_production' satisfies WorkOrderType;

export const workOrderStatuses = ['draft', 'released', 'completed', 'cancelled', 'closed'] as const;
export type WorkOrderStatus = (typeof workOrderStatuses)[number];

export const workOrderCloseTypes = ['unproduced', 'underproduced', 'completed_archive'] as const;
export type WorkOrderCloseType = (typeof workOrderCloseTypes)[number];

export const taskStatuses = ['draft', 'pending', 'doing', 'completed', 'cancelled'] as const;
export type TaskStatus = (typeof taskStatuses)[number];

export const taskFinishModes = ['normal', 'early'] as const;
export type TaskFinishMode = (typeof taskFinishModes)[number];

export const workOrderTypeLabels = {
  mass_production: '批量生产',
  research: '研发工单',
} as const satisfies Record<WorkOrderType, string>;

export const taskTypeLabels = {
  mass_production: '批量生产',
  research: '研发任务',
} as const satisfies Record<WorkOrderType, string>;

export const workOrderCloseTypeLabels = {
  unproduced: '未生产',
  underproduced: '短产',
  completed_archive: '完工归档',
} as const satisfies Record<WorkOrderCloseType, string>;

export const workOrderStatusLabels = {
  draft: '草稿',
  released: '已下达',
  completed: '已完工',
  cancelled: '已取消',
  closed: '已关闭',
} as const satisfies Record<WorkOrderStatus, string>;

export const taskStatusLabels = {
  draft: '草稿',
  pending: '已下达待开工',
  doing: '执行中',
  completed: '已结束',
  cancelled: '已取消',
} as const satisfies Record<TaskStatus, string>;

export const taskFinishModeLabels = {
  normal: '正常结束',
  early: '提前结束',
} as const satisfies Record<TaskFinishMode, string>;

export const workOrderPermissions = {
  view: 'production:orders:view',
  create: 'production:orders:create',
  update: 'production:orders:update',
  transition: 'production:orders:transition',
} as const;

export const taskPermissions = {
  view: 'production:tasks:view',
  create: 'production:tasks:create',
  update: 'production:tasks:update',
  transition: 'production:tasks:transition',
} as const;

export const workOrderQuantityMax = 99_999_999;
export const workOrderMaxLength = {
  productName: 200,
  productSpec: 255,
  unit: 20,
  customerName: 255,
  externalOrderNo: 100,
  qualityLevel: 50,
  remark: 5000,
  reason: 5000,
  keyword: 100,
} as const;
export const taskTextLimit = 5000;

export interface WorkOrderProductSnapshot {
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
}

export interface WorkOrderTaskProgress {
  draftCount: number;
  pendingCount: number;
  doingCount: number;
  completedCount: number;
  cancelledCount: number;
}

export type WorkOrderAction =
  | { type: 'release' }
  | { type: 'cancel'; reason: string }
  | { type: 'complete' }
  | { type: 'close'; reason: string | null };

export interface TaskSopOverride {
  routeStepId: string;
  sopFileId: string;
}

export type TaskAction =
  | { type: 'release'; stepOverrides?: readonly TaskSopOverride[] }
  | { type: 'start' }
  | { type: 'finish'; mode: TaskFinishMode; reason: string }
  | { type: 'cancel'; reason: string }
  | { type: 'reopen'; reason: string }
  | { type: 'assign-work-order'; workOrderId: string | null; reason: string }
  | { type: 'correct-product'; productId: string; reason: string };
