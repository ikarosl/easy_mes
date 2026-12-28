import { computed, onActivated, ref, shallowRef, watch, type Ref } from 'vue';
import type { GetProductionTrackingWorkbenchParams } from '../../../api/generated/api.schemas';
import { getProductionTrackingWorkbench } from '../../../api/generated/production-tracking';
import { getRequestError } from '../../../api/http';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { lastTaskChange } from '../tasks/task-changes';
import { trackingTaskLabel } from './tracking-presentation';
import { type TrackingWorkbench, type useTrackingPageScope } from './tracking-requests';

export function useTrackingWorkbench(
  taskId: Ref<string | null>,
  scope: ReturnType<typeof useTrackingPageScope>['scope'],
  {
    statistics,
    includeSops,
    onTaskMissing,
  }: GetProductionTrackingWorkbenchParams & { onTaskMissing?(id: string): void } = {},
) {
  const context = shallowRef<TrackingWorkbench | null>(null);
  const loading = ref(false);
  const error = ref('');
  let needsRefresh = false;
  const reads = useLatestReadRequest(() => {
    if (loading.value) needsRefresh = true;
    loading.value = false;
  });

  async function refresh(): Promise<void> {
    const id = taskId.value;
    if (!id || !scope.isCurrent()) return;
    if (!scope.isActive() || !reads.isActive()) {
      needsRefresh = true;
      return;
    }
    const read = reads.begin(() => scope.isCurrent() && taskId.value === id);
    loading.value = true;
    error.value = '';
    needsRefresh = false;
    try {
      const { data } = await getProductionTrackingWorkbench(
        id,
        { statistics, includeSops },
        { signal: read.signal, skipErrorHandling: true },
      );
      if (read.isCurrent()) context.value = data;
    } catch (cause) {
      if (!read.isCurrent()) return;
      error.value = '任务和工序未加载，请刷新重试。';
      if (getRequestError(cause).code === 'PRODUCTION_TASK_NOT_FOUND') onTaskMissing?.(id);
      scope.showReadError(cause);
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function applyContext(loaded: TrackingWorkbench): void {
    if (loaded.task.id !== taskId.value) return;
    reads.invalidate();
    needsRefresh = false;
    context.value = loaded;
    error.value = '';
  }

  watch(
    taskId,
    () => {
      if (context.value?.task.id === taskId.value) return;
      reads.invalidate();
      needsRefresh = false;
      context.value = null;
      error.value = '';
      void refresh();
    },
    { immediate: true },
  );

  function resume(): void {
    if (needsRefresh || (!context.value && !loading.value && !error.value)) void refresh();
  }
  onActivated(resume);
  watch(scope.isActive, (active) => {
    if (active) resume();
  });
  watch(lastTaskChange, (change) => {
    if (change?.taskId === taskId.value) void refresh();
  });
  const taskLabel = computed(() => {
    const task = context.value?.task;
    return task ? trackingTaskLabel(task) : undefined;
  });
  return { context, loading, error, refresh, taskLabel, applyContext };
}
