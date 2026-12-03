import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { ChangeHistoryEntry, ChangeHistoryState } from '../utils/change-history';
import { useLatestReadRequest } from './requests/use-latest-read-request';

export interface ChangeHistory {
  state: ComputedRef<ChangeHistoryState>;
  refresh(): void;
  loadEarlier(): void;
  retry(): void;
}

interface HistoryPagination {
  page: number;
  pageSize: number;
}

interface HistoryPage<Row> extends HistoryPagination {
  items: Row[];
  total: number;
}

interface HistoryScope {
  isCurrent(): boolean;
  isActive(): boolean;
}

const pageSize = 10;

export function useChangeHistory<Target, Row>(
  target: Readonly<Ref<Target | undefined>>,
  scope: HistoryScope,
  listHistory: (
    target: Target,
    pagination: HistoryPagination,
    signal: AbortSignal,
  ) => Promise<HistoryPage<Row>>,
  present: (row: Row) => ChangeHistoryEntry,
): ChangeHistory {
  const entries = shallowRef<ChangeHistoryEntry[]>([]);
  const hasMore = ref(false);
  const loading = ref<ChangeHistoryState['loading']>();
  const failedPage = ref<number>();
  let page = 0;
  let reloadLatest = false;
  const reads = useLatestReadRequest(() => (loading.value = undefined));
  const state = computed<ChangeHistoryState>(() => ({
    entries: entries.value,
    hasMore: hasMore.value,
    loading: loading.value,
    failure:
      failedPage.value === undefined ? undefined : failedPage.value === 1 ? 'latest' : 'earlier',
  }));

  async function load(nextPage: number): Promise<void> {
    const selected = target.value;
    if (selected === undefined || !scope.isCurrent() || !scope.isActive() || !reads.isActive())
      return;
    const read = reads.begin(
      () => scope.isCurrent() && scope.isActive() && target.value === selected,
    );
    loading.value = nextPage === 1 ? 'latest' : 'earlier';
    failedPage.value = undefined;
    try {
      const data = await listHistory(selected, { page: nextPage, pageSize }, read.signal);
      if (!read.isCurrent()) return;
      if (
        !Array.isArray(data?.items) ||
        data.page !== nextPage ||
        data.pageSize !== pageSize ||
        !Number.isSafeInteger(data.total) ||
        data.total < 0
      ) {
        throw new Error('变更记录分页格式异常');
      }

      const byId = new Map<string, ChangeHistoryEntry>();
      if (nextPage > 1) {
        for (const entry of entries.value) byId.set(entry.id, entry);
      }
      for (const row of data.items) {
        const entry = present(row);
        if (!byId.has(entry.id)) byId.set(entry.id, entry);
      }
      entries.value = [...byId.values()];
      page = nextPage;
      hasMore.value = nextPage * pageSize < data.total;
    } catch {
      if (read.isCurrent()) failedPage.value = nextPage;
    } finally {
      if (read.isCurrent()) {
        if (nextPage === 1) reloadLatest = false;
        loading.value = undefined;
      }
    }
  }

  function refresh(): void {
    if (target.value === undefined || !scope.isCurrent()) return;
    reloadLatest = true;
    void load(1);
  }

  function loadEarlier(): void {
    if (!loading.value && failedPage.value === undefined && hasMore.value) void load(page + 1);
  }

  function retry(): void {
    if (loading.value || failedPage.value === undefined) return;
    if (failedPage.value === 1) refresh();
    else void load(failedPage.value);
  }

  watch(
    [target, scope.isCurrent, scope.isActive],
    ([selected, current, active], [previous, wasCurrent]) => {
      if (selected !== previous || current !== wasCurrent) {
        reads.invalidate();
        entries.value = [];
        failedPage.value = undefined;
        page = 0;
        hasMore.value = false;
        reloadLatest = selected !== undefined && current;
      }
      if (!active) {
        reads.invalidate();
        return;
      }
      if (reloadLatest && !loading.value) void load(1);
    },
    { immediate: true },
  );

  return { state, refresh, loadEarlier, retry };
}
