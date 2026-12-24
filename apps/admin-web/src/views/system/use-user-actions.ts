import { identityNameMaxLength } from '@mes/contracts/identity';
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, watch, type Ref } from 'vue';
import {
  assignIdentityUserRoles,
  batchResetIdentityUserPasswords,
  createIdentityUser,
  disableIdentityUser,
  enableIdentityUser,
  resetIdentityUserPassword,
  updateIdentityUser,
} from '../../api/generated/identity-users';
import { ApiRequestError, getRequestError } from '../../api/http';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import {
  hasValidText,
  passwordLengthError,
  type UserFields,
  type UserFieldErrors,
  type UserRow,
} from './user-fields';

type UserDraft =
  | { kind: 'create'; fields: UserFields }
  | { kind: 'edit'; user: UserRow; fields: UserFields }
  | { kind: 'roles'; user: UserRow; roleIds: string[] }
  | { kind: 'password'; users: UserRow[]; batch: boolean; password: string };

type DraftFailure = 'conflict' | 'unconfirmed';

interface UserActionContext {
  pageActive: Ref<boolean>;
  users: Readonly<Ref<UserRow[]>>;
  hasCurrentSession(): boolean;
  loadUsers(): Promise<boolean>;
}

const actionNames = {
  create: '新增用户',
  edit: '编辑用户',
  roles: '分配角色',
  password: '重置密码',
} as const;

function makeUserFields(user?: UserRow): UserFields {
  return {
    username: user?.username ?? '',
    displayName: user?.displayName ?? '',
    enabled: user?.enabled ?? true,
    password: '',
    roleIds: [],
  };
}

function roleIdsOf(user: UserRow): string[] {
  return user.roles.map(({ id }) => id);
}

function sameRoleIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

function assertWriteStatus(status: number, expected: number): void {
  if (status !== expected) throw new ApiRequestError('响应无效。', { isIndeterminate: true });
}

function showActionFailure(action: string, error: ApiRequestError): void {
  let message = `${action}失败，请稍后重试。`;
  if (error.status === 403) message = `当前账号没有${action}的权限。`;
  else if (error.code === 'SELF_DISABLE_NOT_ALLOWED') message = '当前登录账号不能停用。';
  else if (error.code === 'IDENTITY_USER_NOT_FOUND') message = '找不到该用户，请刷新列表核对。';
  else if (
    error.code === 'SESSION_REFRESH_UNAVAILABLE' ||
    error.code === 'AUTH_OPERATION_PENDING'
  ) {
    message = '暂时无法验证登录状态，请稍后重试。';
  }
  ElMessage.error({ message, grouping: true });
}

