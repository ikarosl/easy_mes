import {
  taskFinishModes,
  taskStatuses,
  workOrderQuantityMax,
  workOrderStatuses,
  workOrderTypes,
} from '@mes/contracts/production';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { isWorkOrderDate, workOrderVersionMax } from '../../domain/work-order.js';
import { taskMaterialStatuses, isTaskStepSopIds } from '../domain/production-task.js';
import type {
  TaskDetail,
  TaskStepDetail,
  TaskWorkOrderAllocation,
} from '../application/production-task.repository.js';

type Validator = (value: unknown) => boolean;
const nullable =
  (validate: Validator): Validator =>
  (value) =>
    value === null || validate(value);
const oneOf =
  (options: readonly unknown[]): Validator =>
  (value) =>
    options.includes(value);
const isText: Validator = (value) => typeof value === 'string';
const isBoolean: Validator = (value) => typeof value === 'boolean';
const nonnegativeInteger: Validator = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const outputFields = {
  availableQuantity: nonnegativeInteger,
  pendingInboundQuantity: nonnegativeInteger,
  inboundQuantity: nonnegativeInteger,
  confirmedOutputCount: nonnegativeInteger,
  finalizedBatchCount: nonnegativeInteger,
  plannedShortfallQuantity: nullable(Number.isSafeInteger),
} satisfies Record<keyof TaskDetail['finalOutput'], Validator>;
const isIntegerUpTo =
  (max: number): Validator =>
  (value) =>
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
const isDateTime: Validator = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+08:00$/.test(value);

const stepFields = {
  sopFileIds: isTaskStepSopIds,
  sopFiles: (value) =>
    Array.isArray(value) &&
    value.every((file) => matchesFields(file, { id: isDatabaseId, originalName: isText })),
  enabled: isBoolean,
  id: isDatabaseId,
  routeStepId: isDatabaseId,
  stepOrder: isIntegerUpTo(workOrderVersionMax),
  stepCode: isText,
  stepName: isText,
  remark: nullable(isText),
} satisfies Record<keyof TaskStepDetail, Validator>;

const allocationFields = {
  plannedQuantity: isIntegerUpTo(workOrderQuantityMax),
  assignedQuantity: (value) => typeof value === 'number' && Number.isInteger(value) && value >= 0,
  unit: isText,
} satisfies Record<keyof TaskWorkOrderAllocation, Validator>;

const taskFields = {
  id: isDatabaseId,
  taskNo: (value) => typeof value === 'string' && /^SC\d{8}-[1-9]\d*$/.test(value),
  taskType: oneOf(workOrderTypes),
  workOrderId: nullable(isDatabaseId),
  workOrderNo: nullable(isText),
  workOrderStatus: nullable(oneOf(workOrderStatuses)),
  workOrderType: nullable(oneOf(workOrderTypes)),
  productId: nullable(isDatabaseId),
  productCode: nullable(isText),
  productName: nullable(isText),
  unit: nullable(isText),
  productModel: nullable(isText),
  marketOwnerId: nullable(isDatabaseId),
  marketOwnerName: nullable(isText),
  ownerId: nullable(isDatabaseId),
  ownerName: nullable(isText),
  ownerEnabled: nullable(isBoolean),
  routeId: nullable(isDatabaseId),
  routeCode: nullable(isText),
  plannedQuantity: isIntegerUpTo(workOrderQuantityMax),
  planStartDate: nullable(isWorkOrderDate),
  planEndDate: nullable(isWorkOrderDate),
  remark: nullable(isText),
  status: oneOf(taskStatuses),
  releasedAt: nullable(isDateTime),
  releasedBy: nullable(isDatabaseId),
  releasedByName: nullable(isText),
  startedAt: nullable(isDateTime),
  startedBy: nullable(isDatabaseId),
  startedByName: nullable(isText),
  completedAt: nullable(isDateTime),
  completedBy: nullable(isDatabaseId),
  completedByName: nullable(isText),
  finishMode: nullable(oneOf(taskFinishModes)),
  finishReason: nullable(isText),
  cancelledAt: nullable(isDateTime),
  cancelledBy: nullable(isDatabaseId),
  cancelledByName: nullable(isText),
  cancelReason: nullable(isText),
  createdBy: isDatabaseId,
  createdAt: isDateTime,
  updatedAt: isDateTime,
  version: isIntegerUpTo(workOrderVersionMax),
  materialStatus: oneOf(taskMaterialStatuses),
  finalOutput: (value) => matchesFields(value, outputFields),
  steps: (value) => Array.isArray(value) && value.every((step) => matchesFields(step, stepFields)),
  workOrderAllocation: nullable((value) => matchesFields(value, allocationFields)),
} satisfies Record<keyof TaskDetail, Validator>;

export function decodeTaskResult(value: unknown): TaskDetail {
  if (!matchesFields(value, taskFields)) throw new Error('生产任务操作结果格式无效');
  return value as unknown as TaskDetail;
}

function matchesFields(value: unknown, fields: Record<string, Validator>): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === Object.keys(fields).length &&
    Object.entries(fields).every(
      ([key, validate]) => Object.hasOwn(record, key) && validate(record[key]),
    )
  );
}
