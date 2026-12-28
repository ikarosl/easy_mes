import { onScopeDispose, reactive, ref, shallowRef } from 'vue';
import type { ListWorkOrdersParams } from '../../../api/generated/api.schemas';
import { listWorkOrders } from '../../../api/generated/work-orders';
import { showWorkOrderReadError, type WorkOrderPageScope } from './work-order-requests';

export function useWorkOrdersList(scope: WorkOrderPageScope) {
  const query = reactive<{
    keyword: string;
    productId: string | null;
    status: ListWorkOrdersParams['status'] | '';
    runningTasks: 'yes' | 'no' | '';
  }>({
    keyword: '',
    productId: null,
    status: '',
    runningTasks: '',
  });
  const currentPage = ref(1);
  const pageSize = ref(10);
  const result = shallowRef<Awaited<ReturnType<typeof listWorkOrders>>['data']>();
  const loading = ref(false);
  const listFailed = ref(false);
  let filters: Omit<ListWorkOrdersParams, 'page' | 'pageSize'> = {};
  let previousQuery = '';
  let request: AbortController | undefined;

  async function loadOrders(afterSave = false): Promise<void> {
    if (!scope.isCurrent()) return;
    request?.abort();
    const current = new AbortController();
    request = current;
    loading.value = true;
    listFailed.value = false;
    const params = { ...filters, page: currentPage.value, pageSize: pageSize.value };
    const signature = JSON.stringify(params);
    if (signature !== previousQuery) result.value = undefined;
    previousQuery = signature;
    const isLatest = () => request === current && scope.isCurrent();

    try {
      const { data } = await listWorkOrders(params, {
        signal: current.signal,
        skipErrorHandling: true,
      });
      if (!isLatest()) return;
      if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) {
        throw new Error('Invalid work order list');
      }
      result.value = data;
    } catch (cause) {
      if (!isLatest()) return;
      listFailed.value = true;
      if (afterSave) result.value = undefined;
      showWorkOrderReadError(
        cause,
        afterSave ? '已保存，刷新失败，请重新加载工单列表。' : '工单列表未加载，请刷新列表重试。',
        scope.isActive(),
      );
    } finally {
      if (isLatest()) loading.value = false;
    }
  }

  function changePage(page: number): void {
    currentPage.value = page;
    void loadOrders();
  }

  function changePageSize(value: number): void {
    pageSize.value = value;
    changePage(1);
  }

  function searchOrders(): void {
    filters = {
      keyword: query.keyword.trim() || undefined,
      productId: query.productId || undefined,
      status: query.status || undefined,
      hasRunningTasks: query.runningTasks ? query.runningTasks === 'yes' : undefined,
    };
    changePage(1);
  }

  function resetQuery(): void {
    Object.assign(query, { keyword: '', productId: null, status: '', runningTasks: '' });
    searchOrders();
  }

  onScopeDispose(() => request?.abort());
  return {
    query,
    currentPage,
    pageSize,
    result,
    loading,
    listFailed,
    loadOrders,
    changePage,
    changePageSize,
    searchOrders,
    resetQuery,
  };
}
