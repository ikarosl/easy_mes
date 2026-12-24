import { reactive, ref, shallowRef } from 'vue';
import type { ListProductionTasksParams } from '../../../api/generated/api.schemas';
import { listProductionTasks } from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { showTaskReadError } from './task-requests';

export function useProductionTasksList(scope: WorkOrderPageScope) {
  const emptyQuery = {
    taskNo: '',
    workOrderNo: '',
    productKeyword: '',
    productModel: '',
    status: '',
    taskType: '',
    productId: null,
  } as const;
  const query = reactive<{
    taskNo: string;
    workOrderNo: string;
    productKeyword: string;
    productModel: string;
    status: ListProductionTasksParams['status'] | ListProductionTasksParams['preparation'] | '';
    taskType: ListProductionTasksParams['taskType'] | '';
    productId: string | null;
  }>({ ...emptyQuery });
  const result = shallowRef<Awaited<ReturnType<typeof listProductionTasks>>['data']>();
  const currentPage = ref(1);
  const pageSize = ref(10);
  const loading = ref(false);
  const failed = ref(false);
  const reads = useLatestReadRequest(() => (loading.value = false));
  let filters: ListProductionTasksParams = {};
  let lastSignature = '';

  async function loadTasks(): Promise<void> {
    if (!scope.isCurrent() || !reads.isActive()) return;
    const read = reads.begin(scope.isCurrent);
    loading.value = true;
    failed.value = false;
    const params = { ...filters, page: currentPage.value, pageSize: pageSize.value };
    const signature = JSON.stringify(params);
    if (signature !== lastSignature) result.value = undefined;
    lastSignature = signature;
    try {
      const { data } = await listProductionTasks(params, {
        signal: read.signal,
        skipErrorHandling: true,
      });
      if (!read.isCurrent()) return;
      if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total)) {
        throw new Error('生产任务列表响应格式有误');
      }
      result.value = data;
    } catch (cause) {
      if (!read.isCurrent()) return;
      failed.value = true;
      showTaskReadError(cause, '任务列表未加载，请刷新列表重试。', scope.isActive(), true);
    } finally {
      if (read.isCurrent()) loading.value = false;
    }
  }

  function changePage(page: number): void {
    currentPage.value = page;
    void loadTasks();
  }
  function changePageSize(value: number): void {
    pageSize.value = value;
    changePage(1);
  }
  function searchTasks(): void {
    filters = {
      taskNo: query.taskNo.trim() || undefined,
      workOrderNo: query.workOrderNo.trim() || undefined,
      productKeyword: query.productId ? undefined : query.productKeyword.trim() || undefined,
      productModel: query.productModel.trim() || undefined,
      ...(query.status === 'unassigned' || query.status === 'assigned'
        ? { preparation: query.status }
        : { status: query.status || undefined }),
      taskType: query.taskType || undefined,
      productId: query.productId ?? undefined,
    };
    changePage(1);
  }
  function resetQuery(): void {
    Object.assign(query, emptyQuery);
    searchTasks();
  }

  return {
    query,
    result,
    currentPage,
    pageSize,
    loading,
    failed,
    loadTasks,
    changePage,
    changePageSize,
    searchTasks,
    resetQuery,
  };
}
