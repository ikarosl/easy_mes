import { ref, shallowRef, watch } from 'vue';
import type {
  TaskMaterialDemandLineDto,
  TaskMaterialVariantOptionDto,
} from '../../../api/generated/api.schemas';
import {
  listTaskMaterialDemands,
  listTaskMaterialVariantOptions,
} from '../../../api/generated/production-tasks';
import { ApiRequestError } from '../../../api/http';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { ProductionTaskItem } from './task-requests';

export const taskMaterialDecisionRequired = 'TASK_MATERIAL_DECISION_REQUIRED';

export const materialRequestKindLabels = {
  initial: '初始需求',
  manual_addition: '人工追加',
} as const;

export const materialDemandStatusLabels = {
  open: '待领',
  fulfilled: '已领齐',
  closed: '已关闭',
} as const;

export function canWriteTaskMaterials(status: ProductionTaskItem['status']): boolean {
  return status === 'pending' || status === 'doing';
}

export async function readTaskMaterialPage(
  taskId: string,
  page: number,
  pageSize: number,
  signal: AbortSignal,
) {
  const { data } = await listTaskMaterialDemands(
    taskId,
    { page, pageSize },
    { signal, skipErrorHandling: true },
  );
  if (
    !Array.isArray(data?.items) ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.some((row) => row.taskId !== taskId)
  ) {
    throw new ApiRequestError('任务用料明细未加载完整，请重试。');
  }
  return data;
}

export async function readOpenDemands(taskId: string, signal: AbortSignal) {
  const pageSize = 100;
  const first = await readTaskMaterialPage(taskId, 1, pageSize, signal);
  const rows = [...first.items];
  const pageCount = Math.ceil(first.total / pageSize);
  for (let page = 2; page <= pageCount; page++) {
    const next = await readTaskMaterialPage(taskId, page, pageSize, signal);
    if (next.total !== first.total) throw new ApiRequestError('任务需求已有变化。');
    rows.push(...next.items);
  }
  if (rows.length !== first.total || new Set(rows.map(({ id }) => id)).size !== rows.length) {
    throw new ApiRequestError('任务用料明细未加载完整。');
  }
  return rows.filter((row) => row.status === 'open' && row.outstandingQuantity > 0);
}

export async function readRepeatVariant(
  demand: TaskMaterialDemandLineDto,
  signal: AbortSignal,
): Promise<TaskMaterialVariantOptionDto | undefined> {
  const pageSize = 100;
  const keyword = [...demand.variantCode].slice(0, 100).join('');
  let pageCount = 1;
  for (let page = 1; page <= pageCount; page++) {
    const { data } = await listTaskMaterialVariantOptions(
      demand.taskId,
      { materialId: demand.materialId, keyword, page, pageSize },
      { signal, skipErrorHandling: true },
    );
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0)
      throw new ApiRequestError('物料版本未加载完整。');
    const option = data.items.find((entry) => entry.materialVariantId === demand.materialVariantId);
    if (option?.selectable) return option;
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
