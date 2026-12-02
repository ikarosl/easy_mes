import { computed, onActivated, ref, shallowRef, watch } from 'vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { showTrackingReadError } from './tracking-requests';

interface Page<T> {
  items: T[];
  total: number;
}
interface Records<T> {
  scope: WorkOrderPageScope;
  visible(): boolean;
  sourceKey(): string | number | undefined;
  fetchPage(page: number, pageSize: number, signal: AbortSignal): Promise<{ data: Page<T> }>;
  onError?(cause: unknown): void;
  resetOnSourceChange?: boolean;
}

export function useTrackingRecords<T>(source: Records<T>) {
  const result = shallowRef<Page<T>>();
  const rows = computed(() => result.value?.items ?? []);
  const total = computed(() => result.value?.total);
  const page = ref(1);
  const pageSize = ref(10);
  const loading = ref(false);
  const failed = ref(false);
  let needsRefresh = false;
  const reads = useLatestReadRequest(() => {
    if (loading.value) needsRefresh = true;
    loading.value = false;
  });

  async function refresh(): Promise<void> {
    const key = source.sourceKey();
    if (key === undefined || !source.scope.isCurrent()) return;
    if (!source.visible() || !reads.isActive()) {
      needsRefresh = true;
      return;
    }
    const read = reads.begin(
      () => source.scope.isCurrent() && source.visible() && source.sourceKey() === key,
    );
    loading.value = true;
    failed.value = false;
    needsRefresh = false;
    try {
      const { data } = await source.fetchPage(page.value, pageSize.value, read.signal);
      if (!read.isCurrent()) return;
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize.value));
      if (page.value > lastPage) {
        page.value = lastPage;
        await refresh();
      } else {
        result.value = data;
      }
    } catch (cause) {
      if (!read.isCurrent()) return;
      failed.value = true;
      if (source.onError) source.onError(cause);
      else showTrackingReadError(cause, source.scope);
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function changePage(next: number): void {
    page.value = next;
    void refresh();
  }
  function changePageSize(size: number): void {
    pageSize.value = size;
    changePage(1);
  }
  function resume(): void {
    if (needsRefresh || (!result.value && !loading.value && !failed.value)) void refresh();
  }

  watch(
    source.sourceKey,
    (key) => {
      reads.invalidate();
      if (key === undefined || source.resetOnSourceChange) {
        result.value = undefined;
        failed.value = false;
        page.value = 1;
      }
      if (key === undefined) needsRefresh = false;
      else void refresh();
    },
    { immediate: true },
  );
  watch(source.visible, (visible) => {
    if (visible) resume();
    else {
      if (loading.value) needsRefresh = true;
      reads.invalidate();
    }
  });
  onActivated(resume);
  return { rows, total, page, pageSize, loading, failed, refresh, changePage, changePageSize };
}
