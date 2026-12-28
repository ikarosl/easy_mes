<script setup lang="ts">
import { procurementMaxLength } from '@mes/contracts/procurement';
import { textLimit } from '../../text-limit';
import { Plus, Refresh } from '@element-plus/icons-vue';
import { ElMessage, type InputInstance } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';
import type { SupplierItemDto, SupplierPageDto } from '../../api/generated/api.schemas';
import { createSupplier, listSuppliers, updateSupplier } from '../../api/generated/suppliers';
import { getRequestError } from '../../api/http';
import RouteDialog from '../../components/RouteDialog.vue';
import { rejectPagePermission } from '../../router';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';

defineOptions({ name: 'SuppliersPage' });

type SupplierDraft =
  | { kind: 'create'; supplierName: string }
  | { kind: 'rename'; original: SupplierItemDto; supplierName: string };

type SaveFailure = {
  message: string;
  kind?: 'field' | 'conflict' | 'not-found' | 'unconfirmed';
};

const supplierRequestTimeout = 10000;
const supplierPageSizes = [10, 20, 50, 100];
let disposed = false;

const searchInput = ref('');
const keyword = ref('');
const page = ref(1);
const pageSize = ref(10);
const supplierPage = shallowRef<SupplierPageDto>();
const loading = ref(false);
const listFailed = ref(false);
let lastQuery = '';
let listRequest: AbortController | undefined;

const draft = ref<SupplierDraft>();
const saving = ref(false);
const saveFailure = ref<SaveFailure>();
const reviewingList = ref(false);
const pageActive = ref(true);
const nameInput = useTemplateRef<InputInstance>('nameInput');
let confirmingDiscard = false;

const latestSupplier = computed(() => {
  const editing = draft.value;
  if (editing?.kind !== 'rename' || saveFailure.value?.kind !== 'conflict') {
    return undefined;
  }
  return supplierPage.value?.items.find(
    (supplier) =>
      supplier.id === editing.original.id && supplier.version !== editing.original.version,
  );
});
const fieldFailure = computed(() =>
  saveFailure.value?.kind === 'field' ? saveFailure.value.message : undefined,
);
const canReviewList = computed(() => {
  const kind = saveFailure.value?.kind;
  return kind === 'conflict' || kind === 'not-found' || kind === 'unconfirmed';
});
const hasUnsavedDraft = computed(() => {
  const editing = draft.value;
  if (!editing) {
    return false;
  }
  const originalName = editing.kind === 'rename' ? editing.original.supplierName : '';
  return editing.supplierName !== originalName || saveFailure.value?.kind === 'unconfirmed';
});

const unregisterCloseGuard = useTabsStore().registerCloseGuard('procurement-suppliers', () => {
  if (saving.value) {
    return 'saving';
  }
  return hasUnsavedDraft.value ? 'dirty' : 'clean';
});

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});

function stopListRequest(): void {
  const request = listRequest;
  listRequest = undefined;
  request?.abort();
  loading.value = false;
}

function showListFailure(status?: number, code?: string): void {
  listFailed.value = true;
  if (code === 'AUTH_OPERATION_PENDING' || code === 'SESSION_CHANGED') return;
  if (status === 403) {
    rejectPagePermission('procurement-suppliers');
    return;
  }
  if (status === 401 && code !== 'SESSION_REFRESH_UNAVAILABLE') return;
  if (pageActive.value)
    ElMessage.error({ message: '供应商列表未加载，请点“刷新列表”重试。', grouping: true });
}

async function loadSuppliers(): Promise<void> {
  if (disposed) return;
  listRequest?.abort();
  const request = new AbortController();
  listRequest = request;
  loading.value = true;
  listFailed.value = false;
  const query = JSON.stringify([page.value, pageSize.value, keyword.value]);
  if (query !== lastQuery) supplierPage.value = undefined;
  lastQuery = query;

  const timeout = window.setTimeout(() => request.abort(), supplierRequestTimeout);
  try {
    const result = await listSuppliers(
      {
        page: page.value,
        pageSize: pageSize.value,
        keyword: keyword.value || undefined,
      },
      { signal: request.signal, skipErrorHandling: true },
    );
    if (listRequest !== request) {
      return;
    }
    if (result.status !== 200 || !Array.isArray(result.data?.items)) {
      showListFailure(result.status);
      return;
    }
    supplierPage.value = result.data;
  } catch (error) {
    if (listRequest === request) {
      const failure = getRequestError(error);
      showListFailure(failure.status, failure.code);
    }
  } finally {
    window.clearTimeout(timeout);
    if (listRequest === request) {
      listRequest = undefined;
      loading.value = false;
    }
  }
}

