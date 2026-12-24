<template>
  <section>
    <div
      class="query-panel"
      aria-label="用户筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="handleSearch"
      >
        <el-form-item label="用户账号：">
          <el-input
            v-model="query.username"
            v-bind="textLimit(identityNameMaxLength)"
            clearable
            @clear="handleSearch"
            placeholder="请输入用户账号"
          />
        </el-form-item>
        <el-form-item label="姓名：">
          <el-input
            v-model="query.displayName"
            v-bind="textLimit(identityNameMaxLength)"
            clearable
            @clear="handleSearch"
            placeholder="请输入姓名"
          />
        </el-form-item>
        <el-form-item label="状态：">
          <el-select
            v-model="query.status"
            :value-on-clear="''"
            clearable
            @clear="handleSearch"
            placeholder="请选择状态"
          >
            <el-option
              v-for="(label, status) in userStatusLabels"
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
            }}<span v-if="!moreFilters && query.roleId">（1）</span>
            <el-icon class="el-icon--right"
              ><ArrowUp v-if="moreFilters" /><ArrowDown v-else
            /></el-icon>
          </el-button>
        </el-form-item>
        <el-form-item
          v-if="moreFilters"
          class="extra-filter"
          label="角色："
        >
          <el-select
            v-model="query.roleId"
            :value-on-clear="''"
            clearable
            @clear="handleSearch"
            placeholder="请选择角色"
            :loading="filterRoles.loading.value"
            @visible-change="(visible: boolean) => visible && filterRoles.refresh()"
          >
            <el-option
              v-for="role in filterRoles.options.value"
              :key="role.id"
              :label="role.name"
              :value="role.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
    </div>

    <div
      class="table-panel"
      aria-label="用户列表"
      :aria-busy="loading"
    >
      <div class="table-toolbar">
        <div class="toolbar-actions">
          <el-button
            type="primary"
            :icon="Plus"
            :disabled="actionPending"
            @click="openCreate"
            >新增用户</el-button
          >
          <el-button
            :icon="Key"
            :disabled="actionPending || loading"
            @click="openResetPassword(selectedUsers, true)"
            >重置密码</el-button
          >
        </div>
        <div class="toolbar-tools">
          <el-tooltip
            content="刷新列表"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              aria-label="刷新列表"
              :loading="loading"
              @click="loadUsers"
            />
          </el-tooltip>
        </div>
      </div>

      <el-table
        v-loading="loading"
        :data="users"
        :empty-text="emptyText"
        class="data-table"
        row-key="id"
        @selection-change="handleSelectionChange"
      >
        <el-table-column
          type="selection"
          width="56"
        />
        <el-table-column
          prop="username"
          label="用户账号"
          min-width="110"
          show-overflow-tooltip
        />
        <el-table-column
          prop="displayName"
          label="姓名"
          min-width="90"
          show-overflow-tooltip
        />
        <el-table-column
          label="角色"
          min-width="140"
          show-overflow-tooltip
        >
          <template #default="{ row }">{{ formatUserRoles(row) }}</template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="90"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.enabled ? 'success' : 'info'"
              effect="light"
            >
              {{ userStatusLabels[row.enabled ? 'enabled' : 'disabled'] }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="最近登录"
          min-width="170"
        >
          <template #default="{ row }">{{ formatLastLogin(row.lastLoginAt) }}</template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="250"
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
              :disabled="actionPending || (row.enabled && row.id === auth.user?.id)"
              :title="row.enabled && row.id === auth.user?.id ? '当前登录账号不能停用' : undefined"
              @click="toggleStatus(row)"
              >{{ row.enabled ? userStatusLabels.disabled : userStatusLabels.enabled }}</el-button
            >
            <el-button
              link
              type="primary"
              :disabled="actionPending"
              @click="openResetPassword([row])"
              >重置密码</el-button
            >
            <el-button
              link
              type="primary"
              :disabled="actionPending"
              @click="openAssignRoles(row)"
              >分配角色</el-button
            >
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-footer">
        <span
          v-if="userPage"
          class="total-text"
          >共 {{ userPage.total }} 条</span
        >
        <div class="table-footer-right">
          <el-select
            :model-value="pageSize"
            class="page-size-select"
            aria-label="每页条数"
            @update:model-value="handlePageSizeChange"
          >
            <el-option
              v-for="size in pageSizes"
              :key="size"
              :label="`${size}条/页`"
              :value="size"
            />
          </el-select>
          <el-pagination
            :current-page="currentPage"
            :page-size="pageSize"
            :total="userPage?.total ?? 0"
            layout="prev, pager, next, jumper"
            @update:current-page="handlePageChange"
          />
        </div>
      </div>
    </div>

    <template v-if="pageActive">
      <UserFormDialog
        :fields="userForm?.fields"
        :editing="userForm?.kind === 'edit'"
        :submitting="saving"
        :field-errors="fieldErrors"
        :role-options="assignableRoles.options.value"
        :loading-roles="assignableRoles.loading.value"
        @cancel="cancelDraft"
        @confirm="submitDraft"
        @field-change="clearFieldError"
        @refresh-roles="assignableRoles.refresh()"
      />

      <UserPasswordDialog
        :password="passwordDraft?.password ?? ''"
        :users="passwordDraft?.users ?? []"
        :batch="passwordDraft?.batch ?? false"
        :submitting="saving"
        :field-error="fieldErrors.password"
        @update:password="setDraftPassword"
        @cancel="cancelDraft"
        @confirm="submitDraft"
        @field-change="clearFieldError('password')"
      />

      <UserRoleDialog
        :user="roleDraft?.user"
        :role-ids="roleDraft?.roleIds ?? []"
        :submitting="saving"
        :role-options="assignableRoles.options.value"
        :loading-roles="assignableRoles.loading.value"
        :field-error="fieldErrors.roleIds"
        @update:role-ids="setDraftRoleIds"
        @cancel="cancelDraft"
        @confirm="submitDraft"
        @field-change="clearFieldError('roleIds')"
        @refresh-roles="assignableRoles.refresh()"
      />
    </template>
  </section>
</template>

<script setup lang="ts">
import { identityNameMaxLength } from '@mes/contracts/identity';
import { textLimit } from '../../text-limit';
import { ArrowDown, ArrowUp, Key, Plus, Refresh } from '@element-plus/icons-vue';
import { computed, onActivated, onDeactivated, onMounted, onScopeDispose, ref, watch } from 'vue';
import {
  listAssignableIdentityUserRoles,
  listIdentityUserRoles,
} from '../../api/generated/identity-users';
import { useAuthStore } from '../../stores/auth';
import UserFormDialog from './components/UserFormDialog.vue';
import UserPasswordDialog from './components/UserPasswordDialog.vue';
import UserRoleDialog from './components/UserRoleDialog.vue';
import { useUserActions } from './use-user-actions';
import { useUserList, useUserRoleOptions } from './use-user-list';
import { formatLastLogin, userStatusLabels, type UserRow } from './user-fields';

defineOptions({ name: 'UsersPage' });

const pageSizes = [10, 20, 50];
const auth = useAuthStore();
const sessionGeneration = auth.sessionGeneration;
const pageActive = ref(true);
const moreFilters = ref(false);
let disposed = false;

function hasCurrentSession(): boolean {
  return !disposed && auth.sessionGeneration === sessionGeneration;
}

onScopeDispose(() => {
  disposed = true;
});

const {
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
} = useUserList(hasCurrentSession, pageActive);

const filterRoles = useUserRoleOptions(listIdentityUserRoles, hasCurrentSession, pageActive);
const assignableRoles = useUserRoleOptions(
  listAssignableIdentityUserRoles,
  hasCurrentSession,
  pageActive,
);

const {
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
} = useUserActions({ pageActive, users, hasCurrentSession, loadUsers });

const userForm = computed(() =>
  draft.value?.kind === 'create' || draft.value?.kind === 'edit' ? draft.value : undefined,
);
const roleDraft = computed(() => (draft.value?.kind === 'roles' ? draft.value : undefined));
const passwordDraft = computed(() => (draft.value?.kind === 'password' ? draft.value : undefined));

function formatUserRoles(user: UserRow): string {
  return user.roles.map(({ name }) => name).join('、') || '-';
}

function setDraftRoleIds(roleIds: string[]): void {
  if (roleDraft.value) roleDraft.value.roleIds = roleIds;
}

function setDraftPassword(password: string): void {
  if (passwordDraft.value) passwordDraft.value.password = password;
}

watch(
  () => draft.value?.kind,
  (kind) => {
    if (kind === 'create' || kind === 'roles') void assignableRoles.refresh(false);
  },
);

onMounted(() => {
  void loadUsers();
});

onActivated(() => {
  pageActive.value = true;
});
onDeactivated(() => {
  pageActive.value = false;
});
</script>

<style scoped>
.query-panel,
.table-panel {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: var(--el-bg-color);
}
.query-panel {
  padding: 20px 20px 8px;
  margin-bottom: 16px;
}
.query-form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 10px 22px;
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
.query-form :deep(.el-input),
.query-form :deep(.el-select) {
  width: 142px;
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
  min-width: 67px;
  height: 32px;
  border-radius: 6px;
}
.query-actions :deep(.el-button + .el-button) {
  margin-left: 12px;
}

.table-panel {
  overflow: hidden;
}

.table-toolbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  min-height: 32px;
  padding: 6px 16px;
}

