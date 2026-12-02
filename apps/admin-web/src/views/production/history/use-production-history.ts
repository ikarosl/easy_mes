import { computed, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { ProductionHistoryPageDto } from '../../../api/generated/api.schemas';
import { listProductionTaskHistory } from '../../../api/generated/production-tasks';
import { listWorkOrderHistory } from '../../../api/generated/work-orders';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import {
  presentChangeHistoryEntry,
  type ChangeHistoryEntry,
  type ChangeHistoryState,
} from '../../../utils/change-history';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { describeWorkOrderChange, describeTaskChange } from './production-history';

export interface ProductionHistory {
  state: ComputedRef<ChangeHistoryState>;
  refresh(): void;
  loadEarlier(): void;
  retry(): void;
}

const pageSize = 10;

type ListHistory = (
  id: string,
  pagination: { page: number; pageSize: number },
  options: { signal: AbortSignal },
) => Promise<{ data: ProductionHistoryPageDto }>;

export function useProductionHistory(
  entity: 'work-order' | 'task',
  detailId: Ref<string | undefined>,
  scope: WorkOrderPageScope,
): ProductionHistory {
  const listHistory = entity === 'work-order' ? listWorkOrderHistory : listProductionTaskHistory;
  const describeChange = entity === 'work-order' ? describeWorkOrderChange : describeTaskChange;
  return useProductionHistoryQuery(detailId, scope, listHistory, describeChange);
}

export function useProductionHistoryQuery(
  detailId: Ref<string | undefined>,
  scope: WorkOrderPageScope,
  listHistory: ListHistory,
  describeChange?: Parameters<typeof presentChangeHistoryEntry>[1],
): ProductionHistory {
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
    failure: failedPage.value ? (failedPage.value === 1 ? 'latest' : 'earlier') : undefined,
  }));

  async function load(nextPage: number): Promise<void> {
    const id = detailId.value;
    if (!id || !scope.isCurrent() || !scope.isActive() || !reads.isActive()) return;
    const read = reads.begin(() => scope.isCurrent() && scope.isActive() && detailId.value === id);
    loading.value = nextPage === 1 ? 'latest' : 'earlier';
    failedPage.value = undefined;
    try {
      const { data } = await listHistory(id, { page: nextPage, pageSize }, { signal: read.signal });
      if (!read.isCurrent()) return;
      if (
        !Array.isArray(data?.items) ||
        data.page !== nextPage ||
        data.pageSize !== pageSize ||
        !Number.isInteger(data.total) ||
        data.total < 0
      ) {
        throw new Error('变更记录分页格式异常');
      }

      const byId = new Map<string, ChangeHistoryEntry>();
      if (nextPage > 1) {
        for (const entry of entries.value) byId.set(entry.id, entry);
      }
      for (const row of data.items) {
        if (!byId.has(row.id)) byId.set(row.id, presentChangeHistoryEntry(row, describeChange));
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
    if (!detailId.value || !scope.isCurrent()) return;
    reloadLatest = true;
    void load(1);
  }

  function loadEarlier(): void {
    if (!loading.value && !failedPage.value && hasMore.value) void load(page + 1);
  }

  function retry(): void {
    if (loading.value || failedPage.value === undefined) return;
    if (failedPage.value === 1) refresh();
    else void load(failedPage.value);
  }

  watch(
    [detailId, scope.isCurrent, scope.isActive],
    ([id, current, active], [previousId, wasCurrent]) => {
      if (id !== previousId || current !== wasCurrent) {
        reads.invalidate();
        entries.value = [];
        failedPage.value = undefined;
        page = 0;
        hasMore.value = false;
        reloadLatest = Boolean(id && current);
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
