import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { SavedWorkOrder } from '../application/ports/work-order.repository.js';

export function decodeWorkOrderCreateResult(value: unknown): SavedWorkOrder {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { id, workOrderNo, version } = value as Record<string, unknown>;
    if (
      Object.keys(value).length === 3 &&
      isDatabaseId(id) &&
      typeof workOrderNo === 'string' &&
      /^GD\d{8}-[1-9]\d*$/.test(workOrderNo) &&
      version === 1
    ) {
      return { id, workOrderNo, version };
    }
  }
  throw new Error('工单创建结果格式无效');
}
