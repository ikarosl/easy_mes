import { workOrderQuantityMax, workOrderTypes } from '@mes/contracts/production';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { WorkOrderDetail } from '../application/ports/work-order.repository.js';
import { emptyWorkOrderTaskTotals, isWorkOrderDate } from '../domain/work-order.js';

const isText = (value: unknown) => typeof value === 'string';
const isNullableText = (value: unknown) => value === null || isText(value);
const isNull = (value: unknown) => value === null;
const isZero = (value: unknown) => value === 0;
const isPositiveQuantity = (value: unknown) =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= workOrderQuantityMax;
const isDateTime = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+08:00$/.test(value);

const emptyOutputFields = {
  availableQuantity: isZero,
  inboundQuantity: isZero,
  pendingInboundQuantity: isZero,
  finalizedBatchCount: isZero,
  confirmedOutputCount: isZero,
};

const emptyTaskProgressFields = Object.fromEntries(
  Object.keys(emptyWorkOrderTaskTotals().taskProgress).map((key) => [key, isZero]),
);

const legacyCreateResultFields = {
  id: isDatabaseId,
  workOrderNo: (value: unknown) => typeof value === 'string' && /^GD\d{8}-[1-9]\d*$/.test(value),
  orderType: (value: unknown) => workOrderTypes.some((type) => type === value),
  productId: (value: unknown) => value === null || isDatabaseId(value),
  productCode: isNullableText,
  productName: isText,
  productSpec: isNullableText,
  unit: isText,
  plannedQuantity: isPositiveQuantity,
  workOrderOwnerId: (value: unknown) => value === null || isDatabaseId(value),
  ownerName: isNullableText,
  ownerEnabled: (value: unknown) => value === null || typeof value === 'boolean',
  customerName: isNullableText,
  externalOrderNo: isNullableText,
  qualityLevel: isNullableText,
  planStartDate: isWorkOrderDate,
  planEndDate: isWorkOrderDate,
  remark: isNullableText,
  status: (value: unknown) => value === 'draft',
  assignedQuantity: isZero,
  releasedAt: isNull,
  cancelledAt: isNull,
  cancelledBy: isNull,
  cancelledByName: isNull,
  cancelReason: isNull,
  closedAt: isNull,
  closedBy: isNull,
  closedByName: isNull,
  closeReason: isNull,
  closeType: isNull,
  version: (value: unknown) => value === 1,
  createdAt: isDateTime,
  updatedAt: isDateTime,
  batches: (value: unknown) => Array.isArray(value) && value.length === 0,
  finalOutput: (value: unknown) =>
    matchesFields(value, { ...emptyOutputFields, plannedShortfallQuantity: isPositiveQuantity }),
} satisfies Record<Exclude<keyof WorkOrderDetail, 'taskProgress'>, (value: unknown) => boolean>;

const createResultFields = {
  ...legacyCreateResultFields,
  taskProgress: (value: unknown) => matchesFields(value, emptyTaskProgressFields),
  finalOutput: (value: unknown) =>
    matchesFields(value, { ...emptyOutputFields, plannedShortfallQuantity: isNull }),
} satisfies Record<keyof WorkOrderDetail, (value: unknown) => boolean>;

// 工单或负责人后来有变化时，重试仍返回首次保存的详情。
export function decodeWorkOrderCreateResult(value: unknown): WorkOrderDetail {
  let snapshot: Record<string, unknown> | undefined;
  if (matchesFields(value, createResultFields)) {
    snapshot = value;
  } else if (matchesFields(value, legacyCreateResultFields)) {
    snapshot = { ...value, taskProgress: emptyWorkOrderTaskTotals().taskProgress };
  }
  if (!snapshot || (snapshot.productId === null) !== (snapshot.productCode === null)) {
    throw new Error('工单创建结果格式无效');
  }
  return snapshot as unknown as WorkOrderDetail;
}

function matchesFields(
  value: unknown,
  fields: Record<string, (value: unknown) => boolean>,
): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === Object.keys(fields).length &&
    Object.entries(fields).every(([key, test]) => Object.hasOwn(record, key) && test(record[key]))
  );
}
