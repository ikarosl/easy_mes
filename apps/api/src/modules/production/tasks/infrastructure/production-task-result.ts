import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import { workOrderVersionMax } from '../../domain/work-order.js';
import type { SavedTask, SavedTaskSteps } from '../application/production-task.repository.js';

type Validator = (value: unknown) => boolean;
const versionFields = {
  id: isDatabaseId,
  version: (value: unknown) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= workOrderVersionMax,
} satisfies Record<keyof SavedTaskSteps, Validator>;

const taskFields = {
  ...versionFields,
  taskNo: (value) => typeof value === 'string' && /^SC\d{8}-[1-9]\d*$/.test(value),
  workOrderId: (value) => value === null || isDatabaseId(value),
} satisfies Record<keyof SavedTask, Validator>;

export function decodeSavedTaskSteps(value: unknown): SavedTaskSteps {
  if (!matchesFields(value, versionFields)) throw new Error('任务工序保存结果格式无效');
  return value as SavedTaskSteps;
}

export function decodeTaskResult(value: unknown): SavedTask {
  if (!matchesFields(value, taskFields)) throw new Error('生产任务操作结果格式无效');
  return value as unknown as SavedTask;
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
