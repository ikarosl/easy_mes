import {
  trackingCardBatchLimit,
  workOrderQuantityMax,
  type TaskStatus,
  type TrackingCardStatus,
  type WorkOrderProductSnapshot,
  type WorkOrderType,
} from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';

export const trackingCardNumberMaxLength = 150;
export const trackingTaskScopes = ['all', 'active'] as const;
export type TrackingTaskScope = (typeof trackingTaskScopes)[number];

export interface TrackingPersonnelSnapshot {
  personnelId: string;
  personnelCode: string;
  personnelName: string;
}

export interface TrackingTask extends WorkOrderProductSnapshot {
  id: string;
  taskNo: string;
  taskType: WorkOrderType;
  workOrderId: string | null;
  workOrderNo: string | null;
  status: TaskStatus;
  plannedQuantity: number;
}

export interface TrackingCard extends WorkOrderProductSnapshot, TrackingPersonnelSnapshot {
  id: string;
  cardNo: string;
  taskId: string;
  taskNo: string;
  taskStatus: TaskStatus;
  workOrderId: string | null;
  workOrderNo: string | null;
  quantity: number;
  status: TrackingCardStatus;
  currentStepId: string | null;
  currentStepName: string | null;
  isAtLastStep: boolean;
  abnormalityCount: number;
  abnormalityLabels: string[];
  activeItemMarkCount: number;
  scrappedItemMarkCount: number;
  cancelledItemMarkCount: number;
  remark: string | null;
  createdBy: string;
  createdAt: string;
  voidReason: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  version: number;
}

export interface TrackingVisit extends TrackingPersonnelSnapshot {
  id: string;
  cardId: string;
  cardNo: string;
  taskId: string;
  taskNo: string;
  stepId: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  productId: string;
  productCode: string;
  productName: string;
  arrivedAt: string;
  arrivedBy: string;
  completedAt: string | null;
  completedBy: string | null;
  reportedQuantity: number | null;
  unit: string | null;
}

export interface TrackingCardDetail extends TrackingCard {
  visits: TrackingVisit[];
}

export interface TrackingReport extends TrackingVisit {
  completedAt: string;
  completedBy: string;
  reportedQuantity: number;
  unit: string;
}

export interface TrackingStep {
  id: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  defaultSopFileId: string | null;
  defaultSopName: string | null;
  overrideSopFileId: string | null;
  overrideSopName: string | null;
  currentCardCount: number;
  completedCardCount: number;
  reportedQuantity: number;
  reportedQuantities: TrackingReportedQuantity[];
}

export interface TrackingReportedQuantity {
  unit: string;
  quantity: number;
}

export interface TrackingWorkbenchSummary {
  totalCardCount: number;
  unusedCardCount: number;
  inProgressCardCount: number;
  completedCardCount: number;
  scrappedCardCount: number;
  voidedCardCount: number;
  abnormalityCount: number;
  availableQuantity: number;
}

export interface TrackingWorkbench {
  task: TrackingTask;
  steps: TrackingStep[];
  summary?: TrackingWorkbenchSummary;
}

export interface TrackingScanResult {
  card: TrackingCardDetail;
  duplicate: boolean;
  completedVisitId: string | null;
}

export interface CreateTrackingCardsResult {
  cards: TrackingCardDetail[];
}

export function assertTrackingQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > workOrderQuantityMax) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '建卡数量须为 1 至 99,999,999 的整数',
    );
  }
}

export function splitTrackingCardQuantities(
  totalQuantity: number,
  quantityPerCard: number,
): number[] {
  assertTrackingQuantity(totalQuantity);
  assertTrackingQuantity(quantityPerCard);
  const count = Math.ceil(totalQuantity / quantityPerCard);
  if (count > trackingCardBatchLimit) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `每批最多建立 ${trackingCardBatchLimit} 张追踪卡，请调整总数量或每盘数量`,
    );
  }
  return Array.from({ length: count }, (_, index) =>
    Math.min(quantityPerCard, totalQuantity - index * quantityPerCard),
  );
}

export function trackingStateConflict(message: string): BusinessRuleError {
  return new BusinessRuleError('conflict', 'PRODUCTION_TRACKING_INVALID_STATE', message);
}

export function trackingCardNotFound(): BusinessRuleError {
  return new BusinessRuleError(
    'not-found',
    'PRODUCTION_TRACKING_CARD_NOT_FOUND',
    '找不到这张追踪卡',
  );
}

export function trackingTaskNotFound(): BusinessRuleError {
  return new BusinessRuleError('not-found', 'PRODUCTION_TASK_NOT_FOUND', '找不到这张生产任务');
}