function changePage(nextPage: number): void {
  page.value = nextPage;
  void loadSuppliers();
}

function changePageSize(nextPageSize: number): void {
  pageSize.value = nextPageSize;
  changePage(1);
}

function search(): void {
  keyword.value = searchInput.value.trim();
  changePage(1);
}

function clearSearch(): void {
  searchInput.value = '';
  search();
}

async function confirmDiscardDraft(): Promise<boolean> {
  if (!hasUnsavedDraft.value) {
    return true;
  }
  if (confirmingDiscard) {
    return false;
  }
  confirmingDiscard = true;
  try {
    const message =
      saveFailure.value?.kind === 'unconfirmed'
        ? '保存结果待确认。确定放弃当前草稿吗？'
        : '供应商名称尚未保存。确定放弃修改吗？';
    await RouteMessageBox.confirm(message, '放弃供应商草稿', {
      type: 'warning',
      confirmButtonText: '放弃草稿',
      cancelButtonText: '保留草稿',
    });
    return true;
  } catch {
    return false;
  } finally {
    confirmingDiscard = false;
  }
}

async function openDraft(nextDraft: SupplierDraft): Promise<void> {
  if (saving.value || !(await confirmDiscardDraft())) {
    return;
  }
  draft.value = nextDraft;
  reviewingList.value = false;
  saveFailure.value = undefined;
}

function discardDraft(): void {
  draft.value = undefined;
  reviewingList.value = false;
  saveFailure.value = undefined;
}

async function cancelDraft(): Promise<void> {
  if (!saving.value && (await confirmDiscardDraft())) {
    discardDraft();
  }
}

function focusNameInput(): void {
  nameInput.value?.focus();
}

function reviewList(): void {
  reviewingList.value = true;
  if (saveFailure.value?.kind !== 'conflict') {
    void loadSuppliers();
  }
}

function useLatestVersion(): void {
  const editing = draft.value;
  const latest = latestSupplier.value;
  if (editing?.kind === 'rename' && latest) {
    editing.original = latest;
    saveFailure.value = undefined;
    focusNameInput();
  }
}

function showUnconfirmedSave(): void {
  saveFailure.value = {
    kind: 'unconfirmed',
    message: '保存结果待确认。请刷新列表核对记录，再决定是否重新保存。',
  };
}

function showSaveFailure(status?: number, code?: string): void {
  if (code === 'AUTH_OPERATION_PENDING' || code === 'SESSION_REFRESH_UNAVAILABLE') {
    ElMessage.warning({
      message: '暂时无法验证登录状态。已保留输入，请稍后再保存。',
      grouping: true,
    });
    return;
  }
  if (status === 401) {
    stopListRequest();
    showListFailure(status);
    return;
  }
  if (status === 403) {
    ElMessage.error({ message: '当前账号没有保存供应商的权限。', grouping: true });
    return;
  }
  if (status === undefined || status < 400 || status >= 500) {
    showUnconfirmedSave();
    return;
  }

  if (status === 409) {
    if (code === 'SUPPLIER_NAME_TAKEN') {
      saveFailure.value = { kind: 'field', message: '已有同名供应商，请输入其他名称。' };
      return;
    }
    if (code === 'CONCURRENT_MODIFICATION' && draft.value?.kind === 'rename') {
      saveFailure.value = {
        kind: 'conflict',
        message: '供应商记录已更新。已保留输入，请核对最新名称后再保存。',
      };
      void loadSuppliers();
      return;
    }
  }
  if (status === 404 && code === 'SUPPLIER_NOT_FOUND' && draft.value?.kind === 'rename') {
    saveFailure.value = {
      kind: 'not-found',
      message: '找不到该供应商，已保留输入。请刷新列表核对记录。',
    };
    return;
  }
  if (status === 400 && code === 'VALIDATION_ERROR') {
    saveFailure.value = { kind: 'field', message: '请输入 1 至 100 个字符的供应商名称。' };
    return;
  }
  ElMessage.error({ message: '无法保存供应商名称，请核对后重试。', grouping: true });
}

