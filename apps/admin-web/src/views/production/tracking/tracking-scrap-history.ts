import { trackingScrapCorrectionAuditAction } from '@mes/contracts/production';
import {
  field,
  id,
  matches,
  nullable,
  text,
  type ChangeHistoryDescription,
} from '../../../utils/change-history';
import { trackingPersonnelLabel } from './tracking-presentation';

interface ScrapMarkSnapshot {
  itemMarkId: string;
  markCode: string;
}

const markFields = { itemMarkId: field(id), markCode: field(text) };
const scrapFields = {
  cardId: field(id),
  quantity: field((value) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? String(value)
      : undefined,
  ),
  scrappedItemMarks: field((value) => (Array.isArray(value) ? String(value.length) : undefined)),
};
const originalFields = {
  ...scrapFields,
  originalLeaderId: field(id),
  originalLeaderCode: field(text),
  originalLeaderName: field(text),
};
const correctedFields = {
  ...scrapFields,
  reason: field(text),
  currentQuantity: scrapFields.quantity,
  changes: nullable((value) =>
    typeof value === 'object' && !Array.isArray(value) ? '已更正' : undefined,
  ),
  correctionLeaderId: field(id),
  correctionLeaderCode: field(text),
  correctionLeaderName: field(text),
};

function isMarkList(value: unknown): value is ScrapMarkSnapshot[] {
  return Array.isArray(value) && value.every((mark: unknown) => matches(mark, markFields));
}

export function describeTrackingScrapChange(
  action: string,
  before: unknown,
  after: unknown,
): ChangeHistoryDescription | null {
  if (
    action !== trackingScrapCorrectionAuditAction ||
    !matches(before, originalFields) ||
    !matches(after, correctedFields) ||
    before.cardId !== after.cardId ||
    typeof after.reason !== 'string'
  )
    return null;
  const previous = before.scrappedItemMarks;
  const corrected = after.scrappedItemMarks;
  if (!isMarkList(previous) || !isMarkList(corrected)) return null;

  const bindings = new Map<string, string>();
  const reusedCodes = new Set<string>();
  for (const marks of [previous, corrected]) {
    for (const { itemMarkId, markCode } of marks) {
      const seen = bindings.get(markCode);
      if (seen && seen !== itemMarkId) reusedCodes.add(markCode);
      bindings.set(markCode, itemMarkId);
    }
  }
  const formatMarks = (marks: ScrapMarkSnapshot[]): string =>
    marks
      .map(({ itemMarkId, markCode }) =>
        reusedCodes.has(markCode) ? `${markCode}（绑定 ID ${itemMarkId}）` : markCode,
      )
      .join('、') || '—';
  return {
    title: '更正报废',
    fields: [
      { label: '报废量', before: String(before.quantity), after: String(after.quantity) },
      { label: '报废实物码', before: formatMarks(previous), after: formatMarks(corrected) },
      { label: '更正后剩余盘量', after: String(after.currentQuantity) },
      {
        label: '原登记组长',
        after: trackingPersonnelLabel(
          text(before.originalLeaderCode),
          text(before.originalLeaderName),
        ),
      },
      {
        label: '本次更正组长',
        after: trackingPersonnelLabel(
          text(after.correctionLeaderCode),
          text(after.correctionLeaderName),
        ),
      },
    ],
    reason: after.reason,
  };
}