export function useUserActions({
  pageActive,
  users,
  hasCurrentSession,
  loadUsers,
}: UserActionContext) {
  const auth = useAuthStore();
  const sessionGeneration = auth.sessionGeneration;
  const draft = ref<UserDraft>();
  const failure = ref<DraftFailure>();
  const fieldErrors = reactive<UserFieldErrors>({});
  const saving = ref(false);
  const changingStatus = ref(false);
  let confirmingDiscard = false;

  const actionPending = computed(() => saving.value || changingStatus.value);
  const hasUnsavedDraft = computed(() => {
    const current = draft.value;
    if (!current) return false;
    if (failure.value === 'unconfirmed') return true;
    switch (current.kind) {
      case 'create':
        return Boolean(
          current.fields.username ||
          current.fields.displayName ||
          current.fields.password ||
          current.fields.roleIds.length ||
          !current.fields.enabled,
        );
      case 'edit':
        return (
          current.fields.username !== current.user.username ||
          current.fields.displayName !== current.user.displayName
        );
      case 'roles':
        return !sameRoleIds(current.roleIds, roleIdsOf(current.user));
      case 'password':
        return current.password !== '';
    }
  });

  const unregisterCloseGuard = useTabsStore().registerCloseGuard('system-users', () => {
    if (actionPending.value) return 'saving';
    return hasUnsavedDraft.value ? 'dirty' : 'clean';
  });

  function canStart(): boolean {
    return pageActive.value && hasCurrentSession() && !draft.value && !actionPending.value;
  }

  function openCreate(): void {
    if (canStart()) draft.value = { kind: 'create', fields: makeUserFields() };
  }

  function openEdit(user: UserRow): void {
    if (canStart()) draft.value = { kind: 'edit', user, fields: makeUserFields(user) };
  }

  function openAssignRoles(user: UserRow): void {
    if (canStart()) draft.value = { kind: 'roles', user, roleIds: roleIdsOf(user) };
  }

  function openResetPassword(targets: UserRow[], batch = false): void {
    if (!canStart()) return;
    if (!targets.length) {
      ElMessage.warning({ message: '请先选择需要重置密码的用户', grouping: true });
      return;
    }
    draft.value = { kind: 'password', users: [...targets], batch, password: '' };
  }

  function clearFieldError(field: keyof UserFields): void {
    delete fieldErrors[field];
  }

  function clearFieldErrors(): void {
    for (const field of Object.keys(fieldErrors) as (keyof UserFields)[]) clearFieldError(field);
  }

  function discardDraft(): void {
    if (draft.value?.kind === 'password') draft.value.password = '';
    if (draft.value?.kind === 'create') draft.value.fields.password = '';
    draft.value = undefined;
    failure.value = undefined;
    clearFieldErrors();
  }

  async function confirmUserAction(
    message: string,
    title: string,
    confirmButtonText = '确定',
  ): Promise<boolean> {
    try {
      await RouteMessageBox.confirm(message, title, {
        type: 'warning',
        confirmButtonText,
        cancelButtonText: '取消',
      });
      return pageActive.value && hasCurrentSession();
    } catch {
      return false;
    }
  }

  async function cancelDraft(): Promise<void> {
    const current = draft.value;
    if (!current || actionPending.value || confirmingDiscard) return;
    if (!hasUnsavedDraft.value) {
      discardDraft();
      return;
    }

    confirmingDiscard = true;
    try {
      const message =
        failure.value === 'unconfirmed'
          ? '提交结果待确认。确定关闭弹窗并清除输入吗？'
          : '当前输入尚未保存。确定关闭弹窗并清除输入吗？';
      if (await confirmUserAction(message, `关闭${actionNames[current.kind]}`, '关闭'))
        discardDraft();
    } finally {
      confirmingDiscard = false;
    }
  }

  async function confirmLatestRecord(current: UserDraft): Promise<boolean> {
    if (current.kind !== 'edit' && current.kind !== 'roles') return false;
    if (!(await loadUsers()) || !pageActive.value || !hasCurrentSession()) return false;
    const latest = users.value.find(({ id }) => id === current.user.id);
    if (!latest) {
      ElMessage.warning({ message: '当前列表未找到该用户，已保留输入。', grouping: true });
      return false;
    }

    const currentValues =
      current.kind === 'edit'
        ? `最新用户账号为「${latest.username}」，姓名为「${latest.displayName}」。`
        : `最新角色为 ${latest.roles.map(({ name }) => name).join('、') || '-'}。`;
    if (
      !(await confirmUserAction(
        `${currentValues}确定按最新记录提交当前输入吗？`,
        '用户记录已更新',
        '继续保存',
      ))
    )
      return false;
    current.user = latest;
    failure.value = undefined;
    return true;
  }

  function checkDraft(current: UserDraft): boolean {
    clearFieldErrors();
    if (current.kind === 'password' && !hasValidText(current.password, 6, 128)) {
      fieldErrors.password = passwordLengthError;
    }
    if (current.kind === 'create' || current.kind === 'edit') {
      const { username, displayName, password } = current.fields;
      if (!hasValidText(username.trim(), 1, identityNameMaxLength)) {
        fieldErrors.username = `用户账号须为 1 至 ${identityNameMaxLength} 个有效字符。`;
      }
      if (!hasValidText(displayName.trim(), 1, identityNameMaxLength)) {
        fieldErrors.displayName = `姓名须为 1 至 ${identityNameMaxLength} 个有效字符。`;
      }
      if (current.kind === 'create' && !hasValidText(password, 6, 128)) {
        fieldErrors.password = '初始密码须为 6 至 128 个有效字符。';
      }
    }
    return Object.keys(fieldErrors).length === 0;
  }

  function showUnconfirmed(current: UserDraft): void {
    const message =
      current.kind === 'password'
        ? '密码重置结果待确认。请先核对新密码能否用于所选账号，再决定是否重试。'
        : `${actionNames[current.kind]}结果待确认。请刷新列表核对记录，再决定是否重试。`;
    failure.value = 'unconfirmed';
    if (pageActive.value) ElMessage.warning({ message, grouping: true });
  }

  async function sendDraft(current: UserDraft): Promise<void> {
    const options = { skipErrorHandling: true };
    switch (current.kind) {
      case 'create': {
        const { username, displayName, password, enabled, roleIds } = current.fields;
        const { status, data } = await createIdentityUser(
          {
            username: username.trim(),
            displayName: displayName.trim(),
            password,
            enabled,
            roleIds,
          },
          options,
        );
        assertWriteStatus(status, 201);
        if (!data?.id) throw new ApiRequestError('响应无效。', { isIndeterminate: true });
        break;
      }
      case 'edit': {
        const { user, fields } = current;
        const { status } = await updateIdentityUser(
          user.id,
          {
            username: fields.username.trim(),
            displayName: fields.displayName.trim(),
            expectedUsername: user.username,
            expectedDisplayName: user.displayName,
          },
          options,
        );
        assertWriteStatus(status, 204);
        break;
      }
      case 'roles': {
        const { user, roleIds } = current;
        const { status } = await assignIdentityUserRoles(
          user.id,
          { roleIds, expectedRoleIds: roleIdsOf(user) },
          options,
        );
        assertWriteStatus(status, 204);
        break;
      }
      case 'password': {
        const newPassword = current.password;
        const { status } = current.batch
          ? await batchResetIdentityUserPasswords(
              { userIds: current.users.map(({ id }) => id), newPassword },
              { ...options, timeout: 60_000 },
            )
          : await resetIdentityUserPassword(current.users[0].id, { newPassword }, options);
        assertWriteStatus(status, 204);
        break;
      }
    }
  }

  function finishDraft(current: UserDraft): void {
    discardDraft();
    switch (current.kind) {
      case 'password':
        if (current.users.some(({ id }) => id === auth.user?.id)) {
          auth.invalidateSession(sessionGeneration);
        } else {
          ElMessage.success('密码已重置，相关登录会话已失效');
        }
        return;
      case 'create':
        ElMessage.success('用户已新增');
        break;
      case 'edit':
        ElMessage.success('用户信息已更新');
        break;
      case 'roles':
        ElMessage.success('角色已分配');
        break;
    }
    if ('user' in current && current.user.id === auth.user?.id) {
      void auth
        .refreshCurrentUser(sessionGeneration)
        .then(() => {
          if (hasCurrentSession() && auth.hasPermission('identity:users:view')) void loadUsers();
        })
        .catch(() => {
          if (hasCurrentSession()) {
            ElMessage.warning({
              message: '已保存，当前账号信息未刷新，请刷新页面。',
              grouping: true,
            });
          }
        });
    } else {
      void loadUsers();
    }
  }

  function handleDraftError(current: UserDraft, error: ApiRequestError): void {
    if (error.isIndeterminate) {
      showUnconfirmed(current);
    } else if (error.code === 'IDENTITY_USERNAME_EXISTS') {
      fieldErrors.username = '已有相同的用户账号，请输入其他账号。';
    } else if (error.code === 'IDENTITY_ROLE_NOT_FOUND') {
      fieldErrors.roleIds = '所选角色已失效，请重新选择。';
    } else if (error.code === 'CONCURRENT_MODIFICATION') {
      failure.value = 'conflict';
      if (pageActive.value) {
        ElMessage.warning({
          message: '用户记录已更新，已保留输入。再次保存前可核对最新记录。',
          grouping: true,
        });
      }
    } else if (
      current.kind === 'password' &&
      error.status === 400 &&
      error.code === 'VALIDATION_ERROR'
    ) {
      fieldErrors.password = passwordLengthError;
    } else {
      showActionFailure(actionNames[current.kind], error);
    }
  }

  async function submitDraft(): Promise<void> {
    const current = draft.value;
    if (
      !current ||
      !pageActive.value ||
      !hasCurrentSession() ||
      actionPending.value ||
      confirmingDiscard ||
      !checkDraft(current)
    )
      return;

    saving.value = true;
    try {
      if (failure.value === 'conflict' && !(await confirmLatestRecord(current))) return;
      if (failure.value === 'unconfirmed') {
        const message =
          current.kind === 'password'
            ? '请先用上次提交的新密码核对所选账号能否登录。确定需要重试吗？'
            : '请先在用户列表核对上次提交的结果。确定需要重试吗？';
        if (!(await confirmUserAction(message, '提交结果待确认', '重试'))) return;
      }
      await sendDraft(current);
      if (hasCurrentSession()) finishDraft(current);
    } catch (cause: unknown) {
      if (hasCurrentSession()) handleDraftError(current, getRequestError(cause));
    } finally {
      saving.value = false;
    }
  }

  async function toggleStatus(user: UserRow): Promise<void> {
    if (!canStart() || (user.enabled && user.id === auth.user?.id)) return;
    const action = user.enabled ? '停用' : '启用';
    const userLabel = `用户「${user.displayName}」（${user.username}）`;
    changingStatus.value = true;
    try {
      const effect = user.enabled ? '停用后，该用户的登录会话会失效。' : '启用后，该用户可以登录。';
      if (!(await confirmUserAction(`确定${action}${userLabel}吗？${effect}`, `${action}用户`)))
        return;

      const { status } = await (user.enabled ? disableIdentityUser : enableIdentityUser)(user.id, {
        skipErrorHandling: true,
      });
      if (!hasCurrentSession()) return;
      assertWriteStatus(status, 204);
      ElMessage.success(`用户已${action}`);
      void loadUsers();
    } catch (cause: unknown) {
      if (!hasCurrentSession()) return;
      const error = getRequestError(cause);
      if (error.isIndeterminate) {
        ElMessage.warning({
          message: `${userLabel}的${action}结果待确认。请刷新列表核对状态，再决定是否重试。`,
          grouping: true,
        });
      } else {
        showActionFailure(`${action}用户`, error);
      }
    } finally {
      changingStatus.value = false;
    }
  }

  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
  }

  watch(
    () => actionPending.value || hasUnsavedDraft.value,
    (shouldWarn) => {
      if (shouldWarn) window.addEventListener('beforeunload', warnBeforeUnload);
      else window.removeEventListener('beforeunload', warnBeforeUnload);
    },
  );

  onScopeDispose(() => {
    unregisterCloseGuard();
    window.removeEventListener('beforeunload', warnBeforeUnload);
    discardDraft();
  });

  return {
    draft,
    fieldErrors,
    saving,
    actionPending,
    openCreate,
    openEdit,
    openAssignRoles,
    openResetPassword,
    clearFieldError,
    cancelDraft,
    submitDraft,
    toggleStatus,
  };
}
