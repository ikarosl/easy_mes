import {
  trackingItemMarkCodeMaxLength,
  type quantityChangeScenarios,
  type TaskStatus,
  type TrackingCardStatus,
  type trackingItemMarkStatuses,
  type trackingResolutions,
  type WorkOrderType,
} from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../../common/business-rule-error.js';

export type TrackingItemMarkStatus = (typeof trackingItemMarkStatuses)[number];
export type TrackingResolution = (typeof trackingResolutions)[number];
export type QuantityChangeScenario = (typeof quantityChangeScenarios)[number];

export interface TrackingItemMarkChange {
  cardId: string;
  cardVersion: number;
  markId: string | null;
  previousMarkCode: string | null;
  version: number | null;
  markCode: string | null;
}

export const trackingMarkCodePattern = new RegExp(
  `^[1-9][0-9]{0,${trackingItemMarkCodeMaxLength - 1}}$`,
);

export const markHistoryActions = ['bind', 'correct', 'cancel'] as const;
export type MarkHistoryAction = (typeof markHistoryActions)[number];
export { trackingMarkAuditActions } from '@mes/contracts/production';

export function normalizeTrackingMarkCode(value: string): string {
  return /^\d+$/.test(value) && value.length <= trackingItemMarkCodeMaxLength
    ? value.replace(/^0+(?=\d)/, '')
    : value;
}

export function groupTrackingMarkChanges(
  changes: readonly TrackingItemMarkChange[],
  reason: string | null,
) {
  const byCard = new Map<string, TrackingItemMarkChange[]>();
  const previousCodes = new Set<string>();
  const newCodes = new Set<string>();
  const markIds = new Set<string>();

  for (const change of changes) {
    if (change.markCode === change.previousMarkCode) invalidInput('请只保存改动的实物码');
    if (change.markId === null) {
      if (change.previousMarkCode !== null || change.version !== null || change.markCode === null) {
        invalidInput('新增绑定时只填写新码');
      }
    } else {
      if (
        markIds.has(change.markId) ||
        change.previousMarkCode === null ||
        change.version === null
      ) {
        invalidInput('原绑定的标识、号码或版本有误');
      }
      if (reason === null) invalidInput('请填写改号或解绑原因');
      markIds.add(change.markId);
      previousCodes.add(change.previousMarkCode);
    }
    if (change.markCode !== null) {
      if (!trackingMarkCodePattern.test(change.markCode)) invalidInput('请输入有效的实物码');
      if (newCodes.has(change.markCode)) {
        throw new BusinessRuleError(
          'conflict',
          'PRODUCTION_TRACKING_MARK_OCCUPIED',
          '同一个实物码不能同时分配给两件实物',
        );
      }
      newCodes.add(change.markCode);
    }
    const group = byCard.get(change.cardId) ?? [];
    group.push(change);
    byCard.set(change.cardId, group);
  }
  return { byCard, previousCodes, newCodes };
}

export function requireTrackingCardVersion(actual: number, expected: number): void {
  if (actual !== expected) {
    throw new BusinessRuleError(
      'conflict',
      'CONCURRENT_MODIFICATION',
      '追踪卡已经变化，请刷新并核对待提交的内容',
    );
  }
}

export function isEditableTrackingCard(taskStatus: string, cardStatus: string): boolean {
  return taskStatus === 'doing' && (cardStatus === 'unused' || cardStatus === 'in_progress');
}

export function getTrackingScrapCorrectionBlockedReason(
  taskType: WorkOrderType,
  taskStatus: TaskStatus,
  cardStatus: TrackingCardStatus,
): string | null {
  if (taskType !== 'mass_production') return '只有批量生产任务可以更正报废实物码';
  if (taskStatus !== 'doing') return '请在任务执行期间更正报废实物码';
  if (cardStatus === 'voided') return '已作废的追踪卡不能更正报废实物码';
  if (cardStatus === 'completed') return '已确认产出的追踪卡不能更正报废实物码';
  return null;
}

export function trackingAbnormalityNotFound(): BusinessRuleError {
  return new BusinessRuleError(
    'not-found',
    'PRODUCTION_TRACKING_ABNORMALITY_NOT_FOUND',
    '找不到本卡的异常登记',
  );
}

export function requireTrackingAbnormalityQuantity(affected: number, current: number): void {
  if (!Number.isInteger(affected) || affected < 1) invalidInput('异常数量须为正整数');
  if (affected > current) invalidInput('本次异常数量不能超过当前盘量');
}

export function requireTrackingScrapMarks(
  selected: number,
  remaining: number,
  affected: number,
  activeMarkCount: number,
  isLastStep: boolean,
): void {
  if (selected > affected) invalidInput('所选报废码数量不能超过本次报废数量');
  if (isLastStep && selected !== affected) {
    invalidInput('末站报废时，须为每件报废实物选择本卡有效的实物码');
  }
  const minimum = activeMarkCount - remaining;
  if (selected < minimum) invalidInput(`本次报废至少须选择 ${minimum} 个实物码`);
}

export function invalidInput(message: string): never {
  throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', message);
}
