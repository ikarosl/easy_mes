import {
  trackingCardBatchLimit,
  workOrderQuantityMax,
  type TaskStatus,
  type TrackingCardStatus,
  type WorkOrderProductSnapshot,
  type WorkOrderType,
} from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';

export { trackingCardNumberMaxLength } from '@mes/contracts/production';
export const trackingCardAuditActions = {
  create: 'production.tracking.card.create',
  createBulk: 'production.tracking.card.create_bulk',
  scan: 'production.tracking.card.scan',
  void: 'production.tracking.card.void',
} as const;
export const trackingVisitAuditActions = {
  assignOperator: 'production.tracking.visit.assign_operator',
  complete: 'production.tracking.visit.complete',
  correctReport: 'production.tracking.visit.correct_report',
} as const;
export const trackingCompletionKinds = ['reported', 'scrapped'] as const;
export type TrackingCompletionKind = (typeof trackingCompletionKinds)[number];
export const trackingTaskScopes = ['all', 'active', 'auxiliary'] as const;
export type TrackingTaskScope = (typeof trackingTaskScopes)[number];
export const trackingWorkbenchStatistics = ['none', 'steps', 'all'] as const;
export type TrackingWorkbenchStatistics = (typeof trackingWorkbenchStatistics)[number];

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

export type TrackingTaskOption = Pick<
  TrackingTask,
  'id' | 'taskNo' | 'taskType' | 'productName' | 'status'
>;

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
  currentStepCompleted: boolean;
  requiredStepsCompleted: boolean;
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

export interface ReportQuantities {
  inputQuantity: number;
  scrapQuantity: number;
}

export interface TrackingVisit extends TrackingPersonnelSnapshot, ReportQuantities {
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
  operatorId: string | null;
  operatorCode: string | null;
  operatorName: string | null;
  reportLeaderId: string | null;
  reportLeaderCode: string | null;
  reportLeaderName: string | null;
  arrivedAt: string;
  arrivedBy: string;
  completedAt: string | null;
  completedBy: string | null;
  completionKind: TrackingCompletionKind | null;
  reportedQuantity: number | null;
}

export interface TrackingCardDetail extends TrackingCard {
  voidBlockedReason: string | null;
  visits: TrackingVisit[];
}

interface TrackingCardVoidState {
  taskType: WorkOrderType;
  taskStatus: TaskStatus;
  status: TrackingCardStatus;
  quantity: number;
  currentStepId: string | null;
  visitCount: number;
  hasAutomaticFirstArrival: boolean;
  hasCompletedVisit: boolean;
  hasAbnormality: boolean;
  hasQuantityAdjustment: boolean;
}

export function getTrackingCardVoidBlockedReason(state: TrackingCardVoidState): string | null {
  if (state.taskType !== 'mass_production') return '批量任务才可办理追踪卡';
  if (state.taskStatus !== 'doing') return '请在任务执行中办理追踪卡';
  if (state.status === 'voided') return '这张追踪卡已作废';
  if (state.status === 'scrapped') return '这张追踪卡已整盘报废，不能作废';
  if (state.status === 'completed') return '这张追踪卡已完成，不能作废';
  if (state.quantity < 1) return '只有盘量为正的追踪卡可以作废';
  if (state.hasCompletedVisit) return '这张追踪卡已有工序完工记录，不能作废';
  if (state.hasAbnormality) return '这张追踪卡已有异常记录，不能作废';
  if (state.hasQuantityAdjustment) return '这张追踪卡已有盘量调整记录，不能作废';

  if (state.status === 'unused' && state.currentStepId === null && state.visitCount === 0) {
    return null;
  }
  if (state.status === 'in_progress' && state.visitCount === 1 && state.hasAutomaticFirstArrival) {
    return null;
  }
  if (state.visitCount > 0) return '这张追踪卡已到站，只有建卡时自动登记的首站允许作废';
  return '这张追踪卡的状态与到站记录不符，请刷新后核对';
}

export const auxiliaryCorrectionAction = 'production.auxiliary.correct';

export interface AuxiliaryCorrection extends TrackingPersonnelSnapshot, ReportQuantities {
  id: string;
  createdAt: string;
  createdBy: string;
  previousOperator: string;
  operator: string;
  previousStep: string;
  step: string;
  previousInputQuantity: number;
  previousScrapQuantity: number;
  previousQuantity: number;
  quantity: number;
  reason: string;
}

