<template>
  <section>
    <div class="query-panel">
      <el-form
        class="query-form"
        :inline="true"
        :model="query"
        @submit.prevent="handleSearch"
      >
        <el-form-item label="角色名称：">
          <el-input
            v-model="query.name"
            v-bind="textLimit(identityNameMaxLength)"
            clearable
            @clear="handleSearch"
            placeholder="请输入角色名称"
          />
        </el-form-item>
        <el-form-item label="角色编码：">
          <el-input
            v-model="query.code"
            v-bind="textLimit(identityNameMaxLength)"
            clearable
            @clear="handleSearch"
            placeholder="请输入角色编码"
          />
        </el-form-item>
        <el-form-item label="状态：">
          <el-select
            v-model="query.status"
            :value-on-clear="''"
            clearable
            @clear="handleSearch"
            placeholder="全部"
          >
            <el-option
              label="全部"
              value=""
            />
            <el-option
              v-for="(label, status) in roleStatusLabels"
              :key="status"
              :label="label"
              :value="status"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="query-actions">
          <el-button
            type="primary"
            native-type="submit"
            >查询</el-button
          >
          <el-button @click="resetQuery">重置</el-button>
          <el-button
            link
            type="primary"
            :aria-expanded="moreFilters"
            @click="moreFilters = !moreFilters"
          >
            {{ moreFilters ? '收起筛选' : '更多筛选'
            }}<span v-if="!moreFilters && query.description.trim()">（1）</span>
            <el-icon class="el-icon--right"
              ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
            /></el-icon>
          </el-button>
        </el-form-item>
        <el-form-item
          v-if="moreFilters"
          class="extra-filter"
          label="角色说明："
        >
          <el-input
            v-model="query.description"
            v-bind="textLimit(identityNameMaxLength)"
            clearable
            @clear="handleSearch"
            placeholder="请输入角色说明"
          />
        </el-form-item>
      </el-form>
    </div>

    <div
      class="table-panel"
      aria-label="角色列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            type="primary"
            :icon="Plus"
            :disabled="actionPending"
            @click="openCreate"
            >新增角色</el-button
          >
        </template>
        <template #tools>
          <el-tooltip
            content="刷新"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              aria-label="刷新"
              @click="loadRoles"
            />
          </el-tooltip>
        </template>
      </TableToolbar>

      <el-table
        v-loading="loading"
        :data="roles"
        :empty-text="emptyText"
        class="data-table"
        row-key="id"
      >
        <el-table-column
          type="selection"
          width="56"
        />
        <el-table-column
          label="角色名称"
          min-width="120"
        >
          <template #default="{ row }">
            <span
              class="role-name"
              :title="row.description || undefined"
              >{{ row.name }}</span
            >
          </template>
        </el-table-column>
        <el-table-column
          label="角色编码"
          min-width="150"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ row.code ?? '-' }}</template>
        </el-table-column>
        <el-table-column
          prop="userCount"
          label="关联用户数"
          width="120"
          align="center"
        />
        <el-table-column
          label="状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.status === 'enabled' ? 'success' : 'info'"
              effect="light"
            >
              {{ formatStatus(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="更新时间"
          min-width="170"
        >
          <template #default="{ row }">{{ formatRoleUpdatedAt(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="190"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="actionPending"
              @click="openEdit(row)"
              >编辑</el-button
            >
            <el-button
              link
              type="primary"
              :disabled="actionPending"
              @click="openAssignPermissions(row)"
              >分配权限</el-button
            >
            <el-button
              link
              type="danger"
              :disabled="actionPending"
              @click="deleteRole(row)"
              >删除</el-button
            >
          </template>
        </el-table-column>
      </el-table>

      <PaginationFooter
        :total="rolePage?.total"
        :current-page="currentPage"
        :page-size="pageSize"
        @update:page-size="handlePageSizeChange"
        @page-change="handlePageChange"
      />
    </div>

    <RoleFormDialog
      :visible="pageActive && Boolean(formDraft)"
      :role="formDraft?.original"
      :fields="formDraft?.fields"
      :submitting="savingRole"
      :field-errors="fieldErrors"
      @cancel="cancelForm"
      @save="saveRole"
      @field-change="clearFieldError"
    />

    <RolePermissionDialog
      ref="permissionDialog"
      :page-active="pageActive"
      :role="permissionRole"
      @cancel="permissionRole = undefined"
      @saved="finishPermissions"
    />
  </section>
</template>

<script setup lang="ts">
import {
  identityNameMaxLength,
  identityRoleNameMaxLength,
  identityRoleDescriptionMaxLength,
} from '@mes/contracts/identity';
import { textLimit } from '../../text-limit';
import { ArrowDown, ArrowUp, Plus, Refresh } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import type { CreateIdentityRoleDto } from '../../api/generated/api.schemas';
import {
  createIdentityRole,
  deleteIdentityRole,
  listIdentityRoles,
  updateIdentityRole,
} from '../../api/generated/identity-roles';
import { ApiRequestError, getRequestError } from '../../api/http';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { rejectPagePermission } from '../../router';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import RoleFormDialog from './components/RoleFormDialog.vue';
import RolePermissionDialog from './components/RolePermissionDialog.vue';
import {
  formatRoleUpdatedAt,
  roleFieldsOf,
  roleStatusLabels,
  type RoleFieldErrors,
  type RoleFields,
  type RoleRow,
} from './role-fields';
import { useSystemRoles } from './use-system-roles';
import { hasValidText } from './user-fields';

defineOptions({ name: 'RolesPage' });

interface RoleDraft {
  original?: RoleRow;
  fields: RoleFields;
}

type SaveFailure = { kind: 'conflict' } | { kind: 'unconfirmed'; submitted: CreateIdentityRoleDto };

const auth = useAuthStore();
const sessionGeneration = auth.sessionGeneration;
const pageActive = ref(true);
const moreFilters = ref(false);
let disposed = false;

function hasCurrentSession(): boolean {
  return !disposed && auth.sessionGeneration === sessionGeneration;
}

const {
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
  handlePageChange,
  handlePageSizeChange,
} = useSystemRoles(hasCurrentSession, pageActive);

const formDraft = ref<RoleDraft>();
const saveFailure = shallowRef<SaveFailure>();
const fieldErrors = reactive<RoleFieldErrors>({});
const savingRole = ref(false);
const deletingRole = ref(false);
const permissionRole = shallowRef<RoleRow>();
const permissionDialog =
  useTemplateRef<InstanceType<typeof RolePermissionDialog>>('permissionDialog');
let confirmingDiscard = false;

const actionPending = computed(
  () => savingRole.value || deletingRole.value || Boolean(permissionDialog.value?.saving),
);
const formDirty = computed(() => {
  const draft = formDraft.value;
  if (!draft) return false;
  const original = roleFieldsOf(draft.original);
  const { name, code, description, enabled } = draft.fields;
  return (
    saveFailure.value?.kind === 'unconfirmed' ||
    name !== original.name ||
    code !== original.code ||
    description !== original.description ||
    enabled !== original.enabled
  );
});
const hasUnsavedDraft = computed(() => formDirty.value || Boolean(permissionDialog.value?.dirty));

const unregisterCloseGuard = useTabsStore().registerCloseGuard('system-roles', () => {
  if (actionPending.value) return 'saving';
  return hasUnsavedDraft.value ? 'dirty' : 'clean';
});

function formatStatus(status: RoleRow['status']): string {
  return roleStatusLabels[status];
}

function canStart(): boolean {
  return (
    pageActive.value &&
    hasCurrentSession() &&
    !formDraft.value &&
    !permissionRole.value &&
    !actionPending.value
  );
}

function openCreate(): void {
  if (canStart()) formDraft.value = { fields: roleFieldsOf() };
}

function openEdit(role: RoleRow): void {
  if (canStart()) formDraft.value = { original: role, fields: roleFieldsOf(role) };
}

function openAssignPermissions(role: RoleRow): void {
  if (canStart()) permissionRole.value = { ...role };
}

function finishPermissions(): void {
  permissionRole.value = undefined;
  void loadRoles();
}

function clearFieldError(field: keyof RoleFieldErrors): void {
  delete fieldErrors[field];
}

function clearFieldErrors(): void {
  for (const field of Object.keys(fieldErrors) as (keyof RoleFieldErrors)[]) clearFieldError(field);
}

function discardForm(): void {
  formDraft.value = undefined;
  saveFailure.value = undefined;
  clearFieldErrors();
}

async function confirmAction(message: string, title: string, confirmButtonText: string) {
  try {
    await RouteMessageBox.confirm(message, title, {
      type: 'warning',
      confirmButtonText,
      cancelButtonText: '取消',
    });
    return hasCurrentSession() && pageActive.value;
  } catch {
    return false;
  }
}

async function cancelForm(): Promise<void> {
  if (!formDraft.value || savingRole.value || confirmingDiscard) return;
  if (!formDirty.value) {
    discardForm();
    return;
  }
  confirmingDiscard = true;
  try {
    const message =
      saveFailure.value?.kind === 'unconfirmed'
        ? '提交结果待确认。确定关闭弹窗并清除输入吗？'
        : '当前输入尚未保存。确定关闭弹窗并清除输入吗？';
    if (await confirmAction(message, '关闭角色表单', '关闭')) discardForm();
  } finally {
    confirmingDiscard = false;
  }
}

function makePayload(fields: RoleFields): CreateIdentityRoleDto | undefined {
  clearFieldErrors();
  const name = fields.name.trim();
  const code = fields.code.trim();
  const description = fields.description.trim();
  if (!hasValidText(name, 1, identityRoleNameMaxLength))
    fieldErrors.name = `请输入 1 至 ${identityRoleNameMaxLength} 个字符的角色名称。`;
  if (!hasValidText(code, 1, identityNameMaxLength))
    fieldErrors.code = `请输入 1 至 ${identityNameMaxLength} 个字符的角色编码。`;
  if (!hasValidText(description, 0, identityRoleDescriptionMaxLength))
    fieldErrors.description = `角色说明最多 ${identityRoleDescriptionMaxLength} 个字符。`;
  if (Object.keys(fieldErrors).length) return;
  return {
    name,
    code,
    description: description || null,
    status: fields.enabled ? 'enabled' : 'disabled',
  };
}

function matchesRoleFields(role: RoleRow, fields: CreateIdentityRoleDto): boolean {
  return (
    role.name === fields.name &&
    role.code === fields.code &&
    role.description === fields.description &&
    role.status === fields.status
  );
}

async function reviewPreviousSave(
  draft: RoleDraft,
  payload: CreateIdentityRoleDto,
  failure: SaveFailure,
): Promise<boolean> {
  if (draft.original) {
    if (!(await loadRoles()) || !hasCurrentSession() || !pageActive.value) return false;
    const latest = roles.value.find(({ id }) => id === draft.original?.id);
    if (!latest) {
      ElMessage.warning('当前列表中未找到该角色，已保留输入。请重新查询后核对角色资料。');
      return false;
    }
    if (matchesRoleFields(latest, payload)) {
      discardForm();
      ElMessage.success('该角色的当前资料与填写内容一致。');
      return false;
    }
    const latestValues = `最新角色名称为「${latest.name}」，编码为「${latest.code ?? '-'}」，状态为「${formatStatus(latest.status)}」，说明为「${latest.description ?? '-'}」。`;
    const title = failure.kind === 'conflict' ? '角色记录已更新' : '提交结果待确认';
    if (!(await confirmAction(latestValues + '确定按最新记录保存当前输入吗？', title, '继续保存')))
      return false;
    draft.original = latest;
    return true;
  }

  if (failure.kind !== 'unconfirmed') return false;
  try {
    const { submitted } = failure;
    const { data, status } = await listIdentityRoles(
      { page: 1, pageSize: 100, code: submitted.code },
      { skipErrorHandling: true },
    );
    if (!hasCurrentSession() || !pageActive.value) return false;
    if (status !== 200 || !Array.isArray(data?.items)) throw new Error('角色列表响应无效。');
    const existing = data.items.find(({ code }) => code === submitted.code);
    if (existing && payload.code === submitted.code && matchesRoleFields(existing, payload)) {
      discardForm();
      ElMessage.success('该编码的角色已存在，当前资料与填写内容一致。');
      void loadRoles();
      return false;
    }
    if (existing && payload.code === submitted.code) {
      ElMessage.warning(
        `已找到编码为「${submitted.code}」的角色「${existing.name}」。请关闭弹窗后核对现有角色。`,
      );
      return false;
    }
    const result = existing
      ? `上次提交的编码「${submitted.code}」已出现在列表中，角色名称为「${existing.name}」。`
      : `当前查询结果中未找到上次提交的编码「${submitted.code}」。`;
    return await confirmAction(
      result + '确定提交现在填写的角色资料吗？',
      '提交结果待确认',
      '继续保存',
    );
  } catch (cause: unknown) {
    if (!hasCurrentSession() || !pageActive.value) return false;
    if (getRequestError(cause).status === 403) rejectPagePermission('system-roles');
    else ElMessage.warning('上次提交结果暂时无法核对。已保留输入，请稍后再试。');
    return false;
  }
}

function showWriteFailure(action: string, error: ApiRequestError): void {
  const message =
    error.code === 'FORBIDDEN'
      ? `当前账号无法${action}。请核对操作权限和目标角色的授权。`
      : error.status === 403
        ? `当前账号没有${action}的权限。`
        : error.message;
  ElMessage.error({ message, grouping: true });
}

async function saveRole(): Promise<void> {
  const draft = formDraft.value;
  if (!draft || !pageActive.value || !hasCurrentSession() || savingRole.value || confirmingDiscard)
    return;
  const payload = makePayload(draft.fields);
  if (!payload) return;

  savingRole.value = true;
  try {
    const failure = saveFailure.value;
    if (failure && !(await reviewPreviousSave(draft, payload, failure))) return;
    if (!hasCurrentSession() || !pageActive.value || formDraft.value !== draft) return;

    const original = draft.original;
    const options = { skipErrorHandling: true };
    const result = original
      ? await updateIdentityRole(original.id, { ...payload, version: original.version }, options)
      : await createIdentityRole(payload, options);
    if (!hasCurrentSession() || formDraft.value !== draft) return;
    if (result.status !== (original ? 204 : 201)) {
      throw new ApiRequestError('角色保存响应无效。', { isIndeterminate: true });
    }
    discardForm();
    ElMessage.success(original ? '角色已更新' : '角色已新增');
    void loadRoles();
  } catch (cause: unknown) {
    if (!hasCurrentSession() || formDraft.value !== draft) return;
    const error = getRequestError(cause);
    if (error.isIndeterminate) {
      saveFailure.value = { kind: 'unconfirmed', submitted: payload };
      ElMessage.warning({
        message: `角色「${payload.name}」（${payload.code}）的保存结果待确认。再次保存前请先核对记录。`,
        grouping: true,
      });
    } else {
      saveFailure.value = undefined;
      if (error.code === 'IDENTITY_ROLE_NAME_EXISTS') {
        fieldErrors.name = '已有同名角色，请输入其他角色名称。';
      } else if (error.code === 'IDENTITY_ROLE_CODE_EXISTS') {
        fieldErrors.code = '已有相同的角色编码，请输入其他编码。';
      } else if (error.code === 'CONCURRENT_MODIFICATION') {
        saveFailure.value = { kind: 'conflict' };
        ElMessage.warning({
          message: '角色已被更新，已保留输入。再次保存前请先核对最新资料。',
          grouping: true,
        });
      } else {
        showWriteFailure('保存该角色', error);
      }
    }
  } finally {
    savingRole.value = false;
  }
}

async function deleteRole(role: RoleRow): Promise<void> {
  if (!canStart()) return;
  deletingRole.value = true;
  const label = `角色「${role.name}」${role.code ? '（' + role.code + '）' : ''}`;
  try {
    const message = `确定删除${label}吗？当前关联 ${role.userCount} 个用户。删除会停用该角色，操作无法撤回。`;
    if (!(await confirmAction(message, '删除角色', '删除'))) return;
    const { status } = await deleteIdentityRole(
      role.id,
      { version: role.version },
      { skipErrorHandling: true },
    );
    if (!hasCurrentSession()) return;
    if (status !== 204) throw new ApiRequestError('角色删除响应无效。', { isIndeterminate: true });
    ElMessage.success('角色已删除');
    void loadRoles();
  } catch (cause: unknown) {
    if (!hasCurrentSession()) return;
    const error = getRequestError(cause);
    if (error.isIndeterminate) {
      ElMessage.warning({
        message: `${label}的删除结果待确认。请刷新列表核对该角色，再决定是否重试。`,
        grouping: true,
      });
    } else if (error.code === 'CONCURRENT_MODIFICATION') {
      ElMessage.warning('角色已更新，请刷新列表核对后再删除。');
    } else {
      showWriteFailure('删除该角色', error);
    }
  } finally {
    deletingRole.value = false;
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

onMounted(loadRoles);
onActivated(() => {
  pageActive.value = true;
});
onDeactivated(() => {
  pageActive.value = false;
});
onScopeDispose(() => {
  disposed = true;
  unregisterCloseGuard();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<style scoped>
.query-panel,
.table-panel {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #ffffff;
}
.query-panel {
  padding: 20px 20px 8px;
  margin-bottom: 16px;
}
.query-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px 34px;
}
.query-form :deep(.el-form-item) {
  margin-right: 0;
  margin-bottom: 16px;
}
.query-form :deep(.el-form-item__label) {
  height: 34px;
  padding-right: 8px;
  color: #1f2937;
  font-size: 14px;
  font-weight: 500;
  line-height: 34px;
}
.query-form :deep(.el-input) {
  width: 132px;
}
.query-form :deep(.el-select) {
  width: 184px;
}
.query-form :deep(.el-input__wrapper),
.query-form :deep(.el-select__wrapper) {
  min-height: 34px;
  border-radius: 6px;
  box-shadow: 0 0 0 1px #e5e7eb inset;
}
.extra-filter {
  flex-basis: 100%;
  grid-column: 1 / -1;
}
.query-actions {
  margin-left: auto;
}
.query-actions :deep(.el-button) {
  min-width: 76px;
  height: 34px;
  border-radius: 6px;
}
.query-actions :deep(.el-button + .el-button) {
  margin-left: 12px;
}

.table-panel {
  overflow: hidden;
}

.data-table {
  width: 100%;
  color: #1f2937;
  font-size: 14px;
}
.data-table :deep(.el-table__header th) {
  height: 48px;
  background: #f9fafb;
  color: #1f2937;
  font-weight: 600;
}
.data-table :deep(.el-table__row) {
  height: 48px;
}
.data-table :deep(.el-table__row:hover) {
  background: #f3f4f6;
}
.data-table :deep(.el-table__cell) {
  border-bottom-color: #e5e7eb;
}
.data-table :deep(.el-checkbox__inner) {
  width: 16px;
  height: 16px;
  border-color: #e5e7eb;
  border-radius: 4px;
}
.role-name {
  display: inline-block;
  max-width: 120px;
  color: #1f2937;
  font-weight: 600;
  line-height: 1.45;
  white-space: normal;
}
.data-table :deep(.el-tag) {
  height: 24px;
  min-width: 52px;
  padding: 0 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  line-height: 24px;
  text-align: center;
}
.data-table :deep(.el-tag--success) {
  background: #dcfce7;
  color: #22c55e;
}
.data-table :deep(.el-tag--info) {
  background: #f3f4f6;
  color: #6b7280;
}
.data-table :deep(.el-button.is-link) {
  padding: 0;
  font-weight: 500;
}

@media (max-width: 1120px) {
  .query-form {
    display: grid;
    grid-template-columns: repeat(2, minmax(240px, 1fr));
  }
  .query-actions {
    margin-left: 0;
  }
}

@media (max-width: 760px) {
  .query-form {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
