export * from './production-tracking.js';
export * from './production-number.js';

export const dashboardMaxDays = 366;
export const dashboardOutputGroups = ['task', 'day'] as const;
export const dashboardAbnormalityGroups = ['reason', 'step'] as const;
export const dashboardOptionKinds = ['work-orders', 'tasks', 'products'] as const;

export const processStepTypes = ['regular', 'auxiliary'] as const;
export type ProcessStepType = (typeof processStepTypes)[number];
export const processStepTypeLabels = {
  regular: '常规工序',
  auxiliary: '辅助工序',
} as const satisfies Record<ProcessStepType, string>;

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

export const materialRequestKinds = ['initial', 'manual_addition'] as const;
export type MaterialRequestKind = (typeof materialRequestKinds)[number];
export const materialRequestKindLabels = {
  initial: '初始需求',
  manual_addition: '人工追加',
} as const satisfies Record<MaterialRequestKind, string>;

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
  assign: 'production:tasks:assign',
  prepare: 'production:tasks:prepare',
  update: 'production:tasks:update',
  transition: 'production:tasks:transition',
} as const;

export const productionOutputPermissions = {
  confirm: 'production:outputs:confirm',
  revoke: 'production:outputs:revoke',
} as const;

export const productionOutputRemarkLimit = 500;
export function productionOutputNo(id: string): string {
  return `CC${id}`;
}

export const workOrderQuantityMax = 99_999_999;
export const workOrderMaxLength = {
  productName: 50,
  productSpec: 255,
  unit: 20,
  customerName: 255,
  externalOrderNo: 100,
  qualityLevel: 50,
  remark: 5000,
  reason: 5000,
  keyword: 100,
} as const;
export const productModelLimit = 50;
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

export interface ReviewedTaskDemand {
  demandId: string;
  version: number;
}

export type TaskAction =
  | { type: 'release'; routeStepIds?: readonly string[] }
  | {
      type: 'configure-steps';
      routeStepIds: readonly string[];
      orderedRouteStepIds?: readonly string[];
    }
  | { type: 'start' }
  | { type: 'finish'; mode: TaskFinishMode; reason: string; reviewedDemands?: ReviewedTaskDemand[] }
  | { type: 'cancel'; reason: string; reviewedDemands?: ReviewedTaskDemand[] }
  | { type: 'reopen'; reason: string };

export const workOrderHistoryActions = {
  'work-order.create': '创建工单',
  'work-order.update': '编辑工单',
  'work-order.release': '下达工单',
  'work-order.bom.update': '保存工单 BOM 选版',
  'work-order.cancel': '取消工单',
  'work-order.complete': '确认工单完工',
  'work-order.close': '关闭工单',
  'work-order.demo.mass-production.initialize': '初始化演示批量工单',
  'work-order.demo.research.initialize': '初始化演示研发工单',
  'work-order.demo.product.assign': '为演示工单补选成品',
} as const;

export interface TaskStepHistoryItem {
  id: string;
  stepName: string;
  stepCode: string;
  stepOrder: number;
  enabled: boolean;
}

export interface TaskStepHistorySnapshot {
  id: string;
  version: number;
  steps: TaskStepHistoryItem[];
}

export const taskHistoryActions = {
  'production-task.create': '创建任务',
  'production-task.update': '编辑任务',
  'production-task.release': '下达任务',
  'production-task.configure-steps': '调整必做工序',
  'production-task.start': '任务开工',
  'production-task.finish': '结束任务',
  'production-task.cancel': '取消任务',
  'production-task.reopen': '重新打开任务',
  'production-task.assign-work-order': '变更所属工单',
  'production-task.correct-product': '更正成品',
  'production.task.demo.initialize': '初始化演示任务',
} as const;
