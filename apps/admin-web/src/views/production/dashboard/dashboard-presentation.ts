import { toBeijingDateString } from '@mes/utils';
import type { DashboardScheduleItemDto } from '../../../api/generated/api.schemas';
import { taskStatusMeta } from '../tasks/task-presentation';
export const flowModes = ['current', 'period'] as const;
export type FlowMode = (typeof flowModes)[number];
export const flowModeLabels = { current: '当前在制', period: '期间流转' };
export function beijingDate(value = Date.now()) {
  return toBeijingDateString(value);
}
export const dayMilliseconds = 86400000;

export function dateValue(value: string): number {
  return Date.parse(value.slice(0, 10) + 'T00:00:00+08:00');
}
export function shiftDate(date: string, days: number): string {
  return beijingDate(dateValue(date) + days * dayMilliseconds);
}
export function quantity(value: string | number): string {
  return Number(value).toLocaleString('zh-CN');
}
export function taskStatus(item: DashboardScheduleItemDto): string {
  return item.status ? taskStatusMeta(item.status).label : '未建任务';
}
export function taskScheduleDelay(
  item: DashboardScheduleItemDto,
  now: number,
): { label: string; overdueFrom: number } | undefined {
  if (!item.status || item.status === 'cancelled' || !item.planEndDate) return;

  const finished = item.status === 'completed';
  const through = finished ? Date.parse(item.endedAt ?? '') : now;
  if (!Number.isFinite(through)) return;

  const overdueDays =
    (dateValue(beijingDate(through)) - dateValue(item.planEndDate)) / dayMilliseconds;
  if (overdueDays > 0) {
    return {
      label: `${finished ? '延期结束' : '延期'} ${overdueDays} 天`,
      overdueFrom: dateValue(item.planEndDate) + dayMilliseconds,
    };
  }
}
export function dwell(arrival: string | null, asOf: string): string {
  if (!arrival) return '暂无到站记录';
  const minutes = Math.max(0, Math.floor((Date.parse(asOf) - Date.parse(arrival)) / 60000));
  if (minutes < 60) return `${minutes}分钟`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}小时${minutes % 60}分`;
  return `${Math.floor(minutes / 1440)}天${Math.floor((minutes % 1440) / 60)}小时`;
}
