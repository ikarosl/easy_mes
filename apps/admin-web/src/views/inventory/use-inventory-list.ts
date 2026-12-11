import { nextTick, onActivated, onMounted, ref, shallowRef, watch } from 'vue';
import { getRequestError } from '../../api/http';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';

interface Page<T> {
  items: T[];
  total: number;
}

interface ListSource<T> {
  fetchPage(page: { page: number; pageSize: number }, signal: AbortSignal): Promise<Page<T>>;
  revision?: () => number;
  enabled?: () => boolean;
}

export function inventoryReadError(cause: unknown, fallback: string): string {
  const error = getRequestError(cause);
  if (error.code === 'SESSION_CHANGED' || error.status === 401) return '';
  const message = error.status && error.status < 500 ? error.message : fallback;
  return error.requestId ? `${message}（请求编号 ${error.requestId}）` : message;
}

export function useInventoryList<T>(source: ListSource<T>) {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  const result = shallowRef<Page<T>>();
  const page = ref(1);
  const pageSize = ref(10);
  const loading = ref(false);
  const error = ref('');
  const reads = useLatestReadRequest(() => (loading.value = false));
  const revision = source.revision ?? (() => 0);
  const enabled = source.enabled ?? (() => true);
  const isCurrent = () => auth.sessionGeneration === generation && enabled();
  let loadedRevision: number | undefined;

  async function load(): Promise<void> {
    if (!reads.isActive() || !isCurrent()) return;
    const read = reads.begin(isCurrent);
    const requestedRevision = revision();
    loading.value = true;
    error.value = '';
    try {
      const response = await source.fetchPage(
        { page: page.value, pageSize: pageSize.value },
        read.signal,
      );
      if (read.isCurrent()) {
        result.value = response;
        loadedRevision = requestedRevision;
      }
    } catch (cause) {
      if (read.isCurrent()) error.value = inventoryReadError(cause, '查询失败，请刷新后重试。');
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function loadIfStale(): void {
    if (!loading.value && loadedRevision !== revision()) void load();
  }

  function changePage(value: number): void {
    page.value = value;
    void load();
  }

  function changePageSize(value: number): void {
    pageSize.value = value;
    changePage(1);
  }

  watch(revision, () => void load());
  watch(enabled, (value) => {
    if (value) loadIfStale();
    else reads.invalidate();
  });
  onMounted(loadIfStale);
  // 嵌套缓存恢复时，等读取请求恢复激活再按最新筛选加载。
  onActivated(() => nextTick(loadIfStale));
  return { result, loading, error, page, pageSize, load, changePage, changePageSize };
}