async function saveSupplier(): Promise<void> {
  const editing = draft.value;
  if (!editing || saving.value || confirmingDiscard || saveFailure.value?.kind === 'conflict') {
    return;
  }

  const supplierName = editing.supplierName.trim();
  if (supplierName === '') {
    saveFailure.value = { kind: 'field', message: '请输入供应商名称。' };
    return;
  }

  saving.value = true;
  saveFailure.value = undefined;
  try {
    const options = {
      signal: AbortSignal.timeout(supplierRequestTimeout),
      skipErrorHandling: true,
    };
    const result =
      editing.kind === 'create'
        ? await createSupplier({ supplierName }, options)
        : await updateSupplier(
            editing.original.id,
            {
              supplierName,
              version: editing.original.version,
            },
            options,
          );

    if (disposed) return;
    const savedName = result.data?.supplierName;
    if (
      typeof result.data?.id !== 'string' ||
      savedName !== supplierName ||
      (editing.kind === 'rename' && result.data.id !== editing.original.id)
    ) {
      showUnconfirmedSave();
      return;
    }
    discardDraft();
    ElMessage.success(
      editing.kind === 'create'
        ? `已新增供应商「${savedName}」。`
        : `已将供应商名称改为「${savedName}」。`,
    );
    void loadSuppliers();
  } catch (error) {
    if (!disposed) {
      const failure = getRequestError(error);
      showSaveFailure(failure.status, failure.code);
    }
  } finally {
    saving.value = false;
  }
}

watch(saveFailure, (failure) => {
  if (pageActive.value && failure && failure.kind !== 'field') {
    ElMessage.warning({ message: failure.message, grouping: true });
  }
});

function clearFieldFailure(): void {
  if (saveFailure.value?.kind === 'field') {
    saveFailure.value = undefined;
  }
}

function warnBeforeUnload(event: BeforeUnloadEvent): void {
  event.preventDefault();
  event.returnValue = '';
}

watch(
  () => saving.value || hasUnsavedDraft.value,
  (shouldWarn) => {
    if (shouldWarn) {
      window.addEventListener('beforeunload', warnBeforeUnload);
    } else {
      window.removeEventListener('beforeunload', warnBeforeUnload);
    }
  },
);

onMounted(loadSuppliers);

onActivated(() => {
  pageActive.value = true;
});

onDeactivated(() => {
  pageActive.value = false;
});

onUnmounted(() => {
  disposed = true;
  unregisterCloseGuard();
  stopListRequest();
  window.removeEventListener('beforeunload', warnBeforeUnload);
});
</script>

