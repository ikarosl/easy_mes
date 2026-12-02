import {
  taskStatuses,
  trackingCardBatchLimit,
  trackingCardStatuses,
  workOrderQuantityMax,
} from '@mes/contracts/production';
import { isDatabaseId } from '../../../../../common/persistence/database-id.js';
import { workOrderVersionMax } from '../../../domain/work-order.js';
import type {
  CreateTrackingCardsResult,
  TrackingCardDetail,
  TrackingScanResult,
  TrackingVisit,
} from '../domain/tracking.js';

type Validator = (value: unknown) => boolean;
const isText: Validator = (value) => typeof value === 'string';
const isBoolean: Validator = (value) => typeof value === 'boolean';
const isDateTime: Validator = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+08:00$/.test(value);
const isInteger =
  (min: number, max = Number.MAX_SAFE_INTEGER): Validator =>
  (value) =>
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
  arrivedAt: isDateTime,
  arrivedBy: isDatabaseId,
  completedAt: nullable(isDateTime),
  completedBy: nullable(isDatabaseId),
  reportedQuantity: nullable(isInteger(1, workOrderQuantityMax)),
  unit: nullable(isText),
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
  isAtLastStep: isBoolean,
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
} satisfies Record<keyof TrackingCardDetail, Validator>;

const isTrackingCard = (value: unknown): value is TrackingCardDetail =>
  matchesFields(value, cardFields);

export function decodeTrackingCard(value: unknown): TrackingCardDetail {
  if (!isTrackingCard(value)) throw new Error('追踪卡操作结果格式无效');
  return value;
}

export function decodeTrackingCards(value: unknown): CreateTrackingCardsResult {
  const cards = isRecord(value) ? value.cards : undefined;
  if (
    !Array.isArray(cards) ||
    cards.length < 1 ||
    cards.length > trackingCardBatchLimit ||
    !cards.every(isTrackingCard)
  ) {
    throw new Error('批量建卡结果格式无效');
  }
  return { cards };
}

export function decodeTrackingScan(value: unknown): TrackingScanResult {
  if (!isRecord(value)) throw new Error('扫码结果格式无效');
  const { card, duplicate, completedVisitId } = value;
  if (
    !isTrackingCard(card) ||
    typeof duplicate !== 'boolean' ||
    (completedVisitId !== null && !isDatabaseId(completedVisitId))
  ) {
    throw new Error('扫码结果格式无效');
  }
  return { card, duplicate, completedVisitId };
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
