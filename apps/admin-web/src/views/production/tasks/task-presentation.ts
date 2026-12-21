import {
  taskStatuses,
  taskStatusLabels,
  taskTypeLabels,
  type TaskAction,
  type TaskStatus,
  type WorkOrderType,
} from '@mes/contracts/production';
import type { ProductionTaskItem } from './task-requests';
import { showWorkOrderControls } from '../work-order-visibility';

const taskStatusTags = {
  draft: 'info',
  pending: 'primary',
  doing: 'primary',
  completed: 'success',
  cancelled: 'danger',
} as const satisfies Record<TaskStatus, string>;

const taskTypeTags = {
  mass_production: 'primary',
  research: 'warning',
} as const satisfies Record<WorkOrderType, string>;

export const taskStatusOptions = taskStatuses.map((value) => ({
  value,
  label: taskStatusLabels[value],
}));
export const taskStatusMeta = (status: TaskStatus) => ({
  label: taskStatusLabels[status],
  type: taskStatusTags[status],
});
export function taskStage(task: ProductionTaskItem) {
  return task.status === 'draft'
    ? task.ownerId
      ? '待技术准备'
      : '待分派'
    : taskStatusLabels[task.status];
}
export const typeOfTask = (type: WorkOrderType) => ({
  label: taskTypeLabels[type],
  type: taskTypeTags[type],
});

export function taskOwnerName(task: ProductionTaskItem): string {
  if (!task.ownerId) return '未分派';
  const name = task.ownerName || task.ownerId || '—';
  return task.ownerEnabled === false ? `${name}（已停用）` : name;
}

export function taskProductLabel(task: ProductionTaskItem): string {
  if (!task.productId) return task.status === 'draft' ? '待关联' : '—';
  return [task.productCode, task.productName].join(' / ');
}

export function canEditTaskPlan(task: ProductionTaskItem): boolean {
  return ['draft', 'pending', 'doing'].includes(task.status) && canChangeTaskWorkOrder(task);
}

export function canOpenTaskEditor(task: ProductionTaskItem): boolean {
  if (!showWorkOrderControls && task.status === 'completed' && task.workOrderId) return false;
  return task.status !== 'cancelled' && canChangeTaskWorkOrder(task);
}

export type TaskCommand = Exclude<TaskAction['type'], 'configure-steps'>;

export const taskCommands = {
  release: { label: '下达任务', success: '已下达' },
  start: { label: '任务开工', success: '已开工' },
  finish: { label: '结束任务', success: taskStatusLabels.completed },
  cancel: { label: '取消任务', success: taskStatusLabels.cancelled },
  reopen: { label: '重新打开任务', success: '已重新打开' },
} as const satisfies Record<TaskCommand, { label: string; success: string }>;

export function taskMaterialLabel(status: ProductionTaskItem['materialStatus']): string {
  return (
    {
      unconfigured: '尚未配置用料',
      requested: '有待领用料',
      closed: '需求已关闭',
    }[status] ?? '—'
  );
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
