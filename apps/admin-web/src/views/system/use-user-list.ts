import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, shallowRef, type Ref } from 'vue';
import type { IdentityUserPageDto, ListIdentityUsersParams } from '../../api/generated/api.schemas';
import { listIdentityUsers } from '../../api/generated/identity-users';
import { getRequestError } from '../../api/http';
import { rejectPagePermission } from '../../router';
import type { UserRole, UserRow } from './user-fields';

type UserFilters = Omit<ListIdentityUsersParams, 'page' | 'pageSize'>;
type UserStatus = NonNullable<UserFilters['status']>;

const emptyQuery = {
  keyword: '',
  username: '',
  displayName: '',
  roleId: '',
  status: '' as UserStatus | '',
};

export function useUserList(hasCurrentSession: () => boolean, pageActive: Ref<boolean>) {
  const query = reactive({ ...emptyQuery });
  const appliedFilters = shallowRef<UserFilters>({});
  const currentPage = ref(1);
  const pageSize = ref(10);
  const userPage = shallowRef<IdentityUserPageDto>();
  const selectedUsers = shallowRef<UserRow[]>([]);
  const loading = ref(false);
  const listFailed = ref(false);
  let listRequest: AbortController | undefined;

  const users = computed(() => {
    const page = userPage.value;
    return page?.page === currentPage.value && page.pageSize === pageSize.value ? page.items : [];
  });

  const emptyText = computed(() => {
    if (loading.value) return '正在加载用户…';
    if (listFailed.value) return '用户列表未加载';
    return Object.values(appliedFilters.value).some(Boolean)
      ? '当前筛选条件下没有用户。'
      : '当前页没有用户。';
  });

  async function loadUsers(): Promise<boolean> {
    if (!hasCurrentSession()) return false;
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    loading.value = true;
    listFailed.value = false;
    try {
      const { data, status } = await listIdentityUsers(
        { ...appliedFilters.value, page: currentPage.value, pageSize: pageSize.value },
        { signal: request.signal, skipErrorHandling: true },
      );
      if (listRequest !== request || !hasCurrentSession()) return false;
      if (status !== 200 || !Array.isArray(data?.items)) throw new Error('用户列表响应无效。');

      userPage.value = data;
      const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
      if (data.page > lastPage) {
        currentPage.value = lastPage;
        return await loadUsers();
      }
      return true;
    } catch (cause: unknown) {
      if (listRequest !== request || !hasCurrentSession()) return false;
      listFailed.value = true;
      const error = getRequestError(cause);
      if (error.status === 403) {
        userPage.value = undefined;
        rejectPagePermission('system-users');
      } else if (pageActive.value) {
        ElMessage.error({
          message:
            error.status === 400
              ? '查询条件无效，请核对后重新查询。'
              : '用户列表未加载，请刷新或重新查询。',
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
    const filters: UserFilters = {
      keyword: query.keyword.trim() || undefined,
      username: query.username.trim() || undefined,
      displayName: query.displayName.trim() || undefined,
      roleId: query.roleId || undefined,
      status: query.status || undefined,
    };
    if (JSON.stringify(filters) !== JSON.stringify(appliedFilters.value))
      userPage.value = undefined;
    appliedFilters.value = filters;
    currentPage.value = 1;
    void loadUsers();
  }

  function resetQuery(): void {
    Object.assign(query, emptyQuery);
    handleSearch();
  }

  function handlePageChange(page: number): void {
    if (page === currentPage.value) return;
    currentPage.value = page;
    void loadUsers();
  }

  function handlePageSizeChange(size: number): void {
    if (size === pageSize.value) return;
    pageSize.value = size;
    currentPage.value = 1;
    void loadUsers();
  }

  function handleSelectionChange(selection: UserRow[]): void {
    selectedUsers.value = selection;
  }

  onScopeDispose(() => listRequest?.abort());

  return {
    query,
    currentPage,
    pageSize,
    userPage,
    users,
    selectedUsers,
    loading,
    emptyText,
    loadUsers,
    handleSearch,
    resetQuery,
    handlePageChange,
    handlePageSizeChange,
    handleSelectionChange,
  };
}

type RoleRequest = (options: {
  signal: AbortSignal;
  skipErrorHandling: true;
}) => Promise<{ status: number; data: UserRole[] }>;

export function useUserRoleOptions(
  listRoles: RoleRequest,
  hasCurrentSession: () => boolean,
  pageActive: Ref<boolean>,
) {
  const options = shallowRef<UserRole[]>([]);
  const loading = ref(false);
  let request: AbortController | undefined;

  async function refresh(reportFailure = true): Promise<void> {
    if (!hasCurrentSession() || request) return;
    request = new AbortController();
    loading.value = true;
    try {
      const result = await listRoles({ signal: request.signal, skipErrorHandling: true });
      if (!hasCurrentSession()) return;
      if (result.status !== 200 || !Array.isArray(result.data)) {
        throw new Error('角色选项响应无效。');
      }
      options.value = result.data;
    } catch (cause: unknown) {
      if (!hasCurrentSession() || !pageActive.value || !reportFailure) return;
      ElMessage.error({
        message:
          getRequestError(cause).status === 403
            ? '当前账号没有获取角色选项的权限。'
            : '角色选项未加载，请重新展开下拉框。',
        grouping: true,
      });
    } finally {
      request = undefined;
      loading.value = false;
    }
  }

  onScopeDispose(() => request?.abort());
  return { options, loading, refresh };
}