<template>
  <div class="supplier-page">
    <section
      class="supplier-panel supplier-query"
      aria-label="供应商筛选"
    >
      <el-form
        class="supplier-query-form"
        inline
        @submit.prevent="search"
      >
        <el-form-item label="供应商名称">
          <el-input
            v-model="searchInput"
            v-bind="textLimit(procurementMaxLength.keyword)"
            class="supplier-query-input"
            placeholder="请输入供应商名称"
            clearable
          />
        </el-form-item>
        <el-form-item class="supplier-query-actions">
          <el-button
            type="primary"
            native-type="submit"
          >
            查询
          </el-button>
          <el-button @click="clearSearch">重置</el-button>
        </el-form-item>
      </el-form>
    </section>

    <section
      class="supplier-panel supplier-list"
      aria-label="供应商列表"
      :aria-busy="loading"
    >
      <div class="supplier-table-toolbar">
        <el-button
          v-if="reviewingList"
          type="primary"
          @click="reviewingList = false"
        >
          继续编辑
        </el-button>
        <el-button
          v-else
          type="primary"
          :icon="Plus"
          :disabled="saving || draft?.kind === 'create'"
          @click="openDraft({ kind: 'create', supplierName: '' })"
        >
          新增供应商
        </el-button>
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
            @click="loadSuppliers"
          />
        </el-tooltip>
      </div>

      <el-table
        v-loading="loading"
        class="supplier-table"
        :data="supplierPage?.items ?? []"
        :empty-text="
          listFailed
            ? '供应商列表未加载'
            : loading
              ? '正在加载供应商…'
              : keyword
                ? '当前筛选条件下没有供应商。'
                : '当前页没有供应商。'
        "
        row-key="id"
      >
        <el-table-column
          label="供应商名称"
          min-width="260"
        >
          <template #default="{ row }">
            <span class="supplier-name">{{ row.supplierName }}</span>
            <span class="supplier-id">编号 {{ row.id }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          width="174"
        >
          <template #default="{ row }">
            <time :datetime="row.createdAt">{{ dateTime.format(new Date(row.createdAt)) }}</time>
          </template>
        </el-table-column>
        <el-table-column
          label="更新时间"
          width="174"
        >
          <template #default="{ row }">
            <time :datetime="row.updatedAt">{{ dateTime.format(new Date(row.updatedAt)) }}</time>
          </template>
        </el-table-column>
        <el-table-column
          label="操作"
          width="88"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              type="primary"
              link
              :aria-label="`编辑供应商 ${row.supplierName}`"
              :disabled="saving || (draft?.kind === 'rename' && draft.original.id === row.id)"
              @click="openDraft({ kind: 'rename', original: row, supplierName: row.supplierName })"
            >
              编辑
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div
        v-if="supplierPage"
        class="supplier-pagination"
      >
        <el-pagination
          :total="supplierPage.total"
          :current-page="supplierPage.page"
          :page-size="supplierPage.pageSize"
          :page-sizes="supplierPageSizes"
          :teleported="false"
          layout="total, sizes, prev, pager, next"
          @update:current-page="changePage"
          @update:page-size="changePageSize"
        />
      </div>
    </section>

    <RouteDialog
      v-if="pageActive"
      :model-value="Boolean(draft) && !reviewingList"
      :title="draft?.kind === 'rename' ? '编辑供应商' : '新增供应商'"
      width="min(640px, calc(100% - 32px))"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      :before-close="cancelDraft"
      @open-auto-focus="focusNameInput"
    >
      <template v-if="draft">
        <p
          v-if="draft.kind === 'rename'"
          class="supplier-record-context"
        >
          {{ latestSupplier ? '最新名称' : '当前名称' }}为「{{
            latestSupplier?.supplierName ?? draft.original.supplierName
          }}」，编号 {{ draft.original.id }}
        </p>

        <el-form
          id="supplier-editor"
          label-position="top"
          @submit.prevent="saveSupplier"
        >
          <el-form-item
            label="供应商名称"
            :error="fieldFailure"
            required
          >
            <el-input
              ref="nameInput"
              v-model="draft.supplierName"
              v-bind="textLimit(procurementMaxLength.supplierName)"
              show-word-limit
              placeholder="请输入供应商名称"
              :readonly="saving"
              :aria-invalid="Boolean(fieldFailure) || undefined"
              @input="clearFieldFailure"
            />
          </el-form-item>
        </el-form>
      </template>

      <template #footer>
        <div class="supplier-editor-actions">
          <el-button
            v-if="canReviewList"
            class="supplier-review-button"
            @click="reviewList"
          >
            返回列表核对
          </el-button>
          <el-button
            :disabled="saving"
            @click="cancelDraft"
          >
            取消
          </el-button>
          <el-button
            v-if="latestSupplier"
            type="primary"
            @click="useLatestVersion"
            >使用最新版本</el-button
          >
          <el-button
            v-else
            form="supplier-editor"
            native-type="submit"
            type="primary"
            :loading="saving"
            :disabled="saveFailure?.kind === 'conflict'"
          >
            保存
          </el-button>
        </div>
      </template>
    </RouteDialog>
  </div>
</template>

<style scoped>
.supplier-page {
  display: grid;
  gap: 16px;
  min-width: 0;
  font-size: 14px;
}

.supplier-panel {
  min-width: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.supplier-query-form,
.supplier-table-toolbar,
.supplier-editor-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}

.supplier-query-form :deep(.el-form-item) {
  margin: 0;
}

.supplier-query {
  padding: 16px 20px;
}

.supplier-query-input {
  width: min(260px, 55vw);
}

.supplier-query-form .supplier-query-actions {
  margin-inline-start: auto;
}

.supplier-table-toolbar {
  justify-content: space-between;
  padding: 12px 16px;
}

.supplier-table :deep(.el-table__header th) {
  height: 48px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
}

.supplier-table :deep(.el-table__row) {
  height: 48px;
}

.supplier-name,
.supplier-id {
  display: block;
  overflow-wrap: anywhere;
}

.supplier-name {
  font-weight: 600;
}

.supplier-id {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.supplier-pagination {
  display: flex;
  justify-content: flex-end;
  padding: 12px 16px;
}

.supplier-pagination :deep(.el-pagination) {
  flex-wrap: wrap;
}

.supplier-record-context {
  margin: 0 0 16px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

.supplier-editor-actions {
  justify-content: flex-end;
}

.supplier-editor-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.supplier-review-button {
  margin-right: auto;
}
</style>
