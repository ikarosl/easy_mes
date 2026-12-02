import { trackingMarkAuditActions } from '@mes/contracts/production';
import {
  changes,
  field,
  id,
  lookup,
  matches,
  nullable,
  text,
  type ChangeHistoryDescription,
} from '../../../utils/change-history';

const actionLabels = {
  [trackingMarkAuditActions.bind]: '绑定刻码',
  [trackingMarkAuditActions.correct]: '更正刻码',
  [trackingMarkAuditActions.cancel]: '解除绑定',
};

const beforeFields = { cardId: field(id), markCode: field(text) };
const afterFields = {
  ...beforeFields,
  markCode: nullable(text, '刻码'),
  reason: nullable(text),
  personnelId: nullable(id),
};

export function describeTrackingItemMarkChange(
  action: string,
  before: unknown,
  after: unknown,
): ChangeHistoryDescription | null {
  const title = lookup(actionLabels, action);
  if (!title || !matches(after, afterFields)) return null;
  if (before !== null && (!matches(before, beforeFields) || before.cardId !== after.cardId))
    return null;
  if (
    (action === trackingMarkAuditActions.bind) !== (before === null) ||
    (action === trackingMarkAuditActions.cancel) !== (after.markCode === null)
  )
    return null;

  const description =
    after.markCode === null
      ? { title, fields: [{ label: '解除的刻码', after: text(before?.markCode) }] }
      : changes(title, afterFields, before, after);
  return { ...description, reason: text(after.reason) };
}
