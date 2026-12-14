import {
  taskStatusLabels,
  trackingCardStatusLabels,
  type TaskStatus,
  type TrackingCardStatus,
  type WorkOrderType,
} from '@mes/contracts/production';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';

export interface OutputCard {
  cardId: string;
  version: number;
  quantity: number;
  trayNo: string | null;
}

export interface ProductionOutputCandidate extends OutputCard {
  cardNo: string;
}

export function outputConflict(message: string) {
  return new BusinessRuleError('conflict', 'PRODUCTION_OUTPUT_INVALID_STATE', message);
}

export function outputChanged(message: string) {
  return new BusinessRuleError('conflict', 'CONCURRENT_MODIFICATION', message);
}

export function requireOutputTask(taskType: WorkOrderType, status: TaskStatus) {
  if (taskType !== 'mass_production') throw outputConflict('只有批量生产任务可以登记产出。');
  if (status !== 'doing')
    throw outputConflict(`任务当前为“${taskStatusLabels[status]}”，只有执行中的任务可以登记产出。`);
}

export function requireOutputCard(
  card: ProductionOutputCandidate & { status: TrackingCardStatus; ready: boolean },
  selected?: OutputCard,
) {
  const name = `追踪卡 ${card.cardNo}`;
  if (selected && selected.version !== card.version)
    throw outputChanged(`${name} 已更新，请刷新后重新核对追踪卡状态和整盘数量。`);
  if (card.status === 'completed') throw outputConflict(`${name} 已登记产出，请勿重复登记。`);
  if (card.status !== 'in_progress')
    throw outputConflict(
      `${name} 当前为“${trackingCardStatusLabels[card.status]}”，不能登记产出。`,
    );
  if (card.quantity <= 0) throw outputConflict(`${name} 没有剩余数量，不能登记产出。`);
  if (!card.ready)
    throw outputConflict(`${name} 还有待报工或未完成的必做工序，请查看追踪卡详情并补齐报工。`);
  if (!selected) return;
  if (selected.trayNo !== card.trayNo)
    throw outputChanged(`${name} 绑定的烤盘已变，请刷新后重新核对盘号。`);
  if (selected.quantity !== card.quantity)
    throw outputChanged(`${name} 的数量与所选数量不符，请刷新后重新核对整盘数量。`);
}
