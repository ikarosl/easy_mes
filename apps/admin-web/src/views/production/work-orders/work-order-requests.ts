import { ElMessage } from 'element-plus';
import { ApiRequestError, getRequestError } from '../../../api/http';
import type {
  CreateWorkOrderDto,
  SavedWorkOrderDto,
  WorkOrderDetailDto,
} from '../../../api/generated/api.schemas';
import { getWorkOrder } from '../../../api/generated/work-orders';
import { rejectPagePermission } from '../../../router';

export interface WorkOrderPageScope {
  isCurrent: () => boolean;
  isActive: () => boolean;
}

export function canShowRequestError(error: ApiRequestError): boolean {
  return (
    (error.status !== 401 || error.code === 'SESSION_REFRESH_UNAVAILABLE') &&
    error.code !== 'SESSION_CHANGED'
  );
}

export function showWorkOrderReadError(cause: unknown, message: string, active: boolean): void {
  const error = getRequestError(cause);
  if (error.status === 403) {
    rejectPagePermission('production-orders');
    return;
  }
  if (active && canShowRequestError(error)) ElMessage.error({ message, grouping: true });
}

export function requireSavedWorkOrder(
  result: SavedWorkOrderDto,
  submitted: WorkOrderDetailDto | CreateWorkOrderDto,
): SavedWorkOrderDto {
  const previous = 'id' in submitted ? submitted : undefined;
  if (
    typeof result?.id !== 'string' ||
    !/^[1-9][0-9]{0,19}$/u.test(result.id) ||
    (previous && result.id !== previous.id) ||
    result.workOrderNo !== submitted.workOrderNo ||
    result.version !== (previous?.version ?? 0) + 1
  ) {
    throw new ApiRequestError('请核对工单保存结果。', { isIndeterminate: true });
  }
  return result;
}

export function requireWorkOrderDetail(order: WorkOrderDetailDto, id?: string): WorkOrderDetailDto {
  if (
    typeof order?.id !== 'string' ||
    typeof order.workOrderNo !== 'string' ||
    !Number.isInteger(order.version) ||
    !Array.isArray(order.batches) ||
    !order.taskProgress ||
    (id !== undefined && order.id !== id)
  ) {
    throw new ApiRequestError('工单详情未能加载，请刷新后重试。', { isIndeterminate: true });
  }
  return order;
}

export async function readWorkOrder(id: string, signal: AbortSignal): Promise<WorkOrderDetailDto> {
  const { data } = await getWorkOrder(id, { signal, skipErrorHandling: true });
  return requireWorkOrderDetail(data, id);
}
