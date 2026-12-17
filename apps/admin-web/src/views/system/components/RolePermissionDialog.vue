<template>
  <RouteDialog
    :model-value="pageActive && Boolean(role)"
    :title="readOnly ? '查看权限' : '分配权限'"
    width="min(1000px, 75vw, calc(100% - 32px))"
    :transition="{ css: false }"
    class="permission-dialog"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="requestClose"
  >
    <div class="perm-role-header">
      <div class="perm-role-info-row">
        <span class="perm-role-info-item">
          <span class="perm-info-label">角色名称：</span>
          <span
            class="perm-info-value"
            :title="role?.name"
            >{{ role?.name }}</span
          >
        </span>
        <span class="perm-role-info-item">
          <span class="perm-info-label">角色编码：</span>
          <span
            class="perm-info-value"
            :title="role?.code ?? '-'"
            >{{ role?.code ?? '-' }}</span
          >
        </span>
        <span class="perm-role-info-item perm-role-desc-item">
          <span class="perm-info-label">描述：</span>
          <span
            class="perm-info-value"
            :title="role?.description ?? '-'"
            >{{ role?.description ?? '-' }}</span
          >
        </span>
      </div>
      <div class="perm-role-actions">
        <el-button
          type="primary"
          :disabled="readOnly || version === undefined || loading"
          :loading="saving"
          @click="submitPermissions"
        >
          保存
        </el-button>
        <el-button
          :disabled="readOnly || loading || saving"
          @click="resetAssigned"
        >
          重置
        </el-button>
      </div>
    </div>

    <div
      v-if="!readOnly && templates.length"
      class="perm-templates"
    >
      <label for="role-template">权限模板</label>
      <el-select
        id="role-template"
        v-model="templateCode"
        placeholder="选择岗位"
        :disabled="loading || saving"
        clearable
      >
        <el-option
          v-for="item in templates"
          :key="item.code"
          :label="`${item.name}（${item.permissionCodes.length} 项）`"
          :value="item.code"
        />
      </el-select>
      <el-button
        type="primary"
        plain
        :disabled="!selectedTemplate || loading || saving"
        @click="applyTemplate"
        >套用模板</el-button
      >
      <span>{{
        selectedTemplate?.description ?? '套用会替换当前勾选，可继续调整，保存后生效。'
      }}</span>
    </div>
    <InlineHint class="perm-selection-hint">
      <template v-if="readOnly">内置管理员始终拥有全部权限。</template>
      <template v-else-if="selectedTemplate"
        >套用模板会替换当前勾选，保存后生效。点「重置」可恢复原权限。</template
      >
      <template v-else>勾选目录可批量选择目录内的权限。查看及其他操作权限可分别勾选。</template>
    </InlineHint>

    <div
      v-loading="loading"
      class="perm-body"
      :aria-busy="loading"
    >
      <div class="perm-tree-panel">
        <div class="perm-panel-header">权限目录</div>
        <div class="perm-tree-search">
          <el-input
            v-model="keyword"
            clearable
            :prefix-icon="Search"
            placeholder="请输入权限名称或编码"
            aria-label="按权限名称或编码筛选"
          />
        </div>
        <div class="perm-tree-scroll">
          <el-tree
            ref="treeRef"
            :data="tree"
            :props="treeProps"
            :filter-node-method="filterNode"
            :expand-on-click-node="false"
            node-key="id"
            highlight-current
            :current-node-key="activeNode?.id"
            @node-click="activeNode = $event"
          >
            <template #default="{ data }">
              <span
                class="perm-tree-node"
                :class="{
                  'is-active': activeNode?.id === data.id,
                  'is-leaf-permission': !data.children?.length,
                }"
              >
                <el-checkbox
                  :model-value="isChecked(data)"
                  :indeterminate="isIndeterminate(data)"
                  :aria-label="data.name"
                  :disabled="readOnly || saving"
                  @click.stop
                  @change="handleCheck(data, $event)"
                />
                <span class="perm-tree-label">{{ data.name }}</span>
              </span>
            </template>
          </el-tree>
        </div>
      </div>

      <div class="perm-detail-panel">
        <div class="perm-detail-header">
          <div>
            <span class="perm-detail-title">{{ activeNode?.name ?? '权限详情' }}</span>
            <span
              v-if="activeNode"
              class="perm-detail-count"
            >
              权限列表（{{ readOnly ? '已授权' : '已选择' }} {{ activeScopeCheckedCount }} 项）
            </span>
          </div>
          <div
            v-if="detailRows.length"
            class="perm-detail-actions"
          >
            <el-button
              link
              type="primary"
              @click="setDetailExpanded(true)"
            >
              展开全部
            </el-button>
            <span class="perm-action-divider">|</span>
            <el-button
              link
              type="primary"
              @click="setDetailExpanded(false)"
            >
              收起全部
            </el-button>
          </div>
        </div>
        <el-table
          v-if="detailRows.length"
          ref="detailTableRef"
          :data="detailRows"
          class="perm-table"
          height="100%"
          row-key="id"
          default-expand-all
          :tree-props="{ children: 'children' }"
        >
          <el-table-column
            label="权限名称"
            min-width="220"
          >
            <template #default="{ row }">
              <div class="perm-name-cell">
                <el-checkbox
                  :model-value="isChecked(row)"
                  :indeterminate="isIndeterminate(row)"
                  :aria-label="row.name"
                  :disabled="readOnly || saving"
                  @click.stop
                  @change="handleCheck(row, $event)"
                />
                <span>{{ row.name }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column
            prop="code"
            label="权限编码"
            min-width="260"
          />
          <el-table-column
            label="权限描述"
            min-width="220"
          >
            <template #default="{ row }">{{ describe(row) }}</template>
          </el-table-column>
        </el-table>
        <div
          v-else
          class="perm-empty"
        >
          {{
            loading
              ? '正在加载角色权限…'
              : loadFailed
                ? '角色权限未加载，请点击重置重试。'
                : tree.length
                  ? '请从左侧选择权限查看详情'
                  : '当前账号没有可分配的权限。'
          }}
        </div>
      </div>
    </div>
  </RouteDialog>
</template>

<script setup lang="ts">
import { Search } from '@element-plus/icons-vue';
import { ALL_PERMISSIONS } from '@mes/utils';
import { ElMessage, type TableInstance, type TreeInstance } from 'element-plus';
import { computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from 'vue';
import type {
  IdentityRoleCatalogEntryDto,
  IdentityRolePermissionSetDto,
} from '../../../api/generated/api.schemas';
import {
  getIdentityRolePermissions,
  setIdentityRolePermissions,
} from '../../../api/generated/identity-roles';
import { ApiRequestError, getRequestError } from '../../../api/http';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useAuthStore } from '../../../stores/auth';
import { RouteMessageBox } from '../../../utils/route-message-box';
import type { RoleRow } from '../role-fields';

defineOptions({ name: 'RolePermissionDialog' });

interface PermissionNode {
  id: string;
  name: string;
  code?: string;
  children?: PermissionNode[];
}

const props = defineProps<{
  pageActive: boolean;
  role?: RoleRow;
}>();

const emit = defineEmits<{
  cancel: [];
  saved: [];
}>();

const auth = useAuthStore();
const sessionGeneration = auth.sessionGeneration;
const tree = shallowRef<PermissionNode[]>([]);
const treeRef = useTemplateRef<TreeInstance>('treeRef');
const detailTableRef = useTemplateRef<TableInstance>('detailTableRef');
const keyword = ref('');
const loading = ref(false);
const loadFailed = ref(false);
const version = ref<number>();
const checked = shallowRef(new Set<string>());
const initial = shallowRef(new Set<string>());
const templates = shallowRef<IdentityRolePermissionSetDto['templates']>([]);
const templateCode = ref<string>();
const selectedTemplate = computed(() =>
  templates.value.find((item) => item.code === templateCode.value),
);
const activeNode = shallowRef<PermissionNode>();
const failure = ref<'conflict' | 'unconfirmed'>();
const saveOperation = shallowRef<symbol>();
let readRequest: AbortController | undefined;
let confirmingClose = false;
let disposed = false;

const treeProps = { label: 'name', children: 'children' };
const saving = computed(() => saveOperation.value !== undefined);
const readOnly = computed(() => initial.value.has(ALL_PERMISSIONS));
const detailRows = computed(() => (activeNode.value ? [activeNode.value] : []));
const activeScopeCheckedCount = computed(
  () => activeNode.value && permissionCodesOf(activeNode.value).filter(isPermissionChecked).length,
);
const dirty = computed(
  () => failure.value === 'unconfirmed' || !sameCodes(checked.value, initial.value),
);

defineExpose({ saving, dirty });

function isCurrent(role: RoleRow): boolean {
  return !disposed && auth.sessionGeneration === sessionGeneration && props.role === role;
}

function sameCodes(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((code) => b.has(code));
}

function buildTree(catalog: IdentityRoleCatalogEntryDto[]): PermissionNode[] {
  const roots: PermissionNode[] = [];
  const groups = new Map<string, PermissionNode & { children: PermissionNode[] }>();
  for (const { parentGroup, group, name, code } of catalog) {
    if (code === ALL_PERMISSIONS) continue;
    const path: string[] = [];
    let siblings = roots;
    for (const label of parentGroup ? [parentGroup, group] : [group]) {
      path.push(label);
      const id = 'group:' + JSON.stringify(path);
      let node = groups.get(id);
      if (!node) {
        node = { id, name: label, children: [] };
        groups.set(id, node);
        siblings.push(node);
      }
      siblings = node.children;
    }
    siblings.push({ id: 'permission:' + code, name, code });
  }
  return roots;
}

function permissionCodesOf(node: PermissionNode): string[] {
  if (node.code !== undefined) return [node.code];
  return node.children?.flatMap(permissionCodesOf) ?? [];
}

function isPermissionChecked(code: string): boolean {
  return readOnly.value || checked.value.has(code);
}

function isChecked(node: PermissionNode): boolean {
  const codes = permissionCodesOf(node);
  return codes.length > 0 && codes.every(isPermissionChecked);
}

function isIndeterminate(node: PermissionNode): boolean {
  const codes = permissionCodesOf(node);
  const count = codes.filter(isPermissionChecked).length;
  return count > 0 && count < codes.length;
}

function applyTemplate(): void {
  const template = selectedTemplate.value;
  if (!template || readOnly.value || saving.value || loading.value) return;
  const editable = new Set(tree.value.flatMap(permissionCodesOf));
  const retained = [...initial.value].filter((code) => !editable.has(code));
  checked.value = new Set([...retained, ...template.permissionCodes]);
  keyword.value = '';
  activeNode.value = tree.value.find((node) => permissionCodesOf(node).some(isPermissionChecked));
  ElMessage.success(`已套用「${template.name}」，核对后请保存。`);
}

function handleCheck(node: PermissionNode, value: boolean | string | number): void {
  if (readOnly.value || saving.value || loading.value) return;
  const next = new Set(checked.value);
  for (const code of permissionCodesOf(node)) {
    if (value === true) next.add(code);
    else next.delete(code);
  }
  checked.value = next;
}

function filterNode(value: string, node: PermissionNode): boolean {
  const text = value.trim().toLowerCase();
  return (
    !text ||
    node.name.toLowerCase().includes(text) ||
    Boolean(node.code?.toLowerCase().includes(text))
  );
}

function describe(node: PermissionNode): string {
  if (readOnly.value) return '已授权';
  return node.code !== undefined ? '按权限编码独立授权' : '批量选择本目录下的权限';
}

async function setDetailExpanded(expanded: boolean): Promise<void> {
  const rows = detailRows.value;
  await nextTick();
  if (detailRows.value !== rows) return;
  function toggle(row: PermissionNode) {
    if (!row.children?.length) return;
    detailTableRef.value?.toggleRowExpansion(row, expanded);
    row.children.forEach(toggle);
  }
  rows.forEach(toggle);
}

async function readPermissions(role: RoleRow, signal?: AbortSignal) {
  const { status, data } = await getIdentityRolePermissions(role.id, {
    signal,
    skipErrorHandling: true,
  });
  if (
    status !== 200 ||
    !Number.isSafeInteger(data?.version) ||
    !Array.isArray(data.permissionCodes) ||
    !Array.isArray(data.catalog) ||
    !Array.isArray(data.templates)
  ) {
    throw new ApiRequestError('角色权限响应无效。');
  }
  return data;
}

function replaceSnapshot() {
  readRequest?.abort();
  readRequest = undefined;
  loading.value = false;
  loadFailed.value = false;
  version.value = undefined;
  tree.value = [];
  templates.value = [];
  templateCode.value = undefined;
  initial.value = new Set();
  checked.value = new Set();
  activeNode.value = undefined;
  keyword.value = '';
  failure.value = undefined;
  saveOperation.value = undefined;
}

function applyPermissions(result: IdentityRolePermissionSetDto): void {
  tree.value = buildTree(result.catalog);
  templates.value = result.templates;
  templateCode.value = undefined;
  initial.value = new Set(result.permissionCodes);
  checked.value = new Set(initial.value);
  version.value = result.version;
  activeNode.value = tree.value[0];
  failure.value = undefined;
}

async function loadPermissions(role: RoleRow): Promise<void> {
  if (!isCurrent(role)) return;
  readRequest?.abort();
  const request = new AbortController();
  readRequest = request;
  loading.value = true;
  loadFailed.value = false;
  try {
    const result = await readPermissions(role, request.signal);
    if (readRequest !== request || !isCurrent(role)) return;
    applyPermissions(result);
    await nextTick();
    if (readRequest === request && isCurrent(role)) treeRef.value?.filter(keyword.value);
  } catch (cause: unknown) {
    if (readRequest !== request || !isCurrent(role)) return;
    loadFailed.value = true;
    if (props.pageActive) {
      const error = getRequestError(cause);
      ElMessage.error({
        message:
          error.status === 403
            ? '当前账号无法读取该角色权限。请核对操作权限和目标角色的授权。'
            : '角色权限未加载，请点击“重置”重试。',
        grouping: true,
      });
    }
  } finally {
    if (readRequest === request) {
      readRequest = undefined;
      loading.value = false;
    }
  }
}

function resetAssigned(): void {
  const role = props.role;
  if (!role || readOnly.value || saving.value || loading.value) return;
  templateCode.value = undefined;
  if (version.value === undefined) {
    void loadPermissions(role);
  } else {
    checked.value = new Set(initial.value);
  }
}

async function requestClose(): Promise<void> {
  const role = props.role;
  if (!role || saving.value || confirmingClose) return;
  if (!dirty.value) {
    emit('cancel');
    return;
  }

  confirmingClose = true;
  try {
    const message =
      failure.value === 'unconfirmed'
        ? '提交结果待确认。确定关闭弹窗并清除勾选吗？'
        : '当前权限勾选尚未保存。确定关闭弹窗并清除勾选吗？';
    await RouteMessageBox.confirm(message, '关闭分配权限', {
      type: 'warning',
      confirmButtonText: '关闭',
      cancelButtonText: '取消',
    });
    if (isCurrent(role) && props.pageActive) emit('cancel');
  } catch {
    // 保留当前勾选。
  } finally {
    confirmingClose = false;
  }
}

async function reviewPermissions(role: RoleRow, operation: symbol) {
  function canContinue(): boolean {
    return isCurrent(role) && saveOperation.value === operation && props.pageActive;
  }

  let latest;
  try {
    latest = await readPermissions(role);
  } catch (cause: unknown) {
    if (canContinue()) {
      const error = getRequestError(cause);
      ElMessage.warning({
        message:
          error.status === 403
            ? '当前账号无法核对该角色权限。已保留勾选。'
            : '暂时无法核对最新权限。已保留勾选，请稍后重试。',
        grouping: true,
      });
    }
    return;
  }
  if (!canContinue()) return;
  if (latest.permissionCodes.includes(ALL_PERMISSIONS)) {
    applyPermissions(latest);
    await nextTick();
    if (canContinue()) treeRef.value?.filter(keyword.value);
    return;
  }

  const labels = new Map(
    latest.catalog.map(({ code, parentGroup, group, name }) => [
      code,
      [parentGroup, group, name].filter(Boolean).join(' · '),
    ]),
  );
  const shownCodes = new Set(tree.value.flatMap(permissionCodesOf));
  const hasUnavailableChange = [...shownCodes].some(
    (code) => !labels.has(code) && initial.value.has(code) !== checked.value.has(code),
  );
  if (hasUnavailableChange) {
    ElMessage.warning('可分配权限已变化。已保留勾选，请重新打开弹窗核对。');
    return;
  }

  const latestCodes = new Set(latest.permissionCodes);
  const isEditable = (code: string) => shownCodes.has(code) && labels.has(code);
  const desired = new Set([...checked.value].filter(isEditable));
  for (const code of latestCodes) {
    if (!isEditable(code)) desired.add(code);
  }
  if (sameCodes(desired, latestCodes)) {
    ElMessage.success(`角色「${role.name}」的当前权限与勾选一致。`);
    emit('saved');
    return;
  }

  const added = [...desired].filter((code) => !latestCodes.has(code));
  const removed = [...latestCodes].filter((code) => !desired.has(code));
  const addedText = added.length
    ? `新增 ${added.map((code) => labels.get(code) ?? code).join('、')}。`
    : '';
  const removedText = removed.length
    ? `移除 ${removed.map((code) => labels.get(code) ?? code).join('、')}。`
    : '';
  try {
    await RouteMessageBox.confirm(
      `与角色「${role.name}」的最新权限相比，当前勾选会${addedText}${removedText}确定保存吗？`,
      failure.value === 'conflict' ? '角色权限已更新' : '提交结果待确认',
      { type: 'warning', confirmButtonText: '继续保存', cancelButtonText: '取消' },
    );
    if (canContinue()) return { permissionCodes: [...desired], version: latest.version };
  } catch {
    // 保留当前勾选。
  }
}

async function submitPermissions(): Promise<void> {
  const role = props.role;
  if (
    !role ||
    !isCurrent(role) ||
    !props.pageActive ||
    version.value === undefined ||
    readOnly.value ||
    loading.value ||
    saving.value ||
    confirmingClose
  ) {
    return;
  }

  const operation = Symbol();
  saveOperation.value = operation;
  try {
    const payload = failure.value
      ? await reviewPermissions(role, operation)
      : { permissionCodes: [...checked.value], version: version.value };
    if (!payload || !isCurrent(role) || !props.pageActive || saveOperation.value !== operation)
      return;
    const result = await setIdentityRolePermissions(role.id, payload, { skipErrorHandling: true });
    if (!isCurrent(role) || saveOperation.value !== operation) return;
    if (result.status !== 204) {
      throw new ApiRequestError('角色权限保存响应无效。', { isIndeterminate: true });
    }
    ElMessage.success('角色权限已保存');
    emit('saved');
  } catch (cause: unknown) {
    if (!isCurrent(role) || saveOperation.value !== operation) return;
    const error = getRequestError(cause);
    if (error.isIndeterminate) {
      failure.value = 'unconfirmed';
      ElMessage.warning({
        message: `角色「${role.name}」的权限保存结果待确认。再次保存前请先核对该角色的权限。`,
        grouping: true,
      });
    } else if (error.code === 'CONCURRENT_MODIFICATION') {
      failure.value = 'conflict';
      ElMessage.warning({
        message: '角色权限已更新，已保留勾选。再次保存前请核对最新权限。',
        grouping: true,
      });
    } else {
      ElMessage.error({
        message:
          error.status === 403
            ? '当前账号无法分配该角色的权限。请核对操作权限和目标角色的授权。'
            : error.message,
        grouping: true,
      });
    }
  } finally {
    if (saveOperation.value === operation) saveOperation.value = undefined;
  }
}

watch(keyword, (text) => {
  treeRef.value?.filter(text);
});

watch(
  () => props.role,
  (role) => {
    replaceSnapshot();
    if (role) void loadPermissions(role);
  },
  { immediate: true },
);

onScopeDispose(() => {
  disposed = true;
  readRequest?.abort();
});
</script>

<style scoped>
:global(.el-dialog.permission-dialog) {
  height: 90%;
}
:global(.el-dialog.permission-dialog > .el-dialog__header) {
  padding-bottom: 12px;
}
:global(.el-dialog.permission-dialog > .el-dialog__body) {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  overflow: hidden;
  padding: 0;
}
.perm-role-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid #e5e7eb;
  background: #f9fafb;
  border-radius: 6px;
}
.perm-role-info-row {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 20px;
}
.perm-role-info-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.perm-role-desc-item {
  flex: 1;
  min-width: 200px;
}
.perm-info-label {
  color: #6b7280;
  font-size: 14px;
  white-space: nowrap;
}
.perm-info-value {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #1f2937;
  font-size: 14px;
  font-weight: 600;
}
.perm-role-desc-item .perm-info-value {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
  overflow-wrap: anywhere;
}
.perm-role-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
}
.perm-role-actions :deep(.el-button) {
  min-width: 72px;
  height: 32px;
  border-radius: 6px;
}
.perm-role-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.perm-templates {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding-inline: 16px;
}
.perm-templates .el-select {
  width: 192px;
}
.perm-templates span {
  flex: 1 1 220px;
  color: var(--el-text-color-regular);
  font-size: var(--el-font-size-small);
  line-height: 1.5;
}
.perm-selection-hint {
  flex-shrink: 0;
}
.perm-body {
  display: flex;
  flex: 1;
  gap: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
}
.perm-tree-panel {
  display: flex;
  flex-direction: column;
  flex: 0 0 280px;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid #e5e7eb;
}
.perm-detail-panel {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.perm-panel-header {
  flex-shrink: 0;
  height: 40px;
  padding: 0 16px;
  border-bottom: 1px solid #e5e7eb;
  background: #f9fafb;
  color: #1f2937;
  font-size: 14px;
  font-weight: 600;
  line-height: 40px;
}
.perm-tree-search {
  flex-shrink: 0;
  padding: 12px 12px 8px;
}
.perm-tree-search :deep(.el-input__wrapper) {
  min-height: 32px;
  border-radius: 6px;
  box-shadow: 0 0 0 1px #e5e7eb inset;
}
.perm-tree-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.perm-tree-scroll :deep(.el-tree) {
  padding: 0 8px 12px;
}
.perm-tree-panel :deep(.el-tree-node__content) {
  height: 36px;
  border-radius: 6px;
}
.perm-tree-panel :deep(.el-collapse-transition-enter-active),
.perm-tree-panel :deep(.el-collapse-transition-leave-active) {
  transition: none;
}
.perm-tree-panel :deep(.el-tree-node__content:hover) {
  background: #f3f4f6;
}
.perm-tree-panel :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: #eff6ff;
}
.perm-tree-node {
  display: inline-flex;
  align-items: center;
  width: calc(100% - 24px);
  gap: 8px;
  color: #1f2937;
  cursor: pointer;
}
.perm-tree-node.is-leaf-permission {
  color: #6b7280;
}
.perm-tree-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.perm-detail-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 40px;
  padding: 0 16px;
  border-bottom: 1px solid #e5e7eb;
  background: #f9fafb;
}
.perm-detail-title {
  color: #1f2937;
  font-size: 14px;
  font-weight: 600;
}
.perm-detail-count {
  margin-left: 8px;
  color: #6b7280;
  font-size: 13px;
}
.perm-detail-actions {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
}
.perm-detail-actions :deep(.el-button.is-link) {
  padding: 0;
  font-size: 13px;
  font-weight: 500;
}
.perm-action-divider {
  color: #e5e7eb;
}
.perm-table {
  flex: 1;
  min-height: 0;
  width: 100%;
}
.perm-table :deep(.el-table__header th) {
  height: 44px;
  background: #f9fafb;
  color: #1f2937;
  font-weight: 600;
}
.perm-table :deep(.el-table__row) {
  height: 44px;
}
.perm-table :deep(.el-table__row:hover) {
  background: #f3f4f6;
}
.perm-table :deep(.el-table__cell) {
  border-bottom-color: #e5e7eb;
}
.perm-table :deep(.el-checkbox__inner) {
  width: 16px;
  height: 16px;
  border-color: #e5e7eb;
  border-radius: 4px;
}
.perm-name-cell {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.perm-empty {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  font-size: 14px;
}

.perm-role-header,
.perm-detail-header {
  flex-wrap: wrap;
}
.perm-tree-panel {
  flex-basis: clamp(150px, 35%, 280px);
}
.perm-detail-header {
  height: auto;
  min-height: 40px;
  gap: 4px 12px;
  padding-block: 4px;
}
.perm-empty {
  padding: 12px;
  text-align: center;
}
</style>
