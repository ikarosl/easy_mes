import type { ProductionTaskItem } from './task-requests';

const taskStatuses = {
  draft: { label: '草稿', type: 'info' },
  pending: { label: '已下达待开工', type: 'primary' },
  doing: { label: '执行中', type: 'primary' },
  completed: { label: '已结束', type: 'success' },
  cancelled: { label: '已取消', type: 'danger' },
} as const satisfies Record<ProductionTaskItem['status'], { label: string; type: string }>;

export const taskTypeMeta = {
  mass_production: { label: '批量生产', type: 'primary' },
  research: { label: '研发任务', type: 'warning' },
} as const satisfies Record<ProductionTaskItem['taskType'], { label: string; type: string }>;

export const taskStatusOptions = Object.entries(taskStatuses).map(([value, { label }]) => ({
  value,
  label,
}));
export const taskStatusMeta = (status: ProductionTaskItem['status']) => taskStatuses[status];
export const typeOfTask = (type: ProductionTaskItem['taskType']) => taskTypeMeta[type];

export function taskOwnerName(task: ProductionTaskItem): string {
  const name = task.ownerName || task.ownerId || '—';
  return task.ownerEnabled === false ? `${name}（已停用）` : name;
}

export function canEditTask(task: ProductionTaskItem): boolean {
  return ['draft', 'pending', 'doing'].includes(task.status);
}

export type TaskCommand = 'release' | 'start' | 'finish' | 'cancel' | 'reopen' | 'correct-product';

export const taskCommands = {
  release: { label: '下达任务', success: '已下达' },
  start: { label: '任务开工', success: '已开工' },
  finish: { label: '结束任务', success: '已结束' },
  cancel: { label: '取消任务', success: '已取消' },
  reopen: { label: '重新打开任务', success: '已重新打开' },
  'correct-product': { label: '更正成品', success: '已更正成品' },
} as const satisfies Record<TaskCommand, { label: string; success: string }>;

export function taskMaterialLabel(status: ProductionTaskItem['materialStatus']): string {
  return status === 'unconfigured' ? '尚未配置用料' : '—';
}

export function primaryTaskCommand(task: ProductionTaskItem): TaskCommand | undefined {
  if (task.status === 'draft') return 'release';
  if (task.status === 'pending') return 'start';
  if (task.status === 'doing') return 'finish';
}

export function canChangeTaskWorkOrder(
  task: Pick<ProductionTaskItem, 'workOrderId' | 'workOrderStatus'>,
): boolean {
  return !task.workOrderId || task.workOrderStatus === 'released';
}

export const maxTaskTextLength = 5000;
