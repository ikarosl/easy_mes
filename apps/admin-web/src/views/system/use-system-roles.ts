import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, shallowRef, type Ref } from 'vue';
import type { IdentityRolePageDto, ListIdentityRolesParams } from '../../api/generated/api.schemas';
import { listIdentityRoles } from '../../api/generated/identity-roles';
import { getRequestError } from '../../api/http';
import { rejectPagePermission } from '../../router';
import type { RoleRow } from './role-fields';

type RoleFilters = Omit<ListIdentityRolesParams, 'page' | 'pageSize'>;
const emptyQuery = {
  description: '',
  name: '',
  code: '',
  status: '' as RoleRow['status'] | '',
};

export function useSystemRoles(hasCurrentSession: () => boolean, pageActive: Ref<boolean>) {
  const query = reactive({ ...emptyQuery });
  const appliedFilters = shallowRef<RoleFilters>({});
  const rolePage = shallowRef<IdentityRolePageDto>();
  const currentPage = ref(1);
  const pageSize = ref(10);
  const loading = ref(false);
  const listFailed = ref(false);
  let listRequest: AbortController | undefined;

  const roles = computed(() => {
    const page = rolePage.value;
    return page?.page === currentPage.value && page.pageSize === pageSize.value ? page.items : [];
  });

  const emptyText = computed(() => {
    if (loading.value) return '正在加载角色…';
    if (listFailed.value) return '角色列表未加载';
    return Object.values(appliedFilters.value).some(Boolean)
      ? '当前筛选条件下没有角色。'
      : '当前页没有角色。';
  });

  async function loadRoles(): Promise<boolean> {
    if (!hasCurrentSession()) return false;
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    loading.value = true;
    listFailed.value = false;
    try {
      const { data, status } = await listIdentityRoles(
        { ...appliedFilters.value, page: currentPage.value, pageSize: pageSize.value },
        { signal: request.signal, skipErrorHandling: true },
      );
      if (listRequest !== request || !hasCurrentSession()) return false;
      if (status !== 200 || !Array.isArray(data?.items)) throw new Error('角色列表响应无效。');

      rolePage.value = data;
      const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
      if (data.page > lastPage) {
        currentPage.value = lastPage;
        return await loadRoles();
      }
      return true;
    } catch (cause: unknown) {
      if (listRequest !== request || !hasCurrentSession()) return false;
      listFailed.value = true;
      const error = getRequestError(cause);
      if (error.status === 403) {
        rolePage.value = undefined;
        rejectPagePermission('system-roles');
      } else if (pageActive.value) {
        ElMessage.error({
          message:
            error.status === 400
              ? '查询条件无效，请核对后重新查询。'
              : '角色列表未加载，请刷新或重新查询。',
          grouping: true,
        });
      }
      return false;
    } finally {
      if (listRequest === request) {
        listRequest = undefined;
        loading.value = false;
      }
    }
  }

  function handleSearch(): void {
    const filters: RoleFilters = {
      description: query.description.trim() || undefined,
      name: query.name.trim() || undefined,
      code: query.code.trim() || undefined,
      status: query.status || undefined,
    };
    if (JSON.stringify(filters) !== JSON.stringify(appliedFilters.value))
      rolePage.value = undefined;
    appliedFilters.value = filters;
    currentPage.value = 1;
    void loadRoles();
  }

  function resetQuery(): void {
    Object.assign(query, emptyQuery);
    handleSearch();
  }

  function handlePageSizeChange(size: number): void {
    if (size === pageSize.value) return;
    pageSize.value = size;
    currentPage.value = 1;
    void loadRoles();
  }

  function handlePageChange(page: number): void {
    if (page === currentPage.value) return;
    currentPage.value = page;
    void loadRoles();
  }

  onScopeDispose(() => listRequest?.abort());

  return {
    query,
    currentPage,
    pageSize,
    rolePage,
    roles,
    loading,
    emptyText,
    loadRoles,
    handleSearch,
    resetQuery,
    handlePageSizeChange,
    handlePageChange,
  };
}
