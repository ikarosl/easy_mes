import { formatBeijingDateTime, toBeijingDateString } from '@mes/utils';
import type { WorkOrderDetailDto, WorkOrderItemDto } from '../../../api/generated/api.schemas';

const orderStatus = {
  draft: { label: '草稿', type: 'info' },
  released: { label: '已下达', type: 'primary' },
  doing: { label: '生产中', type: 'primary' },
  completed: { label: '已完工', type: 'success' },
  closed: { label: '已关闭', type: 'info' },
  cancelled: { label: '已取消', type: 'danger' },
} as const satisfies Record<WorkOrderItemDto['status'], { label: string; type: string }>;

export const orderStatusMeta = (status: WorkOrderItemDto['status']) => orderStatus[status];
export const orderStatusOptions = Object.entries(orderStatus).map(([value, { label }]) => ({
  value,
  label,
}));

export const orderTypes = {
  mass_production: { label: '批量生产', type: 'primary' },
  research: { label: '研发工单', type: 'warning' },
} as const satisfies Record<WorkOrderItemDto['orderType'], { label: string; type: string }>;

export const orderTypeMeta = (type: WorkOrderItemDto['orderType']) => orderTypes[type];

const closeTypes = {
  unproduced: '未生产',
  underproduced: '短产',
  completed_archive: '完工归档',
} satisfies Record<NonNullable<WorkOrderDetailDto['closeType']>, string>;

export function formatCloseType(type: WorkOrderDetailDto['closeType']): string {
  return type ? closeTypes[type] : '—';
}

const quantityFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

export function formatQuantity(quantity: number, unit?: string): string {
  const formatted = quantityFormatter.format(quantity);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function plannedOutputGapText(gap: number, unit: string): string {
  if (gap > 0) return `缺口 ${formatQuantity(gap, unit)}`;
  if (gap < 0) return `超出 ${formatQuantity(-gap, unit)}`;
  return '已达计划';
}

export function formatOrderTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}

export function orderDeadline(order: WorkOrderItemDto) {
  const { status, planEndDate } = order;
  if (status === 'completed' || status === 'closed' || status === 'cancelled') {
    return { label: '已结束', tone: 'muted' };
  }

  const today = toBeijingDateString(new Date());
  const difference = (Date.parse(planEndDate) - Date.parse(today)) / 86_400_000;
  if (difference < 0) return { label: `已逾期 ${-difference} 天`, tone: 'overdue' };
  if (difference === 0) return { label: '今天到期', tone: 'warning' };
  return { label: `剩余 ${difference} 天`, tone: 'normal' };
}

export function formatOwner(order: WorkOrderItemDto): string {
  const name = order.ownerName || order.workOrderOwnerId;
  if (!name) return '—';
  return order.ownerEnabled === false ? `${name}（已停用）` : name;
}
