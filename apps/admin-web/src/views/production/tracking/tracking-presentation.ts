import {
  taskTypeLabels,
  trackingCardStatusLabels,
  trackingResolutionLabels,
  type trackingCardStatuses,
  type trackingItemMarkStatuses,
} from '@mes/contracts/production';
import { formatBeijingDateTime } from '@mes/utils';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type {
  TrackingAbnormality,
  TrackingCardItem,
  TrackingReport,
  TrackingWorkbench,
} from './tracking-requests';

export function trackingTaskLabel(
  task: Pick<TrackingWorkbench['task'], 'taskNo' | 'productName' | 'taskType'>,
): string {
  return [task.taskNo, task.productName, taskTypeLabels[task.taskType]].join(' / ');
}

type CardStatus = (typeof trackingCardStatuses)[number];
const trackingStatusType = {
  unused: 'info',
  in_progress: 'primary',
  completed: 'success',
  scrapped: 'danger',
  voided: 'info',
} as const satisfies Record<CardStatus, string>;

export function trackingCardStatus(
  card: Pick<TrackingCardItem, 'status' | 'requiredStepsCompleted'>,
) {
  if (card.requiredStepsCompleted && card.status === 'in_progress')
    return {
      label: '工序齐全，待产出',
      type: trackingStatusType.in_progress,
    };
  return {
    label: trackingCardStatusLabels[card.status],
    type: trackingStatusType[card.status],
  };
}

export function canUseTrackingCard(
  card: Pick<TrackingCardItem, 'status' | 'taskStatus' | 'quantity'>,
): boolean {
  return (
    card.taskStatus === 'doing' &&
    card.quantity > 0 &&
    (card.status === 'unused' || card.status === 'in_progress')
  );
}

export function canCorrectTrackingScrap(
  card: Pick<TrackingCardItem, 'status' | 'taskStatus'>,
): boolean {
  return (
    card.taskStatus === 'doing' &&
    (card.status === 'unused' || card.status === 'in_progress' || card.status === 'scrapped')
  );
}

export function trackingQuantity(quantity: number | null, unit?: string | null): string {
  return quantity === null ? '—' : formatQuantity(quantity, unit ?? undefined);
}

export function trackingOutputText(
  card: Pick<TrackingCardItem, 'status' | 'quantity' | 'unit'>,
): string {
  if (card.status === 'completed') return trackingQuantity(card.quantity, card.unit);
  return card.status === 'scrapped' ? '整盘报废' : '—';
}

export function reportStepLabel(step: {
  stepOrder?: number | null;
  stepCode: string;
  stepName: string;
}): string {
  const order = step.stepOrder ? `${step.stepOrder}. ` : '';
  return `${order}${step.stepCode} / ${step.stepName}`;
}

export function trackingPersonnelLabel(
  code: string | null | undefined,
  name: string | null | undefined,
): string {
  return [code, name].filter(Boolean).join(' / ') || '—';
}

export function trackingCompletionLabel(kind: TrackingReport['completionKind']): string {
  return kind === 'scrapped' ? '整盘报废' : '已报工';
}

export function trackingScrappedMarkCode({
  markCode,
  currentMarkCode,
}: TrackingAbnormality['scrappedItemMarks'][number]): string {
  return currentMarkCode === markCode
    ? markCode
    : `${currentMarkCode ?? '—'}（选入时 ${markCode}）`;
}

export function trackingTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}

type ItemMarkStatus = (typeof trackingItemMarkStatuses)[number];
const itemMarkStatuses = {
  active: { label: '已绑定', type: 'success' },
  scrapped: { label: '已报废', type: 'danger' },
  cancelled: { label: '已解绑', type: 'info' },
} as const satisfies Record<ItemMarkStatus, { label: string; type: string }>;

export function itemMarkStatus(status: ItemMarkStatus) {
  return itemMarkStatuses[status];
}

export const abnormalityResolutionLabels = trackingResolutionLabels;
export type TrackingCardAction = 'adjust' | 'abnormality' | 'void';
export const trackingActionLabels: Record<TrackingCardAction, string> = {
  adjust: '调整盘量',
  abnormality: '登记随盘异常',
  void: '作废追踪卡',
};