export interface AuxiliaryReport extends ReportQuantities {
  latestCorrectionId: string | null;
  canCorrect: boolean;
  reportType: 'auxiliary';
  stepId: string | null;
  stepOrder: number | null;
  id: string;
  taskId: string;
  taskNo: string;
  productName: string;
  processStepId: string;
  stepCode: string;
  stepName: string;
  operatorId: string;
  operatorCode: string;
  operatorName: string;
  reportLeaderId: string;
  reportLeaderCode: string;
  reportLeaderName: string;
  reportedQuantity: number;
  completedAt: string;
  completedBy: string;
}

export type ProductionReport = TrackingReport | AuxiliaryReport;

export interface StepReportSummary extends Pick<
  TrackingReport,
  | 'taskId'
  | 'taskNo'
  | 'productName'
  | 'processStepId'
  | 'stepCode'
  | 'stepName'
  | 'operatorId'
  | 'operatorCode'
  | 'operatorName'
> {
  reportDate: string;
  stepId: string | null;
  stepOrder: number | null;
  inputQuantity: number;
  scrapQuantity: number;
  trackingCount: number;
  trackingQuantity: number;
  auxiliaryCount: number;
  auxiliaryQuantity: number;
}

export interface TrackingReport extends TrackingVisit {
  visitId: string;
  processStepId: string;
  reportType: 'tracking';
  cardVersion: number;
  canCorrect: boolean;
  completedAt: string;
  completedBy: string;
  reportedQuantity: number;
}

export interface TrackingReportCorrection extends TrackingPersonnelSnapshot, ReportQuantities {
  id: string;
  visitId: string;
  previousOperatorId: string | null;
  previousOperatorCode: string | null;
  previousOperatorName: string | null;
  previousInputQuantity: number;
  previousScrapQuantity: number;
  previousReportedQuantity: number;
  operatorId: string;
  operatorCode: string;
  operatorName: string;
  reportedQuantity: number;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface TrackingStep {
  enabled: boolean;
  id: string;
  stepOrder: number;
  stepCode: string;
  stepName: string;
  currentCardCount?: number;
  completedCardCount?: number;
  reportedQuantity?: number;
}

export interface TrackingWorkbenchSummary {
  totalCardCount: number;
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
  createdCard?: boolean;
  card: TrackingCardDetail;
  duplicate: boolean;
  previousStepPending: boolean;
}

export type CreatedTrackingCard = Pick<TrackingCard, 'id' | 'cardNo' | 'quantity' | 'unit'>;

export interface CreateTrackingCardsResult {
  cards: CreatedTrackingCard[];
}

export type VoidedTrackingCard = Pick<TrackingCard, 'id'>;

export type CorrectTrackingReportResult = Pick<TrackingReport, 'cardId' | 'cardVersion'> &
  Pick<TrackingReportCorrection, 'visitId' | 'operatorId' | 'inputQuantity' | 'scrapQuantity'>;

export function assertReportQuantities({ inputQuantity, scrapQuantity }: ReportQuantities): void {
  assertTrackingQuantity(inputQuantity);
  if (!Number.isInteger(scrapQuantity) || scrapQuantity < 0 || scrapQuantity > inputQuantity) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '报废量须为整数，不能小于 0 或超过投入量。',
    );
  }
}

export function assertTrackingQuantity(quantity: number): void {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > workOrderQuantityMax) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      '数量须为 1 至 99,999,999 的整数',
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

export function requireExecutingTrackingTask(taskType: WorkOrderType, status: TaskStatus): void {
  if (taskType !== 'mass_production') throw trackingStateConflict('批量任务才可办理追踪卡');
  if (status !== 'doing') throw trackingStateConflict('请在任务执行中办理追踪卡');
}

export function trackingCardVersionConflict(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    'CONCURRENT_MODIFICATION',
    '追踪卡已更新，请刷新后重新核对',
  );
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

export function trackingVisitNotFound(): BusinessRuleError {
  return new BusinessRuleError(
    'not-found',
    'PRODUCTION_TRACKING_VISIT_NOT_FOUND',
    '找不到这条工序作业记录',
  );
}
