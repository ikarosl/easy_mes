import {
  taskStatuses,
  trackingCardBatchLimit,
  trackingCardStatuses,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { workOrderVersionMax } from '../../../domain/work-order.js';
import { trackingCompletionKinds } from '../domain/tracking.js';
import type {
  CorrectTrackingReportResult,
  CreateTrackingCardsResult,
  TrackingCardDetail,
  TrackingScanResult,
  TrackingVisit,
  VoidedTrackingCard,
} from '../domain/tracking.js';

type Validator = (value: unknown) => boolean;
type TrackingCardSnapshot = Omit<TrackingCardDetail, 'voidBlockedReason'> & {
  voidBlockedReason?: string | null;
};
const isText: Validator = (value) => typeof value === 'string';
const isBoolean: Validator = (value) => typeof value === 'boolean';
const isDateTime: Validator = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+08:00$/.test(value);
const isInteger =
  (min: number, max = Number.MAX_SAFE_INTEGER) =>
  (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const nullable =
  (test: Validator): Validator =>
  (value) =>
    value === null || test(value);
const arrayOf =
  (test: Validator): Validator =>
  (value) =>
    Array.isArray(value) && value.every(test);

const personnelFields = {
  personnelId: isDatabaseId,
  personnelCode: isText,
  personnelName: isText,
};

const productFields = {
  productId: isDatabaseId,
  productCode: isText,
  productName: isText,
};

const visitFields = {
  id: isDatabaseId,
  cardId: isDatabaseId,
  cardNo: isText,
  taskId: isDatabaseId,
  taskNo: isText,
  stepId: isDatabaseId,
  stepOrder: isInteger(1),
  stepCode: isText,
  stepName: isText,
  ...productFields,
  ...personnelFields,
  operatorId: nullable(isDatabaseId),
  operatorCode: nullable(isText),
  operatorName: nullable(isText),
  reportLeaderId: nullable(isDatabaseId),
  reportLeaderCode: nullable(isText),
  reportLeaderName: nullable(isText),
  arrivedAt: isDateTime,
  arrivedBy: isDatabaseId,
  completedAt: nullable(isDateTime),
  completedBy: nullable(isDatabaseId),
  completionKind: nullable((value) => trackingCompletionKinds.some((kind) => kind === value)),
  inputQuantity: isInteger(1, workOrderQuantityMax),
  scrapQuantity: isInteger(0, workOrderQuantityMax),
  reportedQuantity: nullable(isInteger(0, workOrderQuantityMax)),
} satisfies Record<keyof TrackingVisit, Validator>;

const cardFields = {
  id: isDatabaseId,
  cardNo: isText,
  taskId: isDatabaseId,
  taskNo: isText,
  taskStatus: (value) => taskStatuses.some((status) => status === value),
  workOrderId: nullable(isDatabaseId),
  workOrderNo: nullable(isText),
  ...productFields,
  unit: isText,
  quantity: isInteger(0, workOrderQuantityMax),
  status: (value) => trackingCardStatuses.some((status) => status === value),
  currentStepId: nullable(isDatabaseId),
  currentStepName: nullable(isText),
  currentStepCompleted: isBoolean,
  requiredStepsCompleted: isBoolean,
  abnormalityCount: isInteger(0),
  abnormalityLabels: arrayOf(isText),
  activeItemMarkCount: isInteger(0),
  scrappedItemMarkCount: isInteger(0),
  cancelledItemMarkCount: isInteger(0),
  ...personnelFields,
  remark: nullable(isText),
  createdBy: isDatabaseId,
  createdAt: isDateTime,
  voidReason: nullable(isText),
  voidedAt: nullable(isDateTime),
  voidedBy: nullable(isDatabaseId),
  version: isInteger(1, workOrderVersionMax),
  visits: arrayOf((visit) => matchesFields(visit, visitFields)),
} satisfies Record<keyof Omit<TrackingCardSnapshot, 'voidBlockedReason'>, Validator>;

const isTrackingCardSnapshot = (value: unknown): value is TrackingCardSnapshot =>
  isRecord(value) &&
  matchesFields(value, cardFields) &&
  (!Object.hasOwn(value, 'voidBlockedReason') || nullable(isText)(value.voidBlockedReason));

export function decodeTrackingCard(value: unknown): TrackingCardDetail {
  if (!isTrackingCardSnapshot(value)) throw new Error('追踪卡操作结果格式无效');
  return withVoidBlockedReason(value);
}

export function decodeTrackingCards(
  value: unknown,
  quantities: readonly number[],
): CreateTrackingCardsResult {
  const cards = isRecord(value) ? value.cards : undefined;
  if (
    !Array.isArray(cards) ||
    cards.length < 1 ||
    cards.length > trackingCardBatchLimit ||
    cards.length !== quantities.length
  ) {
    throw new Error('批量建卡结果格式无效');
  }
  return {
    cards: cards.map((card: unknown, index) => {
      if (!isRecord(card)) throw new Error('批量建卡结果格式无效');
      const { id, cardNo, quantity, unit } = card;
      if (
        !isDatabaseId(id) ||
        typeof cardNo !== 'string' ||
        !cardNo ||
        quantity !== quantities[index] ||
        typeof unit !== 'string'
      ) {
        throw new Error('批量建卡结果字段无效');
      }
      return { id, cardNo, quantity, unit };
    }),
  };
}

export function decodeVoidedTrackingCard(value: unknown): VoidedTrackingCard {
  if (!isRecord(value) || !isDatabaseId(value.id)) throw new Error('追踪卡作废结果无效');
  return { id: value.id };
}

export function decodeCorrectedTrackingReport(value: unknown): CorrectTrackingReportResult {
  if (!isRecord(value)) throw new Error('更正报工结果格式无效');
  const { cardId, cardVersion, visitId, operatorId, inputQuantity, scrapQuantity } = value;
  if (
    !isDatabaseId(cardId) ||
    !isInteger(1, workOrderVersionMax)(cardVersion) ||
    !isDatabaseId(visitId) ||
    !isDatabaseId(operatorId) ||
    !isInteger(1, workOrderQuantityMax)(inputQuantity) ||
    !isInteger(0, inputQuantity)(scrapQuantity)
  ) {
    throw new Error('更正报工结果字段无效');
  }
  return { cardId, cardVersion, visitId, operatorId, inputQuantity, scrapQuantity };
}

export function decodeTrackingScan(value: unknown): TrackingScanResult {
  if (!isRecord(value)) throw new Error('扫码结果格式无效');
  const { card, duplicate, previousStepPending, createdCard } = value;
  if (
    !isTrackingCardSnapshot(card) ||
    typeof duplicate !== 'boolean' ||
    typeof previousStepPending !== 'boolean' ||
    (createdCard !== undefined && typeof createdCard !== 'boolean')
  ) {
    throw new Error('扫码结果格式无效');
  }
  return {
    card: withVoidBlockedReason(card),
    duplicate,
    previousStepPending,
    ...(createdCard === undefined ? {} : { createdCard }),
  };
}

function withVoidBlockedReason(card: TrackingCardSnapshot): TrackingCardDetail {
  return {
    ...card,
    voidBlockedReason:
      card.voidBlockedReason === undefined
        ? '请刷新追踪卡详情，核对能否作废'
        : card.voidBlockedReason,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matchesFields(value: unknown, fields: Record<string, Validator>): boolean {
  return (
    isRecord(value) &&
    Object.entries(fields).every(([key, test]) => Object.hasOwn(value, key) && test(value[key]))
  );
}
