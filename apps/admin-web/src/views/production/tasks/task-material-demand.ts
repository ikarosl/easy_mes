import { ref, shallowRef, watch } from 'vue';
import type {
  ListTaskMaterialDemandGroupDemandsParams,
  ListTaskMaterialDemandGroupsParams,
  MaterialDemandStatus,
  TaskMaterialDemandGroupPageDto,
  TaskMaterialDemandLineDto,
  TaskMaterialOptionDto,
} from '../../../api/generated/api.schemas';
import {
  listTaskMaterialDemandGroupDemands,
  listTaskMaterialDemandGroups,
  listTaskMaterialDemands,
  listTaskMaterialOptions,
} from '../../../api/generated/production-tasks';
import { ApiRequestError } from '../../../api/http';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionTaskItem } from './task-requests';

export const taskMaterialDecisionRequired = 'TASK_MATERIAL_DECISION_REQUIRED';

export const materialDemandStatusLabels = {
  open: '待领',
  fulfilled: '已领齐',
  closed: '已关闭',
} as const;

export function canWriteTaskMaterials(status: ProductionTaskItem['status']): boolean {
  return status === 'pending' || status === 'doing';
}

async function readOpenDemandPage(
  taskId: string,
  page: number,
  pageSize: number,
  signal: AbortSignal,
  demandId?: string,
) {
  const { data } = await listTaskMaterialDemands(
    taskId,
    { page, pageSize, status: 'open', demandId },
    { signal, skipErrorHandling: true },
  );
  if (
    !Array.isArray(data?.items) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    (demandId !== undefined && data.total > 1) ||
    data.items.some(
      (row) =>
        row.taskId !== taskId ||
        row.status !== 'open' ||
        (demandId !== undefined && row.id !== demandId),
    )
  ) {
    throw new ApiRequestError('任务用料明细未加载完整，请重试。');
  }
  return data;
}

export async function readTaskMaterialDemandGroups(
  taskId: string,
  page: number,
  pageSize: number,
  signal: AbortSignal,
): Promise<TaskMaterialDemandGroupPageDto> {
  const params: ListTaskMaterialDemandGroupsParams = { page, pageSize };
  const { data } = await listTaskMaterialDemandGroups(taskId, params, {
    signal,
    skipErrorHandling: true,
  });
  if (
    !Array.isArray(data?.items) ||
    typeof data.initialConfirmed !== 'boolean' ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.some((group) => group.taskId !== taskId)
  ) {
    throw new ApiRequestError('任务需求分组未加载完整，请重试。');
  }
  return data;
}

export async function readTaskMaterialDemandGroupDemands(
  taskId: string,
  requestId: string,
  page: number,
  pageSize: number,
  status: MaterialDemandStatus | 'all',
  signal: AbortSignal,
): Promise<{ total: number; page: number; pageSize: number; items: TaskMaterialDemandLineDto[] }> {
  const params: ListTaskMaterialDemandGroupDemandsParams = {
    page,
    pageSize,
    ...(status === 'all' ? {} : { status }),
  };
  const { data } = await listTaskMaterialDemandGroupDemands(taskId, requestId, params, {
    signal,
    skipErrorHandling: true,
  });
  if (
    !Array.isArray(data?.items) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.some((row) => row.taskId !== taskId || row.requestId !== requestId)
  ) {
    throw new ApiRequestError('需求分组明细未加载完整，请重试。');
  }
  return data;
}

export async function readOpenDemands(taskId: string, signal: AbortSignal, demandId?: string) {
  const pageSize = demandId ? 1 : 100;
  const first = await readOpenDemandPage(taskId, 1, pageSize, signal, demandId);
  const rows = [...first.items];
  const pageCount = Math.ceil(first.total / pageSize);
  for (let page = 2; page <= pageCount; page++) {
    const next = await readOpenDemandPage(taskId, page, pageSize, signal, demandId);
    if (next.total !== first.total) throw new ApiRequestError('任务需求已有变化。');
    rows.push(...next.items);
  }
  if (rows.length !== first.total || new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new ApiRequestError('任务用料明细未加载完整。');
  }
  return rows.filter((row) => row.outstandingQuantity > 0);
}

export async function readRepeatMaterial(
  demand: TaskMaterialDemandLineDto,
  signal: AbortSignal,
): Promise<TaskMaterialOptionDto | undefined> {
  const pageSize = 100;
  const keyword = demand.materialCode;
  let pageCount = 1;
  for (let page = 1; page <= pageCount; page++) {
    const { data } = await listTaskMaterialOptions(
      demand.taskId,
      { keyword, page, pageSize },
      { signal, skipErrorHandling: true },
    );
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0)
      throw new ApiRequestError('物料未加载完整。');
    const option = data.items.find((entry) => entry.materialId === demand.materialId);
    if (option) return option;
    if (page === 1) pageCount = Math.ceil(data.total / pageSize);
  }
}

export function useTaskOpenDemands(
  scope: WorkOrderPageScope,
  visible: () => boolean,
  target: () => { id: string; version: number } | undefined,
) {
  const rows = shallowRef<TaskMaterialDemandLineDto[]>([]);
  const loaded = ref(false);
  const loading = ref(false);
  const failed = ref(false);
  const reads = useLatestReadRequest(() => (loading.value = false));

  async function reload(): Promise<void> {
    const task = target();
    if (!task || !visible() || !scope.isCurrent() || !reads.isActive()) return;
    const read = reads.begin(() => target() === task && scope.isCurrent() && visible());
    loaded.value = false;
    loading.value = true;
    failed.value = false;
    try {
      const result = await readOpenDemands(task.id, read.signal);
      if (!read.isCurrent()) return;
      rows.value = result;
      loaded.value = true;
    } catch {
      if (read.isCurrent()) {
        rows.value = [];
        failed.value = true;
      }
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  watch(
    target,
    () => {
      reads.invalidate();
      rows.value = [];
      loaded.value = false;
      failed.value = false;
      void reload();
    },
    { immediate: true },
  );
  watch(visible, (active) => {
    if (!active) reads.invalidate();
    else if (!loaded.value && !failed.value) void reload();
  });
  return { rows, loaded, loading, failed, reload };
}
