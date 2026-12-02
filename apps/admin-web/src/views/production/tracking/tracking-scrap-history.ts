import { trackingScrapCorrectionAuditAction } from '@mes/contracts/production';
import {
  field,
  id,
  matches,
  positiveInteger,
  text,
  type ChangeHistoryDescription,
} from '../../../utils/change-history';

interface ScrapMarkSnapshot {
  itemMarkId: string;
  markCode: string;
}

const markFields = { itemMarkId: field(id), markCode: field(text) };
const scrapFields = {
  cardId: field(id),
  quantity: field(positiveInteger),
  scrappedItemMarks: field((value) => (Array.isArray(value) ? String(value.length) : undefined)),
};
const correctedFields = { ...scrapFields, reason: field(text) };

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
    !matches(before, scrapFields) ||
    !matches(after, correctedFields) ||
    before.cardId !== after.cardId ||
    before.quantity !== after.quantity ||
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
    fields: [{ label: '报废实物码', before: formatMarks(previous), after: formatMarks(corrected) }],
    reason: after.reason,
  };
}