.toolbar-actions,
.toolbar-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.toolbar-actions {
  flex: 1 1 0;
  flex-wrap: wrap;
  min-width: 0;
}

.table-toolbar :deep(.el-button + .el-button) {
  margin-left: 0;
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
.data-table :deep(.el-tag) {
  height: 22px;
  padding: 0 10px;
  border: 0;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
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

.pagination-footer,
.table-footer-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
}

.pagination-footer {
  gap: 8px 16px;
  min-height: 56px;
  padding: 8px 16px;
}

.total-text {
  color: #303133;
  font-size: 14px;
}

.table-footer-right {
  gap: 12px;
}

.page-size-select {
  width: 160px;
}

.page-size-select :deep(.el-select__wrapper) {
  min-height: 40px;
  padding: 0 12px;
  border-radius: 4px;
  box-shadow: 0 0 0 1px #dcdfe6 inset;
}

.table-footer-right :deep(.el-pagination) {
  flex-wrap: wrap;
  gap: 10px;
  color: #303133;
}

.table-footer-right :deep(.el-pager li),
.table-footer-right :deep(.btn-prev),
.table-footer-right :deep(.btn-next) {
  min-width: 40px;
  height: 40px;
  border: 0;
  border-radius: 2px;
  background: #f4f6f8;
  color: #606266;
}

.table-footer-right :deep(.el-pager li.is-active) {
  background: var(--el-color-primary);
  color: #fff;
}

.table-footer-right :deep(.btn-prev:disabled),
.table-footer-right :deep(.btn-next:disabled) {
  background: #f5f7fa;
  color: #c0c4cc;
}

.table-footer-right :deep(.el-pagination__jump) {
  margin-left: 12px;
  color: #303133;
}

.table-footer-right :deep(.el-pagination__editor) {
  width: 64px;
}

.table-footer-right :deep(.el-pagination__editor .el-input__wrapper) {
  min-height: 40px;
  border-radius: 4px;
  box-shadow: 0 0 0 1px #dcdfe6 inset;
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
