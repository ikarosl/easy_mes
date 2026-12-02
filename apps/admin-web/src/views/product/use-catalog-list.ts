import { ElMessage } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
} from 'vue';
import { getRequestError, type ApiRequestError } from '../../api/http';
import { useAuthStore } from '../../stores/auth';

type CatalogRouteName =
  | 'product-products'
  | 'product-categories'
  | 'product-processes'
  | 'product-process-routes';
type CatalogResource =
  | 'product:products'
  | 'product:categories'
  | 'product:materials'
  | 'product:processes'
  | 'product:routes';

export function useCatalogPageScope(routeName: CatalogRouteName, resource: CatalogResource) {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  const viewPermissions = [`${resource}:view`];
  if (resource === 'product:materials') viewPermissions.push('product:products:view');
  const active = ref(true);
  let disposed = false;

  onActivated(() => (active.value = true));
  onDeactivated(() => (active.value = false));
  onScopeDispose(() => (disposed = true));

  return {
    routeName,
    active,
    isCurrent: () =>
      !disposed &&
      auth.status === 'authenticated' &&
      auth.sessionGeneration === generation &&
      viewPermissions.some((permission) => auth.hasPermission(permission)),
    canCreate: computed(() => auth.hasPermission(`${resource}:create`)),
    canUpdate: computed(() => auth.hasPermission(`${resource}:update`)),
    canChangeStatus: computed(() => auth.hasPermission(`${resource}:change-status`)),
    rejectViewPermission: () => {
      for (const permission of viewPermissions) auth.rejectPagePermission(permission);
    },
  };
}

export type CatalogPageScope = ReturnType<typeof useCatalogPageScope>;

export function canShowCatalogError(error: ApiRequestError): boolean {
  return (
    (error.status !== 401 || error.code === 'SESSION_REFRESH_UNAVAILABLE') &&
    error.code !== 'SESSION_CHANGED'
  );
}

export function useCatalogList<Row, Filters>(
  scope: CatalogPageScope,
  label: string,
  readFilters: () => Filters,
  fetchPage: (
    query: Filters & { page: number; pageSize: number },
    options: { signal: AbortSignal; skipErrorHandling: true },
  ) => Promise<{ data: { items: Row[]; total: number } }>,
) {
  const items = shallowRef<Row[]>([]);
  const total = ref<number>();
  const currentPage = ref(1);
  const pageSize = ref(10);
  const loading = ref(false);
  const listFailed = ref(false);
  let filters = readFilters();
  let lastQuery = '';
  let pending: AbortController | undefined;

  async function loadPage(): Promise<void> {
    if (!scope.isCurrent()) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    loading.value = true;
    listFailed.value = false;

    const query = { ...filters, page: currentPage.value, pageSize: pageSize.value };
    const signature = JSON.stringify(query);
    if (signature !== lastQuery) items.value = [];
    lastQuery = signature;
    const isLatest = () => pending === request && scope.isCurrent();

    try {
      const { data } = await fetchPage(query, { signal: request.signal, skipErrorHandling: true });
      if (!isLatest()) return;
      if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) {
        throw new Error('Invalid catalog page');
      }
      items.value = data.items;
      total.value = data.total;
    } catch (cause) {
      if (!isLatest()) return;
      listFailed.value = true;
      const error = getRequestError(cause);
      if (error.status === 403) scope.rejectViewPermission();
      else if (scope.active.value && canShowCatalogError(error)) {
        ElMessage.error({ message: `${label}列表未加载，请刷新列表重试。`, grouping: true });
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        loading.value = false;
      }
    }
  }

  function search(): void {
    filters = readFilters();
    currentPage.value = 1;
    void loadPage();
  }

  function changePage(page: number): void {
    if (currentPage.value === page) return;
    currentPage.value = page;
    void loadPage();
  }

  function changePageSize(size: number): void {
    if (pageSize.value === size) return;
    pageSize.value = size;
    currentPage.value = 1;
    void loadPage();
  }

  onMounted(loadPage);
  onScopeDispose(() => {
    pending?.abort();
    pending = undefined;
  });

  return {
    items,
    total,
    currentPage,
    pageSize,
    loading,
    listFailed,
    loadPage,
    search,
    changePage,
    changePageSize,
  };
}
