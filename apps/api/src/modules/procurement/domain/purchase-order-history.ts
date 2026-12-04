import {
  pricingStatuses,
  purchaseLineStatusLabels,
  purchaseOrderStatuses,
  type PurchaseOrderHistoryAction,
} from '@mes/contracts/procurement';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import { purchaseQuantityMax, purchaseTextMax } from './purchase-order.js';

type Snapshot = Record<string, unknown>;
type ReadField = (value: unknown) => string | null | undefined;
type HistoryValues = Partial<Record<PurchaseHistoryField, string | null>>;
type ReadFields<Schema extends Record<string, ReadField>> = {
  [Field in keyof Schema]: Exclude<ReturnType<Schema[Field]>, undefined>;
};

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
const nullableText = (value: unknown) => (value === null ? null : text(value));
const knownCode = (codes: readonly string[]) => (value: unknown) =>
  typeof value === 'string' && codes.includes(value) ? value : undefined;
const nullableAmount = (value: unknown) =>
  value === null || (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value))
    ? value
    : undefined;

const orderFields = {
  purchaseNo: text,
  supplierName: text,
  status: knownCode(purchaseOrderStatuses),
  remark: nullableText,
  orderedAt: (value: unknown) =>
    value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
      ? value
      : undefined,
};
const lineFields = {
  materialCode: text,
  variantCode: text,
  unit: text,
  plannedQuantity: (value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= purchaseQuantityMax
      ? String(value)
      : undefined,
  giftQuantity: (value: unknown) => (value === '0' || isDatabaseId(value) ? value : undefined),
  pricingStatus: knownCode(pricingStatuses),
  pricingNote: nullableText,
  taxExclusiveAmount: nullableAmount,
  taxRatePercent: (value: unknown) =>
    typeof value === 'string' && /^\d{1,3}(?:\.\d{1,4})?$/.test(value) && Number(value) <= 100
      ? value
      : undefined,
  totalAmount: nullableAmount,
  status: knownCode(Object.keys(purchaseLineStatusLabels)),
};

const orderHistoryFields = Object.keys(orderFields) as (keyof typeof orderFields)[];
export const purchaseLineHistoryFields = Object.keys(lineFields) as (keyof typeof lineFields)[];
export const purchaseHistoryFields = [
  ...new Set([...orderHistoryFields, ...purchaseLineHistoryFields]),
];

type PurchaseHistoryField = keyof typeof orderFields | keyof typeof lineFields;
type LineValues = ReadFields<typeof lineFields>;

export interface PurchaseHistoryFieldChange {
  field: PurchaseHistoryField;
  before: string | null;
  after: string | null;
}

export interface PurchaseLineHistoryChange {
  materialVariantId: string;
  materialCode: string;
  variantCode: string;
  unit: string;
  kind: 'added' | 'removed' | 'updated';
  fields: PurchaseHistoryFieldChange[];
}

export interface PurchaseOrderHistoryRecord {
  id: string;
  action: PurchaseOrderHistoryAction;
  actorId: string;
  createdAt: string;
  reason: string | null;
  orderChanges: PurchaseHistoryFieldChange[];
  lineChanges: PurchaseLineHistoryChange[];
}

const actionsWithReason = new Set<PurchaseOrderHistoryAction>([
  'purchase-order.cancel',
  'purchase-order.close',
  'purchase-order.close-line',
  'purchase-order.reopen-line',
  'purchase-order.correct-amounts',
  'purchase-order.update-pricing',
  'purchase-order.pricing-pending',
]);

function asSnapshot(value: unknown): Snapshot | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Snapshot)
    : undefined;
}

function readFields<Schema extends Record<string, ReadField>>(
  snapshot: Snapshot,
  schema: Schema,
): ReadFields<Schema> | undefined {
  const entries = Object.entries(schema).map(([field, read]) => [field, read(snapshot[field])]);
  if (entries.some(([, value]) => value === undefined)) return undefined;
  return Object.fromEntries(entries) as ReadFields<Schema>;
}

function readSnapshot(value: unknown, id: string, materialVariantId?: string) {
  const snapshot = asSnapshot(value);
  const order = asSnapshot(snapshot?.order);
  const orderValues = order?.id === id ? readFields(order, orderFields) : undefined;
  const supplierId = orderValues && isDatabaseId(order?.supplierId) ? order.supplierId : undefined;
  const lines = new Map<string, LineValues>();
  if (Array.isArray(snapshot?.lines)) {
    for (const entry of snapshot.lines) {
      const line = asSnapshot(entry);
      const variant = line?.materialVariantId;
      if (line?.orderId !== id || !isDatabaseId(variant)) continue;
      if (materialVariantId !== undefined && materialVariantId !== variant) continue;
      const values = readFields(line, lineFields);
      if (values) lines.set(variant, values);
    }
  }
  return { orderValues, supplierId, lines, reason: snapshot?.reason };
}

function changes(
  fields: readonly PurchaseHistoryField[],
  before?: HistoryValues,
  after?: HistoryValues,
): PurchaseHistoryFieldChange[] {
  const result: PurchaseHistoryFieldChange[] = [];
  for (const field of fields) {
    const previous = before?.[field] ?? null;
    const next = after?.[field] ?? null;
    if (previous === next) continue;
    if (
      field === 'taxRatePercent' &&
      previous !== null &&
      next !== null &&
      Number(previous) === Number(next)
    )
      continue;
    result.push({ field, before: previous, after: next });
  }
  return result;
}

function diffLines(
  before: Map<string, LineValues>,
  after: Map<string, LineValues>,
): PurchaseLineHistoryChange[] {
  const result: PurchaseLineHistoryChange[] = [];
  for (const materialVariantId of new Set([...after.keys(), ...before.keys()])) {
    const previous = before.get(materialVariantId);
    const next = after.get(materialVariantId);
    const identity = next ?? previous;
    if (!identity) continue;
    const fields = changes(purchaseLineHistoryFields, previous, next);
    if (!fields.length) continue;
    const { materialCode, variantCode, unit } = identity;
    const kind = previous === undefined ? 'added' : next === undefined ? 'removed' : 'updated';
    result.push({ materialVariantId, materialCode, variantCode, unit, kind, fields });
  }
  return result;
}

interface PurchaseOrderAuditEntry {
  id: string;
  action: PurchaseOrderHistoryAction;
  actorId: string;
  createdAt: string;
  beforeData: unknown;
  afterData: unknown;
}

export function describePurchaseOrderHistory(
  orderId: string,
  { beforeData, afterData, ...entry }: PurchaseOrderAuditEntry,
  materialVariantId?: string,
): PurchaseOrderHistoryRecord {
  const before = readSnapshot(beforeData, orderId, materialVariantId);
  const after = readSnapshot(afterData, orderId, materialVariantId);
  const orderFields =
    before.supplierId === after.supplierId
      ? orderHistoryFields.filter((field) => field !== 'supplierName')
      : orderHistoryFields;
  const orderChanges =
    after.orderValues && (before.orderValues || entry.action === 'purchase-order.create')
      ? changes(orderFields, before.orderValues, after.orderValues)
      : [];
  const reason =
    actionsWithReason.has(entry.action) &&
    typeof after.reason === 'string' &&
    after.reason.length <= purchaseTextMax
      ? after.reason
      : null;
  return { ...entry, reason, orderChanges, lineChanges: diffLines(before.lines, after.lines) };
}
