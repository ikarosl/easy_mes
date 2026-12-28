import { ElMessage } from 'element-plus';
import type {
  SavedProductionTaskDto,
  SavedTaskStepsDto,
  ShipmentDto,
} from '../../../api/generated/api.schemas';
import {
  getProductionTask,
  listProductionTaskWorkOrderOptions,
  listProductionTasks,
} from '../../../api/generated/production-tasks';
import { ApiRequestError, getRequestError } from '../../../api/http';
import { rejectPagePermission } from '../../../router';
import { canShowRequestError } from '../work-orders/work-order-requests';

export type ProductionTask = Awaited<ReturnType<typeof getProductionTask>>['data'];
export type ShipmentAction =
  | { mode: 'create'; record?: never }
  | { mode: 'detail' | 'link' | 'update'; record: ShipmentDto };
export type ProductionTaskItem = Awaited<
  ReturnType<typeof listProductionTasks>
>['data']['items'][number];
export type TaskWorkOrderOption = Awaited<
  ReturnType<typeof listProductionTaskWorkOrderOptions>
>['data']['items'][number];

export type SavedTask = SavedProductionTaskDto;

export function requireSavedTask(task: SavedTask, id?: string) {
  if (
    typeof task?.id !== 'string' ||
    (id !== undefined && task.id !== id) ||
    typeof task.taskNo !== 'string' ||
    !Number.isInteger(task.version) ||
    task.version < 1 ||
    (task.workOrderId !== null && typeof task.workOrderId !== 'string')
  ) {
    throw new ApiRequestError('请核对任务保存结果。', { isIndeterminate: true });
  }
  return task;
}

export function requireSavedTaskSteps(result: SavedTaskStepsDto, id?: string) {
  if (!id || result?.id !== id || !Number.isInteger(result.version) || result.version < 1) {
    throw new ApiRequestError('请核对任务工序保存结果。', { isIndeterminate: true });
  }
  return result;
}

export function requireProductionTask(task: ProductionTask, id?: string): ProductionTask {
  if (
    typeof task?.id !== 'string' ||
    (id !== undefined && task.id !== id) ||
    typeof task.taskNo !== 'string' ||
    !Number.isInteger(task.version) ||
    !Array.isArray(task.steps)
  ) {
    throw new ApiRequestError('任务详情未能加载，请刷新后重试。', { isIndeterminate: true });
  }
  return task;
}

export async function readProductionTask(id: string, signal: AbortSignal): Promise<ProductionTask> {
  const { data } = await getProductionTask(id, { signal, skipErrorHandling: true });
  return requireProductionTask(data, id);
}

export function showTaskReadError(
  cause: unknown,
  message: string,
  active: boolean,
  pageRead = false,
): void {
  const error = getRequestError(cause);
  if (pageRead && error.status === 403) {
    rejectPagePermission('production-tasks');
    return;
  }
  if (active && canShowRequestError(error)) ElMessage.error({ message, grouping: true });
}
